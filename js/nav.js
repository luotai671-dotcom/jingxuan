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

  // Progressive fallback when viewing HTML directly via local file protocol
  if (window.location.protocol === 'file:') {
    let noticeTimer = null;
    function showOfflineNotice(text) {
      let box = document.getElementById('jxOfflineNotice');
      if (!box) {
        box = document.createElement('div');
        box.id = 'jxOfflineNotice';
        box.style.cssText =
          'position:fixed;right:18px;bottom:18px;z-index:999;max-width:360px;background:#261522;color:#FAF5F0;border:1px solid #EBB866;border-radius:10px;padding:12px 14px;font-size:13px;line-height:1.5;box-shadow:0 10px 24px rgba(0,0,0,0.22);';
        document.body.appendChild(box);
      }
      box.textContent = text;
      box.hidden = false;
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => {
        box.hidden = true;
      }, 6000);
    }

    document.addEventListener('click', (e) => {
      const link = e.target.closest('a[href]');
      if (!link) return;
      const href = link.getAttribute('href');
      if (!href || !href.startsWith('/')) return;

      if (href.startsWith('/go/')) {
        e.preventDefault();
        showOfflineNotice(`离线双击模式暂不支持服务端 302 跳转（${href}）。请运行 npm run preview 后访问 http://127.0.0.1:4173/ 或线上域名测试直达。`);
        return;
      }

      e.preventDefault();
      const parts = href.split('#');
      const rawPath = parts[0] || '/';
      const hash = parts[1] ? `#${parts[1]}` : '';
      const prefix = document.documentElement.getAttribute('data-root-prefix') || './';
      const cleanRel = rawPath.replace(/^\/+/, '');
      const dirPart = cleanRel ? `${cleanRel.replace(/\/?$/, '/')}` : '';
      window.location.href = `${prefix}${dirPart}index.html${hash}`;
    });
  }
})();
