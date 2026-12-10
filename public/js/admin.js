let ME = null;

async function requireAuth() {
  try { ME = await api('/api/admin/me'); }
  catch { location.href = '/admin/login.html'; throw new Error('Unauthorized'); }
}

function setActive(tab) {
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.tab === tab));
}

function main() { return document.getElementById('main'); }

async function route() {
  const tab = (location.hash.replace('#', '') || 'analytics');
  setActive(tab);
  const fn = TABS[tab] || renderAnalytics;
  try { await fn(); }
  catch (e) { main().innerHTML = `<div class="alert err">${escapeHTML(e.message)}</div>`; }
}

async function renderAnalytics() {
  const a = await api('/api/admin/analytics');
  main().innerHTML = `
    <h1>Dashboard</h1>
    <div class="stat-grid">
      <div class="stat"><div class="num">${a.totalViews}</div><div class="label">Page Views</div></div>
      <div class="stat"><div class="num">${a.uniqueVisitors}</div><div class="label">Unique Visitors</div></div>
      <div class="stat"><div class="num">${a.messageCount}</div><div class="label">Messages (${a.unreadCount} unread)</div></div>
      <div class="stat"><div class="num">${escapeHTML(ME.username)}</div><div class="label">Logged in as</div></div>
    </div>
    <h2 style="margin-top:32px">Top Pages</h2>
    <table class="admin-table mt-2"><thead><tr><th>Path</th><th>Views</th></tr></thead><tbody>
      ${a.topPages.map(p => `<tr><td>${escapeHTML(p.path)}</td><td>${p.n}</td></tr>`).join('') || '<tr><td colspan=2 class="muted">None yet</td></tr>'}
    </tbody></table>
    <h2 style="margin-top:32px">Top Posts</h2>
    <table class="admin-table mt-2"><thead><tr><th>Title</th><th>Views</th></tr></thead><tbody>
      ${a.topPosts.map(p => `<tr><td>${escapeHTML(p.title)}</td><td>${p.n}</td></tr>`).join('') || '<tr><td colspan=2 class="muted">No posts</td></tr>'}
    </tbody></table>
    <h2 style="margin-top:32px">Recent Activity</h2>
    <table class="admin-table mt-2"><thead><tr><th>When</th><th>Action</th></tr></thead><tbody>
      ${a.recentActivity.map(x => `<tr><td>${escapeHTML(x.created_at)}</td><td>${escapeHTML(x.action)}</td></tr>`).join('') || '<tr><td colspan=2 class="muted">None</td></tr>'}
    </tbody></table>`;
}

async function renderSettings() {
  const s = await api('/api/admin/settings');
  const fields = Object.keys(s);
  main().innerHTML = `
    <h1>Website Settings</h1>
    <form class="form" id="sform" style="max-width:820px">
      ${fields.map(k => {
        const v = s[k] || '';
        const isLong = v.length > 60 || /bio|intro|description|footer/i.test(k);
        return `<div><label>${escapeHTML(k)}</label>${isLong
          ? `<textarea name="${k}">${escapeHTML(v)}</textarea>`
          : `<input name="${k}" value="${escapeHTML(v)}"/>`}</div>`;
      }).join('')}
      <div id="msg"></div>
      <button class="btn btn-primary" type="submit">Save Settings</button>
    </form>`;
  document.getElementById('sform').addEventListener('submit', async e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    for (const key in body) { if (body[key] === '') delete body[key]; }
    try {
      await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(body) });
      document.getElementById('msg').innerHTML = '<div class="alert ok">Saved.</div>';
    } catch (err) { document.getElementById('msg').innerHTML = `<div class="alert err">${escapeHTML(err.message)}</div>`; }
  });
}

async function renderProjects() {
  const items = await api('/api/admin/projects');
  main().innerHTML = `
    <h1>Projects</h1>
    <details class="card mt-2" style="margin-bottom:24px"><summary style="cursor:pointer;font-weight:600">+ New Project</summary>
      <form class="form mt-2" id="newform">
        <div class="row"><div><label>Name</label><input name="name" required/></div>
        <div><label>Status</label><select name="status">
          ${['Planning','Under Development','Beta','Active','Completed','Archived'].map(s => `<option>${s}</option>`).join('')}
        </select></div></div>
        <div><label>Tagline</label><input name="tagline"/></div>
        <div><label>Progress % (0–100)</label><input name="progress" type="number" min="0" max="100" value="0"/></div>
        <div><label>Intro</label><textarea name="intro"></textarea></div>
        <div><label>Live URL</label><input name="live_url"/></div>
        <div><label>Video URL (YouTube Embed Link)</label><input name="video_url" placeholder="https://www.youtube.com/embed/..." /></div>
        <div><label>Featured</label><select name="featured"><option value="0">No</option><option value="1">Yes</option></select></div>
        <div id="msg"></div>
        <button class="btn btn-primary" type="submit">Create</button>
      </form>
    </details>
    <table class="admin-table"><thead><tr><th>Name</th><th>Status</th><th>Progress</th><th>Featured</th><th></th></tr></thead><tbody>
      ${items.map(p => `<tr>
        <td><strong>${escapeHTML(p.name)}</strong><br/><span class="muted" style="font-size:0.8rem">/project.html?slug=${escapeHTML(p.slug)}</span></td>
        <td>${statusBadge(p.status)}</td>
        <td>${p.progress}%</td>
        <td>${p.featured ? '⭐' : '—'}</td>
        <td style="text-align:right">
          <a class="btn btn-ghost" href="/project.html?slug=${encodeURIComponent(p.slug)}" target="_blank">View</a>
          <button class="btn btn-danger" onclick="delProject(${p.id})">Delete</button>
        </td>
      </tr>`).join('')}
    </tbody></table>`;
  document.getElementById('newform').addEventListener('submit', async e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    body.featured = body.featured === '1';
    try { await api('/api/admin/projects', { method: 'POST', body: JSON.stringify(body) }); renderProjects(); }
    catch (err) { document.getElementById('msg').innerHTML = `<div class="alert err">${escapeHTML(err.message)}</div>`; }
  });
}

async function delProject(id) {
  if (!confirm('Delete this project?')) return;
  await api('/api/admin/projects/' + id, { method: 'DELETE' });
  renderProjects();
}

async function renderPosts() {
  const [posts, cats] = await Promise.all([api('/api/admin/posts'), api('/api/categories')]);
  main().innerHTML = `
    <h1>Blog Posts</h1>
    <details class="card mt-2" style="margin-bottom:24px"><summary style="cursor:pointer;font-weight:600">+ New Post</summary>
      <form class="form mt-2" id="newform">
        <div><label>Title</label><input name="title" required/></div>
        <div class="row">
          <div><label>Category</label><select name="category_id"><option value="">—</option>${cats.map(c => `<option value="${c.id}">${escapeHTML(c.name)}</option>`).join('')}</select></div>
          <div><label>Status</label><select name="status"><option value="draft">Draft</option><option value="published">Published</option></select></div>
        </div>
        <div><label>Excerpt</label><textarea name="excerpt"></textarea></div>
        <div><label>Content (HTML allowed)</label><textarea name="content" style="min-height:280px"></textarea></div>
        <div><label>Cover Image URL</label><input name="cover_url"/></div>
        <div id="msg"></div>
        <button class="btn btn-primary" type="submit">Create</button>
      </form>
    </details>
    <table class="admin-table"><thead><tr><th>Title</th><th>Status</th><th>Published</th><th></th></tr></thead><tbody>
      ${posts.map(p => `<tr>
        <td>${escapeHTML(p.title)}</td>
        <td><span class="badge ${p.status === 'published' ? 'active' : ''}">${p.status}</span></td>
        <td>${p.published_at ? escapeHTML(p.published_at.slice(0,10)) : '—'}</td>
        <td style="text-align:right">
          ${p.status === 'published' ? `<a class="btn btn-ghost" href="/article.html?slug=${encodeURIComponent(p.slug)}" target="_blank">View</a>` : ''}
          <button class="btn btn-danger" onclick="delPost(${p.id})">Delete</button>
        </td>
      </tr>`).join('')}
    </tbody></table>`;
  document.getElementById('newform').addEventListener('submit', async e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    body.category_id = body.category_id ? +body.category_id : null;
    try { await api('/api/admin/posts', { method: 'POST', body: JSON.stringify(body) }); renderPosts(); }
    catch (err) { document.getElementById('msg').innerHTML = `<div class="alert err">${escapeHTML(err.message)}</div>`; }
  });
}

async function delPost(id) {
  if (!confirm('Delete this post?')) return;
  await api('/api/admin/posts/' + id, { method: 'DELETE' });
  renderPosts();
}

async function renderSkills() {
  const items = await api('/api/admin/skills');
  main().innerHTML = `
    <h1>Skills</h1>
    <form class="form mt-2" id="newform" style="max-width:640px">
      <div class="row">
        <div><label>Name</label><input name="name" required/></div>
        <div><label>Category</label><input name="category" required placeholder="e.g. Programming"/></div>
      </div>
      <div><label>Level (1–5)</label><input name="level" type="number" min="1" max="5" value="3"/></div>
      <button class="btn btn-primary" type="submit">Add</button>
    </form>
    <table class="admin-table mt-6"><thead><tr><th>Name</th><th>Category</th><th>Level</th><th></th></tr></thead><tbody>
      ${items.map(s => `<tr><td>${escapeHTML(s.name)}</td><td>${escapeHTML(s.category)}</td><td>${s.level}/5</td>
        <td style="text-align:right"><button class="btn btn-danger" onclick="delItem('/api/admin/skills',${s.id},renderSkills)">Delete</button></td></tr>`).join('')}
    </tbody></table>`;
  document.getElementById('newform').addEventListener('submit', async e => {
    e.preventDefault();
    await api('/api/admin/skills', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target).entries())) });
    renderSkills();
  });
}

async function renderTimeline() {
  const items = await api('/api/timeline');
  main().innerHTML = `
    <h1>Journey Timeline</h1>
    <form class="form mt-2" id="newform" style="max-width:640px">
      <div class="row"><div><label>Year</label><input name="year" required/></div>
      <div><label>Title</label><input name="title" required/></div></div>
      <div><label>Description</label><textarea name="description"></textarea></div>
      <button class="btn btn-primary" type="submit">Add Entry</button>
    </form>
    <table class="admin-table mt-6"><thead><tr><th>Year</th><th>Title</th><th></th></tr></thead><tbody>
      ${items.map(i => `<tr><td>${escapeHTML(i.year)}</td><td>${escapeHTML(i.title)}</td>
        <td style="text-align:right"><button class="btn btn-danger" onclick="delItem('/api/admin/timeline',${i.id},renderTimeline)">Delete</button></td></tr>`).join('')}
    </tbody></table>`;
  document.getElementById('newform').addEventListener('submit', async e => {
    e.preventDefault();
    await api('/api/admin/timeline', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target).entries())) });
    renderTimeline();
  });
}

async function renderEducation() {
  const items = await api('/api/education');
  main().innerHTML = `
    <h1>Education</h1>
    <form class="form mt-2" id="newform" style="max-width:820px">
      <div class="row"><div><label>Institution</label><input name="institution" required/></div>
      <div><label>Program</label><input name="program"/></div></div>
      <div class="row"><div><label>Level</label><input name="level"/></div>
      <div><label>Start Year</label><input name="start_year"/></div></div>
      <div><label>Description</label><textarea name="description"></textarea></div>
      <button class="btn btn-primary" type="submit">Add Entry</button>
    </form>
    <table class="admin-table mt-6"><thead><tr><th>Institution</th><th>Program</th><th>Level</th><th></th></tr></thead><tbody>
      ${items.map(i => `<tr><td>${escapeHTML(i.institution)}</td><td>${escapeHTML(i.program || '')}</td><td>${escapeHTML(i.level || '')}</td>
        <td style="text-align:right"><button class="btn btn-danger" onclick="delItem('/api/admin/education',${i.id},renderEducation)">Delete</button></td></tr>`).join('')}
    </tbody></table>`;
  document.getElementById('newform').addEventListener('submit', async e => {
    e.preventDefault();
    await api('/api/admin/education', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target).entries())) });
    renderEducation();
  });
}

async function renderAchievements() {
  const items = await api('/api/achievements');
  main().innerHTML = `
    <h1>Achievements</h1>
    <form class="form mt-2" id="newform" style="max-width:820px">
      <div><label>Title</label><input name="title" required/></div>
      <div class="row"><div><label>Date</label><input name="achieved_on"/></div>
      <div><label>Image URL</label><input name="image_url"/></div></div>
      <div><label>Description</label><textarea name="description"></textarea></div>
      <button class="btn btn-primary" type="submit">Add Achievement</button>
    </form>
    <table class="admin-table mt-6"><thead><tr><th>Title</th><th>Date</th><th></th></tr></thead><tbody>
      ${items.map(i => `<tr><td>${escapeHTML(i.title)}</td><td>${escapeHTML(i.achieved_on || '')}</td>
        <td style="text-align:right"><button class="btn btn-danger" onclick="delItem('/api/admin/achievements',${i.id},renderAchievements)">Delete</button></td></tr>`).join('')}
    </tbody></table>`;
  document.getElementById('newform').addEventListener('submit', async e => {
    e.preventDefault();
    await api('/api/admin/achievements', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target).entries())) });
    renderAchievements();
  });
}

async function renderMedia() {
  const items = await api('/api/admin/media');
  main().innerHTML = `
    <h1>Media Library</h1>
    <div class="card mt-2" style="max-width:520px">
      <h3>Upload</h3>
      <form id="uform" class="form mt-2">
        <input type="file" name="file" accept="image/*,video/mp4,video/webm" required/>
        <div id="msg"></div>
        <button class="btn btn-primary" type="submit">Upload</button>
      </form>
    </div>
    <div class="grid-3 mt-6">
      ${items.map(m => `
        <div class="card" style="padding:12px">
          ${m.type === 'video' ? `<video controls src="${escapeHTML(m.url)}" style="width:100%;border-radius:8px"></video>`
            : `<img src="${escapeHTML(m.url)}" style="border-radius:8px;margin-bottom:10px"/>`}
          <input value="${escapeHTML(m.url)}" readonly style="width:100%;padding:6px;font-size:0.75rem;background:var(--bg-2);color:var(--muted);border:1px solid var(--border);border-radius:6px" onclick="this.select()"/>
          <div style="text-align:right;margin-top:8px"><button class="btn btn-danger" onclick="delItem('/api/admin/media',${m.id},renderMedia)">Delete</button></div>
        </div>`).join('') || '<p class="muted">No media yet.</p>'}
    </div>`;
  document.getElementById('uform').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const r = await fetch('/api/admin/upload', { method: 'POST', credentials: 'include', body: fd });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Upload failed');
      renderMedia();
    } catch (err) { document.getElementById('msg').innerHTML = `<div class="alert err">${escapeHTML(err.message)}</div>`; }
  });
}

async function renderMessages() {
  const items = await api('/api/admin/messages');
  main().innerHTML = `
    <h1>Inbox</h1>
    ${items.length ? items.map(m => `
      <div class="card mt-2">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px">
          <div>
            <strong>${escapeHTML(m.name)}</strong> &lt;${escapeHTML(m.email)}&gt;
            ${m.phone ? ` · ${escapeHTML(m.phone)}` : ''}
            <span class="badge ${m.type === 'collab' ? 'active' : ''}" style="margin-left:8px">${m.type}</span>
            ${m.status === 'unread' ? '<span class="badge dev" style="margin-left:4px">unread</span>' : ''}
          </div>
          <div class="muted" style="font-size:0.8rem">${escapeHTML(m.created_at)}</div>
        </div>
        ${m.subject ? `<div class="mt-2"><strong>${escapeHTML(m.subject)}</strong></div>` : ''}
        <p style="margin-top:8px;white-space:pre-wrap">${escapeHTML(m.message)}</p>
        <div class="mt-2" style="display:flex;gap:8px">
          ${m.status === 'unread' ? `<button class="btn btn-ghost" onclick="markRead(${m.id})">Mark Read</button>` : ''}
          <a class="btn btn-ghost" href="mailto:${escapeHTML(m.email)}?subject=Re: ${encodeURIComponent(m.subject || 'Your message')}">Reply</a>
          <button class="btn btn-danger" onclick="delItem('/api/admin/messages',${m.id},renderMessages)">Delete</button>
        </div>
      </div>`).join('') : '<p class="muted mt-4">No messages yet.</p>'}`;
}

async function markRead(id) {
  await api('/api/admin/messages/' + id, { method: 'PATCH', body: JSON.stringify({ status: 'read' }) });
  renderMessages();
}

async function renderAccount() {
  main().innerHTML = `
    <h1>Account</h1>
    <div class="card mt-2" style="max-width:520px">
      <p>Username: <strong>${escapeHTML(ME.username)}</strong></p>
      <p>Email: ${escapeHTML(ME.email || '')}</p>
      <p>Role: ${escapeHTML(ME.role)}</p>
    </div>
    <div class="card mt-4" style="max-width:520px">
      <h3>Change Password</h3>
      <form class="form mt-2" id="pform">
        <div><label>Current password</label><input name="current" type="password" required/></div>
        <div><label>New password (8+ chars)</label><input name="next" type="password" required minlength="8"/></div>
        <div id="msg"></div>
        <button class="btn btn-primary" type="submit">Update Password</button>
      </form>
    </div>`;
  document.getElementById('pform').addEventListener('submit', async e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api('/api/admin/change-password', { method: 'POST', body: JSON.stringify(body) });
      document.getElementById('msg').innerHTML = '<div class="alert ok">Password updated.</div>';
      e.target.reset();
    } catch (err) { document.getElementById('msg').innerHTML = `<div class="alert err">${escapeHTML(err.message)}</div>`; }
  });
}

async function delItem(base, id, refresh) {
  if (!confirm('Delete this item?')) return;
  await api(base + '/' + id, { method: 'DELETE' });
  refresh();
}

const TABS = {
  analytics: renderAnalytics,
  settings: renderSettings,
  projects: renderProjects,
  posts: renderPosts,
  skills: renderSkills,
  timeline: renderTimeline,
  education: renderEducation,
  achievements: renderAchievements,
  media: renderMedia,
  messages: renderMessages,
  account: renderAccount
};

document.getElementById('nav').addEventListener('click', e => {
  const a = e.target.closest('a[data-tab]');
  if (!a) return;
  e.preventDefault();
  location.hash = a.dataset.tab;
});

window.addEventListener('hashchange', route);

document.getElementById('logout').addEventListener('click', async () => {
  await api('/api/admin/logout', { method: 'POST' });
  location.href = '/admin/login.html';
});

(async () => { await requireAuth(); route(); })();
