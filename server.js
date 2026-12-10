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
    const user = db.prepare('SELECT id,username,email,role FROM users WHERE id=?').get(payload.id);
    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    req.user = user; next();
  } catch { return res.status(401).json({ error: 'Unauthorized' }); }
}

const slugify = (s) => String(s||'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').slice(0,120) || 'item';
const getSettings = () => Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map(r => [r.key, r.value]));

app.get('/api/settings', (req, res) => res.json(getSettings()));
app.get('/api/projects', (req, res) => res.json(db.prepare('SELECT * FROM projects ORDER BY sort_order, id').all()));
app.get('/api/projects/:slug', (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE slug=?').get(req.params.slug);
  if (!p) return res.status(404).json({ error: 'Not found' });
  p.media = db.prepare('SELECT * FROM project_media WHERE project_id=?').all(p.id);
  res.json(p);
});
app.get('/api/posts', (req, res) => res.json({ items: db.prepare("SELECT * FROM posts WHERE status='published' ORDER BY id DESC").all() }));
app.get('/api/skills', (req, res) => res.json(db.prepare('SELECT * FROM skills ORDER BY sort_order').all()));
app.get('/api/timeline', (req, res) => res.json(db.prepare('SELECT * FROM timeline ORDER BY sort_order').all()));
app.get('/api/education', (req, res) => res.json(db.prepare('SELECT * FROM education ORDER BY sort_order').all()));
app.get('/api/achievements', (req, res) => res.json(db.prepare('SELECT * FROM achievements ORDER BY sort_order').all()));
app.get('/api/gallery', (req, res) => res.json(db.prepare("SELECT * FROM media WHERE type='image'").all()));

app.post('/api/contact', contactLimiter, (req, res) => {
  const { name, email, message } = req.body || {};
  if (!name || !email || !message) return res.status(400).json({ error: 'Missing fields' });
  db.prepare('INSERT INTO messages (name,email,message) VALUES (?,?,?)').run(name, email, message);
  res.json({ ok: true });
});

app.post('/api/admin/login', loginLimiter, (req, res) => {
  const { username, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ error: 'Invalid credentials.' });
  const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '12h' });
  res.cookie('admin_token', token, { httpOnly: true, sameSite: 'strict', secure: req.secure });
  res.json({ ok: true });
});
app.post('/api/admin/logout', (req, res) => { res.clearCookie('admin_token'); res.json({ ok: true }); });

app.use('/api/admin', auth);
app.get('/api/admin/me', (req, res) => res.json(req.user));
app.get('/api/admin/settings', (req, res) => res.json(getSettings()));
app.put('/api/admin/settings', (req, res) => {
  const stmt = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  for (const [k,v] of Object.entries(req.body||{})) stmt.run(k, String(v ?? ''));
  res.json({ ok: true });
});
app.get('/api/admin/projects', (req, res) => res.json(db.prepare('SELECT * FROM projects').all()));
app.post('/api/admin/projects', (req, res) => {
  const b = req.body;
  db.prepare('INSERT INTO projects (slug,name,tagline,status) VALUES (?,?,?,?)').run(slugify(b.name), b.name, b.tagline||'', b.status||'Planning');
  res.json({ ok: true });
});
app.delete('/api/admin/projects/:id', (req, res) => { db.prepare('DELETE FROM projects WHERE id=?').run(+req.params.id); res.json({ ok: true }); });

app.listen(PORT, () => console.log(`AbduuKeenyaa running on port ${PORT}`));
