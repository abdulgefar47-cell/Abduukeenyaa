const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(path.join(dataDir, 'abduukeenyaa.db'));
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, email TEXT, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'admin', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS projects (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, tagline TEXT, intro TEXT, purpose TEXT, problem TEXT, features TEXT, technologies TEXT, status TEXT NOT NULL DEFAULT 'Planning', progress INTEGER NOT NULL DEFAULT 0, logo_url TEXT, cover_url TEXT, live_url TEXT, github_url TEXT, telegram_url TEXT, featured INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS project_media (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, type TEXT NOT NULL, url TEXT NOT NULL, caption TEXT, sort_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tags (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, excerpt TEXT, content TEXT, cover_url TEXT, category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL, status TEXT NOT NULL DEFAULT 'draft', published_at TEXT, views INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS post_tags (post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE, PRIMARY KEY (post_id, tag_id));
CREATE TABLE IF NOT EXISTS skills (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT NOT NULL, level INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS timeline (id INTEGER PRIMARY KEY AUTOINCREMENT, year TEXT NOT NULL, title TEXT NOT NULL, description TEXT, sort_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS education (id INTEGER PRIMARY KEY AUTOINCREMENT, institution TEXT NOT NULL, program TEXT, level TEXT, description TEXT, start_year TEXT, end_year TEXT, sort_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS achievements (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT, achieved_on TEXT, image_url TEXT, sort_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS media (id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT NOT NULL, type TEXT NOT NULL, name TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT, subject TEXT, message TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'contact', status TEXT NOT NULL DEFAULT 'unread', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS page_views (id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT NOT NULL, ip_hash TEXT, user_agent TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS activity_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT NOT NULL, meta TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
`);

const adminCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
if (adminCount === 0) {
  db.prepare('INSERT INTO users (username,email,password_hash,role) VALUES (?,?,?,?)')
    .run(process.env.ADMIN_USERNAME || 'admin', process.env.ADMIN_EMAIL || 'abdulgefar47@gmail.com', bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'ChangeMe-2025!', 12), 'admin');
}

const defaults = {
  site_name: 'AbduuKeenyaa', tagline: 'Building Ideas. Exploring Technology.', founder_name: 'Abdulgefar Mohammedhussein',
  hero_welcome: 'Welcome to my personal digital space.', hero_intro: 'I am Abdulgefar, an Ethiopian student and independent digital project developer.',
  about_bio: 'I am a Pharmacy student combining healthcare and technology.', email: 'abdulgefar47@gmail.com', phone: '+251953341632',
  telegram: 'https://t.me/Abduukeenyaa', location: 'Ethiopia', footer_text: 'AbduuKeenyaa', seo_title: 'AbduuKeenyaa',
  seo_description: 'Personal digital home of Abdulgefar.', logo_url: '/assets/logo.svg', favicon_url: '/assets/favicon.svg',
  profile_image: '', profile_image_fit: 'cover', profile_image_position: 'center 25%'
};
const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)');
for (const [k, v] of Object.entries(defaults)) insertSetting.run(k, v);

if (db.prepare('SELECT COUNT(*) AS n FROM projects').get().n === 0) {
  const ins = db.prepare(`INSERT INTO projects (slug,name,tagline,intro,status,progress,live_url,featured,sort_order) VALUES (?,?,?,?,?,?,?,?,?)`);
  ins.run('abdultech','AbdulTech','EdTech for health sciences.','AbdulTech is my educational technology initiative.','Active',85,'https://abdultech-45a22.web.app/',1,1);
  ins.run('freshprep','FreshPrep','Platform for freshmen.','FreshPrep helps university freshmen.','Under Development',40,null,1,2);
}
module.exports = db;
