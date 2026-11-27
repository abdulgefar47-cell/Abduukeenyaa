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

let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  const p = path.join(__dirname, '.secret');
  if (fs.existsSync(p)) JWT_SECRET = fs.readFileSync(p, 'utf8').trim();
  else { JWT_SECRET = crypto.randomBytes(48).toString('hex'); fs.writeFileSync(p, JWT_SECRET, { mode: 0o600 }); }
}

const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '3mb' }));
app.use(express.urlencoded({ extended: true, limit: '3mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.use('/uploads', express.static(uploadsDir));

const contactLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false });
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false });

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

function csrfGuard(req, res, next) {
  if (['POST','PUT','PATCH','DELETE'].includes(req.method)) {
    const origin = req.headers.origin || req.headers.referer || '';
    const host = req.headers.host;
    if (origin && !origin.includes(host)) return res.status(403).json({ error: 'CSRF check failed' });
  }
  next();
}

function logAction(userId, action, meta) {
  try { db.prepare('INSERT INTO activity_logs (user_id,action,meta) VALUES (?,?,?)').run(userId, action, JSON.stringify(meta||{})); } catch {}
}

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

const slugify = (s) => String(s||'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,120) || 'item';
const getSettings = () => Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map(r => [r.key, r.value]));

// ============ PUBLIC ============
app.get('/api/settings', (req, res) => res.json(getSettings()));

app.post('/api/track', (req, res) => {
  try {
    const p = String(req.body.path || '/').slice(0,300);
    const ipHash = crypto.createHash('sha256').update((req.ip||'')+JWT_SECRET).digest('hex').slice(0,16);
    db.prepare('INSERT INTO page_views (path,ip_hash,user_agent) VALUES (?,?,?)')
      .run(p, ipHash, String(req.headers['user-agent']||'').slice(0,300));
  } catch {}
  res.status(204).end();
});

app.get('/api/projects', (req, res) => {
  const featured = req.query.featured === '1';
  const rows = db.prepare(`SELECT * FROM projects ${featured?'WHERE featured=1':''} ORDER BY sort_order, id`).all();
  res.json(rows);
});

app.get('/api/projects/:slug', (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE slug=?').get(req.params.slug);
  if (!p) return res.status(404).json({ error: 'Not found' });
  p.media = db.prepare('SELECT * FROM project_media WHERE project_id=? ORDER BY sort_order, id').all(p.id);
  res.json(p);
});

app.get('/api/posts', (req, res) => {
  const { category, tag, q, page = 1, limit = 10 } = req.query;
  const lim = Math.min(50, Math.max(1, +limit));
  const off = (Math.max(1, +page) - 1) * lim;
  const where = ["status='published'"]; const params = [];
  if (category) { where.push('category_id=(SELECT id FROM categories WHERE slug=?)'); params.push(category); }
  if (tag) { where.push('id IN (SELECT post_id FROM post_tags WHERE tag_id=(SELECT id FROM tags WHERE slug=?))'); params.push(tag); }
  if (q) { where.push('(title LIKE ? OR excerpt LIKE ? OR content LIKE ?)'); params.push(`%${q}%`,`%${q}%`,`%${q}%`); }
  const w = where.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) AS n FROM posts WHERE ${w}`).get(...params).n;
  const items = db.prepare(`SELECT p.id,p.slug,p.title,p.excerpt,p.cover_url,p.published_at,p.views,c.name AS category_name,c.slug AS category_slug
    FROM posts p LEFT JOIN categories c ON c.id=p.category_id WHERE ${w} ORDER BY p.published_at DESC LIMIT ? OFFSET ?`).all(...params, lim, off);
  res.json({ items, total, page: +page, limit: lim });
});

app.get('/api/posts/:slug', (req, res) => {
  const p = db.prepare(`SELECT p.*,c.name AS category_name,c.slug AS category_slug
    FROM posts p LEFT JOIN categories c ON c.id=p.category_id WHERE p.slug=? AND p.status='published'`).get(req.params.slug);
  if (!p) return res.status(404).json({ error: 'Not found' });
  db.prepare('UPDATE posts SET views=views+1 WHERE id=?').run(p.id);
  p.tags = db.prepare('SELECT t.* FROM tags t JOIN post_tags pt ON pt.tag_id=t.id WHERE pt.post_id=?').all(p.id);
  res.json(p);
});

app.get('/api/categories', (req, res) => res.json(db.prepare('SELECT * FROM categories ORDER BY name').all()));
app.get('/api/tags', (req, res) => res.json(db.prepare('SELECT * FROM tags ORDER BY name').all()));
app.get('/api/skills', (req, res) => res.json(db.prepare('SELECT * FROM skills ORDER BY category, sort_order, id').all()));
app.get('/api/timeline', (req, res) => res.json(db.prepare('SELECT * FROM timeline ORDER BY sort_order, id').all()));
app.get('/api/education', (req, res) => res.json(db.prepare('SELECT * FROM education ORDER BY sort_order, id').all()));
app.get('/api/achievements', (req, res) => res.json(db.prepare('SELECT * FROM achievements ORDER BY sort_order, id').all()));
app.get('/api/gallery', (req, res) => res.json(db.prepare("SELECT * FROM media WHERE type='image' ORDER BY id DESC").all()));

app.post('/api/contact', contactLimiter, (req, res) => {
  const { name, email, phone, subject, message, type } = req.body || {};
  if (!name || !email || !message) return res.status(400).json({ error: 'Name, email and message are required.' });
  if (String(name).length>200 || String(email).length>200 || String(message).length>5000)
    return res.status(400).json({ error: 'Input too long.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Invalid email.' });
  const t = ['contact','collab'].includes(type) ? type : 'contact';
  db.prepare('INSERT INTO messages (name,email,phone,subject,message,type) VALUES (?,?,?,?,?,?)')
    .run(String(name).slice(0,200), String(email).slice(0,200), String(phone||'').slice(0,60),
         String(subject||'').slice(0,200), String(message).slice(0,5000), t);
  res.json({ ok: true });
});

// ============ ADMIN AUTH ============
app.post('/api/admin/login', loginLimiter, (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Missing credentials.' });
  const user = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ error: 'Invalid credentials.' });
  const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '12h' });
  res.cookie('admin_token', token, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: 12*3600*1000 });
  logAction(user.id, 'login');
  res.json({ ok: true, user: { id: user.id, username: user.username, email: user.email, role: user.role } });
});

app.post('/api/admin/logout', (req, res) => { res.clearCookie('admin_token'); res.json({ ok: true }); });

// ============ ADMIN PROTECTED ============
app.use('/api/admin', auth, csrfGuard);

app.get('/api/admin/me', (req, res) => res.json(req.user));

app.post('/api/admin/change-password', (req, res) => {
  const { current, next } = req.body || {};
  if (!current || !next || next.length<8) return res.status(400).json({ error: 'Password must be 8+ chars.' });
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!bcrypt.compareSync(current, user.password_hash)) return res.status(401).json({ error: 'Current password incorrect.' });
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(next,12), req.user.id);
  logAction(req.user.id, 'change_password');
  res.json({ ok: true });
});

app.post('/api/admin/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file.' });
  const type = req.file.mimetype.startsWith('video') ? 'video' : 'image';
  const url = '/uploads/' + req.file.filename;
  db.prepare('INSERT INTO media (url,type,name) VALUES (?,?,?)').run(url, type, req.file.originalname);
  logAction(req.user.id, 'upload', { url });
  res.json({ url, type });
});

app.get('/api/admin/settings', (req, res) => res.json(getSettings()));
app.put('/api/admin/settings', (req, res) => {
  const stmt = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  for (const [k,v] of Object.entries(req.body||{})) stmt.run(k, String(v ?? ''));
  logAction(req.user.id, 'settings_update');
  res.json({ ok: true });
});

app.get('/api/admin/projects', (req, res) => res.json(db.prepare('SELECT * FROM projects ORDER BY sort_order, id').all()));
app.post('/api/admin/projects', (req, res) => {
  const b = req.body || {};
  if (!b.name) return res.status(400).json({ error: 'Name required.' });
  let slug = b.slug ? slugify(b.slug) : slugify(b.name);
  const base = slug; let n = 1;
  while (db.prepare('SELECT 1 FROM projects WHERE slug=?').get(slug)) slug = `${base}-${n++}`;
  const r = db.prepare(`INSERT INTO projects (slug,name,tagline,intro,purpose,problem,features,technologies,status,progress,logo_url,cover_url,live_url,github_url,telegram_url,featured,sort_order)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    slug, b.name, b.tagline||'', b.intro||'', b.purpose||'', b.problem||'', b.features||'', b.technologies||'',
    b.status||'Planning', Math.min(100, Math.max(0, +b.progress||0)),
    b.logo_url||'', b.cover_url||'', b.live_url||'', b.github_url||'', b.telegram_url||'',
    b.featured ? 1 : 0, +b.sort_order||0
  );
  logAction(req.user.id, 'project_create', { slug });
  res.json(db.prepare('SELECT * FROM projects WHERE id=?').get(r.lastInsertRowid));
});
app.put('/api/admin/projects/:id', (req, res) => {
  const b = req.body || {}, id = +req.params.id;
  const e = db.prepare('SELECT * FROM projects WHERE id=?').get(id);
  if (!e) return res.status(404).json({ error: 'Not found' });
  db.prepare(`UPDATE projects SET name=?,tagline=?,intro=?,purpose=?,problem=?,features=?,technologies=?,status=?,progress=?,logo_url=?,cover_url=?,live_url=?,github_url=?,telegram_url=?,featured=?,sort_order=?,updated_at=datetime('now') WHERE id=?`)
    .run(b.name??e.name, b.tagline??e.tagline, b.intro??e.intro, b.purpose??e.purpose, b.problem??e.problem,
         b.features??e.features, b.technologies??e.technologies, b.status??e.status,
         Math.min(100, Math.max(0, +(b.progress ?? e.progress))),
         b.logo_url??e.logo_url, b.cover_url??e.cover_url, b.live_url??e.live_url,
         b.github_url??e.github_url, b.telegram_url??e.telegram_url,
         b.featured != null ? (b.featured ? 1 : 0) : e.featured, +(b.sort_order ?? e.sort_order), id);
  logAction(req.user.id, 'project_update', { id });
  res.json(db.prepare('SELECT * FROM projects WHERE id=?').get(id));
});
app.delete('/api/admin/projects/:id', (req, res) => {
  db.prepare('DELETE FROM projects WHERE id=?').run(+req.params.id);
  logAction(req.user.id, 'project_delete', { id: +req.params.id });
  res.json({ ok: true });
});
app.post('/api/admin/projects/:id/media', (req, res) => {
  const b = req.body || {}; if (!b.url) return res.status(400).json({ error: 'URL required.' });
  const r = db.prepare('INSERT INTO project_media (project_id,type,url,caption,sort_order) VALUES (?,?,?,?,?)')
    .run(+req.params.id, b.type === 'video' ? 'video' : 'image', b.url, b.caption||'', +b.sort_order||0);
  res.json({ id: r.lastInsertRowid });
});
app.delete('/api/admin/project-media/:id', (req, res) => {
  db.prepare('DELETE FROM project_media WHERE id=?').run(+req.params.id); res.json({ ok: true });
});

app.get('/api/admin/posts', (req, res) => res.json(db.prepare('SELECT p.*,c.name AS category_name FROM posts p LEFT JOIN categories c ON c.id=p.category_id ORDER BY p.id DESC').all()));
app.post('/api/admin/posts', (req, res) => {
  const b = req.body || {};
  if (!b.title) return res.status(400).json({ error: 'Title required.' });
  let slug = b.slug ? slugify(b.slug) : slugify(b.title);
  const base = slug; let n = 1;
  while (db.prepare('SELECT 1 FROM posts WHERE slug=?').get(slug)) slug = `${base}-${n++}`;
  const status = b.status === 'published' ? 'published' : 'draft';
  const published = status === 'published' ? (b.published_at || new Date().toISOString()) : null;
  const r = db.prepare('INSERT INTO posts (slug,title,excerpt,content,cover_url,category_id,status,published_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(slug, b.title, b.excerpt||'', b.content||'', b.cover_url||'', b.category_id||null, status, published);
  (b.tag_ids||[]).forEach(t => db.prepare('INSERT OR IGNORE INTO post_tags (post_id,tag_id) VALUES (?,?)').run(r.lastInsertRowid, t));
  logAction(req.user.id, 'post_create', { slug });
  res.json(db.prepare('SELECT * FROM posts WHERE id=?').get(r.lastInsertRowid));
});
app.put('/api/admin/posts/:id', (req, res) => {
  const b = req.body || {}, id = +req.params.id;
  const e = db.prepare('SELECT * FROM posts WHERE id=?').get(id);
  if (!e) return res.status(404).json({ error: 'Not found' });
  const status = b.status === 'published' ? 'published' : 'draft';
  const published = status === 'published' ? (e.published_at || new Date().toISOString()) : null;
  db.prepare(`UPDATE posts SET title=?,excerpt=?,content=?,cover_url=?,category_id=?,status=?,published_at=?,updated_at=datetime('now') WHERE id=?`)
    .run(b.title??e.title, b.excerpt??e.excerpt, b.content??e.content, b.cover_url??e.cover_url,
         b.category_id??e.category_id, status, published, id);
  if (Array.isArray(b.tag_ids)) {
    db.prepare('DELETE FROM post_tags WHERE post_id=?').run(id);
    b.tag_ids.forEach(t => db.prepare('INSERT OR IGNORE INTO post_tags (post_id,tag_id) VALUES (?,?)').run(id, t));
  }
  logAction(req.user.id, 'post_update', { id });
  res.json(db.prepare('SELECT * FROM posts WHERE id=?').get(id));
});
app.delete('/api/admin/posts/:id', (req, res) => {
  db.prepare('DELETE FROM posts WHERE id=?').run(+req.params.id); res.json({ ok: true });
});

app.post('/api/admin/categories', (req, res) => {
  const { name } = req.body || {}; if (!name) return res.status(400).json({ error: 'Name required' });
  const slug = slugify(name);
  const r = db.prepare('INSERT OR IGNORE INTO categories (slug,name) VALUES (?,?)').run(slug, name);
  res.json({ id: r.lastInsertRowid, slug, name });
});
app.delete('/api/admin/categories/:id', (req, res) => { db.prepare('DELETE FROM categories WHERE id=?').run(+req.params.id); res.json({ ok: true }); });
app.post('/api/admin/tags', (req, res) => {
  const { name } = req.body || {}; if (!name) return res.status(400).json({ error: 'Name required' });
  const slug = slugify(name);
  const r = db.prepare('INSERT OR IGNORE INTO tags (slug,name) VALUES (?,?)').run(slug, name);
  res.json({ id: r.lastInsertRowid, slug, name });
});
app.delete('/api/admin/tags/:id', (req, res) => { db.prepare('DELETE FROM tags WHERE id=?').run(+req.params.id); res.json({ ok: true }); });

app.get('/api/admin/skills', (req, res) => res.json(db.prepare('SELECT * FROM skills ORDER BY category, sort_order, id').all()));
app.post('/api/admin/skills', (req, res) => {
  const b = req.body || {};
  const r = db.prepare('INSERT INTO skills (name,category,level,sort_order) VALUES (?,?,?,?)')
    .run(b.name, b.category||'General', Math.min(5, Math.max(1, +b.level||1)), +b.sort_order||0);
  res.json(db.prepare('SELECT * FROM skills WHERE id=?').get(r.lastInsertRowid));
});
app.put('/api/admin/skills/:id', (req, res) => {
  const b = req.body || {}, id = +req.params.id;
  const e = db.prepare('SELECT * FROM skills WHERE id=?').get(id);
  if (!e) return res.status(404).json({ error: 'Not found' });
  db.prepare('UPDATE skills SET name=?,category=?,level=?,sort_order=? WHERE id=?')
    .run(b.name??e.name, b.category??e.category, Math.min(5, Math.max(1, +(b.level ?? e.level))), +(b.sort_order ?? e.sort_order), id);
  res.json(db.prepare('SELECT * FROM skills WHERE id=?').get(id));
});
app.delete('/api/admin/skills/:id', (req, res) => { db.prepare('DELETE FROM skills WHERE id=?').run(+req.params.id); res.json({ ok: true }); });

app.post('/api/admin/timeline', (req, res) => {
  const b = req.body || {};
  const r = db.prepare('INSERT INTO timeline (year,title,description,sort_order) VALUES (?,?,?,?)')
    .run(b.year, b.title, b.description||'', +b.sort_order||0);
  res.json(db.prepare('SELECT * FROM timeline WHERE id=?').get(r.lastInsertRowid));
});
app.put('/api/admin/timeline/:id', (req, res) => {
  const b = req.body || {}, id = +req.params.id;
  const e = db.prepare('SELECT * FROM timeline WHERE id=?').get(id);
  if (!e) return res.status(404).json({ error: 'Not found' });
  db.prepare('UPDATE timeline SET year=?,title=?,description=?,sort_order=? WHERE id=?')
    .run(b.year??e.year, b.title??e.title, b.description??e.description, +(b.sort_order ?? e.sort_order), id);
  res.json(db.prepare('SELECT * FROM timeline WHERE id=?').get(id));
});
app.delete('/api/admin/timeline/:id', (req, res) => { db.prepare('DELETE FROM timeline WHERE id=?').run(+req.params.id); res.json({ ok: true }); });

app.post('/api/admin/education', (req, res) => {
  const b = req.body || {};
  const r = db.prepare('INSERT INTO education (institution,program,level,description,start_year,end_year,sort_order) VALUES (?,?,?,?,?,?,?)')
    .run(b.institution, b.program||'', b.level||'', b.description||'', b.start_year||'', b.end_year||'', +b.sort_order||0);
  res.json(db.prepare('SELECT * FROM education WHERE id=?').get(r.lastInsertRowid));
});
app.put('/api/admin/education/:id', (req, res) => {
  const b = req.body || {}, id = +req.params.id;
  const e = db.prepare('SELECT * FROM education WHERE id=?').get(id);
  if (!e) return res.status(404).json({ error: 'Not found' });
  db.prepare('UPDATE education SET institution=?,program=?,level=?,description=?,start_year=?,end_year=?,sort_order=? WHERE id=?')
    .run(b.institution??e.institution, b.program??e.program, b.level??e.level, b.description??e.description,
         b.start_year??e.start_year, b.end_year??e.end_year, +(b.sort_order ?? e.sort_order), id);
  res.json(db.prepare('SELECT * FROM education WHERE id=?').get(id));
});
app.delete('/api/admin/education/:id', (req, res) => { db.prepare('DELETE FROM education WHERE id=?').run(+req.params.id); res.json({ ok: true }); });

app.post('/api/admin/achievements', (req, res) => {
  const b = req.body || {};
  const r = db.prepare('INSERT INTO achievements (title,description,achieved_on,image_url,sort_order) VALUES (?,?,?,?,?)')
    .run(b.title, b.description||'', b.achieved_on||'', b.image_url||'', +b.sort_order||0);
  res.json(db.prepare('SELECT * FROM achievements WHERE id=?').get(r.lastInsertRowid));
});
app.put('/api/admin/achievements/:id', (req, res) => {
  const b = req.body || {}, id = +req.params.id;
  const e = db.prepare('SELECT * FROM achievements WHERE id=?').get(id);
  if (!e) return res.status(404).json({ error: 'Not found' });
  db.prepare('UPDATE achievements SET title=?,description=?,achieved_on=?,image_url=?,sort_order=? WHERE id=?')
    .run(b.title??e.title, b.description??e.description, b.achieved_on??e.achieved_on, b.image_url??e.image_url, +(b.sort_order ?? e.sort_order), id);
  res.json(db.prepare('SELECT * FROM achievements WHERE id=?').get(id));
});
app.delete('/api/admin/achievements/:id', (req, res) => { db.prepare('DELETE FROM achievements WHERE id=?').run(+req.params.id); res.json({ ok: true }); });

app.get('/api/admin/media', (req, res) => res.json(db.prepare('SELECT * FROM media ORDER BY id DESC').all()));
app.delete('/api/admin/media/:id', (req, res) => {
  const m = db.prepare('SELECT * FROM media WHERE id=?').get(+req.params.id);
  if (m && m.url.startsWith('/uploads/')) {
    try { fs.unlinkSync(path.join(uploadsDir, path.basename(m.url))); } catch {}
  }
  db.prepare('DELETE FROM media WHERE id=?').run(+req.params.id);
  res.json({ ok: true });
});

app.get('/api/admin/messages', (req, res) => res.json(db.prepare('SELECT * FROM messages ORDER BY id DESC').all()));
app.patch('/api/admin/messages/:id', (req, res) => {
  db.prepare('UPDATE messages SET status=? WHERE id=?').run(req.body?.status === 'read' ? 'read' : 'unread', +req.params.id);
  res.json({ ok: true });
});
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

app.get('/api/admin/logs', (req, res) => res.json(db.prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT 200').all()));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.listen(PORT, () => {
  console.log(`AbduuKeenyaa running → http://localhost:${PORT}`);
});
