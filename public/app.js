const html = htm.bind(React.createElement), { useState, useEffect } = React
const api = async (url, body, method = body ? 'POST' : 'GET') => {
  const form = body instanceof FormData
  const r = await fetch('/api/' + url, { method, body: form ? body : body && JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + localStorage.token, ...(!form && { 'Content-Type': 'application/json' }) } })
  const d = await r.json()
  if (!r.ok) { if (r.status === 401 && url !== 'login') { localStorage.removeItem('token'); location.reload() } throw new Error(d.error) }
  return d
}
const values = e => { e.preventDefault(); return Object.fromEntries(new FormData(e.target)) }

function Auth({ done }) {
  const reset = location.hash.split('#reset=')[1]
  const [mode, setMode] = useState(reset ? 'reset' : 'login'), [msg, setMsg] = useState('')
  const submit = async e => {
    try {
      const d = await api(mode, { ...values(e), ...(reset && { token: reset }) })
      if (d.token) { localStorage.token = d.token; done() }
      else { setMsg(d.ok); if (mode === 'reset') { history.replaceState(null, '', '/'); setMode('login') } }
    } catch (x) { setMsg(x.message) }
  }
  const field = (name, label, type = 'text') => html`<input key=${name} name=${name} type=${type} placeholder=${label} aria-label=${label} required />`
  const title = { login: 'Log in', register: 'Create account', forgot: 'Send reset link', reset: 'Change password' }[mode]
  return html`<main><h1>25 days. One skill. Proof every day.</h1><section><form key=${mode} onSubmit=${submit}>
    ${mode === 'register' && field('name', 'Full name')}
    ${(mode === 'login' || mode === 'register') && field('mobile', '10-digit mobile number', 'tel')}
    ${(mode === 'forgot' || mode === 'register') && field('email', 'Email', 'email')}
    ${mode !== 'forgot' && field('password', 'Password (7+ letters and numbers)', 'password')}
    <button>${title}</button></form><p class="msg" role="status">${msg}</p>
    ${[['login', 'Log in'], ['register', 'Create account'], ['forgot', 'Forgot password']].filter(x => x[0] !== mode).map(([m, l]) =>
      html`<button key=${m} class="ghost" onClick=${() => { setMode(m); setMsg('') }}>${l}</button> `)}</section></main>`
}

const best = logs => logs.reduce((a, l, i) => { a.run = i && logs[i - 1].day === l.day - 1 ? a.run + 1 : 1; a.max = Math.max(a.max, a.run); return a }, { run: 0, max: 0 }).max

function certificate(name, title, days) {
  const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 800 }), x = c.getContext('2d')
  x.fillStyle = '#100a24'; x.fillRect(0, 0, 1200, 800); x.strokeStyle = '#22e4f5'; x.lineWidth = 8; x.strokeRect(40, 40, 1120, 720); x.textAlign = 'center'
  ;[['Certificate of completion', 56, 200, '#a855f7'], [name, 68, 360, '#fff'], ['completed the 25-day challenge', 32, 450, '#ab9fd0'], [title, 48, 550, '#22e4f5'], [`${days} of 25 days logged`, 28, 660, '#ab9fd0']]
    .forEach(([t, s, y, col]) => { x.font = `bold ${s}px sans-serif`; x.fillStyle = col; x.fillText(t, 600, y, 1050) })
  Object.assign(document.createElement('a'), { href: c.toDataURL(), download: 'certificate.png' }).click()
}

// resize to at most 1600px so each upload stays well under Vercel's request limit
async function shrink(file) {
  const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height))
  const c = Object.assign(document.createElement('canvas'), { width: img.width * k, height: img.height * k }), x = c.getContext('2d')
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height)
  return new Promise(done => c.toBlob(done, 'image/jpeg', 0.85))
}

function Challenge({ tasks, act }) {
  const t = tasks.find(t => t.today <= 25)
  if (!t) return html`<section><h2>Start a challenge</h2><form onSubmit=${e => { const v = values(e); act('tasks', { title: v.own || v.preset }) }}>
    <select name="preset" aria-label="Preset task">${['Python', 'JavaScript', 'C++', 'Web development', 'DSA'].map(p => html`<option key=${p}>${p}</option>`)}</select>
    <input name="own" placeholder="Or type your own task" maxLength="60" /><button>Start challenge</button></form></section>`
  const has = d => t.logs.some(l => l.day === d), top = best(t.logs)
  return html`<section><h2>${t.title}: day ${t.today} of 25</h2>
    <div class="grid">${Array.from({ length: 25 }, (_, i) => i + 1).map(d => html`<div key=${d} style=${{ animationDelay: has(d) ? d * 40 + 'ms' : null }}
      class=${'cell ' + (has(d) ? 'done' : d < t.today ? 'miss' : d === t.today ? 'now' : '')} title=${has(d) ? 'Logged' : d < t.today ? 'Missed' : ''}>${d}</div>`)}</div>
    <p>Badges: ${[3, 7, 14, 25].filter(n => top >= n).map(n => `🔥 ${n}-day streak`).join(', ') || 'log 3 days in a row to earn your first'}</p>
    <form onSubmit=${async e => { e.preventDefault(); const f = e.target; const files = [...f.shots.files], had = t.logs.find(l => l.day === t.today)?.files.length || 0
      if (had + files.length > 10) return alert('You can keep up to 10 screenshots per day.')
      for (const file of files) {
        const d = new FormData(); d.append('shots', await shrink(file), 'shot.jpg'); d.append('note', f.note.value)
        if (!await act('upload', d)) return
      }
      f.reset() }}>
      <input type="file" name="shots" accept="image/png,image/jpeg,image/webp" multiple required />
      <textarea name="note" placeholder="What did you learn today?" maxLength="500"></textarea><button>Save today’s screenshots</button></form></section>`
}

function Profile({ user, tasks, act }) {
  const [open, setOpen] = useState(null)
  return html`<section><h2>${user.name}</h2><p>${user.mobile}, ${user.email}</p>
    <form onSubmit=${e => act('me', values(e), 'PUT')}><input name="name" defaultValue=${user.name} aria-label="Name" />
    <textarea name="bio" defaultValue=${user.bio} placeholder="About you"></textarea><button>Save profile</button></form></section>
    <section><h2>My tasks</h2>${!tasks.length && html`<p>No tasks yet. Start one from the Challenge tab.</p>`}
    ${tasks.map(t => html`<div key=${t.id}><div class="row"><button class="ghost" onClick=${() => setOpen(open === t.id ? null : t.id)}>${t.title} (${t.logs.length}/25)</button>
      ${t.today > 25 && t.logs.length >= 20 && html`<button onClick=${() => certificate(user.name, t.title, t.logs.length)}>Download certificate</button>`}</div>
      ${open === t.id && t.logs.map(l => html`<div key=${l.day}><h3>Day ${l.day}</h3><p>${l.note}</p><div class="shots">
        ${l.urls.map((u, i) => html`<a key=${i} href=${u} target="_blank" rel="noreferrer"><img src=${u} alt=${`Day ${l.day} screenshot ${i + 1}`} /></a>`)}</div></div>`)}</div>`)}</section>`
}

function List({ admin }) {
  const url = admin ? 'admin' : 'leaderboard', [rows, setRows] = useState([])
  const load = () => api(url).then(setRows)
  useEffect(() => { load() }, [url])
  return html`<section><h2>${admin ? 'Users' : 'Leaderboard'}</h2>${rows.map((r, i) => html`<div class="row" key=${r.id || i}>
    <span>${i + 1}. ${r.name} ${admin && r.mobile}</span><span>${r.days} days ${admin && html`<button class="ghost"
    onClick=${() => api(`admin/${r.id}/block`, {}).then(load)}>${r.blocked ? 'Unblock' : 'Block'}</button>`}</span></div>`)}</section>`
}

function App() {
  const [data, setData] = useState(null), [logged, setLogged] = useState(!!localStorage.token), [tab, setTab] = useState('Challenge'), [msg, setMsg] = useState('')
  const load = () => api('me').then(setData).catch(e => setMsg(e.message))
  useEffect(() => { if (logged) load() }, [logged])
  if (!logged || location.hash.startsWith('#reset=')) return html`<${Auth} done=${() => location.replace('/')} />`
  if (!data) return html`<main>${msg || 'Loading…'}</main>`
  const act = async (...a) => { setMsg('Saving…'); try { const d = await api(...a); setMsg(d.ok); await load(); return true } catch (e) { setMsg(e.message) } }
  return html`<main><nav>${['Challenge', 'Profile', 'Leaderboard', ...(data.user.is_admin ? ['Admin'] : [])].map(n =>
    html`<button key=${n} class=${tab === n ? '' : 'ghost'} onClick=${() => { setTab(n); setMsg('') }}>${n}</button>`)}
    <button class="ghost" onClick=${() => { localStorage.removeItem('token'); location.reload() }}>Log out</button></nav>
    <p class="msg" role="status">${msg}</p>
    ${tab === 'Challenge' ? html`<${Challenge} tasks=${data.tasks} act=${act} />` : tab === 'Profile' ? html`<${Profile} ...${data} act=${act} />` : html`<${List} key=${tab} admin=${tab === 'Admin'} />`}
    <footer>Streak25</footer></main>`
}
ReactDOM.createRoot(document.getElementById('root')).render(html`<${App} />`)
