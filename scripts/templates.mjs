export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ICONS = {
  'compass-grid': '<circle cx="12" cy="12" r="9"/><polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5"/>',
  'home-prism': '<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M9.5 20v-6h5v6"/>',
  'directory-cards': '<rect x="3" y="4" width="7" height="7" rx="1.5"/><rect x="14" y="4" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="6" rx="1.5"/><rect x="14" y="14" width="7" height="6" rx="1.5"/>',
  'review-medal': '<circle cx="12" cy="9" r="5"/><path d="M9 13.5L8 21l4-2 4 2-1-7.5"/>',
  'scale-balance': '<path d="M12 4v16"/><path d="M5 7h14"/><path d="M5 7l-2.5 6h5L5 7z"/><path d="M19 7l-2.5 6h5L19 7z"/><path d="M8 20h8"/>',
  'tier-coin': '<circle cx="12" cy="12" r="8"/><path d="M9 10h6M9 14h6M12 8v8"/>',
  'circuit-node': '<rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 12H4M20 12h-5M12 9V4M12 20v-5"/>',
  'lab-flask': '<path d="M9 3h6"/><path d="M10 3v5l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3"/>',
  'cable-iepl': '<path d="M4 8h6l2 4-2 4H4"/><path d="M20 8h-6l-2 4 2 4h6"/>',
  'cable-iplc': '<path d="M4 12h16"/><circle cx="7" cy="12" r="2.5"/><circle cx="17" cy="12" r="2.5"/>',
  'shield-key': '<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z"/><path d="M9.5 12l1.8 1.8 3.4-3.6"/>',
  'pulse-wave': '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
  'toolbox-cube': '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  'radar-probe': '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M12 4v3M12 17v3M4 12h3M17 12h3"/>',
  'spark-grid': '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/>',
  'devices-stack': '<rect x="3" y="4" width="14" height="10" rx="1.5"/><rect x="14" y="10" width="7" height="10" rx="1.5"/>',
  'layers-apps': '<polygon points="12 3 3 8 12 13 21 8 12 3"/><path d="M3 13l9 5 9-5"/><path d="M3 17l9 5 9-5"/>',
  'os-windows': '<rect x="3.5" y="4" width="7.5" height="7"/><rect x="13" y="4" width="7.5" height="7"/><rect x="3.5" y="13" width="7.5" height="7"/><rect x="13" y="13" width="7.5" height="7"/>',
  'os-macos': '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 20h8M12 17v3"/>',
  'os-linux': '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10l3 2.5L7 15M12 15h5"/>',
  'os-ios': '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/>',
  'os-android': '<rect x="5" y="8" width="14" height="11" rx="2"/><path d="M8 8a4 4 0 0 1 8 0"/><path d="M9 4l1.2 1.8M15 4l-1.2 1.8"/>',
  'os-ipados': '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M11 18h2"/>',
  'doc-check': '<path d="M6 3h9l4 4v14H6V3z"/><path d="M9 13l2 2 4-4"/>',
  'feed-stream': '<path d="M4 6h16M4 12h16M4 18h10"/>',
  'info-badge': '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'
};

export function renderNavIcon(name) {
  const paths = ICONS[name] || ICONS['info-badge'];
  return `<svg class="nav-svg" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
}

export function renderSidebar(navigation, currentPath, site) {
  const groupsHtml = navigation.groups
    .map((group) => {
      const hasActive = group.items.some((item) => item.url === currentPath);
      const isOpen = hasActive || Boolean(group.defaultOpen);
      const itemsHtml = group.items
        .map((item) => {
          const activeClass = item.url === currentPath ? ' is-active' : '';
          const ariaCurrent = item.url === currentPath ? ' aria-current="page"' : '';
          return `<li>
            <a class="nav-item-link${activeClass}" href="${escapeHtml(item.url)}"${ariaCurrent} title="${escapeHtml(item.title)}">
              ${renderNavIcon(item.icon)}
              <span class="nav-text">${escapeHtml(item.title)}</span>
            </a>
          </li>`;
        })
        .join('\n');

      return `<div class="nav-group">
        <button class="nav-group-toggle" type="button" data-group="${escapeHtml(group.id)}" aria-expanded="${isOpen ? 'true' : 'false'}" aria-controls="nav-group-${escapeHtml(group.id)}">
          <span class="nav-group-label">
            ${renderNavIcon(group.icon)}
            <span class="nav-text">${escapeHtml(group.title)}</span>
          </span>
          <svg class="nav-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M6 9l6 6 6-6"/>
          </svg>
        </button>
        <ul class="nav-group-list" id="nav-group-${escapeHtml(group.id)}"${isOpen ? '' : ' hidden'}>
          ${itemsHtml}
        </ul>
      </div>`;
    })
    .join('\n');

  return `<aside class="sidebar" aria-label="主导航">
    <div class="sidebar-header">
      <a class="sidebar-logo" href="/">
        <img class="sidebar-logo-full" src="/assets/logo.svg" alt="${escapeHtml(site.brandName)}">
        <img class="sidebar-logo-mini" src="/assets/favicon.svg" alt="${escapeHtml(site.brandName)}">
      </a>
      <button id="sidebarCollapseBtn" class="sidebar-collapse-btn" type="button" aria-label="折叠或展开侧边栏" aria-pressed="false" title="折叠侧边栏">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M15 6l-6 6 6 6"/>
        </svg>
      </button>
    </div>
    <nav class="sidebar-scroll" aria-label="频道分类">
      ${groupsHtml}
    </nav>
    <div class="sidebar-meta-box">
      <strong>${escapeHtml(site.englishBrand)}</strong><br>
      <span>Stage 1 架构与评测基准 · ${escapeHtml(site.updatedAt)}</span>
    </div>
  </aside>`;
}

export function renderFooter(navigation, site) {
  const colsHtml = navigation.footerGroups
    .map((group) => {
      const linksHtml = group.links
        .map((link) => `<li><a href="${escapeHtml(link.url)}">${escapeHtml(link.title)}</a></li>`)
        .join('\n');
      return `<div class="footer-col">
        <h3>${escapeHtml(group.title)}</h3>
        <ul>${linksHtml}</ul>
      </div>`;
    })
    .join('\n');

  return `<footer class="site-footer">
    <div class="footer-inner">
      <div class="footer-top">
        <div class="footer-brand">
          <h2>${escapeHtml(site.brandName)} · ${escapeHtml(site.englishBrand)}</h2>
          <p>${escapeHtml(site.description)}</p>
          <p style="margin-top:10px;opacity:.85;">披露准则：${escapeHtml(site.disclosure.summary)}</p>
        </div>
        ${colsHtml}
      </div>
      <div class="footer-bottom">
        <span>&copy; 2026–2027 ${escapeHtml(site.brandName)} (${escapeHtml(site.hostname)}). 独立客观评测架构。</span>
        <span>最近架构更新：${escapeHtml(site.updatedAt)} · 遵循透明披露与服务端直达规范</span>
      </div>
    </div>
  </footer>`;
}

export function renderLayout({
  site,
  navigation,
  currentPath,
  title,
  description,
  ogType = 'website',
  jsonLd = [],
  breadcrumbs = [],
  mainHtml,
  noindex = false,
  extraScripts = []
}) {
  const canonicalUrl = `${site.domain}${currentPath}`;
  const breadcrumbHtml =
    breadcrumbs.length > 0
      ? `<nav class="breadcrumb" aria-label="面包屑导航">${breadcrumbs
          .map((item, idx) =>
            idx === breadcrumbs.length - 1
              ? `<span aria-current="page">${escapeHtml(item.label)}</span>`
              : `<a href="${escapeHtml(item.url)}">${escapeHtml(item.label)}</a> <span aria-hidden="true">/</span>`
          )
          .join(' ')}</nav>`
      : '';

  const ldScripts = jsonLd
    .map((schema) => `<script type="application/ld+json">${JSON.stringify(schema)}</script>`)
    .join('\n  ');

  const robotsMeta = noindex ? '<meta name="robots" content="noindex, nofollow">' : '';

  return `<!DOCTYPE html>
<html lang="${escapeHtml(site.seo.lang)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  ${robotsMeta}
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <link rel="icon" type="image/svg+xml" href="/assets/favicon.svg">
  <meta property="og:site_name" content="${escapeHtml(site.brandName)}">
  <meta property="og:type" content="${escapeHtml(ogType)}">
  <meta property="og:locale" content="${escapeHtml(site.seo.ogLocale)}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta name="twitter:card" content="${escapeHtml(site.seo.twitterCard)}">
  <link rel="stylesheet" href="/styles/tokens.css">
  <link rel="stylesheet" href="/styles/main.css">
  ${ldScripts}
</head>
<body>
  <a class="skip-link" href="#main-content">跳至正文</a>
  <header class="mobile-topbar">
    <a class="mobile-brand-link" href="/">
      <img src="/assets/favicon.svg" width="26" height="26" alt="${escapeHtml(site.brandName)}">
      <span>${escapeHtml(site.brandName)}</span>
    </a>
    <button id="mobileMenuBtn" class="menu-toggle-btn" type="button" aria-expanded="false" aria-controls="appShell">
      导航菜单
    </button>
  </header>

  <div id="appShell" class="app-shell">
    ${renderSidebar(navigation, currentPath, site)}
    <div id="sidebarBackdrop" class="sidebar-backdrop" aria-hidden="true"></div>
    <div class="main-column">
      <main id="main-content" class="page-container">
        ${breadcrumbHtml}
        ${mainHtml}
      </main>
      ${renderFooter(navigation, site)}
    </div>
  </div>
  <script src="/scripts/nav.js" defer></script>
  ${extraScripts.map((src) => `<script src="${escapeHtml(src)}" defer></script>`).join('\n  ')}
</body>
</html>
`;
}

export function buildBreadcrumbSchema(site, crumbs) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: c.label,
      item: `${site.domain}${c.url}`
    }))
  };
}
