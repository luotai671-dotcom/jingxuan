(() => {
  const bar = document.getElementById('brandFilterBar');
  const grid = document.getElementById('brandDirectoryGrid');
  const countEl = document.getElementById('brandFilterCount');
  if (!bar || !grid) return;

  const buttons = bar.querySelectorAll('.filter-btn');
  const cards = grid.querySelectorAll('.brand-card');

  function applyFilter(filterKey) {
    let visible = 0;
    cards.forEach((card) => {
      const priceTier = card.getAttribute('data-price-tier') || '';
      const routeType = card.getAttribute('data-route-type') || '';
      const hasCoupon = card.getAttribute('data-has-coupon') === '1';

      let match = true;
      if (filterKey === 'entry8') match = priceTier === 'entry8';
      else if (filterKey === 'mid15_18') match = priceTier === 'mid15_18';
      else if (filterKey === 'mid20_22') match = priceTier === 'mid20_22';
      else if (filterKey === 'high24_30') match = priceTier === 'high24_30';
      else if (filterKey === 'iepl') match = routeType === 'iepl';
      else if (filterKey === 'iplc') match = routeType === 'iplc';
      else if (filterKey === 'coupon') match = hasCoupon;

      card.hidden = !match;
      if (match) visible += 1;
    });

    if (countEl) {
      countEl.textContent = `当前显示 ${visible} / ${cards.length} 家建档品牌`;
    }
  }

  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      buttons.forEach((b) => {
        b.classList.remove('is-active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('is-active');
      btn.setAttribute('aria-pressed', 'true');
      applyFilter(btn.getAttribute('data-filter') || 'all');
    });
  });
})();
