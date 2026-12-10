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

function auth(req, res, next) {
  const token = req.cookies.admin_token;
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.execute({ sql: 'SELECT id,username,email,role FROM users WHERE id=?', args: [payload.id] }).then(r => r.rows[0]);
    user.then(u => { if (!u) throw new Error(); req.user = u; next(); }).catch(() => res.status(401).json({ error: 'Unauthorized' }));
  } catch { return res.status(401).json({ error: 'Unauthorized' }); }
}

const slugify = (s) => String(s||'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,120) || 'item';
const getSettings = async () => Object.fromEntries((await db.execute('SELECT key,value FROM settings')).rows.map(r => [r.key, r.value]));

// PUBLIC API
app.get('/api/settings', async (req, res) => res.json(await getSettings()));
app.post('/api/track', async (req, res) => {
  try {
    const p = String(req.body.path || '/').slice(0,300);
    const ipHash = crypto.createHash('sha256').update((req.ip||'')+JWT_SECRET).digest('hex').slice(0,16);
    await db.execute({ sql: 'INSERT INTO page_views (path,ip_hash,user_agent) VALUES (?,?,?)', args: [p, ipHash, String(req.headers['user-agent']||'').slice(0,300)] });
  } catch {}
  res.status(204).end();
});
app.get('/api/projects', async (req, res) => {
  const featured = req.query.featured === '1';
  res.json((await db.execute(`SELECT * FROM projects ${featured?'WHERE featured=1':''} ORDER BY sort_order, id`)).rows);
});
app.get('/api/projects/:slug', async (req, res) => {
  const p = (await db.execute({ sql: 'SELECT * FROM projects WHERE slug=?', args: [req.params.slug] })).rows[0];
  if (!p) return res.status(404).json({ error: 'Not found' });
  p.media = (await db.execute({ sql: 'SELECT * FROM project_media WHERE project_id=?', args: [p.id] })).rows;
  res.json(p);
});
app.get('/api/posts', async (req, res) => {
  const { category, q, page = 1, limit = 10 } = req.query;
  const lim = Math.min(50, Math.max(1, +limit));
  const off = (Math.max(1, +page) - 1) * lim;
  let where = ["status='published'"]; let args = [];
  if (category) { where.push('category_id=(SELECT id FROM categories WHERE slug=?)'); args.push(category); }
  if (q) { where.push('(title LIKE ? OR excerpt LIKE ?)'); args.push(`%${q}%`,`%${q}%`); }
  const w = where.join(' AND ');
  const total = (await db.execute({ sql: `SELECT COUNT(*) AS n FROM posts WHERE ${w}`, args })).rows[0].n;
  const items = (await db.execute({ sql: `SELECT p.id,p.slug,p.title,p.excerpt,p.cover_url,p.published_at,p.views,c.name AS category_name FROM posts p LEFT JOIN categories c ON c.id=p.category_id WHERE ${w} ORDER BY p.published_at DESC LIMIT ? OFFSET ?`, args: [...args, lim, off] })).rows;
  res.json({ items, total, page: +page, limit: lim });
});
app.get('/api/posts/:slug', async (req, res) => {
  const p = (await db.execute({ sql: `SELECT p.*,c.name AS category_name FROM posts p LEFT JOIN categories c ON c.id=p.category_id WHERE p.slug=? AND p.status='published'`, args: [req.params.slug] })).rows[0];
  if (!p) return res.status(404).json({ error: 'Not found' });
  await db.execute({ sql: 'UPDATE posts SET views=views+1 WHERE id=?', args: [p.id] });
  res.json(p);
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
  await db.execute({ sql: 'INSERT INTO messages (name,email,phone,subject,message,type) VALUES (?,?,?,?,?,?)', args: [String(name).slice(0,200), String(email).slice(0,200), String(phone||'').slice(0,60), String(subject||'').slice(0,200), String(message).slice(0,5000), ['contact','collab'].includes(type) ? type : 'contact'] });
  res.json({ ok: true });
});

// ADMIN AUTH
app.post('/api/admin/login', loginLimiter, async (req, res) => {
  const { username, password } = req.body || {};
  const user = (await db.execute({ sql: 'SELECT * FROM users WHERE username=?', args: [username] })).rows[0];
  if (!user || !bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ error: 'Invalid credentials.' });
  const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '12h' });
  res.cookie('admin_token', token, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: 12*3600*1000 });
  res.json({ ok: true, user: { id: user.id, username: user.username } });
});
app.post('/api/admin/logout', (req, res) => { res.clearCookie('admin_token'); res.json({ ok: true }); });

// ADMIN PROTECTED
app.use('/api/admin', auth);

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
  await db.execute({ sql: `INSERT INTO projects (slug,name,tagline,intro,purpose,status,progress,live_url,featured,video_url) VALUES (?,?,?,?,?,?,?,?,?)`, args: [slug, b.name, b.tagline||'', b.intro||'', b.purpose||'', b.status||'Planning', +b.progress||0, b.live_url||'', b.featured?1:0] });
  res.json({ ok: true });
});
app.put('/api/admin/projects/:id', async (req, res) => {
  const b = req.body || {};
  await db.execute({ sql: `UPDATE projects SET name=?,tagline=?,intro=?,purpose=?,status=?,progress=?,live_url=?,featured=?,video_url=? WHERE id=?`, args: [b.name, b.tagline, b.intro, b.purpose, b.status, +b.progress||0, b.live_url, b.featured?1:0, +req.params.id] });
  res.json({ ok: true });
});
app.delete('/api/admin/projects/:id', async (req, res) => { await db.execute({ sql: 'DELETE FROM projects WHERE id=?', args: [+req.params.id] }); res.json({ ok: true }); });

app.get('/api/admin/posts', async (req, res) => res.json((await db.execute('SELECT p.*,c.name AS category_name FROM posts p LEFT JOIN categories c ON c.id=p.category_id ORDER BY p.id DESC')).rows));
app.post('/api/admin/posts', async (req, res) => {
  const b = req.body || {}; let slug = slugify(b.title);
  await db.execute({ sql: 'INSERT INTO posts (slug,title,excerpt,content,status,published_at) VALUES (?,?,?,?,?,?)', args: [slug, b.title, b.excerpt||'', b.content||'', b.status, b.status==='published'?new Date().toISOString():null] });
  res.json({ ok: true });
});
app.put('/api/admin/posts/:id', async (req, res) => {
  const b = req.body || {};
  await db.execute({ sql: 'UPDATE posts SET title=?,excerpt=?,content=?,status=? WHERE id=?', args: [b.title, b.excerpt, b.content, b.status, +req.params.id] });
  res.json({ ok: true });
});
app.delete('/api/admin/posts/:id', async (req, res) => { await db.execute({ sql: 'DELETE FROM posts WHERE id=?', args: [+req.params.id] }); res.json({ ok: true }); });

app.get('/api/admin/skills', async (req, res) => res.json((await db.execute('SELECT * FROM skills ORDER BY category, sort_order, id')).rows));
app.post('/api/admin/skills', async (req, res) => { await db.execute({ sql: 'INSERT INTO skills (name,category,level) VALUES (?,?,?)', args: [req.body.name, req.body.category, +req.body.level||3] }); res.json({ ok: true }); });
app.delete('/api/admin/skills/:id', async (req, res) => { await db.execute({ sql: 'DELETE FROM skills WHERE id=?', args: [+req.params.id] }); res.json({ ok: true }); });

app.post('/api/admin/timeline', async (req, res) => { await db.execute({ sql: 'INSERT INTO timeline (year,title,description) VALUES (?,?,?)', args: [req.body.year, req.body.title, req.body.description] }); res.json({ ok: true }); });
app.delete('/api/admin/timeline/:id', async (req, res) => { await db.execute({ sql: 'DELETE FROM timeline WHERE id=?', args: [+req.params.id] }); res.json({ ok: true }); });

app.post('/api/admin/education', async (req, res) => { await db.execute({ sql: 'INSERT INTO education (institution,program,level,description,start_year) VALUES (?,?,?,?,?)', args: [req.body.institution, req.body.program, req.body.level, req.body.description, req.body.start_year] }); res.json({ ok: true }); });
app.delete('/api/admin/education/:id', async (req, res) => { await db.execute({ sql: 'DELETE FROM education WHERE id=?', args: [+req.params.id] }); res.json({ ok: true }); });

app.post('/api/admin/achievements', async (req, res) => { await db.execute({ sql: 'INSERT INTO achievements (title,description,achieved_on,image_url) VALUES (?,?,?,?)', args: [req.body.title, req.body.description, req.body.achieved_on, req.body.image_url] }); res.json({ ok: true }); });
app.delete('/api/admin/achievements/:id', async (req, res) => { await db.execute({ sql: 'DELETE FROM achievements WHERE id=?', args: [+req.params.id] }); res.json({ ok: true }); });

app.get('/api/admin/messages', async (req, res) => res.json((await db.execute('SELECT * FROM messages ORDER BY id DESC')).rows));
app.patch('/api/admin/messages/:id', async (req, res) => { await db.execute({ sql: 'UPDATE messages SET status=? WHERE id=?', args: [req.body?.status === 'read' ? 'read' : 'unread', +req.params.id] }); res.json({ ok: true }); });
app.delete('/api/admin/messages/:id', async (req, res) => { await db.execute({ sql: 'DELETE FROM messages WHERE id=?', args: [+req.params.id] }); res.json({ ok: true }); });

app.get('/api/admin/analytics', async (req, res) => {
  const totalViews = (await db.execute('SELECT COUNT(*) AS n FROM page_views')).rows[0].n;
  const uniqueVisitors = (await db.execute('SELECT COUNT(DISTINCT ip_hash) AS n FROM page_views')).rows[0].n;
  const topPages = (await db.execute('SELECT path, COUNT(*) AS n FROM page_views GROUP BY path ORDER BY n DESC LIMIT 10')).rows;
  const topPosts = (await db.execute("SELECT title, views AS n, slug FROM posts WHERE status='published' ORDER BY views DESC LIMIT 5")).rows;
  const messageCount = (await db.execute('SELECT COUNT(*) AS n FROM messages')).rows[0].n;
  const unreadCount = (await db.execute("SELECT COUNT(*) AS n FROM messages WHERE status='unread'")).rows[0].n;
  const recentActivity = (await db.execute('SELECT * FROM activity_logs ORDER BY id DESC LIMIT 20')).rows;
  res.json({ totalViews, uniqueVisitors, topPages, topPosts, messageCount, unreadCount, recentActivity });
});

app.listen(PORT, () => console.log(`AbduuKeenyaa running on port ${PORT}`));
