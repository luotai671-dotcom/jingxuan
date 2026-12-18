import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadOrderedBrands } from './load-brands.mjs';
import { buildBreadcrumbSchema, escapeHtml, getAssetPrefix, renderLayout } from './templates.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const CONTENT_DIR = path.join(ROOT_DIR, 'src', 'content');
const ARTICLES_DIR = path.join(CONTENT_DIR, 'articles');
const SRC_DIR = path.join(ROOT_DIR, 'src');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const FUNCTIONS_GO_DIR = path.join(ROOT_DIR, 'functions', 'go');

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(srcPath, destPath);
    } else {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function writeRouteHtml(routePath, html) {
  const cleanRel = routePath.replace(/^\/+/, '');
  const targetDir = cleanRel ? path.join(DIST_DIR, cleanRel) : DIST_DIR;
  await fs.mkdir(targetDir, { recursive: true });
  await fs.writeFile(path.join(targetDir, 'index.html'), html, 'utf8');
}

function buildFaqSchema(faqs) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: f.a
      }
    }))
  };
}

function renderFaqSection(title, subtitle, faqs) {
  if (!faqs || !faqs.length) return '';
  const itemsHtml = faqs
    .map(
      (f) => `<div class="faq-item">
        <h3>${escapeHtml(f.q)}</h3>
        <p>${escapeHtml(f.a)}</p>
      </div>`
    )
    .join('\n');

  return `<section class="section-block" id="page-faq">
    <div class="section-header">
      <div>
        <h2>${escapeHtml(title)}</h2>
        ${subtitle ? `<p class="section-subtitle">${escapeHtml(subtitle)}</p>` : ''}
      </div>
    </div>
    <div class="faq-list">
      ${itemsHtml}
    </div>
  </section>`;
}

function renderUniformBrandCard(brand) {
  const couponHtml = brand.hasCoupon
    ? `<span class="coupon-pill">优惠码: ${escapeHtml(brand.coupon)}</span>`
    : `<span class="unverified-tag">无公开优惠码</span>`;

  const routeBadge =
    brand.routeType === 'unverified'
      ? `<span class="badge badge-terracotta">线路: 待核验</span>`
      : `<span class="badge badge-jade">${escapeHtml(brand.route)}</span>`;

  return `<article class="brand-card" data-brand-id="${escapeHtml(brand.id)}" data-price-tier="${escapeHtml(brand.priceTier)}" data-route-type="${escapeHtml(brand.routeType)}" data-has-coupon="${brand.hasCoupon ? '1' : '0'}">
    <div class="brand-card-top">
      <span class="brand-order-num">建档 #${escapeHtml(brand.displayCode)}</span>
      <span class="brand-price-tag">¥${escapeHtml(brand.price)} / 月起</span>
    </div>
    <h3><a href="${escapeHtml(brand.detailUrl)}">${escapeHtml(brand.name)}</a></h3>
    <div class="brand-meta-row">
      ${routeBadge}
      <span class="badge badge-claret">${escapeHtml(brand.protocol)}</span>
      ${couponHtml}
    </div>
    <p>${escapeHtml(brand.profile.intro)}</p>
    <div class="card-footer-actions">
      <a class="btn btn-outline" href="${escapeHtml(brand.detailUrl)}">查看品牌详情</a>
      <a class="btn btn-primary" href="${escapeHtml(brand.goRoute)}" rel="nofollow noopener">前往品牌官网</a>
    </div>
  </article>`;
}

function renderBrandListInline(brands) {
  if (!brands.length) return '<p>暂无匹配品牌。</p>';
  return `<div class="brand-grid">${brands.map(renderUniformBrandCard).join('\n')}</div>`;
}

function renderPriceDistributionRows(brands) {
  const groups = [
    {
      label: '¥8 入门档',
      items: brands.filter((b) => b.price <= 10),
      proto: 'VLESS（多数标称 IEPL）',
      note: '入门门槛最低，需核查设备并发上限、倍率及流量额度（待核验）'
    },
    {
      label: '¥15–¥18 进阶入门档',
      items: brands.filter((b) => b.price > 10 && b.price <= 18),
      proto: 'VLESS（IEPL / IPLC专线）',
      note: '兼顾低门槛与专线定位，需结合月度配额核对真实单价'
    },
    {
      label: '¥20–¥22 均衡专线档',
      items: brands.filter((b) => b.price > 18 && b.price <= 22),
      proto: 'VLESS（多数标称 IPLC专线）',
      note: '中端主力价位，适合月付验证本地宽带与晚高峰稳态'
    },
    {
      label: '¥24–¥25 高阶专线档',
      items: brands.filter((b) => b.price > 22 && b.price <= 25),
      proto: 'VLESS（IEPL / IPLC专线）',
      note: '高专线预算带，实际峰值吞吐与丢包率标注待核验'
    },
    {
      label: '¥30 旗舰专线档',
      items: brands.filter((b) => b.price > 25),
      proto: 'VLESS（IPLC专线）',
      note: '名录中最高起步定价带，适合对稳定连续性要求较高且预算充裕者'
    }
  ];

  return groups
    .map((g) => {
      const links = g.items
        .map((b) => `<a href="${escapeHtml(b.detailUrl)}">${escapeHtml(b.name)}(¥${escapeHtml(b.price)})</a>`)
        .join(' · ');
      return `<tr>
        <td><strong>${escapeHtml(g.label)}（${g.items.length}家）</strong></td>
        <td>${links}</td>
        <td>${escapeHtml(g.proto)}</td>
        <td>${escapeHtml(g.note)}</td>
      </tr>`;
    })
    .join('\n');
}

function renderHomepageMain(site, questions, brands, specialArticles, homeFaqs) {
  const shandianshu = brands.find((b) => b.id === 'shandianshu') || brands[0];
  const brandCardsHtml = brands.map(renderUniformBrandCard).join('\n');

  const subRoleHints = {
    1: '背景与概念',
    2: '判断与实操步骤',
    3: '选购建议与注意事项'
  };

  const questionCardsHtml = questions
    .map((q) => {
      const conclusion = (q.faqPlan && q.faqPlan[0] && q.faqPlan[0].a) || q.summary;
      const subsectionsHtml = q.subsections
        .map((sub) => {
          const roleHint = subRoleHints[sub.index] || '研究拆解';
          return `<li class="subsection-item">
            <strong>${sub.index}. ${escapeHtml(sub.heading)}<em>${escapeHtml(roleHint)}</em></strong>
            <span>${escapeHtml(sub.brief)}</span>
          </li>`;
        })
        .join('\n');

      return `<article class="question-card" id="${escapeHtml(q.id)}">
        <div class="question-card-head">
          <span class="question-id">${escapeHtml(q.id)}</span>
          <span class="badge badge-claret">${escapeHtml(q.category)}</span>
        </div>
        <h3><a href="${escapeHtml(q.url)}">${escapeHtml(q.title)}</a></h3>
        <div class="question-brief-list">
          <div class="question-brief-row"><strong>问题背景：</strong><span>${escapeHtml(q.summary)}</span></div>
          <div class="question-brief-row"><strong>核心结论：</strong><span>${escapeHtml(conclusion)}</span></div>
        </div>
        <ul class="subsection-list" aria-label="${escapeHtml(q.id)} 三大内容小节">
          ${subsectionsHtml}
        </ul>
        <div class="card-footer-actions">
          <a class="btn btn-outline" href="${escapeHtml(q.url)}">阅读独立研究长文与完整 FAQ</a>
        </div>
      </article>`;
    })
    .join('\n');

  const featuredSpecialIds = ['A-11', 'A-06', 'A-07', 'A-08', 'A-01', 'A-02', 'A-04', 'A-12'];
  const latestSpecials = featuredSpecialIds
    .map((id) => specialArticles.find((a) => a.id === id))
    .filter(Boolean);
  const latestHtml = latestSpecials
    .map(
      (a) => `<article class="article-stream-row">
        <div class="article-stream-meta">
          <span class="badge badge-neutral">${escapeHtml(a.id)} · ${escapeHtml(a.category)}</span>
          <span class="article-stream-date">${escapeHtml(a.updatedAt)}</span>
        </div>
        <div class="article-stream-body">
          <h3><a href="${escapeHtml(a.url)}">${escapeHtml(a.title)}</a></h3>
          <p>${escapeHtml(a.description)}</p>
        </div>
        <div class="article-stream-action">
          <a class="btn btn-outline" href="${escapeHtml(a.url)}">阅读全文</a>
        </div>
      </article>`
    )
    .join('\n');

  const homeFaqItems = homeFaqs
    .map(
      (f, idx) => `<div class="faq-item">
        <h3>${idx + 1}. ${escapeHtml(f.q)}</h3>
        <p>${escapeHtml(f.a)}</p>
      </div>`
    )
    .join('\n');

  return `
    <!-- 1. 紧凑型品牌主视觉区域 -->
    <section class="hero-panel" id="hero">
      <div class="hero-eyebrow">${escapeHtml(site.englishBrand)} · 23 家建档品牌 · 32 篇深度评测 · 六端客户端实操</div>
      <h1>${escapeHtml(site.brandName)}：独立机场评测与跨境网络技术研究平台</h1>
      <p class="hero-lead">
        拒绝预设固定排名与营销水文。客观建档 23 家品牌起步价格（¥8–¥30）、IEPL/IPLC 线路与 VLESS 协议并如实标注待核验边界，提供 32 篇 1500–2000 字独立研究、11 项 AI 工具导航及 6 大系统配置实操指南。
      </p>
      <div class="hero-actions">
        <a class="btn btn-jade" href="/reviews/">2027机场推荐研究</a>
        <a class="btn btn-ghost" href="/rankings/">机场排行榜</a>
        <a class="btn btn-ghost" href="/directory/">23家机场品牌档案</a>
        <a class="btn btn-ghost" href="/tech-lab/">独立评测与技术研究</a>
      </div>
    </section>

    <!-- 2. 三栏专题精选推荐区域 -->
    <section class="section-block" id="recommendations">
      <div class="section-header">
        <div>
          <h2 id="home-h2-recommendations">精选推荐与核心专题</h2>
          <p class="section-subtitle">围绕年度综合评测、低价/免费试错边界与全端选型指南建立直达专题入口。</p>
        </div>
        <a class="btn btn-outline" href="/rankings/">查看独立排行与多维对比</a>
      </div>
      <div class="grid-3">
        <article class="card">
          <span class="badge badge-claret">年度评测</span>
          <h3><a href="/reviews/">2027机场综合推荐与年度评测</a></h3>
          <p>剔除营销话术，按晚高峰吞吐、协议兼容性、价格透明度与售后口碑四维框架梳理 2027 年度选购方案与实测样本边界。</p>
          <div class="rec-links">
            <a href="/benchmarks/2027-benchmark-scoring-framework/">四维评分体系</a>
            <a href="/articles/fast-and-stable-proxy-2027-selection/">高速稳定梯子准则</a>
          </div>
          <div class="card-footer-actions">
            <a class="btn btn-outline" href="/reviews/">进入 2027 综合评测</a>
          </div>
        </article>
        <article class="card">
          <span class="badge badge-ochre">预算分层</span>
          <h3><a href="/budget-tiers/">便宜机场、一元机场、免费机场专题</a></h3>
          <p>系统拆解免费节点安全红线、一元/一分试用门槛与 8–15 元建档 9 家性价比样本的倍率折算方法，避免低价试错踩坑。</p>
          <div class="rec-links">
            <a href="/budget-tiers/free/">免费机场</a>
            <a href="/budget-tiers/one-yuan/">一元机场</a>
            <a href="/budget-tiers/one-cent/">一分机场</a>
            <a href="/budget-tiers/cheap/">便宜机场</a>
            <a href="/articles/cheap-airport-8-to-15-yuan-tier-audit/">8–15元样本对比</a>
          </div>
          <div class="card-footer-actions">
            <a class="btn btn-outline" href="/budget-tiers/">进入低价与免费专题</a>
          </div>
        </article>
        <article class="card">
          <span class="badge badge-jade">选型指南</span>
          <h3><a href="/articles/which-proxy-is-better-decision-matrix/">梯子推荐与客户端选购指南</a></h3>
          <p>按 AI 办公、远程开发、流媒体与多设备家庭四类场景拆解预算带，并衔接 Windows 至 iPadOS 六端软件选型。</p>
          <div class="rec-links">
            <a href="/benchmarks/reliable-proxy-selection-for-beginners/">新手避坑手册</a>
            <a href="/clients/">六端软件总览</a>
            <a href="/about/">本站评测标准</a>
          </div>
          <div class="card-footer-actions">
            <a class="btn btn-outline" href="/articles/which-proxy-is-better-decision-matrix/">阅读场景选型指南</a>
          </div>
        </article>
      </div>
    </section>

    <!-- 3. 23家机场品牌均等展示网格（不再重复展示同质卡片列表） -->
    <section class="section-block" id="brand-directory">
      <div class="section-header">
        <div>
          <h2 id="home-h2-brands">23 家机场品牌档案与参数对照</h2>
          <p class="section-subtitle">全站统一读取锁定展示顺序（#01–#23），均等展示起步价、线路架构、VLESS 协议、优惠码及服务端直达入口。</p>
        </div>
        <a class="btn btn-outline" href="/directory/">打开可筛选名录页</a>
      </div>
      <div class="disclosure-banner">
        <strong>客观化与合作披露说明：</strong>${escapeHtml(site.disclosure.summary)}
        <span class="disclosure-inline-links">
          <a href="/featured/shandianshu/">查看主推品牌专题（${escapeHtml(shandianshu.name)}）披露档案</a>
          <a href="/legal/disclosure/">阅读商业披露声明</a>
        </span>
      </div>
      <div class="brand-grid">
        ${brandCardsHtml}
      </div>
    </section>

    <!-- 4. 机场价格带数据对比标尺 -->
    <section class="section-block" id="price-comparison">
      <div class="section-header">
        <div>
          <h2 id="home-h2-price">23 家机场套餐价格带对比标尺</h2>
          <p class="section-subtitle">基于已建档 23 家起步月费分布整理（8 元至 30 元区间），点击品牌名直达独立详情页。</p>
        </div>
        <a class="btn btn-outline" href="/pricing-guide/">查看完整定价标尺</a>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>价格档位分布</th>
              <th>对应建档品牌（可点击详情）</th>
              <th>协议与线路概况</th>
              <th>购前核验建议</th>
            </tr>
          </thead>
          <tbody>
            ${renderPriceDistributionRows(brands)}
          </tbody>
        </table>
      </div>
    </section>

    <!-- 5. 20个核心研究问题（含独立标题、问题背景、核心结论、实操建议与三节结构化内容） -->
    <section class="section-block" id="core-questions">
      <div class="section-header">
        <div>
          <h2 id="home-h2-questions">20 个核心研究问题（背景 · 结论 · 三节实操拆解）</h2>
          <p class="section-subtitle">每道问题均对应一篇 1500–2000 字独立研究文章，首页显式展示问题背景、核心结论及三大内容小节（背景概念 / 判断步骤 / 选购建议与注意事项）。</p>
        </div>
        <a class="btn btn-outline" href="/articles/">查看全站 32 篇研究目录</a>
      </div>
      <div class="questions-grid">
        ${questionCardsHtml}
      </div>
    </section>

    <!-- 6. 最新深度文章与选型实录（紧凑横向文章流） -->
    <section class="section-block" id="latest-articles">
      <div class="section-header">
        <div>
          <h2 id="home-h2-latest">最新深度文章与选型实录</h2>
          <p class="section-subtitle">覆盖 AI 工具连通、便宜与一元/一分专题深析、2027 梯子选购及优惠码账期核验。</p>
        </div>
        <a class="btn btn-outline" href="/articles/">查看全部 32 篇文章</a>
      </div>
      <div class="home-article-stream">
        ${latestHtml}
      </div>
    </section>

    <!-- 7. 技术专题、AI工具导航与六大客户端教程中心（双栏结构化导览） -->
    <section class="section-block" id="tech-and-clients">
      <div class="section-header">
        <div>
          <h2 id="home-h2-hub">技术专题、AI 工具导航与六大客户端教程中心</h2>
          <p class="section-subtitle">串联专线协议研究、网络连通诊断工具、11 项 AI 工具导航与 6 大平台十步实操教程独立页面。</p>
        </div>
        <a class="btn btn-outline" href="/clients/">进入客户端总览</a>
      </div>
      <div class="home-hub-split">
        <div class="hub-panel">
          <h3>线路技术专题与诊断工具</h3>
          <ul class="hub-tech-list">
            <li><a href="/tech-lab/iepl/"><strong>IEPL 专线技术</strong><span>二层以太网透传与跨网晚高峰抗拥塞特性</span></a></li>
            <li><a href="/tech-lab/iplc/"><strong>IPLC 专线技术</strong><span>国际私用出租电路结构与高稳态适用场景</span></a></li>
            <li><a href="/tech-lab/vless-reality/"><strong>VLESS 与 Reality 协议</strong><span>无状态轻量化协议头、TLS 指纹与 SNI 回落机制</span></a></li>
            <li><a href="/tech-lab/speed-stability/"><strong>测速与稳定性基准</strong><span>单线程起播、丢包抖动与跨运营商测试口径</span></a></li>
            <li class="hub-diag-row">
              <a class="hub-diag-title" href="/tools/diagnostics/"><strong>网络诊断工具箱</strong></a>
              <span class="hub-diag-links">覆盖 <a href="/tools/diagnostics/#ip-purity">IP 纯净度</a> · <a href="/tools/diagnostics/#dns-leak">DNS 泄漏</a> · <a href="/tools/diagnostics/#webrtc-check">WebRTC</a> · <a href="/tools/diagnostics/#latency-loss">延迟丢包</a></span>
            </li>
          </ul>
          <div class="hub-ai-box">
            <div class="hub-ai-head">
              <h4><a href="/ai-directory/">AI 工具导航中心（11 项模型与编程工具）</a></h4>
              <a class="hub-inline-more" href="/ai-directory/">打开导航 &rarr;</a>
            </div>
            <p>梳理 ChatGPT、Claude、Gemini、Perplexity、Cursor、GitHub Copilot、Codex 及 AI 图像/视频/语音工具的出口纯净度、终端代理与长连接保活要求。</p>
            <div class="rec-links">
              <a href="/articles/ai-coding-tools-network-setup-guide/">AI 编程与对话工具网络实战</a>
              <a href="/articles/ai-multimodal-tools-proxy-optimization/">AI 图像视频语音工具稳定指南</a>
            </div>
          </div>
        </div>
        <div class="hub-panel">
          <div class="hub-ai-head">
            <h3>六大平台客户端教程中心</h3>
            <a class="hub-inline-more" href="/clients/">软件选型总览 &rarr;</a>
          </div>
          <p class="hub-panel-intro">全库 23 家品牌均支持 VLESS 协议，各系统独立页面均提供选型、安装、订阅、DNS、TUN 模式与 10 步排查清单。</p>
          <ul class="home-client-list">
            <li><a href="/clients/windows/"><strong>Windows 教程</strong><span>Clash Verge Rev / v2rayN 选型、服务模式 TUN、UWP 回环与 WSL2</span></a></li>
            <li><a href="/clients/macos/"><strong>macOS 教程</strong><span>Apple Silicon 原生客户端、门禁放行、休眠重连与终端代理</span></a></li>
            <li><a href="/clients/linux/"><strong>Linux 教程</strong><span>sing-box / mihomo 内核、systemd 守护进程与透明路由防环回</span></a></li>
            <li><a href="/clients/ios/"><strong>iOS 教程</strong><span>Shadowrocket / Stash 规则瘦身、50MB 内存红线与后台保活</span></a></li>
            <li><a href="/clients/android/"><strong>Android 教程</strong><span>分应用代理绕过、私人 DNS 协调与后台防查杀设置</span></a></li>
            <li><a href="/clients/ipados/"><strong>iPadOS 教程</strong><span>平板多任务分流规则、通用购买共享与蜂窝热点边界</span></a></li>
          </ul>
        </div>
      </div>
    </section>

    <!-- 8. 首页 FAQ -->
    <section class="section-block" id="home-faq">
      <div class="section-header">
        <div>
          <h2 id="home-h2-faq">精选常见问题解答</h2>
          <p class="section-subtitle">提炼自 23 家待核验口径、302 直达机制、AI 分流与多端配置的精选问答（全站共 198 条 FAQ）。</p>
        </div>
        <a class="btn btn-outline" href="/faq/">查看全站 FAQ 汇总</a>
      </div>
      <div class="faq-list">
        ${homeFaqItems}
      </div>
    </section>
  `;
}

function buildRightRailHtml({
  toc = [],
  clients = [],
  faults = [],
  tutorials = [],
  techArticles = [],
  relatedArticles = []
}) {
  const blocks = [];

  if (toc.length > 0) {
    blocks.push(`<section class="rail-card">
      <h3>本页目录</h3>
      <ul class="rail-list">
        ${toc.map((item) => `<li><a href="${escapeHtml(item.href)}">${escapeHtml(item.label)}</a></li>`).join('\n        ')}
      </ul>
    </section>`);
  }

  if (clients.length > 0) {
    blocks.push(`<section class="rail-card rail-card-jade">
      <h3>对应客户端</h3>
      <ul class="rail-list">
        ${clients.map((item) => `<li><a href="${escapeHtml(item.url)}">${escapeHtml(item.label)}</a></li>`).join('\n        ')}
      </ul>
    </section>`);
  }

  if (faults.length > 0) {
    blocks.push(`<section class="rail-card rail-card-terracotta">
      <h3>常见故障速查</h3>
      <div class="rail-list">
        ${faults
          .map(
            (f) => `<div class="rail-fault-item"><strong>${escapeHtml(f.symptom)}</strong><span>${escapeHtml(f.fix)}</span></div>`
          )
          .join('\n        ')}
        <a href="/tools/diagnostics/" style="font-size:13px;font-weight:600;margin-top:2px;">打开完整链路诊断工具箱 &rarr;</a>
      </div>
    </section>`);
  }

  if (tutorials.length > 0) {
    blocks.push(`<section class="rail-card rail-card-ochre">
      <h3>相关教程</h3>
      <ul class="rail-list">
        ${tutorials.map((item) => `<li><a href="${escapeHtml(item.url)}">${escapeHtml(item.label)}</a></li>`).join('\n        ')}
      </ul>
    </section>`);
  }

  if (techArticles.length > 0) {
    blocks.push(`<section class="rail-card">
      <h3>关联技术文章</h3>
      <ul class="rail-list">
        ${techArticles.map((item) => `<li><a href="${escapeHtml(item.url)}">${escapeHtml(item.label)}</a></li>`).join('\n        ')}
      </ul>
    </section>`);
  }

  if (relatedArticles.length > 0) {
    blocks.push(`<section class="rail-card rail-card-jade">
      <h3>相关文章</h3>
      <ul class="rail-list">
        ${relatedArticles.map((item) => `<li><a href="${escapeHtml(item.url)}">${escapeHtml(item.label)}</a></li>`).join('\n        ')}
      </ul>
    </section>`);
  }

  return blocks.join('\n');
}

const OS_RECOMMENDED_CLIENTS = {
  windows: [
    { label: 'Clash Verge Rev（Win x64 / arm64 首选）', url: '#sec-1' },
    { label: 'FlClash（跨端统一界面）', url: '#sec-1' },
    { label: 'v2rayN（Xray + sing-box 双核）', url: '#sec-1' }
  ],
  macos: [
    { label: 'Clash Verge Rev（Apple Silicon 原生）', url: '#sec-1' },
    { label: 'Mihomo Party / Stash', url: '#sec-1' },
    { label: '查看全平台总览', url: '/clients/' }
  ],
  linux: [
    { label: 'sing-box（systemd 守护与透明代理）', url: '#sec-1' },
    { label: 'mihomo CLI 内核', url: '#sec-1' },
    { label: 'FlClash Linux 桌面端', url: '/clients/' }
  ],
  ios: [
    { label: 'Shadowrocket（轻量稳定）', url: '#sec-1' },
    { label: 'Stash / Loon（策略组丰富）', url: '#sec-1' },
    { label: '查看 iPadOS 适配说明', url: '/clients/ipados/' }
  ],
  android: [
    { label: 'Clash Meta for Android', url: '#sec-1' },
    { label: 'v2rayNG（轻量直连 / 分应用）', url: '#sec-1' },
    { label: 'FlClash Android', url: '/clients/' }
  ],
  ipados: [
    { label: 'Shadowrocket（支持台前调度适配）', url: '#sec-1' },
    { label: 'Stash / Loon（规则跨端同步）', url: '#sec-1' },
    { label: '查看 iOS 共享说明', url: '/clients/ios/' }
  ]
};

const OS_COMMON_FAULTS = {
  windows: [
    { symptom: '终端 Git / Docker 不走代理', fix: '启用服务模式并打开 TUN 虚拟网卡，WSL2 配置 mirrored 网络。' },
    { symptom: '节点全部显示超时', fix: '校准 Windows 系统时间同步误差至 30 秒内，关闭冲突内网 VPN。' },
    { symptom: '意外断网打不开国内站', fix: '检查系统代理残留开关或退出全局模式切回 Rule 规则分流。' }
  ],
  macos: [
    { symptom: '首次打开提示已损坏或无法验证', fix: '前往「隐私与安全性」点击仍要打开，拒绝运行来源不明脚本。' },
    { symptom: '合盖唤醒后短暂断流', fix: '重启系统代理接管或切换内核至最新 mihomo，校准休眠重连。' },
    { symptom: 'iTerm / 终端直连超时', fix: '在客户端菜单复制终端 export 变量或开启 macOS 网络扩展 TUN。' }
  ],
  linux: [
    { symptom: '容器或 apt 拉包未走代理', fix: '为 docker daemon 与 apt/curl 单独配置 HTTP_PROXY 或使用 TProxy。' },
    { symptom: '开启透明转发后流量回环死锁', fix: '确保配置了 fwmark 标记或按非 root 用户组 bypass 直连。' },
    { symptom: 'systemd 启动权限受限', fix: '确认工作目录与配置权限正确并保留 cap_net_admin 能力位。' }
  ],
  ios: [
    { symptom: '后台切换应用后频繁断连', fix: '精简冗余远程大规则集，严守 Network Extension 50MB 内存上限。' },
    { symptom: '国内 App 被代理耗费大量流量', fix: '确认启用完整 GeoIP CN 直连规则，切勿长时间勾选全局模式。' },
    { symptom: '系统提示 VPN 授权冲突', fix: '同时只启用一款工具的 VPN 描述文件，删除旧版无用配置。' }
  ],
  android: [
    { symptom: '锁屏十五分钟后彻底断线', fix: '关闭国产 ROM 智能省电限制，锁定任务卡片并允许自启动与后台驻留。' },
    { symptom: '国内网银提示异常或打不开', fix: '在「分应用代理」列表中勾选白名单绕过网银、外卖与本地政务 App。' },
    { symptom: '网页加载慢或规则分流失效', fix: '进入系统设置将手机「私人 DNS」设为关闭（由客户端内置 DNS 接管）。' }
  ],
  ipados: [
    { symptom: 'iPad 开启共享热点给他人无效', fix: 'iOS/iPadOS 个人热点默认不转发 VPN 流量，需在另一台设备单独开启代理。' },
    { symptom: '分屏看 4K 视频掉线发热', fix: '删减非必要重写脚本并改用 1x 正常倍率低负载专线落地节点。' },
    { symptom: '与 iPhone 订阅节点表现不一', fix: '先检查两台设备是否同步更新至同一最新节点分组，避开高负载单点。' }
  ]
};

function buildClientRightRail(client, allClients) {
  const toc = client.sections.map((sec, idx) => ({
    label: sec.heading,
    href: `#sec-${idx + 1}`
  }));
  toc.push({ label: `10. ${client.name} 常见问题 FAQ`, href: '#page-faq' });

  const tutorials = allClients
    .filter((c) => c.os !== client.os)
    .slice(0, 4)
    .map((c) => ({ label: `${c.name} 配置实操教程`, url: c.path }));

  return buildRightRailHtml({
    toc,
    clients: OS_RECOMMENDED_CLIENTS[client.os] || [{ label: '六端代理软件总览', url: '/clients/' }],
    faults: OS_COMMON_FAULTS[client.os] || OS_COMMON_FAULTS.windows,
    tutorials,
    techArticles: [
      { label: '对应系统架构深度专题长文', url: client.relatedBenchmarkUrl },
      { label: 'VLESS 与 Reality 协议解析', url: '/tech-lab/vless-reality/' },
      { label: '分流规则配置与 DNS 防泄漏', url: '/benchmarks/split-routing-and-dns-leak-defense/' }
    ],
    relatedArticles: [
      { label: '机场订阅链接更新异常排查', url: '/benchmarks/subscription-format-and-node-hygiene/' },
      { label: '主流 AI 平台与工具导航', url: '/ai-directory/' },
      { label: '23 家支持 VLESS 品牌评测名录', url: '/directory/' }
    ]
  });
}

function buildArticleRightRail(article, relatedArticles) {
  const toc = article.sections.map((sec, idx) => ({
    label: sec.h2,
    href: `#sec-${idx + 1}`
  }));
  if (article.faqs && article.faqs.length) {
    toc.push({ label: `${article.id} 常见问答 FAQ`, href: '#page-faq' });
  }

  const tagsStr = (article.topicTags || []).join(' ') + ' ' + article.title;
  const isAiTopic = /AI|ChatGPT|Claude|Cursor|Codex|流媒体|解锁/i.test(tagsStr);
  const isTechTopic = /IEPL|IPLC|VLESS|Reality|DNS|分流|测速|稳定|专线/i.test(tagsStr);

  const clients = /macOS/i.test(tagsStr)
    ? OS_RECOMMENDED_CLIENTS.macos
    : /Linux/i.test(tagsStr)
    ? OS_RECOMMENDED_CLIENTS.linux
    : /iOS|iPadOS/i.test(tagsStr)
    ? OS_RECOMMENDED_CLIENTS.ios
    : /Android/i.test(tagsStr)
    ? OS_RECOMMENDED_CLIENTS.android
    : [
        { label: 'Windows（Clash Verge Rev / v2rayN）', url: '/clients/windows/' },
        { label: 'macOS（Clash Verge Rev / Stash）', url: '/clients/macos/' },
        { label: 'iOS / Android（Shadowrocket / v2rayNG）', url: '/clients/' }
      ];

  const faults = isAiTopic
    ? [
        { symptom: 'AI 平台弹出拒绝访问或地区不支持', fix: '排查是否误连香港落地节点，改用纯净日/新/美节点分流锁定。' },
        { symptom: 'Cursor / 终端 CLI 提示网络超时', fix: '打开客户端服务模式 TUN 接管，同时验证 HTTPS/HTTP2 未被安全软件拦截。' },
        { symptom: '高频弹出验证码或账号风控预警', fix: '避免使用万人共享低价公网池登录主力付费账号，切换稳定中高端线路。' }
      ]
    : isTechTopic
    ? [
        { symptom: '晚高峰单线程带宽跌至数 Mbps', fix: '在 20:00–23:30 用大文件单流实测，排除闲时多线程测速图误差。' },
        { symptom: 'DNS 解析结果与落地地区不匹配', fix: '启用 Fake-IP 与客户端内置 DoH，并关闭浏览器内置安全 DNS 抢答。' },
        { symptom: 'Reality / VLESS 握手全部报超时', fix: '校对本地系统时钟、升级 mihomo/sing-box 内核并拉取最新订阅。' }
      ]
    : [
        { symptom: '低价试用转正后与预期落差大', fix: '买前确认是否与正价共用节点池、检查主力倍率及连续包月授权。' },
        { symptom: '订阅 URL 在客户端刷新失败', fix: '先检查国内代理域名可达性或前往面板重置订阅鉴权 Token。' },
        { symptom: '未开启分流导致流量数天耗尽', fix: '切回 Rule 规则模式，使用最新 GeoIP CN 分流绕过国内影音下载。' }
      ];

  const tutorials = [
    { label: 'Windows 客户端十步配置教程', url: '/clients/windows/' },
    { label: 'macOS 客户端稳态调优教程', url: '/clients/macos/' },
    { label: 'iOS 与 Android 移动端教程', url: '/clients/ios/' }
  ];

  const techArticles = (article.internalLinks || []).map((l) => ({ label: l.label, url: l.url }));
  if (techArticles.length < 3) {
    techArticles.push({ label: '传输与线路技术实验室', url: '/tech-lab/' });
  }

  return buildRightRailHtml({
    toc,
    clients,
    faults,
    tutorials,
    techArticles,
    relatedArticles: relatedArticles.map((r) => ({ label: `${r.id} · ${r.title}`, url: r.url }))
  });
}

function renderFullArticlePage(site, article, relatedArticles) {
  const sectionsHtml = article.sections
    .map((sec, idx) => {
      const topParas = (sec.paragraphs || []).map((p) => `<p>${escapeHtml(p)}</p>`).join('\n');
      const h3Html = (sec.h3s || [])
        .map(
          (sub) => `<h3>${escapeHtml(sub.heading)}</h3>
          ${(sub.paragraphs || []).map((p) => `<p>${escapeHtml(p)}</p>`).join('\n')}`
        )
        .join('\n');

      return `<h2 id="sec-${idx + 1}">${escapeHtml(sec.h2)}</h2>
      ${topParas}
      ${h3Html}`;
    })
    .join('\n');

  const tagsHtml = (article.topicTags || [])
    .map((t) => `<span class="badge badge-neutral">${escapeHtml(t)}</span>`)
    .join(' ');

  const internalLinksHtml = (article.internalLinks || [])
    .map((l) => `<li><a href="${escapeHtml(l.url)}">${escapeHtml(l.label)}</a></li>`)
    .join('\n');

  const relatedHtml = relatedArticles
    .map(
      (r) => `<article class="card">
        <span class="badge badge-neutral">${escapeHtml(r.id)} · ${escapeHtml(r.category)}</span>
        <h3><a href="${escapeHtml(r.url)}">${escapeHtml(r.title)}</a></h3>
        <p>${escapeHtml(r.description)}</p>
      </article>`
    )
    .join('\n');

  const diagramHtml = article.diagram
    ? `<figure class="tech-diagram-figure"><img class="tech-diagram-img" src="${escapeHtml(getAssetPrefix(article.url))}assets/${escapeHtml(article.diagram)}" alt="${escapeHtml(article.imageAlt || article.title)}" width="800" height="300" loading="lazy"><figcaption>${escapeHtml(article.imageAlt || article.title)}</figcaption></figure>`
    : '';

  return `
    <section class="page-header-card">
      <div class="brand-meta-row">
        <span class="badge badge-claret">${escapeHtml(article.id)} · ${escapeHtml(article.category)}</span>
        ${tagsHtml}
      </div>
      <h1>${escapeHtml(article.title)}</h1>
      <p>${escapeHtml(article.description)}</p>
      <div class="article-meta-bar">
        <span>发布与校对更新：${escapeHtml(article.updatedAt)}</span>
        <span>·</span>
        <span>所属栏目：机场精选评测网独立研究库</span>
      </div>
    </section>

    <article class="content-article">
      <div class="article-opening">${escapeHtml(article.opening)}</div>
      ${diagramHtml}
      ${sectionsHtml}
      <div class="article-closing-box">
        <strong>总结与核验建议：</strong>${escapeHtml(article.closing)}
      </div>
      ${
        internalLinksHtml
          ? `<h2 id="sec-${article.sections.length + 1}" style="margin-top:24px;">延伸阅读与站内关联入口</h2><ul>${internalLinksHtml}</ul>`
          : ''
      }
    </article>

    ${renderFaqSection(`${article.id} 专题常见问答 FAQ`, `围绕「${article.category}」场景的实操细节解答。`, article.faqs)}

    <section class="section-block">
      <div class="section-header">
        <div>
          <h2>相关深度文章推荐</h2>
          <p class="section-subtitle">继续阅览同系列专题长文，或返回全站文章目录检索。</p>
        </div>
        <a class="btn btn-outline" href="/articles/">查看全站 86 篇文章</a>
      </div>
      <div class="grid-3">
        ${relatedHtml}
      </div>
    </section>
  `;
}

function renderBrandDetailPage(site, brand, allBrands, allQuestions) {
  const idx = allBrands.findIndex((b) => b.id === brand.id);
  const prevBrand = idx > 0 ? allBrands[idx - 1] : null;
  const nextBrand = idx < allBrands.length - 1 ? allBrands[idx + 1] : null;

  const questionMap = new Map(allQuestions.map((q) => [q.id, q]));
  const relatedQuestions = (brand.profile.relatedQuestionIds || [])
    .map((qid) => questionMap.get(qid))
    .filter(Boolean);

  const couponText = brand.hasCoupon ? `${brand.coupon}（请在官网结算时核验适用条件）` : '暂无公开优惠码（待核验）';
  const routeTechLink =
    brand.routeType === 'iplc'
      ? '<a href="/tech-lab/iplc/">IPLC 独享电路解析</a>'
      : brand.routeType === 'iepl'
      ? '<a href="/tech-lab/iepl/">IEPL 专线深度解析</a>'
      : '<a href="/tech-lab/">传输与线路技术专题</a>';

  const scenariosHtml = brand.profile.scenarios.map((s) => `<li>${escapeHtml(s)}</li>`).join('');
  const prosHtml = brand.profile.pros.map((p) => `<li>${escapeHtml(p)}</li>`).join('');
  const consHtml = brand.profile.cons.map((c) => `<li>${escapeHtml(c)}</li>`).join('');
  const precautionsHtml = brand.profile.precautions.map((n) => `<li>${escapeHtml(n)}</li>`).join('');
  const relatedHtml = relatedQuestions
    .map(
      (q) => `<article class="card">
        <span class="badge badge-neutral">${escapeHtml(q.id)} · ${escapeHtml(q.category)}</span>
        <h3><a href="${escapeHtml(q.url)}">${escapeHtml(q.title)}</a></h3>
        <p>${escapeHtml(q.summary)}</p>
      </article>`
    )
    .join('\n');

  return `
    <section class="page-header-card">
      <div class="brand-meta-row" style="margin-bottom:8px;">
        <span class="badge badge-claret">建档顺序 #${escapeHtml(brand.displayCode)}</span>
        <span class="badge badge-neutral">独立品牌档案 · 非品牌官方认证</span>
      </div>
      <h1>${escapeHtml(brand.name)}（${escapeHtml(brand.id)}）套餐架构、VLESS 支持与购买前核验档案</h1>
      <p>${escapeHtml(brand.profile.intro)}</p>
      <p style="margin-top:8px;font-size:13.5px;color:var(--text-muted);">
        <strong>核心档案速览：</strong>已核实记录起步月费 ¥${escapeHtml(brand.price)}/月、登记线路 ${escapeHtml(brand.routeDisplay)}、${escapeHtml(brand.protocol)} 协议${brand.hasCoupon ? `及公开优惠码 ${escapeHtml(brand.coupon)}` : ''}；支持 Windows / macOS / Linux / iOS / Android / iPadOS 主流开源客户端，实测速率与具体配额标注待核验。
      </p>
      <div class="hero-actions" style="margin-top:16px;margin-bottom:0;">
        <a class="btn btn-primary" href="${escapeHtml(brand.goRoute)}" rel="nofollow noopener">前往品牌官网</a>
        <a class="btn btn-jade" href="${escapeHtml(brand.goRoute)}" rel="nofollow noopener">查看套餐详情</a>
        <a class="btn btn-outline" href="${escapeHtml(brand.goRoute)}" rel="nofollow noopener">官方购买入口</a>
      </div>
    </section>

    <div class="disclosure-banner">
      <strong>商业合作与客观核验披露：</strong>站内直达入口采用服务端 302 跳转并可能包含推广合作参数；本页面仅为独立评测档案，绝不冒充品牌官方认证。所有未实地核验的测速、流量倍率与售后指标均明确标示为<strong>待核验</strong>。
    </div>

    <article class="content-article">
      <h2>1. 品牌名称及客观档案概览</h2>
      <p>品牌中文名：<strong>${escapeHtml(brand.name)}</strong>（统一标识 ID：<code>${escapeHtml(brand.id)}</code>，锁定展示序：<code>#${escapeHtml(brand.displayCode)}</code>）。${escapeHtml(brand.profile.intro)}</p>

      <h2>2. 套餐价格与优惠码</h2>
      <dl class="spec-grid">
        <div class="spec-box">
          <dt>起步月付参考价</dt>
          <dd>¥${escapeHtml(brand.price)} / 月起</dd>
        </div>
        <div class="spec-box">
          <dt>公开优惠码</dt>
          <dd>${escapeHtml(couponText)}</dd>
        </div>
        <div class="spec-box">
          <dt>月度流量配额与节点倍率</dt>
          <dd>待核验（请以官网实时套餐说明为准）</dd>
        </div>
        <div class="spec-box">
          <dt>并发设备上限与退款条款</dt>
          <dd>待核验（购前请核对结算条款）</dd>
        </div>
      </dl>

      <h2>3. 线路架构说明</h2>
      <p>数据层登记线路：<strong>${escapeHtml(brand.routeDisplay)}</strong>。${escapeHtml(brand.profile.routeSummary)}</p>
      <p>技术原理延伸阅读：${routeTechLink} · <a href="/benchmarks/dedicated-line-airport-identification/">专线机场和普通中转辨别方法</a></p>

      <h2>4. VLESS 协议说明</h2>
      <p>数据层确认 ${escapeHtml(brand.name)} 支持 <strong>${escapeHtml(brand.protocol)}</strong> 传输协议。VLESS 采用无状态轻量化协议头并避免重复加解密开销，通常能带来更高的移动端能效与现代指纹伪装兼容性（具体节点是否启用 Reality 或额外传输封装标注为<strong>待核验</strong>）。</p>
      <p>协议深度解读：<a href="/tech-lab/vless-reality/">VLESS 与 Reality 协议解析</a></p>

      <h2>5. 客户端兼容性（六大操作系统）</h2>
      <p>基于已确认的 ${escapeHtml(brand.protocol)} 协议，可搭配以下支持现代开源内核（mihomo / sing-box / Xray-core）的客户端使用：</p>
      <ul>
        <li><a href="/clients/windows/">Windows 实操</a>：Clash Verge Rev、FlClash、v2rayN</li>
        <li><a href="/clients/macos/">macOS 实操</a>：Clash Verge Rev（arm64）、Mihomo Party、Stash</li>
        <li><a href="/clients/linux/">Linux 实操</a>：sing-box、mihomo CLI（systemd 守护）</li>
        <li><a href="/clients/ios/">iOS 实操</a> / <a href="/clients/ipados/">iPadOS 实操</a>：Shadowrocket、Stash、Loon</li>
        <li><a href="/clients/android/">Android 实操</a>：Clash Meta for Android、v2rayNG、FlClash</li>
      </ul>

      <h2>6. 参考使用场景</h2>
      <ul>${scenariosHtml}</ul>

      <h2>7. 购买前注意事项</h2>
      <ul>${precautionsHtml}</ul>

      <h2>8. 已核实优点与客观局限</h2>
      <div class="pros-cons-grid">
        <div class="card">
          <span class="badge badge-jade">已确认优势与特征</span>
          <ul>${prosHtml}</ul>
        </div>
        <div class="card">
          <span class="badge badge-terracotta">客观局限与待核验边界</span>
          <ul>${consHtml}</ul>
        </div>
      </div>

      <div class="brand-prev-next">
        <div>
          ${prevBrand ? `<a class="btn btn-outline" href="${escapeHtml(prevBrand.detailUrl)}">&larr; 上一家：#${escapeHtml(prevBrand.displayCode)} ${escapeHtml(prevBrand.name)}</a>` : `<a class="btn btn-outline" href="/directory/">&larr; 返回 23 家名录</a>`}
        </div>
        <div>
          ${nextBrand ? `<a class="btn btn-outline" href="${escapeHtml(nextBrand.detailUrl)}">下一家：#${escapeHtml(nextBrand.displayCode)} ${escapeHtml(nextBrand.name)} &rarr;</a>` : `<a class="btn btn-outline" href="/rankings/">查看 23 家完整对比表 &rarr;</a>`}
        </div>
      </div>
    </article>

    <section class="section-block">
      <div class="section-header">
        <div>
          <h2>9. 相关技术文章与评测研究</h2>
          <p class="section-subtitle">结合 ${escapeHtml(brand.name)} 的价位与线路特征推荐阅读。</p>
        </div>
      </div>
      <div class="grid-2">
        ${relatedHtml}
      </div>
    </section>

    ${renderFaqSection(`10. ${brand.name} 独立 FAQ`, '覆盖价格、优惠码、客户端兼容与待核验指标说明。', brand.profile.faqs)}

    <section class="page-header-card">
      <h2 style="margin-top:0;">11. 官方跳转入口（服务端 HTTP 302 无感直达）</h2>
      <p>点击下方按钮将由本站服务端直接跳转至 ${escapeHtml(brand.name)} 官网并保留对应参数，无确认弹窗或中间等待页；请以目标站点实时套餐页面显示为准。</p>
      <div class="hero-actions" style="margin-top:14px;margin-bottom:0;">
        <a class="btn btn-primary" href="${escapeHtml(brand.goRoute)}" rel="nofollow noopener">前往品牌官网</a>
        <a class="btn btn-jade" href="${escapeHtml(brand.goRoute)}" rel="nofollow noopener">查看套餐详情</a>
        <a class="btn btn-outline" href="${escapeHtml(brand.goRoute)}" rel="nofollow noopener">官方购买入口</a>
      </div>
    </section>
  `;
}

function renderAiSpotlightHtml(tool) {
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

  return `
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
}

function renderAiDirectoryBody(aiTools) {
  const defaultTool = aiTools[0];
  const tocPills = [
    `<button type="button" class="toc-pill ai-cat-tab" data-tool-id="all" aria-pressed="false">全部 11 类总览</button>`,
    ...aiTools.map(
      (t, idx) =>
        `<a class="toc-pill ai-cat-tab${idx === 0 ? ' is-active' : ''}" href="#tool-${escapeHtml(t.id)}" data-tool-id="${escapeHtml(t.id)}" data-tool-route="${escapeHtml(t.route)}" role="tab" aria-selected="${idx === 0 ? 'true' : 'false'}" aria-controls="aiSpotlightPanel">${escapeHtml(t.name)}</a>`
    )
  ].join('\n');

  const cardsHtml = aiTools
    .map((t, idx) => {
      const articlesMini = (t.featuredArticles || [])
        .map(
          (art) => `<li><a href="${escapeHtml(art.url)}">${escapeHtml(art.id)} · ${escapeHtml(art.title)}</a></li>`
        )
        .join('\n');
      return `<article class="ai-tool-card${idx === 0 ? ' is-highlighted' : ''}" id="tool-${escapeHtml(t.id)}">
        <div class="ai-tool-card-top">
          <span class="badge badge-claret">${escapeHtml(t.category)}</span>
          <a class="ai-inline-link" href="${escapeHtml(t.route)}">独立专题页 &rarr;</a>
        </div>
        <h3><a href="${escapeHtml(t.route)}">${escapeHtml(t.name)}</a></h3>
        <p class="ai-card-tagline">${escapeHtml(t.tagline)}</p>
        <div class="ai-tool-fields">
          <div class="ai-field"><strong>工具定位</strong><p>${escapeHtml(t.positioning)}</p></div>
          <div class="ai-field"><strong>适用人群</strong><p>${escapeHtml(t.audience)}</p></div>
          <div class="ai-field"><strong>功能说明</strong><p>${escapeHtml(t.features)}</p></div>
          <div class="ai-field"><strong>使用流程</strong><p>${escapeHtml(t.workflow)}</p></div>
          <div class="ai-field"><strong>网络连接要求</strong><p>${escapeHtml(t.networkRequirements)}</p></div>
          <div class="ai-field"><strong>常见故障及解决方法</strong><p>${escapeHtml(t.troubleshooting)}</p></div>
        </div>
        <div class="ai-card-articles">
          <strong>推荐深度文章目录（${(t.featuredArticles || []).length} 篇）：</strong>
          <ul>${articlesMini}</ul>
        </div>
        <div class="ai-card-actions">
          <button type="button" class="btn btn-outline ai-card-inspect-btn" data-tool-id="${escapeHtml(t.id)}">在上方详解面板聚焦查看</button>
          <a class="btn btn-primary" href="${escapeHtml(t.route)}">进入 ${escapeHtml(t.name)} 专题页 &rarr;</a>
        </div>
      </article>`;
    })
    .join('\n');

  const safeJson = JSON.stringify(aiTools).replace(/<\//g, '<\\/');

  return `
    <h2 id="sec-1">一、11 类主流 AI 平台与开发工具分类交互导航</h2>
    <p>覆盖通用对话、AI 编程 IDE/CLI、实时学术检索及多模态图像视频语音工具。点击任意分类标签，可直接在下方详情面板定位展开该工具的<strong>详细介绍、独立深度文章目录、常见故障 FAQ 与专题页入口</strong>（支持刷新保留当前分类及浏览器前进/后退历史切换）：</p>
    <div id="aiCategoryBar" class="toc-pills ai-category-bar" role="tablist" aria-label="11类AI平台分类导航">${tocPills}</div>
    <section id="aiSpotlightPanel" class="ai-spotlight-panel" aria-live="polite" data-active-tool="${escapeHtml(defaultTool.id)}">
      ${renderAiSpotlightHtml(defaultTool)}
    </section>
    <h2 id="sec-all-cards" style="margin-top:26px;">二、11 类 AI 平台完整参数对比与直达卡片</h2>
    <p>下方同步保留全部 11 个分类的完整检索卡片，每个分类均配有独立文章目录与专属专题页（<code>/ai-directory/&lt;分类&gt;/</code>）：</p>
    <div class="ai-tool-grid">${cardsHtml}</div>
    <h2 id="sec-2" style="margin-top:26px;">三、AI 专题深度实战长文总库</h2>
    <ul>
      <li><a href="/articles/ai-coding-tools-network-setup-guide/">ChatGPT、Claude、Cursor与Codex网络连通实战：纯净IP分流、HTTP/2与终端代理排障</a></li>
      <li><a href="/articles/ai-multimodal-tools-proxy-optimization/">AI图像、视频与语音工具稳定加速指南：大文件传输、WebSocket保活与区域风控应对</a></li>
      <li><a href="/benchmarks/streaming-4k-and-ai-unlock-check/">流媒体解锁与AI平台访问双兼顾指南（JX-13）</a></li>
      <li><a href="/benchmarks/split-routing-and-dns-leak-defense/">分流规则配置与DNS防泄漏实战（JX-14）</a></li>
    </ul>
    <script id="aiToolsData" type="application/json">${safeJson}</script>
  `;
}

function renderAiCategoryMain(tool, allTools) {
  const switcherLinks = allTools
    .map(
      (t) =>
        `<a class="toc-pill ai-cat-tab${t.id === tool.id ? ' is-active' : ''}" href="${escapeHtml(t.route)}"${t.id === tool.id ? ' aria-current="page"' : ''}>${escapeHtml(t.name)}</a>`
    )
    .join('\n');

  const paragraphsHtml = (tool.summaryParagraphs || [])
    .map((p) => `<p>${escapeHtml(p)}</p>`)
    .join('\n');

  const articlesHtml = (tool.featuredArticles || [])
    .map(
      (art) => `<article class="card">
        <span class="badge badge-neutral">${escapeHtml(art.id)} · 深度文章</span>
        <h3><a href="${escapeHtml(art.url)}">${escapeHtml(art.title)}</a></h3>
        <p>${escapeHtml(art.angle)}</p>
        <div class="card-footer-actions">
          <a class="btn btn-outline" href="${escapeHtml(art.url)}">阅读完整深度正文 &rarr;</a>
        </div>
      </article>`
    )
    .join('\n');

  const relatedHtml = (tool.relatedLinks || [])
    .map(
      (item) => `<li>
        <a href="${escapeHtml(item.url)}">${escapeHtml(item.label)}</a> — ${escapeHtml(item.note)}
      </li>`
    )
    .join('\n');

  return `
    <section class="page-header-card">
      <div class="ai-cat-header-top">
        <span class="badge badge-claret">${escapeHtml(tool.category)}</span>
        <a class="btn btn-outline" href="/ai-directory/">&larr; 返回 AI 工具导航中心</a>
      </div>
      <h1>${escapeHtml(tool.name)} 网络连通策略、独立文章目录与故障排查专题</h1>
      <p>${escapeHtml(tool.tagline)}</p>
    </section>

    <div class="ai-cat-switcher" aria-label="切换其他 AI 工具专题">${switcherLinks}</div>

    <article class="content-article">
      <h2 id="tool-overview">一、${escapeHtml(tool.name)} 工具详细介绍与网络基线</h2>
      ${paragraphsHtml}
      <div class="ai-tool-fields">
        <div class="ai-field"><strong>工具定位</strong><p>${escapeHtml(tool.positioning)}</p></div>
        <div class="ai-field"><strong>适用人群</strong><p>${escapeHtml(tool.audience)}</p></div>
        <div class="ai-field"><strong>功能说明</strong><p>${escapeHtml(tool.features)}</p></div>
        <div class="ai-field"><strong>使用流程</strong><p>${escapeHtml(tool.workflow)}</p></div>
        <div class="ai-field"><strong>网络连接要求</strong><p>${escapeHtml(tool.networkRequirements)}</p></div>
        <div class="ai-field"><strong>常见故障及解决方法</strong><p>${escapeHtml(tool.troubleshooting)}</p></div>
      </div>

      <h2 id="tool-articles" style="margin-top:26px;">二、${escapeHtml(tool.name)} 独立深度文章目录（${(tool.featuredArticles || []).length} 篇）</h2>
      <p>以下文章均为机场精选评测网原创独立长文，涵盖实战分流、DNS 治理与链路选型细节：</p>
      <div class="grid-3">${articlesHtml}</div>

      <h2 id="tool-related" style="margin-top:26px;">三、相关教程与诊断工具入口</h2>
      <ul>${relatedHtml}</ul>
      <div class="hero-actions" style="margin-top:18px;margin-bottom:0;">
        <a class="btn btn-primary" href="/ai-directory/">&larr; 返回 AI 工具导航中心</a>
        <a class="btn btn-outline" href="/ai-directory/#tool-${escapeHtml(tool.id)}">在导航中心打开 ${escapeHtml(tool.name)} 锚点视图</a>
      </div>
    </article>

    ${renderFaqSection(`${tool.name} 专属常见问题 FAQ`, `针对「${tool.name}」使用场景的真实故障排除与选线依据。`, tool.faqs || [])}
  `;
}

function renderClientGuideSections(client) {
  const blocks = client.sections
    .map(
      (sec, idx) => `<h2 id="sec-${idx + 1}">${escapeHtml(sec.heading)}</h2>
      ${sec.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n')}`
    )
    .join('\n');

  return `${blocks}
  <p style="margin-top:18px;">深度专题长文延伸阅读：<a href="${escapeHtml(client.relatedBenchmarkUrl)}">查看对应系统架构专题长文与深度原理</a> · <a href="/clients/">返回六大系统总览</a></p>`;
}

function renderTechArticleCards(list) {
  return `<div class="grid-2">${list
    .map(
      (a) => `<article class="card">
        <span class="badge badge-neutral">${escapeHtml(a.id)} · ${escapeHtml(a.category)}</span>
        <h3><a href="${escapeHtml(a.url)}">${escapeHtml(a.title)}</a></h3>
        <p>${escapeHtml(a.description)}</p>
        <div class="card-footer-actions">
          <a class="btn btn-outline" href="${escapeHtml(a.url)}">阅读完整深度解析</a>
        </div>
      </article>`
    )
    .join('\n')}</div>`;
}

function getChannelPagesData(site, questions, brands, specialArticles, faqsByPath, aiTools, clients, techByChannel, aiArticles) {
  const shandianshu = brands.find((b) => b.id === 'shandianshu') || brands[0];
  const ieplBrands = brands.filter((b) => b.routeType === 'iepl');
  const iplcBrands = brands.filter((b) => b.routeType === 'iplc');
  const budget8And15 = brands.filter((b) => b.price <= 15);

  const rankingRows = brands
    .map((b) => {
      const couponCell = b.hasCoupon ? `<code>${escapeHtml(b.coupon)}</code>` : '待核验/无';
      return `<tr>
        <td><strong>#${escapeHtml(b.displayCode)}</strong></td>
        <td><a href="${escapeHtml(b.detailUrl)}"><strong>${escapeHtml(b.name)}</strong></a></td>
        <td>¥${escapeHtml(b.price)}/月</td>
        <td>${escapeHtml(b.routeDisplay)}</td>
        <td>${escapeHtml(b.protocol)}</td>
        <td>${couponCell}</td>
        <td>待核验</td>
        <td><a href="${escapeHtml(b.detailUrl)}">详情</a> · <a href="${escapeHtml(b.goRoute)}" rel="nofollow noopener">官网</a></td>
      </tr>`;
    })
    .join('\n');

  const pricingRows = [...brands]
    .sort((a, b) => a.price - b.price || a.displayOrder - b.displayOrder)
    .map((b) => {
      const couponCell = b.hasCoupon ? `<code>${escapeHtml(b.coupon)}</code>` : '无公开优惠码';
      return `<tr>
        <td><a href="${escapeHtml(b.detailUrl)}"><strong>${escapeHtml(b.name)}</strong></a></td>
        <td><strong>¥${escapeHtml(b.price)}</strong> / 月起</td>
        <td>${escapeHtml(b.routeDisplay)}</td>
        <td>${couponCell}</td>
        <td>流量额度 / 倍率：待核验</td>
        <td><a href="${escapeHtml(b.detailUrl)}">查看品牌详情</a></td>
      </tr>`;
    })
    .join('\n');

  const reviewCards = brands
    .map(
      (b) => `<article class="card">
        <span class="badge badge-neutral">建档 #${escapeHtml(b.displayCode)} · ¥${escapeHtml(b.price)}/月</span>
        <h3><a href="${escapeHtml(b.detailUrl)}">${escapeHtml(b.name)}</a></h3>
        <p>${escapeHtml(b.routeDisplay)} · ${escapeHtml(b.protocol)} · 实测速率待核验</p>
        <div class="card-footer-actions">
          <a class="btn btn-outline" href="${escapeHtml(b.detailUrl)}">阅读档案</a>
          <a class="btn btn-primary" href="${escapeHtml(b.goRoute)}" rel="nofollow noopener">查看套餐详情</a>
        </div>
      </article>`
    )
    .join('\n');

  const clientPages = clients.map((c) => ({
    path: c.path,
    breadcrumb: `${c.name} 配置实操`,
    badge: c.badge,
    title: c.title,
    description: c.description,
    faqs: faqsByPath[c.path] || [],
    faqTitle: `10. ${c.name} 客户端配置常见问题 FAQ`,
    rightRailHtml: buildClientRightRail(c, clients),
    sections: [
      {
        h2: '',
        rawHtml: renderClientGuideSections(c)
      }
    ]
  }));

  const allChannelFaqs = Object.entries(faqsByPath).flatMap(([p, list]) =>
    list.map((item) => ({ path: p, ...item }))
  );

  return [
    {
      path: '/directory/',
      breadcrumb: '23家机场评测名录',
      badge: '全量 23 家名录 · 锁定展示顺序',
      title: '23 家机场评测名录与实时筛选目录',
      description: '完整收录 23 家建档品牌独立机场评测档案（按锁定展示顺序 #01–#23 排列），支持按价位档、IEPL/IPLC 线路与优惠码实时筛选。',
      extraScripts: ['/js/filter.js'],
      faqs: faqsByPath['/directory/'] || [],
      faqTitle: '品牌名录筛选与参数核对 FAQ',
      sections: [
        {
          h2: '一、按价格带与线路快速筛选',
          body: `
            <div id="brandFilterBar" class="filter-bar" role="group" aria-label="品牌筛选条件">
              <button class="filter-btn is-active" type="button" data-filter="all" aria-pressed="true">全部 23 家</button>
              <button class="filter-btn" type="button" data-filter="entry8" aria-pressed="false">¥8 入门档 (6家)</button>
              <button class="filter-btn" type="button" data-filter="mid15_18" aria-pressed="false">¥15–¥18 档 (4家)</button>
              <button class="filter-btn" type="button" data-filter="mid20_22" aria-pressed="false">¥20–¥22 档 (6家)</button>
              <button class="filter-btn" type="button" data-filter="high24_30" aria-pressed="false">¥24–¥30 档 (7家)</button>
              <button class="filter-btn" type="button" data-filter="iepl" aria-pressed="false">IEPL 线路 (${ieplBrands.length}家)</button>
              <button class="filter-btn" type="button" data-filter="iplc" aria-pressed="false">IPLC 专线 (${iplcBrands.length}家)</button>
              <button class="filter-btn" type="button" data-filter="coupon" aria-pressed="false">有公开优惠码</button>
            </div>
            <p id="brandFilterCount" class="filter-count">当前显示 23 / 23 家建档品牌</p>
            <div id="brandDirectoryGrid" class="brand-grid">
              ${brands.map(renderUniformBrandCard).join('\n')}
            </div>
          `
        }
      ]
    },
    {
      path: '/reviews/',
      breadcrumb: '2027机场综合评鉴',
      badge: '年度评鉴 · 2027',
      title: '2027机场推荐、2027梯子推荐与 23 家品牌综合评鉴中心',
      description: '面向2027机场推荐与2027梯子推荐场景的客观评鉴中心，完整提供 23 家建档品牌档案入口与已核实参数说明。',
      sections: [
        {
          h2: '一、四维评鉴权重说明',
          body: '<p>本站 2027 年度评鉴围绕四个可验证维度展开：晚高峰跨网连续性（35%）、传输协议与客户端生态兼容度（25%）、倍率折算后真实流量单价（25%）、工单与条款透明度（15%）。未实测品牌均标注为待核验。</p>'
        },
        {
          h2: '二、23 家品牌评测档案索引（按锁定展示顺序）',
          body: `<div class="brand-grid">${reviewCards}</div>`
        },
        {
          h2: '三、核心必读评鉴与选型长文',
          body: `<ul><li><a href="${questions[0].url}">${escapeHtml(questions[0].title)}</a></li><li><a href="${questions[1].url}">${escapeHtml(questions[1].title)}</a></li><li><a href="${questions[2].url}">${escapeHtml(questions[2].title)}</a></li><li><a href="/articles/fast-and-stable-proxy-2027-selection/">2027高速梯子与稳定梯子推荐准则（A-07）</a></li><li><a href="/articles/which-proxy-is-better-decision-matrix/">梯子哪个好？四大场景选型决策矩阵（A-08）</a></li></ul>`
        }
      ]
    },
    {
      path: '/rankings/',
      breadcrumb: '独立机场排行与对比',
      badge: '独立对比频道 · 23家全表',
      title: '独立机场排行与 23 家多维客观对比参照',
      description: '机场排行与机场排名独立专题页，按锁定展示顺序呈现全部 23 家价格、线路、VLESS 协议及待核验实测状态。',
      sections: [
        {
          h2: '一、排行维度、数据来源与商业披露说明',
          body: `<p><strong>评价维度：</strong>起步月付价位、标称线路架构、VLESS 协议支持、公开优惠码与待核验实测状态。<br><strong>数据来源：</strong>统一数据层 <code>src/data/services.json</code> 与锁定展示序 <code>src/data/display-order.json</code>（最近更新：${escapeHtml(site.updatedAt)}）。<br><strong>披露声明：</strong>展示顺序按建档配置固定排列，不代表主观实测第一名；商业推广跳转由服务端 <code>/go/&lt;id&gt;</code> 处理。</p>`
        },
        {
          h2: '二、23 家建档品牌全表对照',
          body: `<div class="table-wrap"><table><thead><tr><th>建档序</th><th>品牌</th><th>起步价</th><th>标称线路</th><th>协议</th><th>优惠码</th><th>晚高峰实测</th><th>直达入口</th></tr></thead><tbody>${rankingRows}</tbody></table></div>`
        }
      ]
    },
    {
      path: '/pricing-guide/',
      breadcrumb: '套餐定价与性价比标尺',
      badge: '价格研究 · 23家对比',
      title: '机场价格对比与 23 家套餐性价比标尺',
      description: '基于 23 家真实起步价（¥8 至 ¥30）对比真实单价、16 家公开优惠码与流量倍率陷阱。',
      faqs: faqsByPath['/pricing-guide/'] || [],
      faqTitle: '机场套餐定价与优惠码 FAQ',
      sections: [
        {
          h2: '一、真实单价核算公式',
          body: '<p>真实每 GB 成本 = 套餐月费 ÷（标称月流量 ÷ 常用主力节点平均倍率）。若某套餐标称 150GB 但主力专线节点采用 3x 倍率，则有效额度仅为 50GB。</p>'
        },
        {
          h2: '二、23 家建档品牌起步价与优惠码速查表（按价格升序）',
          body: `<div class="table-wrap"><table><thead><tr><th>品牌名称</th><th>起步价位</th><th>线路架构</th><th>公开优惠码</th><th>配额核验状态</th><th>详情页</th></tr></thead><tbody>${pricingRows}</tbody></table></div>`
        },
        {
          h2: '三、关联价格与优惠码深度文章',
          body: `<ul><li><a href="${questions[7].url}">${escapeHtml(questions[7].title)}</a></li><li><a href="${questions[10].url}">${escapeHtml(questions[10].title)}</a></li><li><a href="/articles/airport-coupon-codes-and-billing-audit/">机场优惠码与月付/年付核验实务：16家公开优惠码边界辨析（A-09）</a></li></ul>`
        }
      ]
    },
    {
      path: '/budget-tiers/',
      breadcrumb: '免费、一元与高性价比专刊',
      badge: '低价与试错专刊 · 8篇专题长文',
      title: '免费机场、一元机场、一分机场与便宜机场专刊总览',
      description: '集中评测免费、一元、一分体验与高性价比便宜机场的实际限制、风险边界与适用场景，每类均配备 2 篇完整长文。',
      rightRailHtml: buildRightRailHtml({
        toc: [
          { label: '一、四大重点低价专题直达', href: '#sec-1' },
          { label: '二、四大低价档位横向对照表', href: '#sec-2' },
          { label: '三、低价试错购前四项核查清单', href: '#sec-3' }
        ],
        clients: OS_RECOMMENDED_CLIENTS.windows,
        faults: [
          { symptom: '试用套餐转正后价格暴涨', fix: '结算前先查清正价档位区间及是否捆绑自动续费协议。' },
          { symptom: '标称大流量但数天便提示耗尽', fix: '查核节点倍率标记，同时确保客户端处于规则分流模式。' },
          { symptom: '免费订阅导入两天即全线超时', fix: '公共订阅极易因刷号耗尽而失效，勿将其用于核心工作。' }
        ],
        tutorials: [
          { label: 'Windows 规则分流防跑流教程', url: '/clients/windows/' },
          { label: 'Android 分应用绕过设置', url: '/clients/android/' },
          { label: 'iOS 规则精简省流实操', url: '/clients/ios/' }
        ],
        techArticles: [
          { label: '真实每 GB 单价与倍率折算（JX-08）', url: '/benchmarks/budget-airport-price-per-gb-model/' },
          { label: '免费节点隐私与安全边界（JX-09）', url: '/benchmarks/free-airport-security-and-limits/' },
          { label: '8–15 元建档 9 家实录（A-06）', url: '/articles/cheap-airport-8-to-15-yuan-tier-audit/' }
        ]
      }),
      sections: [
        {
          id: 'sec-1',
          h2: '一、四大重点低价专题直达（每类均含 2 篇完整长文）',
          body: '<div class="grid-2"><div class="card"><h3><a href="/budget-tiers/free/">免费机场专题（2篇）</a></h3><p>公共节点存活周期、带宽争抢与隐私安全红线。</p></div><div class="card"><h3><a href="/budget-tiers/one-yuan/">一元机场专题（2篇）</a></h3><p>低价月付限速阈值、备用容灾配置与续费落差。</p></div><div class="card"><h3><a href="/budget-tiers/one-cent/">一分机场专题（2篇）</a></h3><p>体验活动防刷规则、自动续费识别与转正过渡。</p></div><div class="card"><h3><a href="/budget-tiers/cheap/">便宜机场专题（2篇）</a></h3><p>8–15 元 9 家建档样本参数对照与倍率核算。</p></div></div>'
        },
        {
          id: 'sec-2',
          h2: '二、四大低价档位横向对照表',
          body: '<div class="table-wrap"><table><thead><tr><th>档位类型</th><th>典型成本与门槛</th><th>核心限制与风险</th><th>适用人群与边界</th><th>深入专题</th></tr></thead><tbody><tr><td><strong>免费机场</strong></td><td>¥0 / 公益或采集节点</td><td>无带宽 SLA、极短存活期、未知出口隐私审计风险</td><td>仅限临时应急检索；严禁登录网银、主邮箱及支付后台</td><td><a href="/budget-tiers/free/">查看 2 篇长文</a></td></tr><tr><td><strong>一元机场</strong></td><td>¥1 / 月起（分首月引流与常态直连）</td><td>单线公网直连居多、1–2 台设备限制、高峰降速、高分享 IP 易风控</td><td>适合极低频查资料或作为主力断线后的第二备用订阅</td><td><a href="/budget-tiers/one-yuan/">查看 2 篇长文</a></td></tr><tr><td><strong>一分机场</strong></td><td>¥0.01 象征性防刷验证</td><td>有效期 12–72 小时、流量仅数 GB、部分独立低优先级体验池、免密代扣隐患</td><td>用于购买正价前测试本地校园网或窄带第一跳握手连通性</td><td><a href="/budget-tiers/one-cent/">查看 2 篇长文</a></td></tr><tr><td><strong>便宜机场（¥8–¥15）</strong></td><td>¥8–¥15 / 月（名录建档 9 家）</td><td>需按官网核实基础流量总额、节点倍率与并发数（当前待核验）</td><td>预算敏感且需要独立鉴权、支持 VLESS 协议的入门主力用户</td><td><a href="/budget-tiers/cheap/">查看 2 篇长文</a></td></tr></tbody></table></div>'
        },
        {
          id: 'sec-3',
          h2: '三、低价试错购前四项核查清单',
          body: '<ol><li><strong>核实续费周期条款：</strong>明确优惠是否仅限首月或是否隐藏连续包月自动扣款协议，支付后及时检查钱包免密授权记录。</li><li><strong>用公式估算真实单价：</strong>以官网实际标明的基础流量除以主力节点倍率，避免被 3x–5x 倍率导致有效流量缩水。</li><li><strong>确认支持开源通用客户端：</strong>确保所购订阅可直接导入 Clash Verge Rev、v2rayN、Shadowrocket 等开源客户端，拒绝来源不明的闭源安装包。</li><li><strong>以单月预算起步验证晚高峰：</strong>哪怕提供年付大额折扣，首次尝试陌生品牌仍应坚持月付先测一周晚上 20:00–23:30 连续可用性。</li></ol>'
        }
      ]
    },
    {
      path: '/budget-tiers/free/',
      breadcrumb: '免费机场专题',
      badge: '免费机场专题 · 2篇深度长文',
      title: '免费机场专题：公共节点可用率与隐私安全红线',
      description: '客观解析免费机场及公益节点的真实稳定性、带宽争抢现象以及切勿登录敏感账号的安全原则。',
      faqs: faqsByPath['/budget-tiers/free/'] || [],
      faqTitle: '免费机场常见疑问与安全边界 FAQ',
      sections: [
        {
          h2: '一、免费节点的使用禁区与核心结论',
          body: '<p>免费节点因缺乏稳定带宽预算与运维保障，普遍存在高峰拥塞和短周期失效；严禁在未知运营方的免费出口下登录网银、主邮箱及工作后台，也绝不安装来历不明的定制软件。</p>'
        },
        {
          h2: '二、本专题 2 篇完整深度研究长文',
          body: '<div class="grid-2"><div class="card"><span class="badge badge-terracotta">第 1 篇 (JX-09)</span><h3><a href="/benchmarks/free-airport-security-and-limits/">免费机场到底能不能长期用？公共节点带宽争抢、流量审计与隐私边界全景评测</a></h3><p>系统剖析公共节点可用率天花板、明文/元数据审计风险及合规低成本替代方案。</p></div><div class="card"><span class="badge badge-terracotta">第 2 篇 (A-01)</span><h3><a href="/articles/free-airport-node-sources-and-privacy-audit/">免费机场节点都从哪来？公共订阅的带宽争抢、流量审计与隐私风险深析</a></h3><p>拆解三类真实供给渠道、拥塞雪崩机制及四层客户端安全隔离操作。</p></div></div>'
        }
      ]
    },
    {
      path: '/budget-tiers/one-yuan/',
      breadcrumb: '一元机场专题',
      badge: '一元机场专题 · 2篇深度长文',
      title: '一元机场专题：低价试错、限速阈值与备用容灾配置',
      description: '拆解一元机场套餐的真实带宽、节点倍率与风控策略，指导用户将其合理定位为轻量备用线路。',
      faqs: faqsByPath['/budget-tiers/one-yuan/'] || [],
      faqTitle: '一元机场试错与备用 FAQ',
      sections: [
        {
          h2: '一、一元档位的理性定位',
          body: '<p>选购前重点核查是否属于仅限首月一元的引流优惠、单端口速率上限以及是否直接支持开源客户端，建议将其定位为第二备用容灾线路而非高强度办公主力。</p>'
        },
        {
          h2: '二、本专题 2 篇完整深度研究长文',
          body: '<div class="grid-2"><div class="card"><span class="badge badge-claret">第 1 篇 (A-02)</span><h3><a href="/articles/one-yuan-airport-bandwidth-and-quota-reality/">一元机场真实成本与限速边界拆解：低价月付的流量额度、设备数与续费落差</a></h3><p>深度拆解一元商业模型的流量限额、设备并发与不适用重度 AI 场景的原因。</p></div><div class="card"><span class="badge badge-claret">第 2 篇 (A-03)</span><h3><a href="/articles/one-yuan-airport-backup-configuration-guide/">一元机场适合当备用梯子吗？双订阅容灾分流、防超扣流量与购前核验手册</a></h3><p>演示如何在客户端配置主备异构订阅、防流量偷跑与每月十秒备线存活演练。</p></div></div><p style="margin-top:12px;">交叉延伸：<a href="/benchmarks/one-yuan-one-cent-trial-guide/">一元机场与一分机场综合风控核验（JX-10）</a></p>'
        }
      ]
    },
    {
      path: '/budget-tiers/one-cent/',
      breadcrumb: '一分机场专题',
      badge: '一分机场专题 · 2篇深度长文',
      title: '一分机场专题：体验活动规则、自动续费识别与转正过渡',
      description: '辨析一分钱试用活动背后的注册绑定限制、体验流量上限以及转正续费后的真实套餐价格。',
      faqs: faqsByPath['/budget-tiers/one-cent/'] || [],
      faqTitle: '一分机场体验活动常见疑问 FAQ',
      sections: [
        {
          h2: '一、试用活动三项核对',
          body: '<p>一、确认是否绑定默认免密续费；二、核对试用有效期与专用测试池隔离情况；三、评估正价月付是否仍在个人预算之内。</p>'
        },
        {
          h2: '二、本专题 2 篇完整深度研究长文',
          body: '<div class="grid-2"><div class="card"><span class="badge badge-neutral">第 1 篇 (A-04)</span><h3><a href="/articles/one-cent-airport-trial-verification-rules/">一分机场体验活动深度核验：新号风控、自动续费陷阱与限时流量的真实条件</a></h3><p>拆解 0.01 元防刷门槛背后的限时额度限制及如何避免自动转正扣款。</p></div><div class="card"><span class="badge badge-neutral">第 2 篇 (A-05)</span><h3><a href="/articles/one-cent-airport-vs-monthly-paid-plans/">一分机场试用与常规月付机场差在哪？从短期测速到正式选型的过渡策略</a></h3><p>对比短期体验与完整单月周期的样本差异，提供平滑转正验收法。</p></div></div><p style="margin-top:12px;">交叉延伸：<a href="/benchmarks/one-yuan-one-cent-trial-guide/">一元机场与一分机场综合风控核验（JX-10）</a></p>'
        }
      ]
    },
    {
      path: '/budget-tiers/cheap/',
      breadcrumb: '便宜机场专题',
      badge: '便宜机场专题 · 2篇长文 + 9家样本',
      title: '便宜机场与便宜梯子推荐：8–15 元建档品牌汇总',
      description: '汇总 23 家名录中起步价位于 ¥8 至 ¥15 的低门槛品牌，结合 2 篇深度文章教用户精准核算折算倍率后的真实单价。',
      faqs: faqsByPath['/budget-tiers/cheap/'] || [],
      faqTitle: '便宜机场选购与省流量 FAQ',
      sections: [
        {
          h2: '一、本专题 2 篇完整深度研究长文',
          body: '<div class="grid-2"><div class="card"><span class="badge badge-jade">第 1 篇 (JX-08)</span><h3><a href="/benchmarks/budget-airport-price-per-gb-model/">便宜机场和便宜梯子怎么算真实单价？折算流量倍率、重置日与并发上限后的账单真相</a></h3><p>提供标准每 GB 折算公式与按量流量包对比模型。</p></div><div class="card"><span class="badge badge-jade">第 2 篇 (A-06)</span><h3><a href="/articles/cheap-airport-8-to-15-yuan-tier-audit/">便宜机场与便宜梯子选购实录：8元至15元档位9家建档样本的参数对照与核验法</a></h3><p>逐一盘点名录中 ¥8 六家与 ¥15 三家的真实协议、优惠码与待核验界限。</p></div></div>'
        },
        {
          h2: '二、¥8–¥15 起步价位建档品牌（按锁定展示顺序）',
          body: renderBrandListInline(budget8And15)
        }
      ]
    },
    {
      path: '/tech-lab/',
      breadcrumb: '传输与线路技术专题',
      badge: '技术实验室',
      title: '传输架构与跨境线路技术实验室',
      description: '系统整理 IEPL、IPLC 专线原理、VLESS+Reality 协议架构与晚高峰测速稳态研究。',
      rightRailHtml: buildRightRailHtml({
        toc: [
          { label: '一、技术研究子频道', href: '#sec-1' },
          { label: '二、主流线路架构与传输协议对照表', href: '#sec-2' },
          { label: '三、四大技术频道 32 篇深度解析文章索引', href: '#sec-3' }
        ],
        clients: OS_RECOMMENDED_CLIENTS.windows,
        faults: [
          { symptom: '专线和普通中转难以肉眼分辨', fix: '用路由追踪核查跨省/跨海跳数与晚九点丢包曲线。' },
          { symptom: '导入订阅后部分新协议节点缺失', fix: '升级客户端内核至最新版 mihomo 或 sing-box 1.8+。' },
          { symptom: '多地测速跑分一致但 4K 起播缓慢', fix: '放弃多线程峰值图，改用单线程大文件下载验证首帧耗时。' }
        ],
        tutorials: [
          { label: 'Windows 实操配置教程', url: '/clients/windows/' },
          { label: 'macOS 实操配置教程', url: '/clients/macos/' },
          { label: 'Linux CLI 与透明代理教程', url: '/clients/linux/' }
        ],
        techArticles: [
          { label: '专线机场与普通中转辨别方法（JX-04）', url: '/benchmarks/dedicated-line-airport-identification/' },
          { label: 'IEPL 专线实际体验分析（JX-05）', url: '/benchmarks/iepl-layer2-sla-and-peering/' },
          { label: 'VLESS + Reality 深度解析（JX-07）', url: '/benchmarks/vless-reality-deployment-audit/' }
        ],
        relatedArticles: [
          { label: '23 家建档名录按线路筛选', url: '/directory/' },
          { label: '链路诊断工具箱', url: '/tools/diagnostics/' }
        ]
      }),
      sections: [
        {
          id: 'sec-1',
          h2: '一、技术研究子频道',
          body: '<div class="grid-2"><div class="card"><h3><a href="/tech-lab/iepl/">IEPL 专线深度解析</a></h3><p>二层以太网透传与晚高峰抖动抑制（含 ' + ieplBrands.length + ' 家对应品牌 + 8 篇技术专文）。</p></div><div class="card"><h3><a href="/tech-lab/iplc/">IPLC 独享电路解析</a></h3><p>点到点专有电路的溢价临界点（含 ' + iplcBrands.length + ' 家对应品牌 + 8 篇技术专文）。</p></div><div class="card"><h3><a href="/tech-lab/vless-reality/">VLESS 与 Reality 协议解析</a></h3><p>轻量化协议头与全部 23 家 VLESS 生态兼容性（+ 8 篇协议深析）。</p></div><div class="card"><h3><a href="/tech-lab/speed-stability/">跨境测速与稳态基准</a></h3><p>单线程持续吞吐与丢包方差评测（+ 8 篇实测基准教程）。</p></div></div>'
        },
        {
          id: 'sec-2',
          h2: '二、主流线路架构与传输协议对照表',
          body: '<div class="table-wrap"><table><thead><tr><th>技术层级 / 分类</th><th>代表方案</th><th>传输原理与核心特征</th><th>适用场景与建档分布</th></tr></thead><tbody><tr><td><strong>国际以太网专线</strong></td><td>IEPL / 内网专线</td><td>二层以太网透传机制，国内多线入口接入后走专有跨海通道直达落地，绕开常规国际出口公网排队拥塞</td><td>晚高峰 4K 观影、AI 日常办公与均衡性价比选型；名录含 ' + ieplBrands.length + ' 家标称品牌</td></tr><tr><td><strong>独享出租电路</strong></td><td>IPLC 专线</td><td>点到点私有国际电路架构，抗公网抖动能力强、链路路径相对固定，对底层租赁带宽预算要求更高</td><td>持续远程 SSH 开发、高频协同与高预算稳定性诉求；名录含 ' + iplcBrands.length + ' 家标称品牌</td></tr><tr><td><strong>现代传输协议</strong></td><td>VLESS + Reality</td><td>去除冗余协议头加密，并可在启用 Reality 时借用外部目标站点正常 TLS 指纹减少主动探测识别风险</td><td>全库 23 家建档品牌已全面兼容 VLESS，需搭配新版 mihomo / sing-box / Xray 内核</td></tr><tr><td><strong>传统与 QUIC 协议</strong></td><td>Trojan / Hysteria2</td><td>Trojan 依托标准 TLS 端口，Hysteria2 基于 UDP QUIC 在高丢包弱网环境改善单流拥塞恢复能力</td><td>校园网、移动复杂无线切换场景常作为备选连接方案（具体支持情况以各官网实时节点为准）</td></tr></tbody></table></div>'
        },
        {
          id: 'sec-3',
          h2: '三、四大技术频道 32 篇深度解析文章索引',
          body: `
            <p>以下 32 篇技术专题文章均为独立 URL 原创长文，逐篇拆解专线机理、协议握手排错与本地可复现测速方案：</p>
            <h3>IEPL 专线深度解析（8 篇）</h3>
            <ul>${techByChannel.iepl.map((a) => `<li><strong>${escapeHtml(a.id)}</strong> <a href="${escapeHtml(a.url)}">${escapeHtml(a.title)}</a></li>`).join('')}</ul>
            <h3>IPLC 独享电路解析（8 篇）</h3>
            <ul>${techByChannel.iplc.map((a) => `<li><strong>${escapeHtml(a.id)}</strong> <a href="${escapeHtml(a.url)}">${escapeHtml(a.title)}</a></li>`).join('')}</ul>
            <h3>VLESS 与 Reality 协议解析（8 篇）</h3>
            <ul>${techByChannel.vless.map((a) => `<li><strong>${escapeHtml(a.id)}</strong> <a href="${escapeHtml(a.url)}">${escapeHtml(a.title)}</a></li>`).join('')}</ul>
            <h3>跨境测速与稳态基准（8 篇）</h3>
            <ul>${techByChannel.speed.map((a) => `<li><strong>${escapeHtml(a.id)}</strong> <a href="${escapeHtml(a.url)}">${escapeHtml(a.title)}</a></li>`).join('')}</ul>
          `
        }
      ]
    },
    {
      path: '/tech-lab/iepl/',
      breadcrumb: 'IEPL 专线深度解析',
      badge: `专线架构 · ${ieplBrands.length}家标称 IEPL`,
      title: 'IEPL 国际以太网专线深度解析与对应品牌',
      description: '详解 IEPL 内网专线的二层封装特性，并汇总名录中标称 IEPL 线路的品牌档案入口。',
      faqs: faqsByPath['/tech-lab/iepl/'] || [],
      faqTitle: 'IEPL 专线技术常见疑问 FAQ',
      rightRailHtml: buildRightRailHtml({
        toc: [
          { label: '一、为什么 IEPL 在晚高峰更具稳定性优势', href: '#sec-1' },
          { label: `二、标称 IEPL 路线的建档品牌（${ieplBrands.length}家）`, href: '#sec-2' },
          { label: '三、IEPL 专线深度解析专题长文（8 篇）', href: '#sec-3' },
          { label: 'IEPL 专线技术常见疑问 FAQ', href: '#page-faq' }
        ],
        clients: OS_RECOMMENDED_CLIENTS.windows,
        faults: [
          { symptom: '标称 IEPL 但晚高峰仍有较高延迟', fix: '排查国内第一跳是否跨网绕远或本地 Wi-Fi 无线信道干扰。' },
          { symptom: '部分专线节点流量扣费格外快', fix: '购前核对面板针对核心港日专线节点标注的 1.5x–3x 倍率。' },
          { symptom: '国内入口维护时节点短暂失联', fix: '更新订阅获取新入口或临时切至异构备用订阅兜底。' }
        ],
        tutorials: [
          { label: 'Windows 客户端配置实操', url: '/clients/windows/' },
          { label: 'macOS 客户端配置实操', url: '/clients/macos/' },
          { label: 'iOS 客户端规则瘦身实操', url: '/clients/ios/' }
        ],
        techArticles: [
          { label: 'IEPL 是什么？工作原理与应用场景（IEPL-01）', url: '/tech-lab/iepl/what-is-iepl-architecture/' },
          { label: 'IEPL 和 IPLC 的架构与选购对比（IEPL-02）', url: '/tech-lab/iepl/iepl-vs-iplc-comparison/' },
          { label: '如何验证机场宣传的 IEPL 真伪（IEPL-06）', url: '/tech-lab/iepl/how-to-verify-real-iepl-airport/' }
        ]
      }),
      sections: [
        {
          id: 'sec-1',
          h2: '一、为什么 IEPL 在晚高峰更具稳定性优势',
          body: '<p>IEPL 通过运营商预留的国际以太网电路转发跨境中段流量，有效规避常规公网出口排队丢包。</p><p>关联长文：<a href="/benchmarks/iepl-layer2-sla-and-peering/">IEPL专线在实际体验中强在哪？（JX-05）</a> · <a href="/benchmarks/dedicated-line-airport-identification/">真假专线鉴别法（JX-04）</a></p>'
        },
        {
          id: 'sec-2',
          h2: `二、数据层标称 IEPL 路线的建档品牌（${ieplBrands.length}家）`,
          body: renderBrandListInline(ieplBrands)
        },
        {
          id: 'sec-3',
          h2: '三、IEPL 专线深度解析专题长文（8 篇）',
          body: renderTechArticleCards(techByChannel.iepl)
        }
      ]
    },
    {
      path: '/tech-lab/iplc/',
      breadcrumb: 'IPLC 独享电路解析',
      badge: `专线架构 · ${iplcBrands.length}家标称 IPLC`,
      title: 'IPLC 国际私用出租电路解析与对应品牌',
      description: '对比 IPLC 与 IEPL 的电路结构差异与成本门槛，并列出名录中标称 IPLC专线的品牌档案。',
      faqs: faqsByPath['/tech-lab/iplc/'] || [],
      faqTitle: 'IPLC 独享电路常见疑问 FAQ',
      rightRailHtml: buildRightRailHtml({
        toc: [
          { label: '一、IPLC 的成本结构与适用场景', href: '#sec-1' },
          { label: `二、标称 IPLC 专线的建档品牌（${iplcBrands.length}家）`, href: '#sec-2' },
          { label: '三、IPLC 独享电路解析专题长文（8 篇）', href: '#sec-3' },
          { label: 'IPLC 独享电路常见疑问 FAQ', href: '#page-faq' }
        ],
        clients: OS_RECOMMENDED_CLIENTS.macos,
        faults: [
          { symptom: '点对点专线依然无法打开 ChatGPT', fix: '跨境电路不影响落地出口 IP 纯净度，需固定绑定非港 AI 节点。' },
          { symptom: '高价档位流量配额消耗超预期', fix: '检查客户端是否处于全局模式及核查节点倍率扣费规则。' },
          { symptom: 'SSH 远程会话在切网时中断', fix: '开启 Client TUN 保活并将终端长连接超时心跳间隔调短。' }
        ],
        tutorials: [
          { label: 'macOS 客户端稳态调优', url: '/clients/macos/' },
          { label: 'Linux 服务器透明代理配置', url: '/clients/linux/' },
          { label: 'Windows 客户端 TUN 配置', url: '/clients/windows/' }
        ],
        techArticles: [
          { label: 'IPLC 国际私人租用电路技术详解（IPLC-01）', url: '/tech-lab/iplc/what-is-iplc-private-circuit/' },
          { label: 'IPLC 是否等于个人独享带宽？（IPLC-03）', url: '/tech-lab/iplc/does-iplc-mean-dedicated-bandwidth/' },
          { label: 'IPLC 线路五步完整测试实操（IPLC-06）', url: '/tech-lab/iplc/how-to-test-iplc-step-by-step/' }
        ]
      }),
      sections: [
        {
          id: 'sec-1',
          h2: '一、IPLC 的成本结构与适用场景',
          body: '<p>独享国际电路成本显著高于常规中转，对普通个人用户而言需权衡实际业务收益。</p><p>关联长文：<a href="/benchmarks/iplc-private-circuit-scenarios/">IPLC专线值得额外付溢价吗？（JX-06）</a> · <a href="/benchmarks/dedicated-line-airport-identification/">真假专线鉴别法（JX-04）</a></p>'
        },
        {
          id: 'sec-2',
          h2: `二、数据层标称 IPLC 专线的建档品牌（${iplcBrands.length}家）`,
          body: renderBrandListInline(iplcBrands)
        },
        {
          id: 'sec-3',
          h2: '三、IPLC 独享电路解析专题长文（8 篇）',
          body: renderTechArticleCards(techByChannel.iplc)
        }
      ]
    },
    {
      path: '/tech-lab/vless-reality/',
      breadcrumb: 'VLESS 与 Reality 协议解析',
      badge: '现代传输协议 · 全库 23 家支持 VLESS',
      title: 'VLESS 与 Reality 协议技术解析与兼容指南',
      description: '剖析 VLESS 去冗余加密设计与 Reality 借用外部目标站点 TLS 指纹的抗探测原理。',
      faqs: faqsByPath['/tech-lab/vless-reality/'] || [],
      faqTitle: 'VLESS 与 Reality 协议常见疑问 FAQ',
      rightRailHtml: buildRightRailHtml({
        toc: [
          { label: '一、内核升级与全库兼容检查', href: '#sec-1' },
          { label: '二、VLESS 与 Reality 协议解析专题长文（8 篇）', href: '#sec-2' },
          { label: 'VLESS 与 Reality 协议常见疑问 FAQ', href: '#page-faq' }
        ],
        clients: OS_RECOMMENDED_CLIENTS.windows,
        faults: [
          { symptom: '导入订阅后不显示 VLESS 节点', fix: '淘汰停更旧客户端，升级至支持 mihomo/sing-box/Xray 的新端。' },
          { symptom: 'Reality 握手失败且报证书验证错', fix: '立刻检查设备系统时间误差并同步网络时钟，确认端口未被封锁。' },
          { symptom: '移动网切换基站后节点短暂假死', fix: '开启客户端网络切换自动重连，必要时启用多路备用协议节点。' }
        ],
        tutorials: [
          { label: 'Windows 客户端安装与内核核验', url: '/clients/windows/' },
          { label: 'iOS Shadowrocket / Stash 兼容配置', url: '/clients/ios/' },
          { label: 'Android Clash Meta / v2rayNG 配置', url: '/clients/android/' }
        ],
        techArticles: [
          { label: 'VLESS 协议原理与核心优势（VLESS-01）', url: '/tech-lab/vless-reality/what-is-vless-protocol/' },
          { label: 'VLESS Reality 回落指纹深度拆解（VLESS-04）', url: '/tech-lab/vless-reality/what-is-vless-reality/' },
          { label: 'Xray-core 与 sing-box 配置对照（VLESS-06）', url: '/tech-lab/vless-reality/xray-core-and-sing-box-vless-guide/' }
        ]
      }),
      sections: [
        {
          id: 'sec-1',
          h2: '一、内核升级与全库兼容检查',
          body: '<p>本次建档的全部 23 家品牌均确认支持 <strong>VLESS</strong> 协议。使用前请确保本地客户端运行最新版 mihomo、sing-box 或 Xray-core 内核。</p><p>关联长文：<a href="/benchmarks/vless-reality-deployment-audit/">VLESS加Reality为什么成为主流标配？（JX-07）</a> · <a href="/directory/">查看 23 家完整名录</a></p>'
        },
        {
          id: 'sec-2',
          h2: '二、VLESS 与 Reality 协议解析专题长文（8 篇）',
          body: renderTechArticleCards(techByChannel.vless)
        }
      ]
    },
    {
      path: '/tech-lab/speed-stability/',
      breadcrumb: '跨境测速与稳态基准',
      badge: '实测方法论',
      title: '跨境测速指标与晚高峰稳态评估基准',
      description: '区分多线程峰值带宽、单线程持续传输速率与 4K 起播首帧时间，建立客观测速认知。',
      rightRailHtml: buildRightRailHtml({
        toc: [
          { label: '一、建立可复现的本地自测流程', href: '#sec-1' },
          { label: '二、四项核心客观测速与稳态评价指标', href: '#sec-2' },
          { label: '三、跨境测速与稳态基准专题长文（8 篇）', href: '#sec-3' }
        ],
        clients: OS_RECOMMENDED_CLIENTS.macos,
        faults: [
          { symptom: 'Speedtest 五百兆但看视频卡顿', fix: '并发多线程掩盖了单连接拥塞，改测晚九点单流下载连续曲线。' },
          { symptom: '全节点一键测速迅速吃光流量', fix: '全量跑分消耗极高（高倍率更甚），每次仅抽检常用的 2–3 节点。' },
          { symptom: '所有节点均锁死在九十兆上限', fix: '先排除本地百兆老旧网线或路由器 2.4GHz Wi-Fi 无线瓶颈。' }
        ],
        tutorials: [
          { label: 'Windows 本地性能调优', url: '/clients/windows/' },
          { label: 'macOS Apple Silicon 原生性能', url: '/clients/macos/' },
          { label: 'iPadOS 大屏流媒体规则优化', url: '/clients/ipados/' }
        ],
        techArticles: [
          { label: '跨境网络完整本地测试流程（SPEED-01）', url: '/tech-lab/speed-stability/how-to-test-cross-border-network-speed/' },
          { label: '晚高峰拥堵分层排查法（SPEED-04）', url: '/tech-lab/speed-stability/peak-hour-congestion-diagnosis/' },
          { label: '建立长期稳定性评测基准标准（SPEED-08）', url: '/tech-lab/speed-stability/long-term-airport-stability-benchmark-standard/' }
        ]
      }),
      sections: [
        {
          id: 'sec-1',
          h2: '一、建立可复现的本地自测流程',
          body: '<p>在 20:00–23:30 晚高峰窗口下，脱离本地宽带运营商谈速度没有意义。应在同一台终端设备上关闭大流量后台同步后，连续记录单线程下载速度、持续 Ping 丢包率与长连接保活状态。</p><p>关联长文：<a href="/benchmarks/bandwidth-speed-and-single-thread-test/">机场测速图怎么看才不被误导？（JX-12）</a> · <a href="/benchmarks/stable-airport-peak-hour-audit/">什么是真正意义上的稳定机场？（JX-03）</a></p>'
        },
        {
          id: 'sec-2',
          h2: '二、四项核心客观测速与稳态评价指标',
          body: '<div class="table-wrap"><table><thead><tr><th>评测指标</th><th>自测建议操作方式</th><th>合格与理想观察重点</th><th>常见误判陷阱</th></tr></thead><tbody><tr><td><strong>单线程持续下载速率</strong></td><td>晚九点用浏览器原生单流拉取 200MB 以上海外开源镜像包</td><td>观察前 30 秒能否稳步维持在 20–80 Mbps 且不骤降至零</td><td>仅看 16 并发测速跑满带宽，却忽略单流剧烈波动</td></tr><tr><td><strong>晚高峰抖动与丢包率</strong></td><td>20:00–23:30 对主力入口及落地发起连续小包探测</td><td>抖动幅度平缓收敛，连续十分钟不出现规律性丢包断片</td><td>在凌晨两点闲时截全绿图充当全天候稳定证明</td></tr><tr><td><strong>首字节响应耗时 (TTFB)</strong></td><td>连续开启技术文档页面、AI 对话框并检查控制台耗时</td><td>指令发出后页面与流式文本秒级起跑，体感干脆跟手</td><td>混用客户端 TCP 握手毫秒数当成整条网页加载时间</td></tr><tr><td><strong>4K 2160p60 起播拖拽</strong></td><td>锁定 2160p60 画质开启二倍速后随机拖动进度条三次</td><td>每次拖动可在两秒内重建缓冲且无降画质卡顿</td><td>未检查本地 2.4GHz Wi-Fi 或百兆网口瓶颈就归因节点</td></tr></tbody></table></div>'
        },
        {
          id: 'sec-3',
          h2: '三、跨境测速与稳态基准专题长文（8 篇）',
          body: renderTechArticleCards(techByChannel.speed)
        }
      ]
    },
    {
      path: '/tools/diagnostics/',
      breadcrumb: '网络连通与链路诊断箱',
      badge: '排查工具箱',
      title: '网络连通与链路诊断工具箱',
      description: '汇总 DNS 泄漏检测、Fake-IP 与 Redir-Host 模式对照、系统代理残留清理及订阅超时排查步骤。',
      rightRailHtml: buildRightRailHtml({
        toc: [
          { label: '一、五步日常故障自查顺序', href: '#sec-1' },
          { label: '二、高频异常症状–根因–解法速查表', href: '#sec-2' },
          { label: '三、IP 归属与纯净度检测实操方法', href: '#ip-purity' },
          { label: '四、DNS 泄漏检测与防泄漏核验步骤', href: '#dns-leak' },
          { label: '五、WebRTC 检测与真实出口 IP 防暴露排查', href: '#webrtc-check' },
          { label: '六、晚高峰延迟与丢包持续测试方法', href: '#latency-loss' }
        ],
        clients: OS_RECOMMENDED_CLIENTS.windows,
        faults: [
          { symptom: '关闭代理软件后浏览器上不了网', fix: '前往系统网络设置取消残留 HTTP/PAC 手动代理端口绑定。' },
          { symptom: '浏览器能上外网但命令行 Git 超时', fix: '开启系统服务模式 TUN 接管全栈流量或注入终端代理环境变量。' },
          { symptom: '订阅地址点击更新一直转圈报错', fix: '排查订阅域名是否需要切换备用地址，并在面板重置泄露的 Token。' }
        ],
        tutorials: [
          { label: 'Windows 故障排查十步', url: '/clients/windows/' },
          { label: 'macOS 唤醒断流与终端协同', url: '/clients/macos/' },
          { label: 'Android 分应用与私人 DNS 排查', url: '/clients/android/' }
        ],
        techArticles: [
          { label: '分流规则与 DNS 防泄漏实战（JX-14）', url: '/benchmarks/split-routing-and-dns-leak-defense/' },
          { label: '机场订阅无法更新排查（JX-15）', url: '/benchmarks/subscription-format-and-node-hygiene/' },
          { label: 'Linux 透明代理防环回指南（JX-18）', url: '/benchmarks/linux-cli-and-transparent-proxy/' }
        ]
      }),
      sections: [
        {
          id: 'sec-1',
          h2: '一、五步日常故障自查顺序',
          body: '<ol><li>核对本地系统时间误差是否在 30 秒内（VLESS 与 TLS 握手严格依赖标准时钟）；</li><li>确认客户端处于 Rule 规则分流模式而非误开 Global 全局模式；</li><li>排查系统私人 DNS 或浏览器自带安全 DNS 抢先解析引发的风控分流偏差；</li><li>验证订阅域名当前网络可达或前往官网面板切换备用订阅地址；</li><li>对比同机场另一接入点（如由香港换日本、由 TCP 切换其他支持协议）定位单节点或本地宽带限制。</li></ol><p>深入长文：<a href="/benchmarks/split-routing-and-dns-leak-defense/">分流规则配置与DNS防泄漏实战（JX-14）</a> · <a href="/benchmarks/subscription-format-and-node-hygiene/">订阅链接无法更新排查（JX-15）</a></p>'
        },
        {
          id: 'sec-2',
          h2: '二、高频异常症状–根因–解法速查表',
          body: '<div class="table-wrap"><table><thead><tr><th>常见故障现象</th><th>核心根因定位</th><th>标准排查解决步骤</th></tr></thead><tbody><tr><td><strong>全节点测速超时</strong></td><td>本机系统时钟偏差超过 60 秒或订阅 Token 失效</td><td>开启操作系统网络时间自动同步，再尝试刷新或重置订阅链接</td></tr><tr><td><strong>浏览器通畅但 CLI / IDE 报连接重置</strong></td><td>命令行与后台插件未走 WinINET / 系统 HTTP 代理</td><td>在客户端安装系统服务并开启 TUN 虚拟网卡，或配置终端代理端口</td></tr><tr><td><strong>关闭软件后本机完全断网</strong></td><td>异常退出导致系统代理端口 `127.0.0.1` 未自动清理</td><td>打开操作系统网络代理设置，手动关掉残余代理开关即可恢复</td></tr><tr><td><strong>国内 App 变慢或消耗机场流量</strong></td><td>误选全局模式、规则过期或国产系统私人 DNS 抢答</td><td>切回 Rule 规则模式、更新最新 GeoSite/GeoIP 规则并在 Android 关掉私人 DNS</td></tr><tr><td><strong>AI 平台弹出地区不支持警告</strong></td><td>分流规则错指香港节点或共用低信誉公网出口 IP</td><td>在策略组锁定非港日/新/美洁净节点，避开万人共用极低价池</td></tr></tbody></table></div>'
        },
        {
          id: 'ip-purity',
          h2: '三、IP 归属与纯净度检测实操方法',
          body: '<p>使用 ChatGPT、Claude、Gemini 或观看流媒体前，需先核查当前代理出口 IP 的归属地区、ASN 类型（数据中心托管段还是常规 ISP 段）以及风控信誉状况：首先在客户端确认策略组已选中日本、新加坡或美国等非香港落地节点；其次访问常规 IP 归属检测页核查国家代码与城市识别是否一致（排查广播 IP 漂移问题）；最后尝试在无痕窗口访问目标 AI 登录页或流媒体测试页，若出现连续人机验证或地区封锁，则应更换同一服务商下的冷门低并发落地节点。详细 AI 连通分流设置可参阅 <a href="/articles/ai-coding-tools-network-setup-guide/">AI 编程工具网络连通实战（A-11）</a>。</p>'
        },
        {
          id: 'dns-leak',
          h2: '四、DNS 泄漏检测与防泄漏核验步骤',
          body: '<p>DNS 泄漏表现为“网页流量虽然走了代理，但域名解析请求却直接通过本地宽带运营商 DNS 服务器明文发出”，不仅暴露访问意图，还容易把海外域名解析到失效 IP 或触发 CDN 绕远。标准核验分为三步：第一步，在客户端内核设置启用 Fake-IP 或分流 DNS（国内域名使用本地加密 DoH，境外域名强制由远端节点代为解析）；第二步，打开 Chrome 或 Edge 浏览器设置，关闭内置“使用安全 DNS”以避免浏览器绕开客户端接管抢先解析；第三步，运行多节点 DNS 泄漏自检页，确认最终出现的境外域名解析服务器均属于节点所在国家或上游公共 DNS，且不含国内宽带运营商解析点。原理细节见 <a href="/benchmarks/split-routing-and-dns-leak-defense/">DNS 防泄漏实战指南（JX-14）</a>。</p>'
        },
        {
          id: 'webrtc-check',
          h2: '五、WebRTC 检测与真实出口 IP 防暴露排查',
          body: '<p>现代浏览器在启用 WebRTC 实时音视频通信接口时，可能会向 STUN/ICE 服务器发送 UDP 探测请求；如果代理客户端未打开 TUN 全接管或只配置了传统 HTTP 代理，浏览器有概率通过底层网卡绕过代理暴露真实的本地局域网 IP 甚至公网宽带 IP。排查步骤：一、若长期使用浏览器与网页应用，建议在桌面客户端开启 TUN 虚拟网卡模式接管非 HTTP UDP 流量；二、若仅依赖浏览器代理端口，可在 Edge/Chrome 隐私安全设置或策略里限制 WebRTC 仅使用代理接口并关闭非代理 UDP 直连通道；三、打开任意 WebRTC 测试面板核查 Candidate 列表，确认结果中未漏出真实宽带公网地址后再进行高敏感区域操作。</p>'
        },
        {
          id: 'latency-loss',
          h2: '六、晚高峰延迟与丢包持续测试方法',
          body: '<p>判断线路是否真正适合长期主力使用，不能只凭客户端列表里一次 TCP Ping 毫秒数，必须观察晚高峰 20:00–23:30 的延迟波动幅度与持续丢包率：第一，选择常连的 2–3 个主力节点（切忌频繁运行全节点批量测速脚本白白浪费月流量），在 21:00 左右连续开启十分钟长连接（例如 SSH 保活窗口或浏览器单线程下载测试包）；第二，重点盯住速度曲线是否稳在 20–80 Mbps 以上且无断崖式掉零，而非追求凌晨闲时数百兆跑分；第三，对照自己家庭的电信、联通或移动宽带类型，连续记录三天晚高峰是否出现同一时间段规律性重连。详细指标定义见 <a href="/tech-lab/speed-stability/">跨境测速与稳态基准</a>。</p>'
        }
      ]
    },
    {
      path: '/ai-directory/',
      breadcrumb: '主流 AI 平台与工具导航',
      badge: 'AI 连通导航 · 11类交互专题中心',
      title: '主流 AI 平台与生产力工具导航中心',
      description: '完整覆盖 ChatGPT、Claude、Gemini、Perplexity、Cursor、GitHub Copilot、Codex 及 AI 编程/图像/视频/语音工具的分类交互导航、独立文章目录、网络配置要求与排障 FAQ。',
      extraScripts: ['/js/ai-directory.js'],
      faqs: faqsByPath['/ai-directory/'] || [],
      faqTitle: 'AI 平台网络连通与防风控 FAQ',
      rightRailHtml: buildRightRailHtml({
        toc: [
          { label: '一、11 类主流 AI 分类交互导航', href: '#sec-1' },
          { label: '二、11 类完整参数对比卡片', href: '#sec-all-cards' },
          { label: '三、AI 专题深度实战长文总库', href: '#sec-2' },
          { label: 'AI 平台网络连通与防风控 FAQ', href: '#page-faq' }
        ],
        clients: [
          { label: 'Windows（TUN 模式接管 Cursor/Codex）', url: '/clients/windows/' },
          { label: 'macOS（开发终端与 IDE 协同）', url: '/clients/macos/' },
          { label: 'Linux（CLI 工具环境变量设置）', url: '/clients/linux/' }
        ],
        faults: [
          { symptom: 'OpenAI / Claude 报所在地区不可用', fix: '核查规则组是否错选香港节点，锁定日本/新加坡/美国洁净落地。' },
          { symptom: 'Cursor Composer 流式生成频繁断连', fix: '启用 HTTP/2 直连兼容、降低单线抖动并关闭过激本地杀毒包扫描。' },
          { symptom: '图像与语音工具 WebSocket 突然掉线', fix: '固定单条高稳态专线节点，避免自动测速脚本在会话中途切换出口 IP。' }
        ],
        tutorials: [
          { label: 'Windows 客户端 TUN 设置教程', url: '/clients/windows/' },
          { label: 'macOS 客户端开发终端联动', url: '/clients/macos/' },
          { label: 'iOS 移动端 AI 客户端规则适配', url: '/clients/ios/' }
        ],
        techArticles: [
          { label: 'ChatGPT/Claude/Cursor/Codex 实战（A-11）', url: '/articles/ai-coding-tools-network-setup-guide/' },
          { label: 'AI 图像/视频/语音稳定加速（A-12）', url: '/articles/ai-multimodal-tools-proxy-optimization/' },
          { label: '流媒体与 AI 解锁双兼顾指南（JX-13）', url: '/benchmarks/streaming-4k-and-ai-unlock-check/' }
        ]
      }),
      sections: [
        {
          h2: '',
          rawHtml: renderAiDirectoryBody(aiTools)
        }
      ]
    },
    {
      path: '/clients/',
      breadcrumb: '多端代理软件总览',
      badge: '全平台客户端 · 6大系统十步实操',
      title: '六大操作系统代理客户端选型与实操总览',
      description: '覆盖 Windows、macOS、Linux、iOS、Android 与 iPadOS 六大系统的开源软件获取校验、TUN 模式、DNS 分流与故障排查全案。',
      rightRailHtml: buildRightRailHtml({
        toc: [
          { label: '一、按操作系统进入十步配置实操', href: '#sec-1' },
          { label: '二、六大平台开源客户端横向选型对照表', href: '#sec-2' },
          { label: '三、安装包安全校验与通用避坑规范', href: '#sec-3' }
        ],
        clients: [
          { label: 'Windows 实操指南（Clash Verge Rev / v2rayN）', url: '/clients/windows/' },
          { label: 'macOS 实操指南（Clash Verge Rev / Stash）', url: '/clients/macos/' },
          { label: 'iOS / iPadOS（Shadowrocket / Loon）', url: '/clients/ios/' }
        ],
        faults: [
          { symptom: '老旧 Clash for Windows 导入 VLESS 失败', fix: '立即更换为基于活跃 mihomo 或 sing-box 内核的现代客户端。' },
          { symptom: '第三方下载站套壳包存在安全风险', fix: '所有电脑与安卓端仅从开发者官方 GitHub Releases 核验下载。' },
          { symptom: '移动端规则过大频繁触发系统闪退', fix: 'iOS/iPadOS 须删减冗余重写脚本，严格匹配 50MB 内存红线。' }
        ],
        tutorials: [
          { label: 'Windows 十步完整配置', url: '/clients/windows/' },
          { label: 'macOS Apple Silicon 调优', url: '/clients/macos/' },
          { label: 'Linux CLI 与透明转发', url: '/clients/linux/' },
          { label: 'Android 分应用与保活', url: '/clients/android/' }
        ],
        techArticles: [
          { label: 'VLESS 与 Reality 全端兼容实测（JX-07）', url: '/benchmarks/vless-reality-deployment-audit/' },
          { label: '分流规则与 DNS 防泄漏实战（JX-14）', url: '/benchmarks/split-routing-and-dns-leak-defense/' }
        ]
      }),
      sections: [
        {
          id: 'sec-1',
          h2: '一、按操作系统进入十步配置实操',
          body: '<div class="grid-3"><div class="card"><h3><a href="/clients/windows/">Windows 实操</a></h3><p>Clash Verge Rev / v2rayN / 服务模式 TUN / WSL2</p></div><div class="card"><h3><a href="/clients/macos/">macOS 实操</a></h3><p>Apple Silicon 原生 / 门禁放行 / 休眠自愈</p></div><div class="card"><h3><a href="/clients/linux/">Linux 实操</a></h3><p>sing-box / systemd / apt &amp; Docker 代理</p></div><div class="card"><h3><a href="/clients/ios/">iOS 实操</a></h3><p>外区商店安全下载 / Shadowrocket / 50MB 规则瘦身</p></div><div class="card"><h3><a href="/clients/android/">Android 实操</a></h3><p>分应用绕过 / 关闭私人 DNS / ROM 防杀后台</p></div><div class="card"><h3><a href="/clients/ipados/">iPadOS 实操</a></h3><p>台前调度分流 / 通用购买共享与热点边界</p></div></div>'
        },
        {
          id: 'sec-2',
          h2: '二、六大平台开源客户端横向选型对照表',
          body: '<div class="table-wrap"><table><thead><tr><th>操作系统</th><th>推荐客户端软件</th><th>底层核心与 VLESS 兼容性</th><th>全系统流量接管方式</th><th>重点排错方向</th></tr></thead><tbody><tr><td><a href="/clients/windows/">Windows</a></td><td>Clash Verge Rev / FlClash / v2rayN</td><td>mihomo / Xray / sing-box 全系原生支持 VLESS</td><td>服务模式安装后开启 TUN 虚拟网卡，WSL2 用 mirrored 网络</td><td>系统时钟同步、内网 SSL VPN 冲突与断网代理残留</td></tr><tr><td><a href="/clients/macos/">macOS</a></td><td>Clash Verge Rev / Mihomo Party / Stash</td><td>arm64 原生编译支持，低功耗支持 VLESS+Reality</td><td>macOS Network Extension 授权启用 TUN 接管终端</td><td>合盖唤醒重连、浏览器与 iTerm 终端代理协调</td></tr><tr><td><a href="/clients/linux/">Linux</a></td><td>sing-box / mihomo CLI / FlClash</td><td>原生命令行二进制，完整支撑现代配置与出站</td><td>tun / tproxy 内核规则配合 systemd 服务自启</td><td>路由防环回 fwmark 标记、Docker daemon 与 apt 环境变量</td></tr><tr><td><a href="/clients/ios/">iOS</a></td><td>Shadowrocket / Stash / Loon</td><td>全面支持 VLESS，适合精细化域名与地区分流</td><td>Apple NEVPNManager 系统 VPN 描述文件接管</td><td>50MB 网络扩展内存红线精简规则、严禁共享账号切店锁机</td></tr><tr><td><a href="/clients/android/">Android</a></td><td>Clash Meta for Android / v2rayNG / FlClash</td><td>mihomo 与 Xray 内核驱动，兼容稳定低功耗</td><td>Android VPNService（强烈建议配置分应用代理白名单）</td><td>国产 ROM 后台查杀加白锁定、系统私人 DNS 关闭</td></tr><tr><td><a href="/clients/ipados/">iPadOS</a></td><td>Shadowrocket / Stash / Loon</td><td>支持 Apple 生态通用购买同步，兼容 VLESS 分流</td><td>NEVPNManager 接管多任务台前调度窗口应用</td><td>大屏高码率消耗控制、个人热点不转发 VPN 流量边界</td></tr></tbody></table></div>'
        },
        {
          id: 'sec-3',
          h2: '三、安装包安全校验与通用避坑规范',
          body: '<p>所有电脑及移动端代理软件均属于底层网络接管工具，安全获取始终排在第一位：Windows、macOS、Linux 与 Android 用户应坚持前往开源项目的官方 GitHub Releases 核对 SHA256 哈希值下载，切勿通过搜索引擎竞价广告或陌生网盘群文件安装来历不明的「魔改专版」；Apple 生态用户应注册个人独享的非国区 Apple ID 通过官方 App Store 购买，严禁在系统设置「iCloud」栏登录共享账号，防止设备被远程锁定。</p>'
        }
      ]
    },
    ...clientPages,
    {
      path: '/articles/',
      breadcrumb: '精选评测动态流',
      badge: '全站内容索引 · 86篇深度长文',
      title: '机场精选评测网全站文章目录（86 篇独立长文 + 23 家品牌档案）',
      description: '集中索引本站 20 篇核心基准研究（JX-01–JX-20）、12 篇专题深度长文（A-01–A-12）、32 篇技术专题解析（IEPL/IPLC/VLESS/SPEED）、22 篇 AI 工具导航长文（AI-01–AI-22）与 23 家机场品牌详情档案。',
      sections: [
        {
          h2: '一、四大重点专题与选型战略深度长文（A-01 至 A-12）',
          body: `<ul>${specialArticles
            .map((a) => `<li><strong>${escapeHtml(a.id)}</strong> [<a href="${escapeHtml(a.url)}">${escapeHtml(a.title)}</a>] — ${escapeHtml(a.description)}</li>`)
            .join('')}</ul>`
        },
        {
          h2: '二、20 个核心基准研究问题长文（JX-01 至 JX-20）',
          body: `<ul>${questions
            .map((q) => `<li><strong>${escapeHtml(q.id)}</strong> [<a href="${escapeHtml(q.url)}">${escapeHtml(q.title)}</a>] — ${escapeHtml(q.summary)}</li>`)
            .join('')}</ul>`
        },
        {
          h2: '三、四大技术实验室专题深度长文（32 篇）',
          body: `
            <h3>IEPL 专线深度解析（IEPL-01 至 IEPL-08）</h3>
            <ul>${techByChannel.iepl.map((a) => `<li><strong>${escapeHtml(a.id)}</strong> [<a href="${escapeHtml(a.url)}">${escapeHtml(a.title)}</a>] — ${escapeHtml(a.description)}</li>`).join('')}</ul>
            <h3>IPLC 独享电路解析（IPLC-01 至 IPLC-08）</h3>
            <ul>${techByChannel.iplc.map((a) => `<li><strong>${escapeHtml(a.id)}</strong> [<a href="${escapeHtml(a.url)}">${escapeHtml(a.title)}</a>] — ${escapeHtml(a.description)}</li>`).join('')}</ul>
            <h3>VLESS 与 Reality 协议解析（VLESS-01 至 VLESS-08）</h3>
            <ul>${techByChannel.vless.map((a) => `<li><strong>${escapeHtml(a.id)}</strong> [<a href="${escapeHtml(a.url)}">${escapeHtml(a.title)}</a>] — ${escapeHtml(a.description)}</li>`).join('')}</ul>
            <h3>跨境测速与稳态基准（SPEED-01 至 SPEED-08）</h3>
            <ul>${techByChannel.speed.map((a) => `<li><strong>${escapeHtml(a.id)}</strong> [<a href="${escapeHtml(a.url)}">${escapeHtml(a.title)}</a>] — ${escapeHtml(a.description)}</li>`).join('')}</ul>
          `
        },
        {
          h2: '四、11 类 AI 平台与生产力工具深度实战长文（AI-01 至 AI-22）',
          body: `<ul>${aiArticles
            .map((a) => `<li><strong>${escapeHtml(a.id)}</strong>（${escapeHtml(a.category)}）[<a href="${escapeHtml(a.url)}">${escapeHtml(a.title)}</a>] — ${escapeHtml(a.description)}</li>`)
            .join('')}</ul>`
        },
        {
          h2: '五、23 家品牌独立档案快速索引（#01 至 #23）',
          body: `<ul>${brands
            .map((b) => `<li><strong>#${escapeHtml(b.displayCode)}</strong> <a href="${escapeHtml(b.detailUrl)}">${escapeHtml(b.name)}</a>（¥${escapeHtml(b.price)}/月起 · ${escapeHtml(b.routeDisplay)} · ${escapeHtml(b.protocol)}）</li>`)
            .join('')}</ul>`
        }
      ]
    },
    {
      path: '/about/',
      breadcrumb: '关于精选网与评测准则',
      badge: '方法论与透明声明',
      title: '关于机场精选评测网及独立评测准则',
      description: '介绍机场精选评测网的建站宗旨、23 家品牌差异研究口径、商业合作披露机制、未核实数据标明待核验原则及联系方式。',
      sections: [
        {
          id: 'standards',
          h2: '一、本站定位与独立评测三原则',
          body: `<p>${escapeHtml(site.brandName)}（${escapeHtml(site.englishBrand)}）是专注于机场服务建档对比、跨境专线技术与多端代理实操的独立评测平台。本站绝不冒充任何服务商官方认证。</p><ul><li><strong>客观展示</strong>：全部 23 家建档品牌采用均等规格卡片披露起步月费、标称线路、VLESS 协议与优缺点，不使用固定第一名或虚假席位标签，未完成实测的指标统一标注为<strong>待核验</strong>。</li><li><strong>透明披露</strong>：凡涉及商业推广或联盟返佣的入口均明确标注，商业合作绝不篡改原始起步价格或线路参数。</li><li><strong>无感直达</strong>：所有品牌跳转统一经由服务端 <code>/go/&lt;id&gt;</code> 返回 HTTP 302 并完整保留原始参数，前端源码与公开列表绝不暴露推广网址。</li></ul>`
        },
        {
          id: 'scope',
          h2: '二、品牌差异口径、技术研究范围与待核验边界',
          body: '<p>为帮助用户客观区分不同服务商，本站当前可核实对照的差异包括：¥8 至 ¥30 区间起步月付价位、IEPL 与 IPLC 专线架构登记、全库 VLESS 现代协议支持及 16 家公开优惠码。本站研究范围同时涵盖 IEPL 二层专线、IPLC 国际私用出租电路、VLESS 与 Reality 握手机制、AI 工具连通分流以及 Windows、macOS、Linux、iOS、Android 与 iPadOS 六大客户端的完整配置及故障排错步骤。凡涉及晚高峰真实吞吐、月流量总量与倍率扣费细则且尚未完成采样验证者，均以服务商官网实时账单与条款为准，本站严格保持待核验留白。</p>'
        },
        {
          id: 'contact',
          h2: '三、联系方式与参数勘误反馈',
          body: `<p>如服务商或读者发现某项价格、公开优惠码或条款说明存在变动，请通过编辑部联系邮箱反馈核对：<strong>${escapeHtml(site.contact?.email || 'editorial@jichangjingxuan.homes')}</strong>。</p><p>相关合规与透明声明入口：<a href="/legal/disclosure/">商业合作披露</a> · <a href="/legal/privacy/">隐私保护政策</a> · <a href="/legal/disclaimer/">内容免责声明</a>。</p>`
        }
      ]
    },
    {
      path: '/featured/shandianshu/',
      breadcrumb: '主推品牌专题：闪电鼠',
      badge: '主推品牌专题 · 含商业披露',
      title: '闪电鼠（Shandianshu）品牌专题档案与直达入口',
      description: '闪电鼠品牌在机场精选评测网的专题承接页，包含客观定价（¥8/月）、优惠码 sd88、IEPL+内网专线、VLESS 协议及服务端 302 直达入口。',
      sections: [
        {
          id: 'sec-1',
          h2: '一、已建档资料与商业合作披露',
          body: `<p>闪电鼠（品牌 ID：<code>${escapeHtml(shandianshu.id)}</code>，锁定展示序：#${escapeHtml(shandianshu.displayCode)}）是本站建立商业合作披露的专题品牌之一。本站严格执行品牌展示客观化准则，绝不冒充品牌官方认证，亦不以“固定排名”“虚假测速成绩”等未经核实的话术干预读者判断。</p><dl class="spec-grid"><div class="spec-box"><dt>已核实起步价格</dt><dd>¥${escapeHtml(shandianshu.price)} / 月起</dd></div><div class="spec-box"><dt>公开优惠码</dt><dd>${escapeHtml(shandianshu.coupon)}</dd></div><div class="spec-box"><dt>登记线路定位</dt><dd>${escapeHtml(shandianshu.routeDisplay)}</dd></div><div class="spec-box"><dt>支持协议与待核验状态</dt><dd>${escapeHtml(shandianshu.protocol)} / 晚高峰速度与配额标注待核验</dd></div></dl><p><a class="btn btn-primary" href="${escapeHtml(shandianshu.goRoute)}" rel="nofollow noopener">前往品牌官网</a> <a class="btn btn-jade" href="${escapeHtml(shandianshu.goRoute)}" rel="nofollow noopener">查看套餐详情</a> <a class="btn btn-outline" href="${escapeHtml(shandianshu.detailUrl)}">进入完整 11 项档案</a></p>`
        },
        {
          id: 'sec-2',
          h2: '二、技术定位与多平台客户端兼容清单',
          body: `<p>在已建档参数中，闪电鼠明确登记采用 <strong>${escapeHtml(shandianshu.routeDisplay)}</strong> 线路定位，并以轻量化的 <strong>${escapeHtml(shandianshu.protocol)}</strong> 协议作为核心接入基础。对于日常跨端协同与低门槛试错用户，无需专用闭源软件即可配合主流开源客户端接入：Windows 端推荐 <a href="/clients/windows/">Clash Verge Rev / v2rayN</a>，macOS 端推荐 <a href="/clients/macos/">Clash Verge Rev / Stash</a>，Linux 端可使用 <a href="/clients/linux/">sing-box</a>，移动端可选 <a href="/clients/ios/">iOS Shadowrocket</a> 与 <a href="/clients/android/">Android Clash Meta / v2rayNG</a>。</p>`
        },
        {
          id: 'sec-3',
          h2: '三、下单试错前必查五项待核验边界',
          body: '<ol><li><strong>基础月流量配额：</strong>跳转品牌官网后先查看 ¥8 入门档位的具体月度可用 GB 上限及重置日规则。</li><li><strong>主力节点倍率标注：</strong>核实香港、日本、新加坡等常见主力节点是按 1x 计费还是设置更高倍率。</li><li><strong>同时在线设备限制：</strong>确认同时在线终端与 IP 并发要求是否能覆盖个人电脑、手机和平板环境。</li><li><strong>优惠码 <code>sd88</code> 使用范围：</strong>在结算页实地核验优惠码仅限首单折扣还是可循环抵扣。</li><li><strong>单月本地宽带实测：</strong>优先从月付周期开始检验自家电信、联通或移动宽带在晚 20:00–23:30 的实际连续表现。</li></ol>'
        }
      ]
    },
    {
      path: '/faq/',
      breadcrumb: '常见问题 FAQ',
      badge: `高频答疑中心 · ${allChannelFaqs.length}条核心FAQ`,
      title: '机场选购、专线鉴别、AI工具与六端客户端常见问题 FAQ',
      description: '集中收录机场精选评测网跨 16 大核心页面沉淀的高频深度解答，覆盖选购、价格、免费/低价专题、协议、AI 平台与全系统客户端排障。',
      sections: [
        {
          h2: `一、全站核心栏目深度 FAQ 精选汇总（共 ${allChannelFaqs.length} 题）`,
          body: allChannelFaqs
            .map(
              (f, idx) =>
                `<div class="faq-item" style="margin-bottom:12px;"><h3>${idx + 1}. ${escapeHtml(f.q)}</h3><p>${escapeHtml(f.a)}（归属页面：<a href="${escapeHtml(f.path)}">${escapeHtml(f.path)}</a>）</p></div>`
            )
            .join('\n')
        }
      ]
    },
    {
      path: '/legal/disclosure/',
      breadcrumb: '商业合作与推广披露',
      badge: '透明合规声明',
      title: '商业合作与联盟推广披露声明',
      description: '机场精选评测网关于站内品牌推广链接、商业合作披露以及客观评测独立性的公开承诺。',
      sections: [
        {
          id: 'sec-1',
          h2: '一、商业推广合作披露原则',
          body: `<p>${escapeHtml(site.disclosure.summary)}</p><p>用户通过站内 <code>/go/&lt;id&gt;</code> 点击品牌套餐直达入口时，本站可能会在用户完成购买后获得相应推广分成，但这绝不会增加用户的官网采购价格，亦不改变任何已公开记录的起步月费、线路名称或优惠码参数。</p>`
        },
        {
          id: 'sec-2',
          h2: '二、客观展示隔离与排名独立性承诺',
          body: '<ul><li><strong>卡片与字段均等：</strong>全站 23 家建档品牌采用一致尺寸卡片及对比维度呈现，禁止为合作方设置虚假测速数字或固定第一名宣传标签。</li><li><strong>待核验如实标注：</strong>只要某项速率、流量倍率、并发上限或退款条款未完成跨网实测核验，无论是否存在商业披露，均统一公开保留待核验标识。</li><li><strong>外部直达链路管理：</strong>全站不直接在公开页面展示推广链接或邀请码参数，全部通过服务端 302 接口统一跳转处理。</li><li><strong>勘误申诉机制：</strong>若发现任何披露表述或官网变动存在出入，可随时致信编辑部邮箱 <strong>editorial@jichangjingxuan.homes</strong> 申请复核修正。</li></ul>'
        }
      ]
    },
    {
      path: '/legal/privacy/',
      breadcrumb: '隐私保护政策',
      badge: '隐私合规',
      title: '机场精选评测网隐私保护政策',
      description: '说明本站在静态内容访问、本地导航折叠偏好保存以及服务端 302 跳转过程中不采集敏感个人信息的原则。',
      sections: [
        {
          id: 'sec-1',
          h2: '一、数据最小化与零前端追踪原则',
          body: '<p>机场精选评测网为纯静态内容与跨境网络技术研究平台，不设置访客注册登录体系，不收集任何个人身份识别信息、支付凭证或访问记录，亦不在页面代码中植入第三方跨站广告跟踪脚本。</p><p>为记忆用户的桌面端左侧导航折叠习惯及分组展开状态，脚本仅在访客自己浏览器的本地 <code>localStorage</code> 存储简洁开关标识，您可随时在浏览器设置中一键清除。</p>'
        },
        {
          id: 'sec-2',
          h2: '二、服务端跳转隐私头保护与外部站点边界',
          body: '<p>站内全部品牌官网跳转统一由服务端私有路由 <code>/go/&lt;id&gt;</code> 返回 HTTP 302，并在响应头中强制附带 <code>Referrer-Policy: no-referrer</code>、<code>Cache-Control: no-store</code> 与 <code>X-Robots-Tag: noindex, nofollow</code>，避免在静态源码暴露或传递多余来源标识。</p><p>点击跳转离开本站进入第三方服务商官网后，您在对方网站上的注册、支付、工单交流与隐私处理受该服务商自身隐私政策约束，建议坚持使用独立非主力邮箱及高强度随机密码进行严格账号隔离，如需勘误可联系 editorial@jichangjingxuan.homes。</p>'
        }
      ]
    },
    {
      path: '/legal/disclaimer/',
      breadcrumb: '内容免责声明',
      badge: '合规边界',
      title: '机场精选评测网内容免责声明',
      description: '关于跨境网络技术研究内容用途、第三方服务商动态条款变动以及用户独立评估责任的免责说明。',
      sections: [
        {
          id: 'sec-1',
          h2: '一、信息时效与第三方条款变动边界',
          body: '<p>机场精选评测网发布的 IEPL/IPLC 专线分析、VLESS 与 Reality 技术解析、23 家品牌建档资料以及六大操作系统客户端实操教程，均基于建档更新日期（2026-12-18）的公开信息与客观技术原理整理，仅作网络技术学习与选型对比参考。</p><p>各第三方机场服务商拥有随时调整套餐价格、月流量配额、倍率扣费规则、公开优惠码有效状态及退款细则的权利。任何实际交易请以采购当时服务商官网结算页面展示的实时条款为准。</p>'
        },
        {
          id: 'sec-2',
          h2: '二、非官方认证声明与合理合规使用提示',
          body: '<p>本站与名录中全部 23 家服务商之间均不存在“官方认证”“品牌直营”或“官方代运营”从属关系，品牌商标、面板页面与服务名称分属各自版权持有人所有。</p><p>请读者自觉遵守所在地适用法律法规，合理合规配置跨境学术文献检索、代码仓库协作、AI 协同办公与个人学习网络工具。在首次选购任何第三方服务前，均应坚持单月小额验证原则并保留官网订单依据；如有数据过期或失效链接，欢迎向 editorial@jichangjingxuan.homes 反馈。</p>'
        }
      ]
    }
  ];
}

function renderChannelPageMain(page) {
  const sectionsHtml = page.sections
    .map((sec, idx) => {
      if (sec.rawHtml) return sec.rawHtml;
      const idAttr = sec.id ? ` id="${escapeHtml(sec.id)}"` : ` id="sec-${idx + 1}"`;
      return `<h2${idAttr}>${escapeHtml(sec.h2)}</h2>\n${sec.body}`;
    })
    .join('\n');

  const faqBlock =
    page.faqs && page.faqs.length
      ? renderFaqSection(page.faqTitle || '常见问题 FAQ', '', page.faqs)
      : '';

  return `
    <section class="page-header-card">
      <span class="badge badge-claret">${escapeHtml(page.badge)}</span>
      <h1>${escapeHtml(page.title)}</h1>
      <p>${escapeHtml(page.description)}</p>
    </section>
    <article class="content-article">
      ${sectionsHtml}
    </article>
    ${faqBlock}
  `;
}

function render404Main() {
  return `
    <section class="page-header-card">
      <span class="badge badge-terracotta">HTTP 404</span>
      <h1>页面未找到或路径已迁移</h1>
      <p>抱歉，您访问的页面不存在。请检查拼写，或通过下方入口返回机场精选评测网核心栏目。</p>
      <div class="hero-actions" style="margin-top:16px;margin-bottom:0;">
        <a class="btn btn-primary" href="/">返回精选评测首页</a>
        <a class="btn btn-outline" href="/directory/">浏览 23 家品牌名录</a>
      </div>
    </section>
  `;
}

async function loadAllArticles() {
  const files = [
    'benchmarks-01-05.json',
    'benchmarks-06-10.json',
    'benchmarks-11-15.json',
    'benchmarks-16-20.json',
    'special-budget-01-06.json',
    'special-topics-07-12.json',
    'tech-iepl-01-04.json',
    'tech-iepl-05-08.json',
    'tech-iplc-01-04.json',
    'tech-iplc-05-08.json',
    'tech-vless-01-04.json',
    'tech-vless-05-08.json',
    'tech-speed-01-04.json',
    'tech-speed-05-08.json',
    'ai-01-04.json',
    'ai-05-08.json',
    'ai-09-12.json',
    'ai-13-16.json',
    'ai-17-20.json',
    'ai-21-22.json'
  ];
  const groups = await Promise.all(files.map((f) => readJson(path.join(ARTICLES_DIR, f))));
  const all = groups.flat();
  const benchmarkArticles = all.filter((a) => a.id.startsWith('JX-'));
  const specialArticles = all.filter((a) => a.id.startsWith('A-'));
  const aiArticles = all.filter((a) => a.id.startsWith('AI-'));
  const techByChannel = {
    iepl: all.filter((a) => a.id.startsWith('IEPL-')),
    iplc: all.filter((a) => a.id.startsWith('IPLC-')),
    vless: all.filter((a) => a.id.startsWith('VLESS-')),
    speed: all.filter((a) => a.id.startsWith('SPEED-'))
  };
  const techArticles = [
    ...techByChannel.iepl,
    ...techByChannel.iplc,
    ...techByChannel.vless,
    ...techByChannel.speed
  ];
  return { benchmarkArticles, specialArticles, techArticles, techByChannel, aiArticles, allArticles: all };
}

async function build() {
  const site = await readJson(path.join(DATA_DIR, 'site.json'));
  const navigation = await readJson(path.join(DATA_DIR, 'navigation.json'));
  const questions = await readJson(path.join(DATA_DIR, 'questions.json'));
  const faqsByPath = await readJson(path.join(CONTENT_DIR, 'faqs.json'));
  const aiTools = await readJson(path.join(CONTENT_DIR, 'ai-tools.json'));
  const clients = await readJson(path.join(CONTENT_DIR, 'clients.json'));
  const { benchmarkArticles, specialArticles, techArticles, techByChannel, aiArticles, allArticles } = await loadAllArticles();
  const { publicBrands, serverRedirects } = await loadOrderedBrands();

  // Generate server-only redirect map module under functions/go/ (never copied into dist/)
  await fs.mkdir(FUNCTIONS_GO_DIR, { recursive: true });
  const redirectsModuleCode = `// Auto-generated server-side redirect map by scripts/build.mjs. Never bundle into dist/.\nexport const REDIRECT_MAP = ${JSON.stringify(serverRedirects, null, 2)};\n`;
  await fs.writeFile(path.join(FUNCTIONS_GO_DIR, '_redirects-map.js'), redirectsModuleCode, 'utf8');

  // Generate local offline redirect map under server/ (only read by client under local file protocol preview; never published to dist/ or public root dirs)
  const offlineGoMap = Object.fromEntries(
    Object.entries(serverRedirects).map(([id, entry]) => [id, entry.target])
  );
  const offlineMapCode = `// Auto-generated from src/data/services.json by scripts/build.mjs for local file-protocol preview only.\n// Never copied into dist/ and blocked with HTTP 404 on HTTP preview and production servers.\nglobalThis.__JX_OFFLINE_GO_MAP__ = ${JSON.stringify(offlineGoMap, null, 2)};\n`;
  await fs.writeFile(path.join(ROOT_DIR, 'server', 'offline-go-map.js'), offlineMapCode, 'utf8');

  await fs.rm(DIST_DIR, { recursive: true, force: true });
  await fs.mkdir(DIST_DIR, { recursive: true });

  // Copy static assets (strictly styles, js, assets — NEVER src/data or src/content)
  await copyDir(path.join(SRC_DIR, 'styles'), path.join(DIST_DIR, 'styles'));
  await copyDir(path.join(SRC_DIR, 'scripts'), path.join(DIST_DIR, 'js'));
  await copyDir(path.join(SRC_DIR, 'assets'), path.join(DIST_DIR, 'assets'));

  const publicUrls = [];

  // 1. Homepage
  const homeFaqs = faqsByPath['/'] || [];
  const homeTitle = `${site.brandName} | 2027 独立机场推荐、23家价格标尺与跨境线路评测`;
  const homeSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: site.brandName,
    alternateName: site.englishBrand,
    url: `${site.domain}/`,
    description: site.description
  };
  const orgSchema = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: site.brandName,
    alternateName: site.englishBrand,
    url: `${site.domain}/`,
    logo: `${site.domain}/assets/logo.svg`,
    description: site.description,
    contactPoint: {
      '@type': 'ContactPoint',
      email: site.contact?.email || 'editorial@jichangjingxuan.homes',
      contactType: 'editorial'
    }
  };
const HOME_TOP_NAV = [
  { label: '研究首页', url: '/' },
  { label: '机场推荐', url: '/reviews/' },
  { label: '23家品牌档案', url: '/directory/' },
  { label: '机场评测', url: '/rankings/' },
  { label: '价格对比', url: '/pricing-guide/' },
  { label: '技术专题', url: '/tech-lab/' },
  { label: 'AI工具导航', url: '/ai-directory/' },
  { label: '客户端教程', url: '/clients/' }
];

function extractHomeToc(html) {
  const items = [];
  const regex = /<h2\b([^>]*)>([\s\S]*?)<\/h2>/gi;
  let m;
  while ((m = regex.exec(html)) !== null) {
    const attrs = m[1] || '';
    const idMatch = attrs.match(/\bid="([^"]+)"/i);
    if (!idMatch) continue;
    const label = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!label) continue;
    items.push({ id: idMatch[1], label });
  }
  return items;
}

function renderHomepageRightRail({ brands, allArticles, faqsByPath, homeToc }) {
  const tocItemsHtml = homeToc
    .map((item) => `<li><a href="#${escapeHtml(item.id)}">${escapeHtml(item.label)}</a></li>`)
    .join('\n        ');

  const brandRowsHtml = brands
    .map((b) => {
      const routeShort = b.route ? b.route : '待核验';
      return `<li class="rail-brand-row">
          <a class="rail-brand-name" href="${escapeHtml(b.detailUrl)}">${escapeHtml(b.name)}</a>
          <span class="rail-brand-meta">¥${escapeHtml(b.price)}起 · ${escapeHtml(routeShort)}</span>
        </li>`;
    })
    .join('\n        ');

  const recentIds = ['A-11', 'A-06', 'A-07', 'A-01'];
  const recentArticles = recentIds
    .map((id) => allArticles.find((a) => a.id === id))
    .filter(Boolean);
  const recentHtml = recentArticles
    .map(
      (a) => `<li class="rail-article-item">
          <a class="rail-article-title" href="${escapeHtml(a.url)}">${escapeHtml(a.title)}</a>
          <span class="rail-article-date">${escapeHtml(a.updatedAt)}</span>
        </li>`
    )
    .join('\n        ');

  const faqPickSpecs = [
    { path: '/', anchor: '#home-faq' },
    { path: '/pricing-guide/', anchor: '/pricing-guide/#page-faq' },
    { path: '/budget-tiers/free/', anchor: '/budget-tiers/free/#page-faq' },
    { path: '/tech-lab/iepl/', anchor: '/tech-lab/iepl/#page-faq' }
  ];
  const faqItemsHtml = faqPickSpecs
    .map((spec) => {
      const firstFaq = (faqsByPath[spec.path] || [])[0];
      if (!firstFaq) return '';
      return `<li><a href="${escapeHtml(spec.anchor)}">${escapeHtml(firstFaq.q)}</a></li>`;
    })
    .filter(Boolean)
    .join('\n        ');

  return `
    <div class="rail-panel">
      <section class="rail-section" id="rail-toc">
        <h3>本页文章目录</h3>
        <ul class="rail-list rail-toc-list">
          ${tocItemsHtml}
        </ul>
      </section>

      <section class="rail-section" id="rail-brands-quick">
        <div class="rail-section-head">
          <h3>23家机场品牌速览</h3>
          <a href="/directory/">全部 &rarr;</a>
        </div>
        <ul class="rail-brand-list" aria-label="23家机场起步价与线路速览">
          ${brandRowsHtml}
        </ul>
      </section>

      <section class="rail-section" id="rail-hot-topics">
        <h3>热门专题</h3>
        <ul class="rail-list">
          <li><a href="/reviews/">2027机场综合推荐指南</a></li>
          <li><a href="/pricing-guide/">23家套餐价格对比</a></li>
          <li><a href="/budget-tiers/">免费、一元与便宜机场专题</a></li>
          <li><a href="/tech-lab/iepl/">IEPL与IPLC专线技术解析</a></li>
          <li><a href="/ai-directory/">AI工具导航（11项工具）</a></li>
          <li><a href="/clients/">六大平台客户端教程</a></li>
        </ul>
      </section>

      <section class="rail-section" id="rail-latest-articles">
        <div class="rail-section-head">
          <h3>最新发布文章</h3>
          <a href="/articles/">全部 &rarr;</a>
        </div>
        <ul class="rail-list rail-article-list">
          ${recentHtml}
        </ul>
      </section>

      <section class="rail-section" id="rail-faq-quick">
        <div class="rail-section-head">
          <h3>精选FAQ</h3>
          <a href="/faq/">全部 &rarr;</a>
        </div>
        <ul class="rail-list">
          ${faqItemsHtml}
        </ul>
      </section>
    </div>
  `;
}

  const homeMainHtml = renderHomepageMain(site, questions, publicBrands, specialArticles, homeFaqs);
  const homeToc = extractHomeToc(homeMainHtml);
  const homeHtml = renderLayout({
    site,
    navigation,
    currentPath: '/',
    title: homeTitle,
    description: site.description,
    jsonLd: [homeSchema, orgSchema, buildFaqSchema(homeFaqs)],
    isHomeLayout: true,
    homeTopNav: HOME_TOP_NAV,
    homeRightRailHtml: renderHomepageRightRail({
      brands: publicBrands,
      allArticles,
      faqsByPath,
      homeToc
    }),
    mainHtml: homeMainHtml
  });
  await writeRouteHtml('/', homeHtml);
  publicUrls.push('/');

  // 2. All channel, topic, client & legal pages
  const channelPages = getChannelPagesData(
    site,
    questions,
    publicBrands,
    specialArticles,
    faqsByPath,
    aiTools,
    clients,
    techByChannel,
    aiArticles
  );
  for (const page of channelPages) {
    const crumbs = [
      { label: '首页', url: '/' },
      { label: page.breadcrumb, url: page.path }
    ];
    const jsonLd = [buildBreadcrumbSchema(site, crumbs)];
    if (page.faqs && page.faqs.length) {
      jsonLd.push(buildFaqSchema(page.faqs));
    }
    const html = renderLayout({
      site,
      navigation,
      currentPath: page.path,
      title: `${page.title} - ${site.brandName}`,
      description: page.description,
      breadcrumbs: crumbs,
      jsonLd,
      extraScripts: page.extraScripts || [],
      rightRailHtml: page.rightRailHtml || '',
      mainHtml: renderChannelPageMain(page)
    });
    await writeRouteHtml(page.path, html);
    publicUrls.push(page.path);
  }

  // 2.5 All 11 standalone AI tool category pages (/ai-directory/<id>/)
  for (const tool of aiTools) {
    const crumbs = [
      { label: '首页', url: '/' },
      { label: '主流 AI 平台与工具导航', url: '/ai-directory/' },
      { label: tool.name, url: tool.route }
    ];
    const jsonLd = [buildBreadcrumbSchema(site, crumbs), buildFaqSchema(tool.faqs || [])];
    const toolRightRail = buildRightRailHtml({
      toc: [
        { label: `一、${tool.name} 工具详细介绍`, href: '#tool-overview' },
        { label: `二、${tool.name} 深度文章目录`, href: '#tool-articles' },
        { label: '三、相关教程与诊断入口', href: '#tool-related' },
        { label: `${tool.name} 专属 FAQ`, href: '#page-faq' }
      ],
      clients: [
        { label: 'Windows（TUN 全局接管工具）', url: '/clients/windows/' },
        { label: 'macOS（Shell 与开发终端协同）', url: '/clients/macos/' },
        { label: 'Linux（CLI 与服务环境变量）', url: '/clients/linux/' }
      ],
      faults: [
        { symptom: `${tool.name} 所在地区或风控提示受限`, fix: tool.networkRequirements },
        { symptom: `${tool.name} 常见连接超时或流中断`, fix: tool.troubleshooting }
      ],
      tutorials: (tool.relatedLinks || []).map((l) => ({ label: l.label, url: l.url })),
      techArticles: (tool.featuredArticles || []).map((a) => ({ label: `${a.id} · ${a.title}`, url: a.url }))
    });
    const html = renderLayout({
      site,
      navigation,
      currentPath: tool.route,
      title: `${tool.name} 专题指南：网络连通要求、文章目录与 FAQ - ${site.brandName}`,
      description: `${tool.name}（${tool.category}）独立专题页：${tool.tagline}`,
      breadcrumbs: crumbs,
      jsonLd,
      rightRailHtml: toolRightRail,
      mainHtml: renderAiCategoryMain(tool, aiTools)
    });
    await writeRouteHtml(tool.route, html);
    publicUrls.push(tool.route);
  }

  // 3. All 23 brand detail pages (/brands/<id>/)
  for (const brand of publicBrands) {
    const crumbs = [
      { label: '首页', url: '/' },
      { label: '23家品牌评测名录', url: '/directory/' },
      { label: brand.name, url: brand.detailUrl }
    ];
    const title = `${brand.name}机场评测与套餐档案（¥${brand.price}起 / ${brand.protocol}） - ${site.brandName}`;
    const desc = `${brand.name}（建档 #${brand.displayCode}）独立评测档案：起步价 ¥${brand.price}/月、线路 ${brand.routeDisplay}、协议 ${brand.protocol}${brand.hasCoupon ? `、优惠码 ${brand.coupon}` : ''}，含兼容性、使用场景与待核验说明。`;

    const html = renderLayout({
      site,
      navigation,
      currentPath: brand.detailUrl,
      title,
      description: desc,
      ogType: 'article',
      breadcrumbs: crumbs,
      jsonLd: [buildBreadcrumbSchema(site, crumbs), buildFaqSchema(brand.profile.faqs)],
      mainHtml: renderBrandDetailPage(site, brand, publicBrands, questions)
    });
    await writeRouteHtml(brand.detailUrl, html);
    publicUrls.push(brand.detailUrl);
  }

  // 4. All 20 benchmark question pages + 12 special articles (32 full articles)
  const benchMap = new Map(benchmarkArticles.map((a) => [a.id, a]));
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const article = benchMap.get(q.id);
    if (!article) {
      throw new Error(`Missing Stage 3 full article content for benchmark ${q.id}`);
    }
    const related = [
      benchmarkArticles[(i + 1) % benchmarkArticles.length],
      benchmarkArticles[(i + 2) % benchmarkArticles.length],
      specialArticles[i % specialArticles.length]
    ];
    const crumbs = [
      { label: '首页', url: '/' },
      { label: '研究目录', url: '/articles/' },
      { label: article.id, url: article.url }
    ];
    const articleSchema = {
      '@context': 'https://schema.org',
      '@type': 'Article',
      inLanguage: 'zh-CN',
      headline: article.title,
      description: article.description,
      image: article.diagram ? `${site.domain}/assets/${article.diagram}` : `${site.domain}/assets/logo.svg`,
      datePublished: article.updatedAt,
      dateModified: article.updatedAt,
      mainEntityOfPage: `${site.domain}${article.url}`,
      author: { '@type': 'Organization', name: site.brandName },
      publisher: {
        '@type': 'Organization',
        name: site.brandName,
        url: `${site.domain}/`,
        logo: { '@type': 'ImageObject', url: `${site.domain}/assets/logo.svg` }
      }
    };
    const html = renderLayout({
      site,
      navigation,
      currentPath: article.url,
      title: `${article.title} - ${site.brandName}`,
      description: article.description,
      ogType: 'article',
      breadcrumbs: crumbs,
      jsonLd: [articleSchema, buildBreadcrumbSchema(site, crumbs), buildFaqSchema(article.faqs)],
      rightRailHtml: buildArticleRightRail(article, related),
      mainHtml: renderFullArticlePage(site, article, related)
    });
    await writeRouteHtml(article.url, html);
    publicUrls.push(article.url);
  }

  for (let i = 0; i < specialArticles.length; i++) {
    const article = specialArticles[i];
    const related = [
      specialArticles[(i + 1) % specialArticles.length],
      specialArticles[(i + 2) % specialArticles.length],
      benchmarkArticles[i % benchmarkArticles.length]
    ];
    const crumbs = [
      { label: '首页', url: '/' },
      { label: '文章目录', url: '/articles/' },
      { label: article.id, url: article.url }
    ];
    const articleSchema = {
      '@context': 'https://schema.org',
      '@type': 'Article',
      inLanguage: 'zh-CN',
      headline: article.title,
      description: article.description,
      image: article.diagram ? `${site.domain}/assets/${article.diagram}` : `${site.domain}/assets/logo.svg`,
      datePublished: article.updatedAt,
      dateModified: article.updatedAt,
      mainEntityOfPage: `${site.domain}${article.url}`,
      author: { '@type': 'Organization', name: site.brandName },
      publisher: {
        '@type': 'Organization',
        name: site.brandName,
        url: `${site.domain}/`,
        logo: { '@type': 'ImageObject', url: `${site.domain}/assets/logo.svg` }
      }
    };
    const html = renderLayout({
      site,
      navigation,
      currentPath: article.url,
      title: `${article.title} - ${site.brandName}`,
      description: article.description,
      ogType: 'article',
      breadcrumbs: crumbs,
      jsonLd: [articleSchema, buildBreadcrumbSchema(site, crumbs), buildFaqSchema(article.faqs)],
      rightRailHtml: buildArticleRightRail(article, related),
      mainHtml: renderFullArticlePage(site, article, related)
    });
    await writeRouteHtml(article.url, html);
    publicUrls.push(article.url);
  }

  // 4.8 All 32 technical depth articles (/tech-lab/<channel>/<slug>/)
  const TECH_CHANNEL_META = [
    { prefix: 'IEPL-', key: 'iepl', label: 'IEPL 专线深度解析', url: '/tech-lab/iepl/' },
    { prefix: 'IPLC-', key: 'iplc', label: 'IPLC 独享电路解析', url: '/tech-lab/iplc/' },
    { prefix: 'VLESS-', key: 'vless', label: 'VLESS 与 Reality 协议解析', url: '/tech-lab/vless-reality/' },
    { prefix: 'SPEED-', key: 'speed', label: '跨境测速与稳态基准', url: '/tech-lab/speed-stability/' }
  ];
  for (const article of techArticles) {
    const channelMeta = TECH_CHANNEL_META.find((m) => article.id.startsWith(m.prefix)) || TECH_CHANNEL_META[0];
    const channelList = techByChannel[channelMeta.key] || [];
    const curIdx = channelList.findIndex((item) => item.id === article.id);
    const sameChannelSiblings = [
      channelList[(curIdx + 1) % channelList.length],
      channelList[(curIdx + 2) % channelList.length]
    ].filter(Boolean);
    const otherChannelMeta = TECH_CHANNEL_META[(TECH_CHANNEL_META.indexOf(channelMeta) + 1) % TECH_CHANNEL_META.length];
    const crossChannelItem = (techByChannel[otherChannelMeta.key] || [])[0];
    const related = [...sameChannelSiblings, crossChannelItem].filter(Boolean);

    const crumbs = [
      { label: '首页', url: '/' },
      { label: '传输与线路技术专题', url: '/tech-lab/' },
      { label: channelMeta.label, url: channelMeta.url },
      { label: article.id, url: article.url }
    ];
    const articleSchema = {
      '@context': 'https://schema.org',
      '@type': 'Article',
      inLanguage: 'zh-CN',
      headline: article.title,
      description: article.description,
      image: article.diagram ? `${site.domain}/assets/${article.diagram}` : `${site.domain}/assets/logo.svg`,
      datePublished: article.updatedAt,
      dateModified: article.updatedAt,
      mainEntityOfPage: `${site.domain}${article.url}`,
      author: { '@type': 'Organization', name: site.brandName },
      publisher: {
        '@type': 'Organization',
        name: site.brandName,
        url: `${site.domain}/`,
        logo: { '@type': 'ImageObject', url: `${site.domain}/assets/logo.svg` }
      }
    };
    const html = renderLayout({
      site,
      navigation,
      currentPath: article.url,
      title: `${article.title} - ${site.brandName}`,
      description: article.description,
      ogType: 'article',
      breadcrumbs: crumbs,
      jsonLd: [articleSchema, buildBreadcrumbSchema(site, crumbs), buildFaqSchema(article.faqs)],
      rightRailHtml: buildArticleRightRail(article, related),
      mainHtml: renderFullArticlePage(site, article, related)
    });
    await writeRouteHtml(article.url, html);
    publicUrls.push(article.url);
  }

  // 4.9 All 22 dedicated AI tool depth articles (/ai-directory/<cat>/<slug>/)
  const aiToolById = new Map(aiTools.map((t) => [t.id, t]));
  for (let i = 0; i < aiArticles.length; i++) {
    const article = aiArticles[i];
    const toolMeta = aiToolById.get(article.aiCategoryId) || aiTools[0];
    const siblingSameCat = aiArticles.find((a) => a.aiCategoryId === article.aiCategoryId && a.id !== article.id);
    const nextAiA = aiArticles[(i + 2) % aiArticles.length];
    const nextAiB = aiArticles[(i + 4) % aiArticles.length];
    const related = [siblingSameCat, nextAiA, nextAiB].filter(Boolean).slice(0, 3);

    const crumbs = [
      { label: '首页', url: '/' },
      { label: '主流 AI 平台与工具导航', url: '/ai-directory/' },
      { label: toolMeta.name, url: toolMeta.route },
      { label: article.id, url: article.url }
    ];
    const articleSchema = {
      '@context': 'https://schema.org',
      '@type': 'Article',
      inLanguage: 'zh-CN',
      headline: article.title,
      description: article.description,
      image: `${site.domain}/assets/logo.svg`,
      datePublished: article.updatedAt,
      dateModified: article.updatedAt,
      mainEntityOfPage: `${site.domain}${article.url}`,
      author: { '@type': 'Organization', name: site.brandName },
      publisher: {
        '@type': 'Organization',
        name: site.brandName,
        url: `${site.domain}/`,
        logo: { '@type': 'ImageObject', url: `${site.domain}/assets/logo.svg` }
      }
    };
    const html = renderLayout({
      site,
      navigation,
      currentPath: article.url,
      title: `${article.title} - ${site.brandName}`,
      description: article.description,
      ogType: 'article',
      breadcrumbs: crumbs,
      jsonLd: [articleSchema, buildBreadcrumbSchema(site, crumbs), buildFaqSchema(article.faqs)],
      rightRailHtml: buildArticleRightRail(article, related),
      mainHtml: renderFullArticlePage(site, article, related)
    });
    await writeRouteHtml(article.url, html);
    publicUrls.push(article.url);
  }

  // 5. 404.html
  const notFoundHtml = renderLayout({
    site,
    navigation,
    currentPath: '/404.html',
    title: `页面未找到 (404) - ${site.brandName}`,
    description: '您访问的页面不存在，请返回机场精选评测网首页或 23 家品牌名录。',
    noindex: true,
    mainHtml: render404Main()
  });
  await fs.writeFile(path.join(DIST_DIR, '404.html'), notFoundHtml, 'utf8');

  // 6. robots.txt
  const robotsTxt = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /go/',
    'Disallow: /src/',
    'Disallow: /data/',
    'Disallow: /scripts/',
    'Disallow: /server/',
    'Disallow: /docs/',
    'Disallow: /dist/',
    '',
    `Sitemap: ${site.domain}/sitemap.xml`,
    ''
  ].join('\n');
  await fs.writeFile(path.join(DIST_DIR, 'robots.txt'), robotsTxt, 'utf8');

  // 7. sitemap.xml
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${publicUrls
  .map(
    (u) => `  <url>
    <loc>${escapeHtml(site.domain + u)}</loc>
    <lastmod>${escapeHtml(site.updatedAt)}</lastmod>
  </url>`
  )
  .join('\n')}
</urlset>
`;
  await fs.writeFile(path.join(DIST_DIR, 'sitemap.xml'), sitemapXml, 'utf8');

  // 8. Canonical 301 Redirects (_redirects — never touches /go/* which stays 302)
  const redirectsRules = [
    `https://www.${site.hostname}/* ${site.domain}/:splat 301`,
    '/index.html / 301',
    '/home / 301',
    '/home/ / 301',
    '/brands /directory/ 301',
    '/brands/ /directory/ 301',
    '/blog /articles/ 301',
    '/blog/ /articles/ 301',
    '/tutorials /clients/ 301',
    '/tutorials/ /clients/ 301',
    '/ai /ai-directory/ 301',
    '/ai/ /ai-directory/ 301',
    '/pricing /pricing-guide/ 301',
    '/pricing/ /pricing-guide/ 301',
    '/contact /about/#contact 301',
    '/contact/ /about/#contact 301',
    ''
  ].join('\n');
  await fs.writeFile(path.join(DIST_DIR, '_redirects'), redirectsRules, 'utf8');

  // 9. Mirror built static site to project root (for direct root deployment)
  const ROOT_PUBLISHED_DIRS = [
    'about',
    'ai-directory',
    'articles',
    'assets',
    'benchmarks',
    'brands',
    'budget-tiers',
    'clients',
    'directory',
    'faq',
    'featured',
    'js',
    'legal',
    'pricing-guide',
    'rankings',
    'reviews',
    'styles',
    'tech-lab',
    'tools'
  ];
  const ROOT_PUBLISHED_FILES = ['index.html', '404.html', 'robots.txt', 'sitemap.xml', '_redirects'];

  for (const dirName of ROOT_PUBLISHED_DIRS) {
    const destDir = path.join(ROOT_DIR, dirName);
    await fs.rm(destDir, { recursive: true, force: true });
    await copyDir(path.join(DIST_DIR, dirName), destDir);
  }
  for (const fileName of ROOT_PUBLISHED_FILES) {
    await fs.copyFile(path.join(DIST_DIR, fileName), path.join(ROOT_DIR, fileName));
  }

  console.log(`[build] 构建完成并已同步至项目根目录及 dist/: ${publicUrls.length} 个公开路由（含 ${allArticles.length} 篇完整长文、${publicBrands.length} 家品牌详情页、${aiTools.length} 个 AI 独立分类专题与 112 页上下文右侧栏） + 404.html + robots.txt + sitemap.xml + _redirects`);
}

build().catch((err) => {
  console.error('[build] 构建失败:', err);
  process.exit(1);
});
