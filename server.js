require('dotenv').config();
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret-123';

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '3mb' }));
app.use(express.urlencoded({ extended: true, limit: '3mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

const contactLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10 });
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10 });

async function auth(req, res, next) {
  const token = req.cookies.admin_token;
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const result = await db.execute({ sql: 'SELECT id,username,email,role FROM users WHERE id=?', args: [payload.id] });
    if (!result.rows[0]) return res.status(401).json({ error: 'Unauthorized' });
    req.user = result.rows[0]; next();
  } catch { return res.status(401).json({ error: 'Unauthorized' }); }
}
function csrfGuard(req, res, next) {
  if (['POST','PUT','PATCH','DELETE'].includes(req.method)) {
    const origin = req.headers.origin || req.headers.referer || '';
    if (origin && !origin.includes(req.headers.host)) return res.status(403).json({ error: 'CSRF check failed' });
  }
  next();
}
const slugify = (s) => String(s||'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,120) || 'item';
async function getSettings() {
  const res = await db.execute('SELECT key, value FROM settings');
  return Object.fromEntries(res.rows.map(r => [r.key, r.value]));
}

app.get('/api/settings', async (req, res) => res.json(await getSettings()));
app.get('/api/projects', async (req, res) => {
  const featured = req.query.featured === '1';
  const result = await db.execute(`SELECT * FROM projects ${featured?'WHERE featured=1':''} ORDER BY sort_order, id`);
  res.json(result.rows);
});
app.get('/api/projects/:slug', async (req, res) => {
  const p = await db.execute({ sql: 'SELECT * FROM projects WHERE slug=?', args: [req.params.slug] });
  if (!p.rows[0]) return res.status(404).json({ error: 'Not found' });
  const proj = p.rows[0];
  const media = await db.execute({ sql: 'SELECT * FROM project_media WHERE project_id=? ORDER BY sort_order, id', args: [proj.id] });
  proj.media = media.rows;
  res.json(proj);
});
app.get('/api/posts', async (req, res) => {
  const { category, q, page = 1, limit = 10 } = req.query;
  const lim = Math.min(50, Math.max(1, +limit));
  const off = (Math.max(1, +page) - 1) * lim;
  let where = ["status='published'"]; let args = [];
  if (category) { where.push('category_id=(SELECT id FROM categories WHERE slug=?)'); args.push(category); }
  if (q) { where.push('(title LIKE ? OR excerpt LIKE ?)'); args.push(`%${q}%`,`%${q}%`); }
  const w = where.join(' AND ');
  const total = await db.execute({ sql: `SELECT COUNT(*) AS n FROM posts WHERE ${w}`, args });
  const items = await db.execute({ sql: `SELECT p.id,p.slug,p.title,p.excerpt,p.cover_url,p.published_at,p.views,c.name AS category_name FROM posts p LEFT JOIN categories c ON c.id=p.category_id WHERE ${w} ORDER BY p.published_at DESC LIMIT ? OFFSET ?`, args: [...args, lim, off] });
  res.json({ items: items.rows, total: total.rows[0].n, page: +page, limit: lim });
});
app.get('/api/posts/:slug', async (req, res) => {
  const p = await db.execute({ sql: `SELECT p.*,c.name AS category_name FROM posts p LEFT JOIN categories c ON c.id=p.category_id WHERE p.slug=? AND p.status='published'`, args: [req.params.slug] });
  if (!p.rows[0]) return res.status(404).json({ error: 'Not found' });
  await db.execute({ sql: 'UPDATE posts SET views=views+1 WHERE id=?', args: [p.rows[0].id] });
  res.json(p.rows[0]);
});
app.get('/api/categories', async (req, res) => res.json((await db.execute('SELECT * FROM categories ORDER BY name')).rows));
app.get('/api/skills', async (req, res) => res.json((await db.execute('SELECT * FROM skills ORDER BY category, sort_order, id')).rows));
app.get('/api/timeline', async (req, res) => res.json((await db.execute('SELECT * FROM timeline ORDER BY sort_order, id')).rows));
app.get('/api/education', async (req, res) => res.json((await db.execute('SELECT * FROM education ORDER BY sort_order, id')).rows));
app.get('/api/achievements', async (req, res) => res.json((await db.execute('SELECT * FROM achievements ORDER BY sort_order, id')).rows));
app.get('/api/gallery', async (req, res) => res.json((await db.execute("SELECT * FROM media WHERE type='image' ORDER BY id DESC")).rows));
app.post('/api/contact', contactLimiter, async (req, res) => {
  const { name, email, phone, subject, message, type } = req.body || {};
  if (!name || !email || !message) return res.status(400).json({ error: 'Required fields missing.' });
  const t = ['contact','collab'].includes(type) ? type : 'contact';
  await db.execute({ sql: 'INSERT INTO messages (name,email,phone,subject,message,type) VALUES (?,?,?,?,?,?)', args: [String(name).slice(0,200), String(email).slice(0,200), String(phone||'').slice(0,60), String(subject||'').slice(0,200), String(message).slice(0,5000), t] });
  res.json({ ok: true });
});

app.post('/api/admin/login', loginLimiter, async (req, res) => {
  const { username, password } = req.body || {};
  const user = (await db.execute({ sql: 'SELECT * FROM users WHERE username=?', args: [username] })).rows[0];
  if (!user || !bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ error: 'Invalid credentials.' });
  const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '12h' });
  res.cookie('admin_token', token, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: 12*3600*1000 });
  res.json({ ok: true, user: { id: user.id, username: user.username } });
});
app.post('/api/admin/logout', (req, res) => { res.clearCookie('admin_token'); res.json({ ok: true }); });

app.use('/api/admin', auth, csrfGuard);
app.get('/api/admin/me', (req, res) => res.json(req.user));
app.get('/api/admin/settings', async (req, res) => res.json(await getSettings()));
app.put('/api/admin/settings', async (req, res) => {
  for (const [k,v] of Object.entries(req.body||{})) {
    await db.execute({ sql: 'INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', args: [k, String(v ?? '')] });
  }
  res.json({ ok: true });
});
app.get('/api/admin/projects', async (req, res) => res.json((await db.execute('SELECT * FROM projects ORDER BY sort_order, id')).rows));
app.post('/api/admin/projects', async (req, res) => {
  const b = req.body || {}; let slug = slugify(b.name);
  let n = 1; const base = slug;
  while ((await db.execute({ sql: 'SELECT 1 FROM projects WHERE slug=?', args: [slug] })).rows[0]) slug = `${base}-${n++}`;
  await db.execute({ sql: `INSERT INTO projects (slug,name,tagline,intro,purpose,problem,features,technologies,status,progress,live_url,featured) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, args: [slug, b.name, b.tagline||'', b.intro||'', b.purpose||'', b.problem||'', b.features||'', b.technologies||'', b.status||'Planning', +b.progress||0, b.live_url||'', b.featured?1:0] });
  res.json({ ok: true });
});
app.put('/api/admin/projects/:id', async (req, res) => {
  const b = req.body || {};
  await db.execute({ sql: `UPDATE projects SET name=?,tagline=?,intro=?,purpose=?,status=?,progress=?,live_url=?,featured=? WHERE id=?`, args: [b.name, b.tagline, b.intro, b.purpose, b.status, +b.progress||0, b.live_url, b.featured?1:0, +req.params.id] });
  res.json({ ok: true });
});
app.delete('/api/admin/projects/:id', async (req, res) => { await db.execute({ sql: 'DELETE FROM projects WHERE id=?', args: [+req.params.id] }); res.json({ ok: true }); });
app.get('/api/admin/posts', async (req, res) => res.json((await db.execute('SELECT * FROM posts ORDER BY id DESC')).rows));
app.post('/api/admin/posts', async (req, res) => {
  const b = req.body || {}; let slug = slugify(b.title);
  await db.execute({ sql: 'INSERT INTO posts (slug,title,excerpt,content,status,published_at) VALUES (?,?,?,?,?,?)', args: [slug, b.title, b.excerpt||'', b.content||'', b.status, b.status==='published'?new Date().toISOString():null] });
  res.json({ ok: true });
});
app.delete('/api/admin/posts/:id', async (req, res) => { await db.execute({ sql: 'DELETE FROM posts WHERE id=?', args: [+req.params.id] }); res.json({ ok: true }); });
app.get('/api/admin/messages', async (req, res) => res.json((await db.execute('SELECT * FROM messages ORDER BY id DESC')).rows));
app.delete('/api/admin/messages/:id', async (req, res) => { await db.execute({ sql: 'DELETE FROM messages WHERE id=?', args: [+req.params.id] }); res.json({ ok: true }); });

app.listen(PORT, () => console.log(`AbduuKeenyaa running on port ${PORT}`));
