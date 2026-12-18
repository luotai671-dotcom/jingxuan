(() => {
  const dataEl = document.getElementById('aiToolsData');
  const categoryBar = document.getElementById('aiCategoryBar');
  const spotlightPanel = document.getElementById('aiSpotlightPanel');
  const toolGrid = document.querySelector('.ai-tool-grid');

  if (!dataEl || !categoryBar || !spotlightPanel || !toolGrid) return;

  let tools = [];
  try {
    tools = JSON.parse(dataEl.textContent || '[]');
  } catch {
    return;
  }
  if (!Array.isArray(tools) || tools.length === 0) return;

  const toolMap = new Map(tools.map((t) => [t.id, t]));
  const tabs = Array.from(categoryBar.querySelectorAll('.ai-cat-tab[data-tool-id]'));
  const cards = Array.from(toolGrid.querySelectorAll('.ai-tool-card'));
  const inspectButtons = Array.from(toolGrid.querySelectorAll('.ai-card-inspect-btn[data-tool-id]'));

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function scrollTarget(el) {
    if (!el) return;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({
      behavior: reduced ? 'auto' : 'smooth',
      block: 'start'
    });
  }

  function parseToolIdFromLocation() {
    const rawHash = (window.location.hash || '').replace(/^#/, '').trim();
    if (rawHash) {
      const candidate = rawHash.startsWith('tool-') ? rawHash.slice(5) : rawHash;
      if (toolMap.has(candidate)) return candidate;
      if (rawHash === 'aiCategoryBar' || rawHash === 'all') return 'all';
    }
    try {
      const params = new URLSearchParams(window.location.search || '');
      const paramTool = (params.get('tool') || '').trim();
      if (toolMap.has(paramTool)) return paramTool;
    } catch {
      // ignore invalid query strings
    }
    return null;
  }

  function setActiveTabs(activeKey) {
    tabs.forEach((tab) => {
      const key = tab.getAttribute('data-tool-id');
      const isActive = key === activeKey;
      tab.classList.toggle('is-active', isActive);
      if (tab.getAttribute('role') === 'tab') {
        tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
      } else {
        tab.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      }
    });
  }

  function setHighlightedCard(toolId) {
    cards.forEach((card) => {
      const match = Boolean(toolId && card.id === `tool-${toolId}`);
      card.classList.toggle('is-highlighted', match);
    });
  }

  function renderToolSpotlight(tool) {
    const paragraphsHtml = (tool.summaryParagraphs || [])
      .map((p) => `<p class="ai-spotlight-summary">${escapeHtml(p)}</p>`)
      .join('\n');

    const articlesHtml = (tool.featuredArticles || [])
      .map(
        (art) => `<article class="ai-spotlight-article-item">
          <span class="badge badge-neutral">${escapeHtml(art.id)}</span>
          <h5><a href="${escapeHtml(art.url)}">${escapeHtml(art.title)}</a></h5>
          <p>${escapeHtml(art.angle)}</p>
          <a class="ai-inline-link" href="${escapeHtml(art.url)}">阅读完整文章 &rarr;</a>
        </article>`
      )
      .join('\n');

    const faqsHtml = (tool.faqs || [])
      .map(
        (faq, idx) => `<details class="faq-item"${idx === 0 ? ' open' : ''}>
          <summary>${escapeHtml(faq.q)}</summary>
          <p>${escapeHtml(faq.a)}</p>
        </details>`
      )
      .join('\n');

    const relatedHtml = (tool.relatedLinks || [])
      .map(
        (item) => `<li>
          <a href="${escapeHtml(item.url)}">${escapeHtml(item.label)}</a>
          <span> — ${escapeHtml(item.note)}</span>
        </li>`
      )
      .join('\n');

    spotlightPanel.innerHTML = `
      <div class="ai-spotlight-head">
        <div>
          <span class="badge badge-claret">${escapeHtml(tool.category)}</span>
          <h3 id="aiSpotlightTitle">${escapeHtml(tool.name)} · 工具详解与专题文章目录</h3>
          <p class="ai-spotlight-tagline">${escapeHtml(tool.tagline)}</p>
        </div>
        <div class="ai-spotlight-actions">
          <button type="button" id="aiResetToHubBtn" class="btn btn-outline">&larr; 返回 AI 工具导航中心</button>
          <a class="btn btn-primary" href="${escapeHtml(tool.route)}">打开 ${escapeHtml(tool.name)} 独立专题页 &rarr;</a>
        </div>
      </div>

      <div class="ai-spotlight-section">
        <h4>一、工具详细介绍与网络架构要求</h4>
        ${paragraphsHtml}
        <div class="ai-tool-fields">
          <div class="ai-field"><strong>工具定位</strong><p>${escapeHtml(tool.positioning)}</p></div>
          <div class="ai-field"><strong>适用人群</strong><p>${escapeHtml(tool.audience)}</p></div>
          <div class="ai-field"><strong>功能说明</strong><p>${escapeHtml(tool.features)}</p></div>
          <div class="ai-field"><strong>使用流程</strong><p>${escapeHtml(tool.workflow)}</p></div>
          <div class="ai-field"><strong>网络连接要求</strong><p>${escapeHtml(tool.networkRequirements)}</p></div>
          <div class="ai-field"><strong>常见故障及解决方法</strong><p>${escapeHtml(tool.troubleshooting)}</p></div>
        </div>
      </div>

      <div class="ai-spotlight-section">
        <h4>二、${escapeHtml(tool.name)} 独立深度文章目录（${(tool.featuredArticles || []).length} 篇实战指南）</h4>
        <div class="ai-spotlight-articles">${articlesHtml}</div>
      </div>

      <div class="ai-spotlight-section">
        <h4>三、${escapeHtml(tool.name)} 专属常见问题 FAQ</h4>
        <div class="ai-spotlight-faqs">${faqsHtml}</div>
      </div>

      <div class="ai-spotlight-section">
        <h4>四、相关文章与客户端配置延伸</h4>
        <ul class="ai-related-list">${relatedHtml}</ul>
        <div class="ai-spotlight-foot">
          <a class="btn btn-outline" href="#tool-${escapeHtml(tool.id)}">定位至下方对比卡片</a>
          <a class="btn btn-outline" href="${escapeHtml(tool.route)}">进入独立完整专题页（${escapeHtml(tool.route)}）</a>
        </div>
      </div>
    `;

    spotlightPanel.setAttribute('data-active-tool', tool.id);
    const resetBtn = document.getElementById('aiResetToHubBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        selectHubOverview({ pushHistory: true, scroll: true });
      });
    }
  }

  function renderHubOverviewSpotlight() {
    const pillsHtml = tools
      .map(
        (t) => `<a class="ai-hub-index-card" href="${escapeHtml(t.route)}" data-jump-tool="${escapeHtml(t.id)}">
          <span class="badge badge-neutral">${escapeHtml(t.category)}</span>
          <strong>${escapeHtml(t.name)}</strong>
          <span>${escapeHtml(t.tagline)}</span>
        </a>`
      )
      .join('\n');

    spotlightPanel.innerHTML = `
      <div class="ai-spotlight-head">
        <div>
          <span class="badge badge-gold">AI 工具导航总览 · 11 类平台全部展开</span>
          <h3 id="aiSpotlightTitle">已返回 AI 工具导航中心（全部 11 类分类）</h3>
          <p class="ai-spotlight-tagline">点击上方任意标签或下方分类入口可立即聚焦查看工具详情、独立深度文章目录与排障 FAQ，也可打开对应独立专题页。</p>
        </div>
        <div class="ai-spotlight-actions">
          <a class="btn btn-outline" href="#sec-2">查看全局 AI 长文库 &rarr;</a>
          <a class="btn btn-outline" href="#page-faq">查看通用连通 FAQ</a>
        </div>
      </div>
      <div class="ai-hub-overview-grid">${pillsHtml}</div>
    `;
    spotlightPanel.setAttribute('data-active-tool', 'all');

    spotlightPanel.querySelectorAll('[data-jump-tool]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const id = el.getAttribute('data-jump-tool');
        if (id && toolMap.has(id)) {
          e.preventDefault();
          selectTool(id, { pushHistory: true, scroll: true });
        }
      });
    });
  }

  function updateHistory(toolId, mode) {
    const isAll = !toolId || toolId === 'all';
    const targetHash = isAll ? '#aiCategoryBar' : `#tool-${toolId}`;
    const stateObj = { toolId: isAll ? 'all' : toolId };

    try {
      if (mode === 'push') {
        if (window.location.hash !== targetHash) {
          window.history.pushState(stateObj, '', targetHash);
        }
      } else if (mode === 'replace') {
        window.history.replaceState(stateObj, '', targetHash);
      }
    } catch {
      if (mode === 'push') {
        window.location.hash = targetHash;
      }
    }
  }

  function selectTool(toolId, { pushHistory = true, scroll = true } = {}) {
    const tool = toolMap.get(toolId);
    if (!tool) return;
    setActiveTabs(tool.id);
    setHighlightedCard(tool.id);
    renderToolSpotlight(tool);
    if (pushHistory) {
      updateHistory(tool.id, 'push');
    }
    if (scroll) {
      scrollTarget(spotlightPanel);
    }
  }

  function selectHubOverview({ pushHistory = true, scroll = true } = {}) {
    setActiveTabs('all');
    setHighlightedCard(null);
    renderHubOverviewSpotlight();
    if (pushHistory) {
      updateHistory('all', 'push');
    }
    if (scroll) {
      scrollTarget(categoryBar);
    }
  }

  // Click handling on the 11 category tabs + overview reset tab
  tabs.forEach((tab) => {
    tab.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      const id = tab.getAttribute('data-tool-id');
      if (id === 'all') {
        selectHubOverview({ pushHistory: true, scroll: true });
      } else if (id && toolMap.has(id)) {
        selectTool(id, { pushHistory: true, scroll: true });
      }
    });
  });

  // Click handling on per-card quick-inspect buttons
  inspectButtons.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const id = btn.getAttribute('data-tool-id');
      if (id && toolMap.has(id)) {
        selectTool(id, { pushHistory: true, scroll: true });
      }
    });
  });

  // Sync browser Back/Forward & manual hash changes
  window.addEventListener('popstate', (e) => {
    const stateId = e.state && e.state.toolId;
    const resolved = stateId || parseToolIdFromLocation() || 'chatgpt';
    if (resolved === 'all') {
      selectHubOverview({ pushHistory: false, scroll: false });
    } else if (toolMap.has(resolved)) {
      selectTool(resolved, { pushHistory: false, scroll: false });
    }
  });

  window.addEventListener('hashchange', () => {
    const resolved = parseToolIdFromLocation();
    if (resolved === 'all') {
      selectHubOverview({ pushHistory: false, scroll: false });
    } else if (resolved && toolMap.has(resolved)) {
      selectTool(resolved, { pushHistory: false, scroll: false });
    }
  });

  // Hydrate initial state cleanly on page load or reload (never leaves blank UI)
  const initialId = parseToolIdFromLocation();
  if (initialId === 'all') {
    selectHubOverview({ pushHistory: false, scroll: false });
  } else if (initialId && toolMap.has(initialId)) {
    selectTool(initialId, { pushHistory: false, scroll: false });
    try {
      window.history.replaceState({ toolId: initialId }, '', window.location.hash || `#tool-${initialId}`);
    } catch {
      // ignore on restricted origins
    }
  } else {
    // Wire reset button for SSR default ChatGPT spotlight and highlight default card
    setActiveTabs('chatgpt');
    setHighlightedCard('chatgpt');
    const resetBtn = document.getElementById('aiResetToHubBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        selectHubOverview({ pushHistory: true, scroll: true });
      });
    }
    try {
      window.history.replaceState({ toolId: 'chatgpt' }, '', window.location.href);
    } catch {
      // ignore
    }
  }
})();
