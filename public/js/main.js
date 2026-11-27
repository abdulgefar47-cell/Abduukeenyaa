// Apply saved theme immediately
(function() {
  const saved = localStorage.getItem('theme');
  if (saved) document.documentElement.setAttribute('data-theme', saved);
  
  document.addEventListener('DOMContentLoaded', () => {
    const isDark = (document.documentElement.getAttribute('data-theme') || 'dark') === 'dark';
    document.querySelectorAll('.theme-toggle').forEach(btn => {
      btn.innerHTML = isDark ? '☀️ Light' : '🌙 Dark';
    });
  });
})();

window.toggleTheme = function() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('theme', next);
  document.querySelectorAll('.theme-toggle').forEach(btn => {
    btn.innerHTML = next === 'dark' ? '☀️ Light' : '🌙 Dark';
  });
};

window.api = async function (path, opts = {}) {
  const r = await fetch(path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts
  });
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await r.json() : await r.text();
  if (!r.ok) throw Object.assign(new Error((data && data.error) || 'Request failed'), { status: r.status, data });
  return data;
};

window.escapeHTML = function (s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
};

window.statusBadge = function (status) {
  const map = { 'Active':'active', 'Under Development':'dev', 'Beta':'dev', 'Planning':'plan', 'Completed':'done', 'Archived':'arch' };
  return `<span class="badge ${map[status] || ''}">${escapeHTML(status || 'Planning')}</span>`;
};
