require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret-123';

const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '3mb' }));
app.use(express.urlencoded({ extended: true, limit: '3mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.use('/uploads', express.static(uploadsDir));

const contactLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10 });
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10 });

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadsDir,
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().slice(0, 8);
      cb(null, Date.now() + '-' + crypto.randomBytes(6).toString('hex') + ext);
    }
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /^image\/(jpeg|png|gif|webp)$|^video\/(mp4|webm)$/i.test(file.mimetype);
    if (ok) cb(null, true); else cb(new Error('Invalid file type'));
  }
});

function auth(req, res, next) {
  const token = req.cookies.admin_token;
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.prepare('SELECT id,username,email,role FROM users WHERE id=?').get(payload.id);
    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    req.user = user; next();
  } catch { return res.status(401).json({ error: 'Unauthorized' }); }
}

const slugify = (s) => String(s||'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,120) || 'item';
const getSettings = () => Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map(r => [r.key, r.value]));

// PUBLIC API
app.get('/api/settings', (req, res) => res.json(getSettings()));
app.post('/api/track', (req, res) => {
  try {
    const p = String(req.body.path || '/').slice(0,300);
    const ipHash = crypto.createHash('sha256').update((req.ip||'')+JWT_SECRET).digest('hex').slice(0,16);
    db.prepare('INSERT INTO page_views (path,ip_hash,user_agent) VALUES (?,?,?)').run(p, ipHash, String(req.headers['user-agent']||'').slice(0,300));
  } catch {}
  res.status(204).end();
});
app.get('/api/projects', (req, res) => {
  const featured = req.query.featured === '1';
  res.json(db.prepare(`SELECT * FROM projects ${featured?'WHERE featured=1':''} ORDER BY sort_order, id`).all());
});
app.get('/api/projects/:slug', (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE slug=?').get(req.params.slug);
  if (!p) return res.status(404).json({ error: 'Not found' });
  p.media = db.prepare('SELECT * FROM project_media WHERE project_id=?').all(p.id);
  res.json(p);
});
app.get('/api/posts', (req, res) => {
  const { category, q, page = 1, limit = 10 } = req.query;
  const lim = Math.min(50, Math.max(1, +limit));
  const off = (Math.max(1, +page) - 1) * lim;
  let where = ["status='published'"]; let params = [];
  if (category) { where.push('category_id=(SELECT id FROM categories WHERE slug=?)'); params.push(category); }
  if (q) { where.push('(title LIKE ? OR excerpt LIKE ?)'); params.push(`%${q}%`,`%${q}%`); }
  const w = where.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) AS n FROM posts WHERE ${w}`).get(...params).n;
  const items = db.prepare(`SELECT p.id,p.slug,p.title,p.excerpt,p.cover_url,p.published_at,p.views,c.name AS category_name FROM posts p LEFT JOIN categories c ON c.id=p.category_id WHERE ${w} ORDER BY p.published_at DESC LIMIT ? OFFSET ?`).all(...params, lim, off);
  res.json({ items, total, page: +page, limit: lim });
});
app.get('/api/posts/:slug', (req, res) => {
  const p = db.prepare(`SELECT p.*,c.name AS category_name FROM posts p LEFT JOIN categories c ON c.id=p.category_id WHERE p.slug=? AND p.status='published'`).get(req.params.slug);
  if (!p) return res.status(404).json({ error: 'Not found' });
  db.prepare('UPDATE posts SET views=views+1 WHERE id=?').run(p.id);
  res.json(p);
});
app.get('/api/categories', (req, res) => res.json(db.prepare('SELECT * FROM categories ORDER BY name').all()));
app.get('/api/skills', (req, res) => res.json(db.prepare('SELECT * FROM skills ORDER BY category, sort_order, id').all()));
app.get('/api/timeline', (req, res) => res.json(db.prepare('SELECT * FROM timeline ORDER BY sort_order, id').all()));
app.get('/api/education', (req, res) => res.json(db.prepare('SELECT * FROM education ORDER BY sort_order, id').all()));
app.get('/api/achievements', (req, res) => res.json(db.prepare('SELECT * FROM achievements ORDER BY sort_order, id').all()));
app.get('/api/gallery', (req, res) => res.json(db.prepare("SELECT * FROM media WHERE type='image' ORDER BY id DESC").all()));
app.post('/api/contact', contactLimiter, (req, res) => {
  const { name, email, phone, subject, message, type } = req.body || {};
  if (!name || !email || !message) return res.status(400).json({ error: 'Required fields missing.' });
  db.prepare('INSERT INTO messages (name,email,phone,subject,message,type) VALUES (?,?,?,?,?,?)').run(String(name).slice(0,200), String(email).slice(0,200), String(phone||'').slice(0,60), String(subject||'').slice(0,200), String(message).slice(0,5000), ['contact','collab'].includes(type) ? type : 'contact');
  res.json({ ok: true });
});

// ADMIN AUTH
app.post('/api/admin/login', loginLimiter, (req, res) => {
  const { username, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ error: 'Invalid credentials.' });
  const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '12h' });
  res.cookie('admin_token', token, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: 12*3600*1000 });
  res.json({ ok: true, user: { id: user.id, username: user.username } });
});
app.post('/api/admin/logout', (req, res) => { res.clearCookie('admin_token'); res.json({ ok: true }); });

// ADMIN PROTECTED
app.use('/api/admin', auth);

app.get('/api/admin/me', (req, res) => res.json(req.user));

app.post('/api/admin/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file.' });
  const type = req.file.mimetype.startsWith('video') ? 'video' : 'image';
  const url = '/uploads/' + req.file.filename;
  db.prepare('INSERT INTO media (url,type,name) VALUES (?,?,?)').run(url, type, req.file.originalname);
  res.json({ url, type });
});

app.get('/api/admin/settings', (req, res) => res.json(getSettings()));
app.put('/api/admin/settings', (req, res) => {
  const stmt = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  for (const [k,v] of Object.entries(req.body||{})) stmt.run(k, String(v ?? ''));
  res.json({ ok: true });
});

app.get('/api/admin/projects', (req, res) => res.json(db.prepare('SELECT * FROM projects ORDER BY sort_order, id').all()));
app.post('/api/admin/projects', (req, res) => {
  const b = req.body || {}; let slug = slugify(b.name);
  let n = 1; const base = slug;
  while (db.prepare('SELECT 1 FROM projects WHERE slug=?').get(slug)) slug = `${base}-${n++}`;
  db.prepare(`INSERT INTO projects (slug,name,tagline,intro,purpose,problem,features,technologies,status,progress,live_url,featured) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(slug, b.name, b.tagline||'', b.intro||'', b.purpose||'', b.problem||'', b.features||'', b.technologies||'', b.status||'Planning', +b.progress||0, b.live_url||'', b.featured?1:0);
  res.json({ ok: true });
});
app.put('/api/admin/projects/:id', (req, res) => {
  const b = req.body || {};
  db.prepare(`UPDATE projects SET name=?,tagline=?,intro=?,purpose=?,status=?,progress=?,live_url=?,featured=? WHERE id=?`).run(b.name, b.tagline, b.intro, b.purpose, b.status, +b.progress||0, b.live_url, b.featured?1:0, +req.params.id);
  res.json({ ok: true });
});
app.delete('/api/admin/projects/:id', (req, res) => { db.prepare('DELETE FROM projects WHERE id=?').run(+req.params.id); res.json({ ok: true }); });

app.get('/api/admin/posts', (req, res) => res.json(db.prepare('SELECT p.*,c.name AS category_name FROM posts p LEFT JOIN categories c ON c.id=p.category_id ORDER BY p.id DESC').all()));
app.post('/api/admin/posts', (req, res) => {
  const b = req.body || {}; let slug = slugify(b.title);
  db.prepare('INSERT INTO posts (slug,title,excerpt,content,status,published_at) VALUES (?,?,?,?,?,?)').run(slug, b.title, b.excerpt||'', b.content||'', b.status, b.status==='published'?new Date().toISOString():null);
  res.json({ ok: true });
});
app.put('/api/admin/posts/:id', (req, res) => {
  const b = req.body || {};
  db.prepare('UPDATE posts SET title=?,excerpt=?,content=?,status=?,published_at=CASE WHEN ?="published" THEN COALESCE(published_at, datetime("now")) ELSE NULL END WHERE id=?').run(b.title, b.excerpt, b.content, b.status, b.status, +req.params.id);
  res.json({ ok: true });
});
app.delete('/api/admin/posts/:id', (req, res) => { db.prepare('DELETE FROM posts WHERE id=?').run(+req.params.id); res.json({ ok: true }); });

app.get('/api/admin/skills', (req, res) => res.json(db.prepare('SELECT * FROM skills ORDER BY category, sort_order, id').all()));
app.post('/api/admin/skills', (req, res) => { db.prepare('INSERT INTO skills (name,category,level) VALUES (?,?,?)').run(req.body.name, req.body.category, +req.body.level||3); res.json({ ok: true }); });
app.put('/api/admin/skills/:id', (req, res) => { db.prepare('UPDATE skills SET name=?,category=?,level=? WHERE id=?').run(req.body.name, req.body.category, +req.body.level, +req.params.id); res.json({ ok: true }); });
app.delete('/api/admin/skills/:id', (req, res) => { db.prepare('DELETE FROM skills WHERE id=?').run(+req.params.id); res.json({ ok: true }); });

app.post('/api/admin/timeline', (req, res) => { db.prepare('INSERT INTO timeline (year,title,description) VALUES (?,?,?)').run(req.body.year, req.body.title, req.body.description); res.json({ ok: true }); });
app.delete('/api/admin/timeline/:id', (req, res) => { db.prepare('DELETE FROM timeline WHERE id=?').run(+req.params.id); res.json({ ok: true }); });

app.post('/api/admin/education', (req, res) => { db.prepare('INSERT INTO education (institution,program,level,description,start_year) VALUES (?,?,?,?,?)').run(req.body.institution, req.body.program, req.body.level, req.body.description, req.body.start_year); res.json({ ok: true }); });
app.delete('/api/admin/education/:id', (req, res) => { db.prepare('DELETE FROM education WHERE id=?').run(+req.params.id); res.json({ ok: true }); });

app.post('/api/admin/achievements', (req, res) => { db.prepare('INSERT INTO achievements (title,description,achieved_on,image_url) VALUES (?,?,?,?)').run(req.body.title, req.body.description, req.body.achieved_on, req.body.image_url); res.json({ ok: true }); });
app.delete('/api/admin/achievements/:id', (req, res) => { db.prepare('DELETE FROM achievements WHERE id=?').run(+req.params.id); res.json({ ok: true }); });

app.get('/api/admin/media', (req, res) => res.json(db.prepare('SELECT * FROM media ORDER BY id DESC').all()));
app.delete('/api/admin/media/:id', (req, res) => {
  const m = db.prepare('SELECT * FROM media WHERE id=?').get(+req.params.id);
  if (m && m.url.startsWith('/uploads/')) { try { fs.unlinkSync(path.join(uploadsDir, path.basename(m.url))); } catch {} }
  db.prepare('DELETE FROM media WHERE id=?').run(+req.params.id);
  res.json({ ok: true });
});

app.get('/api/admin/messages', (req, res) => res.json(db.prepare('SELECT * FROM messages ORDER BY id DESC').all()));
app.patch('/api/admin/messages/:id', (req, res) => { db.prepare('UPDATE messages SET status=? WHERE id=?').run(req.body?.status === 'read' ? 'read' : 'unread', +req.params.id); res.json({ ok: true }); });
app.delete('/api/admin/messages/:id', (req, res) => { db.prepare('DELETE FROM messages WHERE id=?').run(+req.params.id); res.json({ ok: true }); });

app.get('/api/admin/analytics', (req, res) => {
  const totalViews = db.prepare('SELECT COUNT(*) AS n FROM page_views').get().n;
  const uniqueVisitors = db.prepare('SELECT COUNT(DISTINCT ip_hash) AS n FROM page_views').get().n;
  const topPages = db.prepare('SELECT path, COUNT(*) AS n FROM page_views GROUP BY path ORDER BY n DESC LIMIT 10').all();
  const topPosts = db.prepare("SELECT title, views AS n, slug FROM posts WHERE status='published' ORDER BY views DESC LIMIT 5").all();
  const messageCount = db.prepare('SELECT COUNT(*) AS n FROM messages').get().n;
  const unreadCount = db.prepare("SELECT COUNT(*) AS n FROM messages WHERE status='unread'").get().n;
  const recentActivity = db.prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT 20').all();
  res.json({ totalViews, uniqueVisitors, topPages, topPosts, messageCount, unreadCount, recentActivity });
});

app.listen(PORT, () => console.log(`AbduuKeenyaa running on port ${PORT}`));
