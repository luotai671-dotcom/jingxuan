(() => {
  const shell = document.getElementById('appShell');
  const mobileToggle = document.getElementById('mobileMenuBtn');
  const mobileClose = document.getElementById('mobileCloseBtn');
  const desktopToggle = document.getElementById('sidebarCollapseBtn');
  const backdrop = document.getElementById('sidebarBackdrop');

  if (!shell) return;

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
})();
