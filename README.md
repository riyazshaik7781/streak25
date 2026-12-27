# Streak25
## Run on your computer
1. Install Node.js 20 or newer.
2. Create a free Supabase project. In SQL Editor, run schema.sql.
3. In Storage, create a PRIVATE bucket named `shots`.
4. Copy .env.example to .env and fill it in. SMTP_PASS is a Gmail App Password (needs 2-step verification).
5. `npm install` then `npm start`, and open http://localhost:3000
## Make yourself admin
Register, then run: update users set is_admin=true where mobile='YOUR_NUMBER';
## Put it online
Push to GitHub (never commit .env), create a Web Service on Render (build `npm install`, start `npm start`),
add the .env values there and set APP_URL to your Render address.
Some free hosts block outgoing email ports; if reset mails fail, use a paid instance or an email API.
