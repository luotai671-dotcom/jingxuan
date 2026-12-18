export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ICONS = {
  'compass-grid': '<polygon points="12 2.5 19.5 7 19.5 17 12 21.5 4.5 17 4.5 7"/><circle cx="12" cy="12" r="3"/><path d="M12 2.5v3.2M12 18.3v3.2"/>',
  'home-prism': '<path d="M3 11L12 3.5 21 11"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/>',
  'directory-cards': '<rect x="3" y="3.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3.5" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7" rx="2"/>',
  'review-medal': '<circle cx="12" cy="9" r="5.2"/><path d="M9.5 13.5L8 21l4-2.2L16 21l-1.5-7.5"/><path d="M10 9l1.4 1.4 2.8-2.8"/>',
  'scale-balance': '<path d="M12 3.5v17"/><path d="M4.5 7h15"/><path d="M4.5 7L2 13h5L4.5 7z"/><path d="M19.5 7L17 13h5l-2.5-6z"/><path d="M8.5 20.5h7"/>',
  'tier-coin': '<circle cx="12" cy="12" r="8.5"/><path d="M9 9.5h6M9 14h6M12 7.5v9"/>',
  'circuit-node': '<rect x="8.5" y="8.5" width="7" height="7" rx="1.5"/><path d="M8.5 12H3.5M20.5 12h-5M12 8.5V3.5M12 20.5v-5"/><circle cx="3.5" cy="12" r="1"/><circle cx="20.5" cy="12" r="1"/>',
  'lab-flask': '<path d="M9 3h6"/><path d="M10 3v5.5L4.8 17.6A2 2 0 0 0 6.5 20.5h11a2 2 0 0 0 1.7-2.9L14 8.5V3"/><path d="M7 15h10"/>',
  'cable-iepl': '<path d="M3.5 8h6l2.5 4-2.5 4h-6"/><path d="M20.5 8h-6L12 12l2.5 4h6"/>',
  'cable-iplc': '<path d="M3.5 12h17"/><circle cx="6.5" cy="12" r="2.5"/><circle cx="17.5" cy="12" r="2.5"/>',
  'shield-key': '<path d="M12 3l7.5 3v5c0 4.6-3.1 8.4-7.5 10.2C7.6 19.4 4.5 15.6 4.5 11V6L12 3z"/><path d="M9.5 12l1.8 1.8 3.5-3.6"/>',
  'pulse-wave': '<path d="M2.5 12h4l2.5-6.2 4 12.4 2.5-6.2H21.5"/>',
  'toolbox-cube': '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8.5 7V5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v2"/><path d="M3 12h18"/>',
  'radar-probe': '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3"/>',
  'spark-grid': '<path d="M12 2.8l2 5.4 5.2 1.8-5.2 1.8-2 5.4-2-5.4L4.8 10l5.2-1.8 2-5.4z"/>',
  'devices-stack': '<rect x="3" y="4" width="14" height="10" rx="2"/><rect x="14" y="10" width="7" height="10" rx="1.8"/>',
  'layers-apps': '<polygon points="12 3 3 8 12 13 21 8 12 3"/><path d="M3 12.8l9 5 9-5"/><path d="M3 17l9 4.5 9-4.5"/>',
  'os-windows': '<rect x="3.5" y="4" width="7.5" height="7" rx="1"/><rect x="13" y="4" width="7.5" height="7" rx="1"/><rect x="3.5" y="13" width="7.5" height="7" rx="1"/><rect x="13" y="13" width="7.5" height="7" rx="1"/>',
  'os-macos': '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 20h8M12 17v3"/>',
  'os-linux': '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10l3 2.5L7 15M12 15h5"/>',
  'os-ios': '<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/>',
  'os-android': '<rect x="5" y="8.5" width="14" height="10.5" rx="2"/><path d="M8 8.5a4 4 0 0 1 8 0"/><path d="M9 4.5l1.2 1.8M15 4.5l-1.2 1.8"/>',
  'os-ipados': '<rect x="4" y="3" width="16" height="18" rx="2.2"/><path d="M11 18h2"/>',
  'doc-check': '<path d="M6 3h9l4 4v14H6V3z"/><path d="M9 13l2 2 4-4"/>',
  'feed-stream': '<path d="M4 6h16M4 12h16M4 18h11"/>',
  'info-badge': '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.8h.01"/>'
};

export function renderNavIcon(name) {
  const paths = ICONS[name] || ICONS['info-badge'];
  return `<svg class="nav-svg" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
}

function resolveNavActiveUrl(navigation, currentPath) {
  const allUrls = new Set(navigation.groups.flatMap((g) => g.items.map((i) => i.url)));
  if (allUrls.has(currentPath)) return currentPath;
  if (currentPath.startsWith('/brands/')) return '/directory/';
  if (currentPath.startsWith('/tech-lab/iepl/')) return '/tech-lab/iepl/';
  if (currentPath.startsWith('/tech-lab/iplc/')) return '/tech-lab/iplc/';
  if (currentPath.startsWith('/tech-lab/vless-reality/')) return '/tech-lab/vless-reality/';
  if (currentPath.startsWith('/tech-lab/speed-stability/')) return '/tech-lab/speed-stability/';
  if (currentPath.startsWith('/benchmarks/') || currentPath.startsWith('/articles/')) return '/articles/';
  if (currentPath.startsWith('/budget-tiers/')) return '/budget-tiers/';
  if (currentPath.startsWith('/featured/')) return '/reviews/';
  if (currentPath.startsWith('/rankings/')) return '/reviews/';
  if (currentPath.startsWith('/legal/') || currentPath === '/faq/') return '/about/';
  return '';
}

export function getAssetPrefix(currentPath) {
  if (currentPath === '/404.html') return '/';
  const clean = String(currentPath || '/').replace(/^\/+|\/+$/g, '');
  if (!clean) return './';
  const depth = clean.split('/').filter(Boolean).length;
  return '../'.repeat(depth);
}

export function renderSidebar(navigation, currentPath, site, assetPrefix = './') {
  const activeUrl = resolveNavActiveUrl(navigation, currentPath);

  const groupsHtml = navigation.groups
    .map((group) => {
      const hasActive = group.items.some((item) => item.url === activeUrl);
      const isOpen = hasActive || Boolean(group.defaultOpen);
      const itemsHtml = group.items
        .map((item) => {
          const isExact = item.url === currentPath;
          const isMatchedParent = !isExact && item.url === activeUrl;
          const activeClass = isExact || isMatchedParent ? ' is-active' : '';
          const ariaCurrent = isExact ? ' aria-current="page"' : '';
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
        <img class="sidebar-logo-full" src="${escapeHtml(assetPrefix)}assets/logo-light.svg" alt="${escapeHtml(site.brandName)}" width="212" height="40">
        <img class="sidebar-logo-mini" src="${escapeHtml(assetPrefix)}assets/favicon.svg" alt="${escapeHtml(site.brandName)}" width="32" height="32">
      </a>
      <button id="sidebarCollapseBtn" class="sidebar-collapse-btn" type="button" aria-label="折叠或展开侧边栏" aria-pressed="false" title="折叠或展开侧边栏">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M15 6l-6 6 6 6"/>
        </svg>
      </button>
      <button id="mobileCloseBtn" class="sidebar-mobile-close" type="button" aria-label="关闭导航菜单">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18"/>
        </svg>
      </button>
    </div>
    <nav class="sidebar-scroll" aria-label="频道分类">
      ${groupsHtml}
    </nav>
    <div class="sidebar-meta-box">
      <strong>${escapeHtml(site.englishBrand)}</strong><br>
      <span>独立客观评测 · 23家建档档案 · 更新 ${escapeHtml(site.updatedAt)}</span>
    </div>
  </aside>`;
}

export function renderFooter(navigation, site, assetPrefix = './') {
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

  const contactEmail = site.contact?.email || 'editorial@jichangjingxuan.homes';

  return `<footer class="site-footer">
    <div class="footer-inner">
      <div class="footer-top">
        <div class="footer-brand">
          <a class="footer-logo-link" href="/">
            <img src="${escapeHtml(assetPrefix)}assets/logo-light.svg" alt="${escapeHtml(site.brandName)}" width="212" height="40">
          </a>
          <h2>${escapeHtml(site.brandName)} · ${escapeHtml(site.englishBrand)}</h2>
          <p>${escapeHtml(site.description)}</p>
          <p class="footer-disclosure">披露准则：${escapeHtml(site.disclosure.summary)}</p>
          <p class="footer-contact">勘误与联系方式：<a href="/about/#contact">${escapeHtml(contactEmail)}</a></p>
        </div>
        ${colsHtml}
      </div>
      <div class="footer-bottom">
        <span>&copy; 2026–2027 ${escapeHtml(site.brandName)} (${escapeHtml(site.hostname)}). 独立客观评测与跨境网络研究平台。</span>
        <span>信息校对日期：${escapeHtml(site.updatedAt)} · 遵循透明披露与服务端直达规范</span>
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
  rightRailHtml = '',
  isHomeLayout = false,
  homeTopNav = [],
  homeRightRailHtml = '',
  noindex = false,
  extraScripts = []
}) {
  const assetPrefix = getAssetPrefix(currentPath);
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

  const workspaceHtml = rightRailHtml
    ? `<div class="article-workspace">
        <div class="article-primary">
          ${mainHtml}
        </div>
        <aside class="context-rail" aria-label="本页目录与关联内容">
          ${rightRailHtml}
        </aside>
      </div>`
    : mainHtml;

  const resolvedExtraScripts = extraScripts.map((src) =>
    src.startsWith('/') ? `${assetPrefix}${src.slice(1)}` : src
  );

  const shellContentHtml = isHomeLayout
    ? `<div class="home-layout-wrap">
    <div class="home-two-col">
      <main id="main-content" class="home-main-column">
        ${mainHtml}
      </main>
      <aside id="homeRightRail" class="home-right-rail" aria-label="内容速览与阅读辅助">
        <button id="homeRightRailToggle" class="home-rail-mobile-toggle" type="button" aria-expanded="false" aria-controls="homeRightRailBody">
          <span>展开内容目录与品牌速览</span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M6 9l6 6 6-6"/>
          </svg>
        </button>
        <div id="homeRightRailBody" class="home-right-rail-body">
          ${homeRightRailHtml}
        </div>
      </aside>
    </div>
  </div>
  ${renderFooter(navigation, site, assetPrefix)}`
    : `<div id="appShell" class="app-shell">
    ${renderSidebar(navigation, currentPath, site, assetPrefix)}
    <div id="sidebarBackdrop" class="sidebar-backdrop" aria-hidden="true"></div>
    <div class="main-column">
      <main id="main-content" class="page-container">
        ${breadcrumbHtml}
        ${workspaceHtml}
      </main>
      ${renderFooter(navigation, site, assetPrefix)}
    </div>
  </div>`;

  const headerHtml = isHomeLayout
    ? `<header class="home-topbar">
    <div class="home-topbar-inner">
      <a class="home-brand" href="/">
        <img src="${escapeHtml(assetPrefix)}assets/logo-light.svg" width="204" height="38" alt="${escapeHtml(site.brandName)}">
      </a>
      <nav id="homeTopNav" class="home-topnav" aria-label="主导航">
        ${homeTopNav
          .map(
            (item) =>
              `<a class="home-topnav-link${currentPath === item.url ? ' is-active' : ''}" href="${escapeHtml(item.url)}"${currentPath === item.url ? ' aria-current="page"' : ''}>${escapeHtml(item.label)}</a>`
          )
          .join('')}
      </nav>
      <button id="homeNavToggle" class="home-nav-toggle" type="button" aria-expanded="false" aria-controls="homeTopNav">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16"/>
        </svg>
        <span>导航菜单</span>
      </button>
    </div>
  </header>`
    : `<header class="mobile-topbar">
    <a class="mobile-brand-link" href="/">
      <img src="${escapeHtml(assetPrefix)}assets/favicon.svg" width="28" height="28" alt="${escapeHtml(site.brandName)}">
      <span>${escapeHtml(site.brandName)}</span>
    </a>
    <button id="mobileMenuBtn" class="menu-toggle-btn" type="button" aria-expanded="false" aria-controls="appShell">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path d="M4 7h16M4 12h16M4 17h16"/>
      </svg>
      <span>频道导航</span>
    </button>
  </header>`;

  return `<!DOCTYPE html>
<html lang="${escapeHtml(site.seo.lang)}" data-root-prefix="${escapeHtml(assetPrefix)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="${isHomeLayout ? '#16332E' : '#2A1926'}">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  ${robotsMeta}
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <link rel="icon" type="image/svg+xml" href="${escapeHtml(assetPrefix)}assets/favicon.svg">
  <link rel="apple-touch-icon" href="${escapeHtml(assetPrefix)}assets/favicon.svg">
  <meta property="og:site_name" content="${escapeHtml(site.brandName)}">
  <meta property="og:type" content="${escapeHtml(ogType)}">
  <meta property="og:locale" content="${escapeHtml(site.seo.ogLocale)}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:image" content="${escapeHtml(site.domain)}/assets/logo.svg">
  <meta name="twitter:card" content="${escapeHtml(site.seo.twitterCard)}">
  <link rel="stylesheet" href="${escapeHtml(assetPrefix)}styles/tokens.css">
  <link rel="stylesheet" href="${escapeHtml(assetPrefix)}styles/main.css">
  ${ldScripts}
</head>
<body${isHomeLayout ? ' class="page-home"' : ''}>
  <a class="skip-link" href="#main-content">跳至正文</a>
  ${headerHtml}

  ${shellContentHtml}
  <script src="${escapeHtml(assetPrefix)}js/nav.js" defer></script>
  ${resolvedExtraScripts.map((src) => `<script src="${escapeHtml(src)}" defer></script>`).join('\n  ')}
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
