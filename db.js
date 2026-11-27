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
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  email TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, tagline TEXT, intro TEXT,
  purpose TEXT, problem TEXT, features TEXT, technologies TEXT,
  status TEXT NOT NULL DEFAULT 'Planning', progress INTEGER NOT NULL DEFAULT 0,
  logo_url TEXT, cover_url TEXT, live_url TEXT, github_url TEXT, telegram_url TEXT,
  featured INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS project_media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  type TEXT NOT NULL, url TEXT NOT NULL, caption TEXT, sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tags (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL, excerpt TEXT, content TEXT, cover_url TEXT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft', published_at TEXT,
  views INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS post_tags (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, tag_id)
);
CREATE TABLE IF NOT EXISTS skills (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS timeline (
  id INTEGER PRIMARY KEY AUTOINCREMENT, year TEXT NOT NULL, title TEXT NOT NULL,
  description TEXT, sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS education (
  id INTEGER PRIMARY KEY AUTOINCREMENT, institution TEXT NOT NULL, program TEXT, level TEXT,
  description TEXT, start_year TEXT, end_year TEXT, sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS achievements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT,
  achieved_on TEXT, image_url TEXT, sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT NOT NULL, type TEXT NOT NULL, name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT,
  subject TEXT, message TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'contact',
  status TEXT NOT NULL DEFAULT 'unread',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS page_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT NOT NULL, ip_hash TEXT, user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS activity_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT NOT NULL, meta TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

const adminCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
if (adminCount === 0) {
  const username = process.env.ADMIN_USERNAME || 'admin';
  const email = process.env.ADMIN_EMAIL || 'abdulgefar47@gmail.com';
  const password = process.env.ADMIN_PASSWORD || 'ChangeMe-2025!';
  db.prepare('INSERT INTO users (username,email,password_hash,role) VALUES (?,?,?,?)')
    .run(username, email, bcrypt.hashSync(password, 12), 'admin');
  console.log('[seed] Admin created:', username);
}

const defaults = {
  site_name: 'AbduuKeenyaa',
  tagline: 'Building Ideas. Exploring Technology. Creating Digital Solutions.',
  founder_name: 'Abdulgefar Mohammedhussein',
  hero_welcome: 'Welcome to my personal digital space.',
  hero_intro: 'I am Abdulgefar, an Ethiopian student, technology enthusiast, and independent digital project developer passionate about software engineering, education, healthcare, and innovation.',
  about_bio: 'I am Abdulgefar Mohammedhussein, a third-year Pharmacy student at Haramaya University, College of Health and Medical Sciences. I am deeply interested in software engineering, computer science, web and mobile application development, cybersecurity, artificial intelligence, educational technology, and digital innovation. My focus is on combining healthcare, education, and technology to build useful, honest digital solutions. I am continuously learning, exploring, and shipping independent projects — and I write about that journey here.',
  email: 'abdulgefar47@gmail.com',
  phone: '+251953341632',
  telegram: 'https://t.me/Abduukeenyaa',
  location: 'Ethiopia',
  footer_text: 'AbduuKeenyaa — Personal brand of Abdulgefar Mohammedhussein.',
  seo_title: 'AbduuKeenyaa — Abdulgefar Mohammedhussein',
  seo_description: 'Personal digital home of Abdulgefar Mohammedhussein — software, education, healthcare, and innovation.',
  logo_url: '/assets/logo.svg',
  profile_image: '',
  profile_image_fit: 'cover',
  profile_image_position: 'center 25%',
  favicon_url: '/assets/favicon.svg'
};
const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)');
for (const [k, v] of Object.entries(defaults)) insertSetting.run(k, v);

const projectCount = db.prepare('SELECT COUNT(*) AS n FROM projects').get().n;
if (projectCount === 0) {
  const ins = db.prepare(`INSERT INTO projects
    (slug,name,tagline,intro,purpose,problem,features,technologies,status,progress,live_url,telegram_url,featured,sort_order)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  ins.run('abdultech','AbdulTech','Educational technology initiative for health sciences.',
    'AbdulTech is my educational technology initiative focused on health sciences education. It organizes digital learning resources for health science students in a clear, structured way.',
    'To make organized, high-quality health science learning resources accessible to students.',
    'Health science students often have fragmented study materials. AbdulTech organizes them into a structured digital learning space.',
    'Organized educational resources; study material discovery; health-science focused content.',
    'Web technologies','Active',85,'https://abdultech-45a22.web.app/','https://t.me/Abduukeenyaa',1,1);
  ins.run('freshprep','FreshPrep','Digital learning platform for university freshmen.',
    'FreshPrep is a digital learning platform designed to help university freshmen prepare for their academic studies with organized materials, examination practice, and accessible learning resources.',
    'Help new university students prepare confidently for their courses.',
    'Freshmen often arrive unprepared for university-level study. FreshPrep provides organized, accessible preparation material.',
    'Organized study materials; exam preparation; accessible digital learning.',
    '','Under Development',40,null,null,1,2);
  ins.run('medquiz','MedQuiz','Exam preparation platform for health science students.',
    'MedQuiz is an educational examination preparation platform focused on health science students. Its vision is to organize examination questions and content by department, academic year, semester, course, and chapter.',
    'Structure exam preparation content for health science students at every level.',
    'Health science exam prep content is scattered. MedQuiz organizes it hierarchically.',
    'Department to year to semester to course to chapter organization; exam practice.',
    '','Planning',15,null,null,1,3);
  ins.run('health-code','Health Code','Connecting healthcare knowledge, pharmacy education, and technology.',
    'Health Code is an educational initiative connecting healthcare knowledge, pharmacy education, and technology.',
    'Bridge clinical knowledge with digital tools.',
    'Healthcare and software rarely talk to each other in education. Health Code creates that bridge.',
    'Educational content; learning resources; future digital initiatives.',
    '','Planning',10,null,null,0,4);
  ins.run('ghost-code','Ghost Code','Programming and digital innovation initiatives.',
    'Ghost Code is a technology and programming initiative representing my interest in software development, coding, and digital innovation.',
    'Build, share, and document programming projects and experiments.',
    'A personal engineering-lab brand for coding experiments, notes, and small tools.',
    'Programming experiments; code notes; prototypes.',
    '','Planning',5,null,null,0,5);
}

const catInsert = db.prepare('INSERT OR IGNORE INTO categories (slug,name) VALUES (?,?)');
[['technology','Technology'],['programming','Programming'],['cybersecurity','Cybersecurity'],
 ['pharmacy','Pharmacy & Health'],['education','Education'],['ai','Artificial Intelligence'],
 ['reflections','Personal Reflections']].forEach(([s,n]) => catInsert.run(s,n));

if (db.prepare('SELECT COUNT(*) AS n FROM education').get().n === 0) {
  db.prepare('INSERT INTO education (institution,program,level,description,start_year,sort_order) VALUES (?,?,?,?,?,?)')
    .run('Haramaya University','Pharmacy','Third-year student',
      'College of Health and Medical Sciences. Combining healthcare knowledge with software development and technology.',
      '2022',1);
}

module.exports = db;
