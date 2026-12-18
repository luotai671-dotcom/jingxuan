(() => {
  const shell = document.getElementById('appShell');
  const mobileToggle = document.getElementById('mobileMenuBtn');
  const mobileClose = document.getElementById('mobileCloseBtn');
  const desktopToggle = document.getElementById('sidebarCollapseBtn');
  const backdrop = document.getElementById('sidebarBackdrop');

  if (shell) {
    const STORAGE_GROUPS = 'jx_nav_groups_v1';
    const STORAGE_COLLAPSED = 'jx_sidebar_collapsed_v1';

  // Restore desktop collapsed preference
  try {
    if (window.innerWidth > 960 && localStorage.getItem(STORAGE_COLLAPSED) === '1') {
      shell.classList.add('sidebar-collapsed');
      if (desktopToggle) desktopToggle.setAttribute('aria-pressed', 'true');
    }
  } catch {
    // ignore storage errors
  }

  if (desktopToggle) {
    desktopToggle.addEventListener('click', () => {
      const collapsed = shell.classList.toggle('sidebar-collapsed');
      desktopToggle.setAttribute('aria-pressed', collapsed ? 'true' : 'false');
      try {
        localStorage.setItem(STORAGE_COLLAPSED, collapsed ? '1' : '0');
      } catch {
        // ignore
      }
    });
  }

  function closeMobileMenu() {
    shell.classList.remove('mobile-nav-open');
    document.body.classList.remove('nav-drawer-locked');
    if (mobileToggle) mobileToggle.setAttribute('aria-expanded', 'false');
  }

  if (mobileToggle) {
    mobileToggle.addEventListener('click', () => {
      const open = shell.classList.toggle('mobile-nav-open');
      document.body.classList.toggle('nav-drawer-locked', open);
      mobileToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  if (mobileClose) {
    mobileClose.addEventListener('click', closeMobileMenu);
  }

  if (backdrop) {
    backdrop.addEventListener('click', closeMobileMenu);
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMobileMenu();
  });

  window.addEventListener('resize', () => {
    if (window.innerWidth > 960 && shell.classList.contains('mobile-nav-open')) {
      closeMobileMenu();
    }
  });

  // Group expand/collapse with persistence
  let savedGroups = {};
  try {
    savedGroups = JSON.parse(localStorage.getItem(STORAGE_GROUPS) || '{}');
  } catch {
    savedGroups = {};
  }

  const groupButtons = document.querySelectorAll('.nav-group-toggle');
  groupButtons.forEach((btn) => {
    const groupId = btn.getAttribute('data-group');
    const list = document.getElementById(`nav-group-${groupId}`);
    if (!list) return;

    const hasActiveChild = Boolean(list.querySelector('.nav-item-link.is-active'));
    if (hasActiveChild) {
      btn.setAttribute('aria-expanded', 'true');
      list.hidden = false;
    } else if (Object.prototype.hasOwnProperty.call(savedGroups, groupId)) {
      const expanded = Boolean(savedGroups[groupId]);
      btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      list.hidden = !expanded;
    }

    btn.addEventListener('click', () => {
      const next = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', next ? 'true' : 'false');
      list.hidden = !next;
      savedGroups[groupId] = next;
      try {
        localStorage.setItem(STORAGE_GROUPS, JSON.stringify(savedGroups));
      } catch {
        // ignore
      }
    });
  });

    // Close drawer on mobile nav link click
    document.querySelectorAll('.nav-item-link').forEach((link) => {
      link.addEventListener('click', () => {
        if (window.innerWidth <= 960) closeMobileMenu();
      });
    });
  }

  // Homepage top navigation toggle + right auxiliary rail mobile accordion toggle
  const homeNavToggle = document.getElementById('homeNavToggle');
  const homeTopNav = document.getElementById('homeTopNav');
  if (homeNavToggle && homeTopNav) {
    function setHomeNavOpen(open) {
      homeTopNav.classList.toggle('is-open', open);
      homeNavToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    homeNavToggle.addEventListener('click', () => {
      setHomeNavOpen(!homeTopNav.classList.contains('is-open'));
    });

    homeTopNav.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        if (window.innerWidth <= 1024) setHomeNavOpen(false);
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && homeTopNav.classList.contains('is-open')) {
        setHomeNavOpen(false);
        homeNavToggle.focus();
      }
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth > 1024 && homeTopNav.classList.contains('is-open')) {
        setHomeNavOpen(false);
      }
    });
  }

  function wireMobileRailToggle(containerId, toggleId, collapsedText, expandedText) {
    const container = document.getElementById(containerId);
    const toggle = document.getElementById(toggleId);
    if (!container || !toggle) return;
    toggle.addEventListener('click', () => {
      const expanded = container.classList.toggle('is-expanded');
      toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      const labelEl = toggle.querySelector('span');
      if (labelEl) {
        labelEl.textContent = expanded ? expandedText : collapsedText;
      }
    });
  }

  wireMobileRailToggle(
    'homeRightRail',
    'homeRightRailToggle',
    '展开内容目录与品牌速览',
    '收起内容目录与品牌速览'
  );

  // Direct client-side navigation fallback when previewing built HTML over local file protocol
  if (window.location.protocol === 'file:') {
    const prefix = document.documentElement.getAttribute('data-root-prefix') || './';
    const offlineScriptCandidates = [
      `${prefix}server/offline-go-map.js`,
      `${prefix}../server/offline-go-map.js`
    ];
    let offlineMapPromise = null;

    function loadOfflineGoMap() {
      if (globalThis.__JX_OFFLINE_GO_MAP__) {
        return Promise.resolve(globalThis.__JX_OFFLINE_GO_MAP__);
      }
      if (offlineMapPromise) return offlineMapPromise;

      offlineMapPromise = new Promise((resolve) => {
        function tryCandidate(idx) {
          if (globalThis.__JX_OFFLINE_GO_MAP__) {
            resolve(globalThis.__JX_OFFLINE_GO_MAP__);
            return;
          }
          if (idx >= offlineScriptCandidates.length) {
            resolve(null);
            return;
          }
          const script = document.createElement('script');
          script.src = offlineScriptCandidates[idx];
          script.async = false;
          script.onload = () => resolve(globalThis.__JX_OFFLINE_GO_MAP__ || null);
          script.onerror = () => tryCandidate(idx + 1);
          document.head.appendChild(script);
        }
        tryCandidate(0);
      });
      return offlineMapPromise;
    }

    function resolveOfflineGoTarget(href, map) {
      if (!map) return '';
      const [pathPart, queryPart = ''] = href.split('?');
      const slug = pathPart.slice('/go/'.length).split('#')[0].replace(/\/+$/, '').toLowerCase();
      const target = map[slug];
      if (!target || !/^https?:\/\//i.test(target)) return '';
      if (!queryPart) return target;
      const dest = new URL(target);
      const extra = new URLSearchParams(queryPart);
      extra.forEach((value, key) => {
        if (!dest.searchParams.has(key)) dest.searchParams.append(key, value);
      });
      return dest.toString();
    }

    function navigateDirect(dest, targetAttr) {
      if (!dest) return;
      if (targetAttr === '_blank') {
        window.open(dest, '_blank', 'noopener,noreferrer');
      } else {
        window.location.assign(dest);
      }
    }

    // Preload immediately so clicking any brand CTA navigates synchronously
    loadOfflineGoMap();

    document.addEventListener('click', (e) => {
      const link = e.target.closest('a[href]');
      if (!link) return;
      const href = link.getAttribute('href');
      if (!href || !href.startsWith('/')) return;

      if (href.startsWith('/go/')) {
        e.preventDefault();
        const targetAttr = link.getAttribute('target') || '';
        const loadedMap = globalThis.__JX_OFFLINE_GO_MAP__;
        if (loadedMap) {
          navigateDirect(resolveOfflineGoTarget(href, loadedMap), targetAttr);
        } else {
          loadOfflineGoMap().then((map) => {
            navigateDirect(resolveOfflineGoTarget(href, map), targetAttr);
          });
        }
        return;
      }

      e.preventDefault();
      const parts = href.split('#');
      const rawPath = parts[0] || '/';
      const hash = parts[1] ? `#${parts[1]}` : '';
      const cleanRel = rawPath.replace(/^\/+/, '');
      const dirPart = cleanRel ? `${cleanRel.replace(/\/?$/, '/')}` : '';
      window.location.href = `${prefix}${dirPart}index.html${hash}`;
    });
  }
})();
