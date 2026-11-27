(async function () {
  const settings = await fetch('/api/settings').then(r => r.json()).catch(() => ({}));
  const siteName = settings.site_name || 'AbduuKeenyaa';
  const email = settings.email || '';
  const telegram = settings.telegram || '';
  const current = location.pathname.replace(/\/$/, '') || '/';

  document.title = document.title || settings.seo_title || siteName;

  const favicon = document.createElement('link');
  favicon.rel = 'icon';
  favicon.href = settings.favicon_url || '/assets/favicon.svg';
  document.head.appendChild(favicon);

  const links = [
    ['/', 'Home'], ['/about.html', 'About'], ['/projects.html', 'Projects'],
    ['/journey.html', 'Journey'], ['/skills.html', 'Skills'], ['/education.html', 'Education'],
    ['/blog.html', 'Blog'], ['/gallery.html', 'Gallery'], ['/achievements.html', 'Achievements'],
    ['/contact.html', 'Contact']
  ];

  const header = document.createElement('header');
  header.className = 'site-header';
  header.innerHTML = `
    <div class="container">
      <nav class="nav">
        <a class="nav-brand" href="/">
          <img src="${settings.logo_url || '/assets/logo.svg'}" alt="logo"/>
          <span>${siteName}</span>
        </a>
        <button class="nav-toggle" aria-label="Menu">☰</button>
        <div class="nav-links">
          ${links.map(([href, label]) => {
            const active = current === href || (href !== '/' && current.startsWith(href.replace('.html', ''))) ? 'active' : '';
            return `<a href="${href}" class="${active}">${label}</a>`;
          }).join('')}
          <button class="btn btn-ghost theme-toggle" style="margin-left: 8px; padding: 6px 12px; font-size: 0.85rem;" onclick="toggleTheme()"></button>
        </div>
      </nav>
    </div>`;
  document.body.prepend(header);

  header.querySelector('.nav-toggle').addEventListener('click', () => {
    header.querySelector('.nav-links').classList.toggle('open');
  });

  const footer = document.createElement('footer');
  footer.className = 'site-footer';
  footer.innerHTML = `
    <div class="container footer-inner">
      <div>© ${new Date().getFullYear()} ${siteName} — ${settings.founder_name || ''}</div>
      <div class="footer-links">
        ${email ? `<a href="mailto:${email}">Email</a>` : ''}
        ${telegram ? `<a href="${telegram}" target="_blank" rel="noopener">Telegram</a>` : ''}
        <a href="/contact.html">Contact</a>
      </div>
    </div>`;
  document.body.appendChild(footer);

  fetch('/api/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: current + location.search })
  }).catch(() => {});
})();
