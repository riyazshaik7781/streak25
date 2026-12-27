import 'dotenv/config'
import express from 'express'
import pg from 'pg'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import multer from 'multer'
import nodemailer from 'nodemailer'
import { createClient } from '@supabase/supabase-js'

const E = process.env
if (!E.JWT_SECRET) throw new Error('Set JWT_SECRET in .env')
const db = new pg.Pool({ connectionString: E.DATABASE_URL, ssl: { rejectUnauthorized: false } })
const store = createClient(E.SUPABASE_URL, E.SUPABASE_SERVICE_KEY).storage.from('shots')
const q = async (s, p) => (await db.query(s, p)).rows
const app = express()
app.use(express.json(), express.static('public'))
const fail = (res, msg, code = 400) => res.status(code).json({ error: msg })
const strong = p => typeof p === 'string' && /^(?=.*[A-Za-z])(?=.*\d).{7,64}$/.test(p)
const token = u => ({ token: jwt.sign({ id: u.id }, E.JWT_SECRET, { expiresIn: '7d' }) })

app.post('/api/register', async (req, res) => {
  const { name, mobile, email, password } = req.body
  if (!name?.trim() || !/^\d{10}$/.test(mobile) || !/^\S+@\S+\.\S+$/.test(email)) return fail(res, 'Enter your name, a 10-digit mobile number and a valid email.')
  if (!strong(password)) return fail(res, 'Password needs 7+ characters with letters and numbers.')
  try {
    const [u] = await q('insert into users(name,mobile,email,pass) values($1,$2,$3,$4) returning id',
      [name.trim().slice(0, 60), mobile, email.toLowerCase(), await bcrypt.hash(password, 12)])
    res.json(token(u))
  } catch (e) { if (e.code !== '23505') throw e; fail(res, 'That mobile number or email is already registered.') }
})

app.post('/api/login', async (req, res) => {
  const [u] = await q('select *, locked_until > now() as locked from users where mobile=$1', [req.body.mobile])
  if (u?.locked) return fail(res, 'Too many wrong tries. Try again in 15 minutes.', 429)
  if (!u || !(await bcrypt.compare(String(req.body.password), u.pass))) {
    if (u) await q(`update users set fails=case when fails>=4 then 0 else fails+1 end,
      locked_until=case when fails>=4 then now()+interval '15 minutes' end where id=$1`, [u.id])
    return fail(res, 'Wrong mobile number or password.', 401)
  }
  if (u.blocked) return fail(res, 'This account is blocked.', 403)
  await q('update users set fails=0 where id=$1', [u.id])
  res.json(token(u))
})

const mail = nodemailer.createTransport({ service: 'gmail', auth: { user: E.SMTP_USER, pass: E.SMTP_PASS } })
app.post('/api/forgot', async (req, res) => {
  const [u] = await q('select * from users where email=$1', [String(req.body.email).toLowerCase()])
  if (u) {
    // signed with the old password hash, so the link works only once
    const t = jwt.sign({ id: u.id }, E.JWT_SECRET + u.pass, { expiresIn: '15m' })
    await mail.sendMail({ from: E.SMTP_USER, to: u.email, subject: 'Reset your Streak25 password', text: `${E.APP_URL}/#reset=${t}` })
      .catch(e => console.error('Mail failed:', e.message))
  }
  res.json({ ok: 'If that email is registered, a reset link is on its way.' })
})
app.post('/api/reset', async (req, res) => {
  const { token: t, password } = req.body
  if (!strong(password)) return fail(res, 'Password needs 7+ characters with letters and numbers.')
  try {
    const [u] = await q('select * from users where id=$1', [jwt.decode(t).id])
    jwt.verify(t, E.JWT_SECRET + u.pass)
    await q('update users set pass=$1,fails=0,locked_until=null where id=$2', [await bcrypt.hash(password, 12), u.id])
    res.json({ ok: 'Password changed. Log in now.' })
  } catch { fail(res, 'This link has expired. Ask for a new one.') }
})

app.use('/api', async (req, res, next) => {
  try {
    const { id } = jwt.verify(req.headers.authorization?.slice(7), E.JWT_SECRET)
    ;[req.user] = await q('select id,name,mobile,email,bio,is_admin,blocked from users where id=$1', [id])
  } catch {}
  if (!req.user || req.user.blocked) return fail(res, 'Please log in again.', 401)
  next()
})

const tasksOf = id => q(`select t.id,t.title,(now() at time zone 'Asia/Kolkata')::date-t.start_date+1 as today,
  coalesce(json_agg(json_build_object('day',l.day,'note',l.note,'files',l.files) order by l.day) filter(where l.id is not null),'[]') as logs
  from tasks t left join logs l on l.task_id=t.id where t.user_id=$1 group by t.id order by t.id desc`, [id])

app.get('/api/me', async (req, res) => {
  const tasks = await tasksOf(req.user.id)
  for (const t of tasks) for (const l of t.logs)
    l.urls = l.files.length ? (await store.createSignedUrls(l.files, 3600)).data.map(x => x.signedUrl) : []
  res.json({ user: req.user, tasks })
})
app.put('/api/me', async (req, res) => {
  await q('update users set name=$1,bio=$2 where id=$3', [String(req.body.name).trim().slice(0, 60) || req.user.name, String(req.body.bio).slice(0, 200), req.user.id])
  res.json({ ok: 'Profile saved.' })
})
app.post('/api/tasks', async (req, res) => {
  const title = String(req.body.title || '').trim().slice(0, 60)
  if (!title) return fail(res, 'Choose or type a task.')
  if ((await tasksOf(req.user.id)).some(t => t.today <= 25)) return fail(res, 'Finish your current challenge first.')
  await q('insert into tasks(user_id,title) values($1,$2)', [req.user.id, title])
  res.json({ ok: 'Challenge started. Day 1 is today.' })
})

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5e6, files: 10 } })
const isImage = b => b.subarray(0, 4).toString('hex') === '89504e47' || b.subarray(0, 3).toString('hex') === 'ffd8ff' || b.subarray(8, 12).toString() === 'WEBP'
app.post('/api/upload', upload.array('shots', 10), async (req, res) => {
  const t = (await tasksOf(req.user.id)).find(t => t.today <= 25)
  if (!t) return fail(res, 'Start a challenge first.')
  const old = t.logs.find(l => l.day === t.today)?.files || []
  const files = req.files || []
  if (!files.length || !files.every(f => isImage(f.buffer))) return fail(res, 'Choose PNG, JPG or WEBP images.')
  if (old.length + files.length > 10) return fail(res, 'You can keep up to 10 screenshots per day.')
  const paths = []
  for (const f of files) {
    const path = `${req.user.id}/${t.id}/${crypto.randomUUID()}`
    const type = f.buffer[0] === 0x89 ? 'image/png' : f.buffer[0] === 0xff ? 'image/jpeg' : 'image/webp'
    const { error } = await store.upload(path, f.buffer, { contentType: type })
    if (error) throw error
    paths.push(path)
  }
  await q(`insert into logs(task_id,day,note,files) values($1,$2,$3,$4) on conflict(task_id,day)
    do update set files=logs.files||excluded.files, note=coalesce(nullif(excluded.note,''),logs.note)`,
    [t.id, t.today, String(req.body.note || '').slice(0, 500), paths])
  res.json({ ok: `Day ${t.today} saved.` })
})

app.get('/api/leaderboard', async (req, res) => res.json(await q(`select u.name,count(l.id)::int as days from users u
  join tasks t on t.user_id=u.id join logs l on l.task_id=t.id where not u.blocked group by u.id order by days desc limit 20`)))

const admin = (req, res, next) => req.user.is_admin ? next() : fail(res, 'Admins only.', 403)
app.get('/api/admin', admin, async (req, res) => res.json(await q(`select u.id,u.name,u.mobile,u.blocked,count(l.id)::int as days
  from users u left join tasks t on t.user_id=u.id left join logs l on l.task_id=t.id group by u.id order by u.id desc`)))
app.post('/api/admin/:id/block', admin, async (req, res) => {
  await q('update users set blocked=not blocked where id=$1 and not is_admin', [req.params.id])
  res.json({ ok: 'Updated.' })
})

app.use((e, req, res, next) => { console.error(e); fail(res, e.code?.startsWith?.('LIMIT') ? 'Up to 10 images, 5 MB each.' : 'Something went wrong. Try again.', 500) })
app.listen(E.PORT || 3000, () => console.log('Running on port', E.PORT || 3000))
