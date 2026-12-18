import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadOrderedBrands } from './load-brands.mjs';
import { buildBreadcrumbSchema, escapeHtml, renderLayout } from './templates.mjs';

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
      ? `<span class="badge badge-rose">线路: 待核验</span>`
      : `<span class="badge badge-teal">${escapeHtml(brand.route)}</span>`;

  return `<article class="brand-card" data-brand-id="${escapeHtml(brand.id)}" data-price-tier="${escapeHtml(brand.priceTier)}" data-route-type="${escapeHtml(brand.routeType)}" data-has-coupon="${brand.hasCoupon ? '1' : '0'}">
    <div class="brand-card-top">
      <span class="brand-order-num">建档 #${escapeHtml(brand.displayCode)}</span>
      <span class="brand-price-tag">¥${escapeHtml(brand.price)} / 月起</span>
    </div>
    <h3><a href="${escapeHtml(brand.detailUrl)}">${escapeHtml(brand.name)}</a></h3>
    <div class="brand-meta-row">
      ${routeBadge}
      <span class="badge badge-cobalt">${escapeHtml(brand.protocol)}</span>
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

  const questionCardsHtml = questions
    .map((q) => {
      const subsectionsHtml = q.subsections
        .map(
          (sub) => `<li class="subsection-item">
            <strong>${sub.index}. ${escapeHtml(sub.heading)}</strong>
            <span>${escapeHtml(sub.brief)}</span>
          </li>`
        )
        .join('\n');

      return `<article class="question-card" id="${escapeHtml(q.id)}">
        <div class="question-card-head">
          <span class="question-id">${escapeHtml(q.id)}</span>
          <span class="badge badge-cobalt">${escapeHtml(q.category)}</span>
        </div>
        <h3><a href="${escapeHtml(q.url)}">${escapeHtml(q.title)}</a></h3>
        <p class="question-summary">${escapeHtml(q.summary)}</p>
        <ul class="subsection-list" aria-label="${escapeHtml(q.id)} 三大内容小节">
          ${subsectionsHtml}
        </ul>
        <div class="card-footer-actions">
          <a class="btn btn-outline" href="${escapeHtml(q.url)}">阅读专题长文与 FAQ</a>
        </div>
      </article>`;
    })
    .join('\n');

  const featuredSpecialIds = ['A-01', 'A-02', 'A-04', 'A-06', 'A-07', 'A-11'];
  const latestSpecials = featuredSpecialIds
    .map((id) => specialArticles.find((a) => a.id === id))
    .filter(Boolean);
  const latestHtml = latestSpecials
    .map(
      (a) => `<article class="card">
        <span class="badge badge-neutral">${escapeHtml(a.id)} · ${escapeHtml(a.category)}</span>
        <h3><a href="${escapeHtml(a.url)}">${escapeHtml(a.title)}</a></h3>
        <p>${escapeHtml(a.description)}</p>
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
    <!-- 1. 全新品牌视觉主视觉区域 -->
    <section class="hero-panel" id="hero">
      <div class="hero-eyebrow">${escapeHtml(site.englishBrand)} · 2027 独立机场评测与技术基准平台</div>
      <h1>${escapeHtml(site.brandName)}：23 家建档名录、32 篇独立评测长文与客户端指南</h1>
      <p class="hero-lead">
        拒绝人为预设名次与主观水文。全站统一读取锁定展示顺序，客观呈现 23 家品牌起步价格、线路定位、VLESS 协议支持与待核验边界，提供 32 篇深度原创技术文章、11 项 AI 工具导航与 6 大系统全流程实操手册。
      </p>
      <div class="hero-actions">
        <a class="btn btn-primary" href="#brand-directory">浏览 23 家完整名录</a>
        <a class="btn btn-teal" href="/rankings/">查看独立排行与对比</a>
        <a class="btn btn-ghost-light" href="#core-questions">直达 20 个核心研究问题</a>
      </div>
      <div class="hero-metrics">
        <div class="metric-chip">
          <strong>23 家</strong>
          <span>已全部导入建档与详情页</span>
        </div>
        <div class="metric-chip">
          <strong>32 篇</strong>
          <span>1500–2000字原创深度长文</span>
        </div>
        <div class="metric-chip">
          <strong>6 平台</strong>
          <span>全端十步配置实操指南</span>
        </div>
        <div class="metric-chip">
          <strong>302 直达</strong>
          <span>23 路服务端跳转 · 零 AFF 泄露</span>
        </div>
      </div>
    </section>

    <!-- 2. 机场推荐入口 -->
    <section class="section-block" id="recommendations">
      <div class="section-header">
        <div>
          <h2>2027 机场推荐与客观选型入口</h2>
          <p class="section-subtitle">按真实使用场景与预算分层切入，所有排序与对比均明确标注评价维度、样本状态与商业披露。</p>
        </div>
        <a class="btn btn-outline" href="/rankings/">查看独立排行与多维对比</a>
      </div>
      <div class="grid-3">
        <article class="card">
          <span class="badge badge-cobalt">年度评鉴</span>
          <h3>2027 机场综合评鉴中心</h3>
          <p>聚焦新手避坑、23 家品牌价位分布、IEPL/IPLC 专线鉴别与 AI 平台访问需求选型矩阵。</p>
          <div class="card-footer-actions">
            <a class="btn btn-outline" href="/reviews/">查看综合评鉴</a>
          </div>
        </article>
        <article class="card">
          <span class="badge badge-teal">场景决策</span>
          <h3>梯子哪个好：四类场景选型矩阵</h3>
          <p>按远程开发、AI 办公、4K 流媒体与多设备家庭拆解选型方案与预算归位。</p>
          <div class="card-footer-actions">
            <a class="btn btn-outline" href="/articles/which-proxy-is-better-decision-matrix/">阅读选型矩阵</a>
          </div>
        </article>
        <article class="card">
          <span class="badge badge-neutral">透明准则</span>
          <h3>评测口径与商业披露标准</h3>
          <p>公开数据来源、待核验标注规范与推广披露原则，商业合作绝不篡改原始价格与线路参数。</p>
          <div class="card-footer-actions">
            <a class="btn btn-outline" href="/about/">阅读评测准则</a>
          </div>
        </article>
      </div>
    </section>

    <!-- 3. 23家品牌展示入口 & 4. 主推品牌专题 -->
    <section class="section-block" id="brand-directory">
      <div class="section-header">
        <div>
          <h2>23 家机场品牌评测名录与主推品牌专题</h2>
          <p class="section-subtitle">按锁定展示顺序（#01–#23）统一展示，全部卡片采用均等规格，未核实实测指标均如实标注待核验。</p>
        </div>
        <a class="btn btn-outline" href="/directory/">打开可筛选名录页</a>
      </div>
      <div class="disclosure-banner">
        <strong>客观化与合作披露说明：</strong>${escapeHtml(site.disclosure.summary)}
      </div>

      <!-- 主推品牌专题卡片 -->
      <article class="card" id="featured-brand" style="margin-bottom:18px;">
        <span class="badge badge-teal">主推品牌专题 · 含商业合作披露（非品牌官方认证）</span>
        <h3>${escapeHtml(shandianshu.name)}（建档 #${escapeHtml(shandianshu.displayCode)}）品牌专题与直达入口</h3>
        <p>${escapeHtml(shandianshu.profile.intro)}</p>
        <div class="brand-meta-row">
          <span class="badge badge-cobalt">起步价 ¥${escapeHtml(shandianshu.price)}/月</span>
          <span class="badge badge-teal">${escapeHtml(shandianshu.routeDisplay)}</span>
          <span class="badge badge-neutral">${escapeHtml(shandianshu.protocol)}</span>
          <span class="coupon-pill">优惠码: ${escapeHtml(shandianshu.coupon)}</span>
          <span class="unverified-tag">晚高峰速率与流量配额: 待核验</span>
        </div>
        <div class="card-footer-actions">
          <a class="btn btn-outline" href="${escapeHtml(shandianshu.detailUrl)}">查看品牌详情</a>
          <a class="btn btn-outline" href="/featured/shandianshu/">主推专题页</a>
          <a class="btn btn-primary" href="${escapeHtml(shandianshu.goRoute)}" rel="nofollow noopener">官方购买入口</a>
        </div>
      </article>

      <!-- 23 家统一品牌网格 -->
      <div class="brand-grid">
        ${brandCardsHtml}
      </div>
    </section>

    <!-- 5. 机场价格比较 -->
    <section class="section-block" id="price-comparison">
      <div class="section-header">
        <div>
          <h2>23 家机场套餐价格带对比标尺</h2>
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

    <!-- 6. 20个核心问题入口（每题含三个独立内容小节） -->
    <section class="section-block" id="core-questions">
      <div class="section-header">
        <div>
          <h2>20 个核心研究问题（含三节结构化长文拆解）</h2>
          <p class="section-subtitle">每道核心问题对应一篇 1500–2000 字独立长文（<code>/benchmarks/&lt;slug&gt;/</code>），首页显式展示三大内容小节（背景概念 / 判断步骤 / 场景与注意事项）。</p>
        </div>
        <a class="btn btn-outline" href="/articles/">查看全站 32 篇研究目录</a>
      </div>
      <div class="questions-grid">
        ${questionCardsHtml}
      </div>
    </section>

    <!-- 7. 免费机场、一元机场、一分机场、便宜机场专题 -->
    <section class="section-block" id="budget-tiers">
      <div class="section-header">
        <div>
          <h2>免费、一元、一分与便宜机场专刊（各含 2 篇深度长文）</h2>
          <p class="section-subtitle">客观区分低门槛试错渠道与安全边界，避免被极端营销词误导。</p>
        </div>
        <a class="btn btn-outline" href="/budget-tiers/">查看低价专刊总览</a>
      </div>
      <div class="grid-4">
        <article class="card">
          <span class="badge badge-rose">2篇深析长文</span>
          <h3>免费机场专题</h3>
          <p>评估公共节点的存活周期、带宽争抢以及不登录敏感账号的安全红线。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/budget-tiers/free/">进入专题</a></div>
        </article>
        <article class="card">
          <span class="badge badge-cobalt">2篇深析长文</span>
          <h3>一元机场专题</h3>
          <p>解析一元月付套餐的隐性限速阈值、备用容灾配置与正价续费落差。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/budget-tiers/one-yuan/">进入专题</a></div>
        </article>
        <article class="card">
          <span class="badge badge-neutral">2篇深析长文</span>
          <h3>一分机场专题</h3>
          <p>核验一分钱试用活动的设备绑定门槛、自动续费条款与过渡选型方法。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/budget-tiers/one-cent/">进入专题</a></div>
        </article>
        <article class="card">
          <span class="badge badge-teal">2篇深析长文</span>
          <h3>便宜机场专题</h3>
          <p>汇总 8–15 元建档 9 家样本与倍率折算模型，筛选真正高性价比的实用方案。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/budget-tiers/cheap/">进入专题</a></div>
        </article>
      </div>
    </section>

    <!-- 8. AI工具导航入口 & 10. 技术知识专题 -->
    <section class="section-block" id="ai-tools">
      <div class="section-header">
        <div>
          <h2>AI 工具导航与传输协议技术专题</h2>
          <p class="section-subtitle">覆盖 ChatGPT、Claude、Gemini、Cursor、Copilot、Codex 及多模态工具连通实务，并梳理专线电路与 VLESS 协议。</p>
        </div>
      </div>
      <div class="grid-3">
        <article class="card">
          <span class="badge badge-teal">11项工具导航</span>
          <h3>主流 AI 平台与工具导航</h3>
          <p>含工具定位、使用流程、出口地区与纯净度要求及常见故障排查，并配两篇专项实战长文。</p>
          <div class="card-footer-actions"><a class="btn btn-primary" href="/ai-directory/">打开 AI 工具导航</a></div>
        </article>
        <article class="card" id="tech-topics">
          <span class="badge badge-cobalt">专线与协议</span>
          <h3>IEPL / IPLC 与 VLESS + Reality</h3>
          <p>关联 23 家建档品牌线路分布，深入对比二层以太网专线、独享国际电路及 VLESS 协议特性。</p>
          <div class="card-footer-actions">
            <a class="btn btn-outline" href="/tech-lab/iepl/">IEPL 解析</a>
            <a class="btn btn-outline" href="/tech-lab/iplc/">IPLC 解析</a>
            <a class="btn btn-outline" href="/tech-lab/vless-reality/">VLESS/Reality</a>
          </div>
        </article>
        <article class="card">
          <span class="badge badge-neutral">测速与诊断</span>
          <h3>测速基准与网络诊断工具箱</h3>
          <p>提供单线程吞吐测法、DNS 泄漏验证、Fake-IP/Redir-Host 对照与订阅故障排查清单。</p>
          <div class="card-footer-actions">
            <a class="btn btn-outline" href="/tech-lab/speed-stability/">稳态基准</a>
            <a class="btn btn-outline" href="/tools/diagnostics/">链路诊断箱</a>
          </div>
        </article>
      </div>
    </section>

    <!-- 9. 六大客户端教程入口 -->
    <section class="section-block" id="client-guides">
      <div class="section-header">
        <div>
          <h2>六大平台客户端配置实操入口（各含完整 10 步教程）</h2>
          <p class="section-subtitle">全部 23 家建档品牌均支持 VLESS 协议，可按下方系统教程完成选型、安装、DNS 设置与 TUN/故障排查。</p>
        </div>
        <a class="btn btn-outline" href="/clients/">软件总览</a>
      </div>
      <div class="grid-3">
        <article class="card">
          <h3>Windows 配置实操</h3>
          <p>Clash Verge Rev、v2rayN 选型、服务模式 TUN 虚拟网卡、UWP 回环与 WSL2 联动。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/clients/windows/">进入 Windows 教程</a></div>
        </article>
        <article class="card">
          <h3>macOS 配置实操</h3>
          <p>Apple Silicon 原生端、门禁放行、合盖休眠重连与 zsh 终端快捷代理。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/clients/macos/">进入 macOS 教程</a></div>
        </article>
        <article class="card">
          <h3>Linux 配置实操</h3>
          <p>sing-box / mihomo 内核、systemd 守护进程、透明转发防环回与 Docker 代理。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/clients/linux/">进入 Linux 教程</a></div>
        </article>
        <article class="card">
          <h3>iOS 配置实操</h3>
          <p>外区下载安全步骤、Shadowrocket/Stash 选型与 50MB 内存红线规则瘦身。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/clients/ios/">进入 iOS 教程</a></div>
        </article>
        <article class="card">
          <h3>Android 配置实操</h3>
          <p>分应用代理绕过国内网银、私人 DNS 协调及国产 ROM 后台防杀保活设置。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/clients/android/">进入 Android 教程</a></div>
        </article>
        <article class="card">
          <h3>iPadOS 配置实操</h3>
          <p>平板横屏多任务分流、通用购买共享及蜂窝个人热点隔离边界说明。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/clients/ipados/">进入 iPadOS 教程</a></div>
        </article>
      </div>
    </section>

    <!-- 11. 最新文章 -->
    <section class="section-block" id="latest-articles">
      <div class="section-header">
        <div>
          <h2>最新专题深度长文精选</h2>
          <p class="section-subtitle">精选低价专题、选型战略与 AI 工具深度长文，全站 32 篇独立长文可于目录页一览阅读。</p>
        </div>
        <a class="btn btn-outline" href="/articles/">查看全部 32 篇文章</a>
      </div>
      <div class="grid-3">
        ${latestHtml}
      </div>
    </section>

    <!-- 12. 首页 FAQ -->
    <section class="section-block" id="home-faq">
      <div class="section-header">
        <div>
          <h2>常见问题 FAQ 速览</h2>
          <p class="section-subtitle">提炼自 23 家待核验口径、锁定展示顺序、302 直达、AI 分流与 20 题/客户端联动的深度解答。</p>
        </div>
        <a class="btn btn-outline" href="/faq/">查看全站 FAQ 汇总</a>
      </div>
      <div class="faq-list">
        ${homeFaqItems}
      </div>
    </section>
  `;
}

function renderFullArticlePage(site, article, relatedArticles) {
  const sectionsHtml = article.sections
    .map((sec) => {
      const topParas = (sec.paragraphs || []).map((p) => `<p>${escapeHtml(p)}</p>`).join('\n');
      const h3Html = (sec.h3s || [])
        .map(
          (sub) => `<h3>${escapeHtml(sub.heading)}</h3>
          ${(sub.paragraphs || []).map((p) => `<p>${escapeHtml(p)}</p>`).join('\n')}`
        )
        .join('\n');

      return `<h2>${escapeHtml(sec.h2)}</h2>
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

  return `
    <section class="page-header-card">
      <div class="brand-meta-row">
        <span class="badge badge-cobalt">${escapeHtml(article.id)} · ${escapeHtml(article.category)}</span>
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
      ${sectionsHtml}
      <div class="article-closing-box">
        <strong>总结与核验建议：</strong>${escapeHtml(article.closing)}
      </div>
      ${
        internalLinksHtml
          ? `<h2 style="margin-top:24px;">延伸阅读与站内关联入口</h2><ul>${internalLinksHtml}</ul>`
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
        <a class="btn btn-outline" href="/articles/">查看全站 32 篇文章</a>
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
        <span class="badge badge-cobalt">建档顺序 #${escapeHtml(brand.displayCode)}</span>
        <span class="badge badge-neutral">独立品牌档案 · 非品牌官方认证</span>
      </div>
      <h1>${escapeHtml(brand.name)}（${escapeHtml(brand.id)}）套餐架构、VLESS 支持与购买前核验档案</h1>
      <p>${escapeHtml(brand.profile.intro)}</p>
      <div class="hero-actions" style="margin-top:16px;margin-bottom:0;">
        <a class="btn btn-primary" href="${escapeHtml(brand.goRoute)}" rel="nofollow noopener">前往品牌官网</a>
        <a class="btn btn-teal" href="${escapeHtml(brand.goRoute)}" rel="nofollow noopener">查看套餐详情</a>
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
          <span class="badge badge-teal">已确认优势与特征</span>
          <ul>${prosHtml}</ul>
        </div>
        <div class="card">
          <span class="badge badge-rose">客观局限与待核验边界</span>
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
        <a class="btn btn-teal" href="${escapeHtml(brand.goRoute)}" rel="nofollow noopener">查看套餐详情</a>
        <a class="btn btn-outline" href="${escapeHtml(brand.goRoute)}" rel="nofollow noopener">官方购买入口</a>
      </div>
    </section>
  `;
}

function renderAiDirectoryBody(aiTools) {
  const tocPills = aiTools
    .map((t) => `<a class="toc-pill" href="#tool-${escapeHtml(t.id)}">${escapeHtml(t.name)}</a>`)
    .join('\n');

  const cardsHtml = aiTools
    .map(
      (t) => `<article class="ai-tool-card" id="tool-${escapeHtml(t.id)}">
        <span class="badge badge-cobalt">${escapeHtml(t.category)}</span>
        <h3>${escapeHtml(t.name)}</h3>
        <div class="ai-tool-fields">
          <div class="ai-field"><strong>工具定位</strong><p>${escapeHtml(t.positioning)}</p></div>
          <div class="ai-field"><strong>适用人群</strong><p>${escapeHtml(t.audience)}</p></div>
          <div class="ai-field"><strong>功能说明</strong><p>${escapeHtml(t.features)}</p></div>
          <div class="ai-field"><strong>使用流程</strong><p>${escapeHtml(t.workflow)}</p></div>
          <div class="ai-field"><strong>网络连接要求</strong><p>${escapeHtml(t.networkRequirements)}</p></div>
          <div class="ai-field"><strong>常见故障及解决方法</strong><p>${escapeHtml(t.troubleshooting)}</p></div>
        </div>
      </article>`
    )
    .join('\n');

  return `
    <h2>一、11 类主流 AI 平台与开发工具快速定位导航</h2>
    <p>覆盖通用对话、AI 编程 IDE/CLI、实时学术检索及多模态图像视频语音工具。点击下方标签直达对应工具的完整网络配置与排障卡片：</p>
    <div class="toc-pills">${tocPills}</div>
    <div class="ai-tool-grid">${cardsHtml}</div>
    <h2 style="margin-top:26px;">二、AI 专题深度实战长文</h2>
    <ul>
      <li><a href="/articles/ai-coding-tools-network-setup-guide/">ChatGPT、Claude、Cursor与Codex网络连通实战：纯净IP分流、HTTP/2与终端代理排障</a></li>
      <li><a href="/articles/ai-multimodal-tools-proxy-optimization/">AI图像、视频与语音工具稳定加速指南：大文件传输、WebSocket保活与区域风控应对</a></li>
      <li><a href="/benchmarks/streaming-4k-and-ai-unlock-check/">流媒体解锁与AI平台访问双兼顾指南（JX-13）</a></li>
    </ul>
  `;
}

function renderClientGuideSections(client) {
  const blocks = client.sections
    .map(
      (sec) => `<h2>${escapeHtml(sec.heading)}</h2>
      ${sec.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n')}`
    )
    .join('\n');

  return `${blocks}
  <p style="margin-top:18px;">深度专题长文延伸阅读：<a href="${escapeHtml(client.relatedBenchmarkUrl)}">查看对应系统架构专题长文与深度原理</a> · <a href="/clients/">返回六大系统总览</a></p>`;
}

function getChannelPagesData(site, questions, brands, specialArticles, faqsByPath, aiTools, clients) {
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
      breadcrumb: '23家品牌评测名录',
      badge: '全量 23 家名录 · 锁定展示顺序',
      title: '23 家机场品牌评测名录与实时筛选目录',
      description: '完整收录 23 家建档机场品牌（按锁定展示顺序 #01–#23 排列），支持按价位档、IEPL/IPLC 线路与优惠码实时筛选。',
      extraScripts: ['/scripts/filter.js'],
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
      breadcrumb: '2027 机场综合评鉴',
      badge: '年度评鉴 · 2027',
      title: '2027 机场推荐与 23 家品牌综合评鉴中心',
      description: '覆盖 2027 机场推荐、2027 梯子推荐与 23 家建档品牌客观档案入口，明确区分已核实参数与待核验指标。',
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
      sections: [
        {
          h2: '一、四大重点低价专题直达（每类均含 2 篇完整长文）',
          body: '<div class="grid-2"><div class="card"><h3><a href="/budget-tiers/free/">免费机场专题（2篇）</a></h3><p>公共节点存活周期、带宽争抢与隐私安全红线。</p></div><div class="card"><h3><a href="/budget-tiers/one-yuan/">一元机场专题（2篇）</a></h3><p>低价月付限速阈值、备用容灾配置与续费落差。</p></div><div class="card"><h3><a href="/budget-tiers/one-cent/">一分机场专题（2篇）</a></h3><p>体验活动防刷规则、自动续费识别与转正过渡。</p></div><div class="card"><h3><a href="/budget-tiers/cheap/">便宜机场专题（2篇）</a></h3><p>8–15 元 9 家建档样本参数对照与倍率核算。</p></div></div>'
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
          body: '<div class="grid-2"><div class="card"><span class="badge badge-rose">第 1 篇 (JX-09)</span><h3><a href="/benchmarks/free-airport-security-and-limits/">免费机场到底能不能长期用？公共节点带宽争抢、流量审计与隐私边界全景评测</a></h3><p>系统剖析公共节点可用率天花板、明文/元数据审计风险及合规低成本替代方案。</p></div><div class="card"><span class="badge badge-rose">第 2 篇 (A-01)</span><h3><a href="/articles/free-airport-node-sources-and-privacy-audit/">免费机场节点都从哪来？公共订阅的带宽争抢、流量审计与隐私风险深析</a></h3><p>拆解三类真实供给渠道、拥塞雪崩机制及四层客户端安全隔离操作。</p></div></div>'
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
          body: '<div class="grid-2"><div class="card"><span class="badge badge-cobalt">第 1 篇 (A-02)</span><h3><a href="/articles/one-yuan-airport-bandwidth-and-quota-reality/">一元机场真实成本与限速边界拆解：低价月付的流量额度、设备数与续费落差</a></h3><p>深度拆解一元商业模型的流量限额、设备并发与不适用重度 AI 场景的原因。</p></div><div class="card"><span class="badge badge-cobalt">第 2 篇 (A-03)</span><h3><a href="/articles/one-yuan-airport-backup-configuration-guide/">一元机场适合当备用梯子吗？双订阅容灾分流、防超扣流量与购前核验手册</a></h3><p>演示如何在客户端配置主备异构订阅、防流量偷跑与每月十秒备线存活演练。</p></div></div><p style="margin-top:12px;">交叉延伸：<a href="/benchmarks/one-yuan-one-cent-trial-guide/">一元机场与一分机场综合风控核验（JX-10）</a></p>'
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
          body: '<div class="grid-2"><div class="card"><span class="badge badge-teal">第 1 篇 (JX-08)</span><h3><a href="/benchmarks/budget-airport-price-per-gb-model/">便宜机场和便宜梯子怎么算真实单价？折算流量倍率、重置日与并发上限后的账单真相</a></h3><p>提供标准每 GB 折算公式与按量流量包对比模型。</p></div><div class="card"><span class="badge badge-teal">第 2 篇 (A-06)</span><h3><a href="/articles/cheap-airport-8-to-15-yuan-tier-audit/">便宜机场与便宜梯子选购实录：8元至15元档位9家建档样本的参数对照与核验法</a></h3><p>逐一盘点名录中 ¥8 六家与 ¥15 三家的真实协议、优惠码与待核验界限。</p></div></div>'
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
      sections: [
        {
          h2: '一、技术研究子频道',
          body: '<div class="grid-2"><div class="card"><h3><a href="/tech-lab/iepl/">IEPL 专线深度解析</a></h3><p>二层以太网透传与晚高峰抖动抑制（含 ' + ieplBrands.length + ' 家对应品牌）。</p></div><div class="card"><h3><a href="/tech-lab/iplc/">IPLC 独享电路解析</a></h3><p>点到点专有电路的溢价临界点（含 ' + iplcBrands.length + ' 家对应品牌）。</p></div><div class="card"><h3><a href="/tech-lab/vless-reality/">VLESS 与 Reality 协议解析</a></h3><p>轻量化协议头与全部 23 家 VLESS 生态兼容性。</p></div><div class="card"><h3><a href="/tech-lab/speed-stability/">跨境测速与稳态基准</a></h3><p>单线程持续吞吐与丢包方差评测。</p></div></div>'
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
      sections: [
        {
          h2: '一、为什么 IEPL 在晚高峰更具稳定性优势',
          body: '<p>IEPL 通过运营商预留的国际以太网电路转发跨境中段流量，有效规避常规公网出口排队丢包。</p><p>关联长文：<a href="/benchmarks/iepl-layer2-sla-and-peering/">IEPL专线在实际体验中强在哪？（JX-05）</a> · <a href="/benchmarks/dedicated-line-airport-identification/">真假专线鉴别法（JX-04）</a></p>'
        },
        {
          h2: `二、数据层标称 IEPL 路线的建档品牌（${ieplBrands.length}家）`,
          body: renderBrandListInline(ieplBrands)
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
      sections: [
        {
          h2: '一、IPLC 的成本结构与适用场景',
          body: '<p>独享国际电路成本显著高于常规中转，对普通个人用户而言需权衡实际业务收益。</p><p>关联长文：<a href="/benchmarks/iplc-private-circuit-scenarios/">IPLC专线值得额外付溢价吗？（JX-06）</a> · <a href="/benchmarks/dedicated-line-airport-identification/">真假专线鉴别法（JX-04）</a></p>'
        },
        {
          h2: `二、数据层标称 IPLC 专线的建档品牌（${iplcBrands.length}家）`,
          body: renderBrandListInline(iplcBrands)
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
      sections: [
        {
          h2: '一、内核升级与全库兼容检查',
          body: '<p>本次建档的全部 23 家品牌均确认支持 <strong>VLESS</strong> 协议。使用前请确保本地客户端运行最新版 mihomo、sing-box 或 Xray-core 内核。</p><p>关联长文：<a href="/benchmarks/vless-reality-deployment-audit/">VLESS加Reality为什么成为主流标配？（JX-07）</a> · <a href="/directory/">查看 23 家完整名录</a></p>'
        }
      ]
    },
    {
      path: '/tech-lab/speed-stability/',
      breadcrumb: '跨境测速与稳态基准',
      badge: '实测方法论',
      title: '跨境测速指标与晚高峰稳态评估基准',
      description: '区分多线程峰值带宽、单线程持续传输速率与 4K 起播首帧时间，建立客观测速认知。',
      sections: [
        {
          h2: '一、建立可复现的本地自测流程',
          body: '<p>在 20:00–23:30 窗口记录单线程持续下载速度、连续 Ping 丢包率及长连接 SSH 保活表现。</p><p>关联长文：<a href="/benchmarks/bandwidth-speed-and-single-thread-test/">机场测速图怎么看才不被误导？（JX-12）</a> · <a href="/benchmarks/stable-airport-peak-hour-audit/">什么是真正意义上的稳定机场？（JX-03）</a></p>'
        }
      ]
    },
    {
      path: '/tools/diagnostics/',
      breadcrumb: '网络连通与链路诊断箱',
      badge: '排查工具箱',
      title: '网络连通与链路诊断工具箱',
      description: '汇总 DNS 泄漏检测、Fake-IP 与 Redir-Host 模式对照、系统代理残留清理及订阅超时排查步骤。',
      sections: [
        {
          h2: '一、五步日常故障自查顺序',
          body: '<ol><li>核对本地系统时间误差是否在 30 秒内；</li><li>确认客户端处于规则模式而非全局错误分流；</li><li>排查系统私人 DNS 或浏览器安全 DNS 抢答；</li><li>验证订阅域名直连或备用域名可拉取；</li><li>切换不同接入协议（如 TCP/Reality 与 QUIC/Hysteria2）。</li></ol><p>深入长文：<a href="/benchmarks/split-routing-and-dns-leak-defense/">分流规则配置与DNS防泄漏实战（JX-14）</a> · <a href="/benchmarks/subscription-format-and-node-hygiene/">订阅链接无法更新排查（JX-15）</a></p>'
        }
      ]
    },
    {
      path: '/ai-directory/',
      breadcrumb: '主流 AI 平台与工具导航',
      badge: 'AI 连通导航 · 11项完整指南',
      title: '主流 AI 平台与生产力工具导航中心',
      description: '完整覆盖 ChatGPT、Claude、Gemini、Perplexity、Cursor、GitHub Copilot、Codex 及 AI 编程/图像/视频/语音工具的定位、流程、网络连接要求与排障解法。',
      faqs: faqsByPath['/ai-directory/'] || [],
      faqTitle: 'AI 平台网络连通与防风控 FAQ',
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
      sections: [
        {
          h2: '一、按操作系统进入十步配置实操',
          body: '<div class="grid-3"><div class="card"><h3><a href="/clients/windows/">Windows 实操</a></h3><p>Clash Verge Rev / v2rayN / 服务模式 TUN / WSL2</p></div><div class="card"><h3><a href="/clients/macos/">macOS 实操</a></h3><p>Apple Silicon 原生 / 门禁放行 / 休眠自愈</p></div><div class="card"><h3><a href="/clients/linux/">Linux 实操</a></h3><p>sing-box / systemd / apt &amp; Docker 代理</p></div><div class="card"><h3><a href="/clients/ios/">iOS 实操</a></h3><p>外区商店安全下载 / Shadowrocket / 50MB 规则瘦身</p></div><div class="card"><h3><a href="/clients/android/">Android 实操</a></h3><p>分应用绕过 / 关闭私人 DNS / ROM 防杀后台</p></div><div class="card"><h3><a href="/clients/ipados/">iPadOS 实操</a></h3><p>台前调度分流 / 通用购买共享与热点边界</p></div></div>'
        }
      ]
    },
    ...clientPages,
    {
      path: '/articles/',
      breadcrumb: '精选评测动态流',
      badge: '全站内容索引 · 32篇深度长文',
      title: '机场精选评测网全站文章目录（32 篇独立长文 + 23 家品牌档案）',
      description: '集中索引本站 20 篇核心基准研究（JX-01–JX-20）、12 篇专题深度长文（A-01–A-12）与 23 家机场品牌详情档案。',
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
          h2: '三、23 家品牌独立档案快速索引（#01 至 #23）',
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
      description: '介绍机场精选评测网的建站宗旨、客观测试口径、商业合作披露机制以及未核实数据如实标明待核验的原则。',
      sections: [
        {
          h2: '一、我们的独立评测三原则',
          body: '<ul><li><strong>客观展示</strong>：所有品牌按统一规格披露价格、架构、协议与已核实优缺点，不使用“固定第一名”或虚假席位诱导，未核实指标统一标注为待核验。</li><li><strong>透明披露</strong>：凡涉及商业推广或联盟返佣的入口均明确标注，且推广合作绝不修改原始价格与技术参数。</li><li><strong>隐私直达</strong>：所有跳转链接统一经由服务端 <code>/go/&lt;id&gt;</code> 返回 HTTP 302，前端页面绝不暴露原始推广地址或邀请码参数。</li></ul>'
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
          h2: '一、已建档资料与商业合作披露',
          body: `<p>闪电鼠（建档 #${escapeHtml(shandianshu.displayCode)}）为本站商业合作披露重点品牌之一，本站严格遵守规范四客观呈现原则，绝不冒充品牌官方认证或虚构测速结果。</p><dl class="spec-grid"><div class="spec-box"><dt>起步价格</dt><dd>¥${escapeHtml(shandianshu.price)} / 月</dd></div><div class="spec-box"><dt>公开优惠码</dt><dd>${escapeHtml(shandianshu.coupon)}</dd></div><div class="spec-box"><dt>线路定位</dt><dd>${escapeHtml(shandianshu.routeDisplay)}</dd></div><div class="spec-box"><dt>支持协议 / 实测速率</dt><dd>${escapeHtml(shandianshu.protocol)} / 晚高峰实测待核验</dd></div></dl><p><a class="btn btn-primary" href="${escapeHtml(shandianshu.goRoute)}" rel="nofollow noopener">前往品牌官网</a> <a class="btn btn-outline" href="${escapeHtml(shandianshu.detailUrl)}">进入完整品牌档案</a></p>`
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
          h2: '一、披露原则',
          body: `<p>${escapeHtml(site.disclosure.summary)}</p><p>用户通过站内 <code>/go/&lt;id&gt;</code> 点击品牌套餐直达入口时，本站可能会在用户完成购买后获得相应推广分成，但这不会增加用户的购买成本，也不会改变实测数据呈现口径。</p>`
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
          h2: '一、数据最小化原则',
          body: '<p>本站为纯静态内容与评测研究平台，不要求访客注册账号，也不在前端植入跨站追踪脚本；左侧导航折叠状态仅保存在用户浏览器本地 <code>localStorage</code> 中。</p><p>服务端 <code>/go/&lt;id&gt;</code> 跳转响应强制附带 <code>Referrer-Policy: no-referrer</code> 与 <code>Cache-Control: no-store</code>。</p>'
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
          h2: '一、信息时效与责任边界',
          body: '<p>本站发布的线路分析、价格区间、23 家品牌建档资料与客户端配置指南均基于建档日期公开信息与技术研究整理，供网络技术学习与客观对比参考。第三方服务商可能随时调整套餐条款、优惠码或节点状况，请以购买前服务商官网实时说明为准。</p>'
        }
      ]
    }
  ];
}

function renderChannelPageMain(page) {
  const sectionsHtml = page.sections
    .map((sec) => {
      if (sec.rawHtml) return sec.rawHtml;
      return `<h2>${escapeHtml(sec.h2)}</h2>\n${sec.body}`;
    })
    .join('\n');

  const faqBlock =
    page.faqs && page.faqs.length
      ? renderFaqSection(page.faqTitle || '常见问题 FAQ', '', page.faqs)
      : '';

  return `
    <section class="page-header-card">
      <span class="badge badge-cobalt">${escapeHtml(page.badge)}</span>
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
      <span class="badge badge-rose">HTTP 404</span>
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
    'special-topics-07-12.json'
  ];
  const groups = await Promise.all(files.map((f) => readJson(path.join(ARTICLES_DIR, f))));
  const all = groups.flat();
  const benchmarkArticles = all.filter((a) => a.id.startsWith('JX-'));
  const specialArticles = all.filter((a) => a.id.startsWith('A-'));
  return { benchmarkArticles, specialArticles, allArticles: all };
}

async function build() {
  const site = await readJson(path.join(DATA_DIR, 'site.json'));
  const navigation = await readJson(path.join(DATA_DIR, 'navigation.json'));
  const questions = await readJson(path.join(DATA_DIR, 'questions.json'));
  const faqsByPath = await readJson(path.join(CONTENT_DIR, 'faqs.json'));
  const aiTools = await readJson(path.join(CONTENT_DIR, 'ai-tools.json'));
  const clients = await readJson(path.join(CONTENT_DIR, 'clients.json'));
  const { benchmarkArticles, specialArticles, allArticles } = await loadAllArticles();
  const { publicBrands, serverRedirects } = await loadOrderedBrands();

  // Generate server-only redirect map module under functions/go/ (never copied into dist/)
  await fs.mkdir(FUNCTIONS_GO_DIR, { recursive: true });
  const redirectsModuleCode = `// Auto-generated server-side redirect map by scripts/build.mjs. Never bundle into dist/.\nexport const REDIRECT_MAP = ${JSON.stringify(serverRedirects, null, 2)};\n`;
  await fs.writeFile(path.join(FUNCTIONS_GO_DIR, '_redirects-map.js'), redirectsModuleCode, 'utf8');

  await fs.rm(DIST_DIR, { recursive: true, force: true });
  await fs.mkdir(DIST_DIR, { recursive: true });

  // Copy static assets (strictly styles, scripts, assets — NEVER src/data or src/content)
  await copyDir(path.join(SRC_DIR, 'styles'), path.join(DIST_DIR, 'styles'));
  await copyDir(path.join(SRC_DIR, 'scripts'), path.join(DIST_DIR, 'scripts'));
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
  const homeHtml = renderLayout({
    site,
    navigation,
    currentPath: '/',
    title: homeTitle,
    description: site.description,
    jsonLd: [homeSchema, buildFaqSchema(homeFaqs)],
    mainHtml: renderHomepageMain(site, questions, publicBrands, specialArticles, homeFaqs)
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
    clients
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
      mainHtml: renderChannelPageMain(page)
    });
    await writeRouteHtml(page.path, html);
    publicUrls.push(page.path);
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
      headline: article.title,
      description: article.description,
      datePublished: article.updatedAt,
      dateModified: article.updatedAt,
      mainEntityOfPage: `${site.domain}${article.url}`,
      author: { '@type': 'Organization', name: site.brandName },
      publisher: { '@type': 'Organization', name: site.brandName, url: `${site.domain}/` }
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
      headline: article.title,
      description: article.description,
      datePublished: article.updatedAt,
      dateModified: article.updatedAt,
      mainEntityOfPage: `${site.domain}${article.url}`,
      author: { '@type': 'Organization', name: site.brandName },
      publisher: { '@type': 'Organization', name: site.brandName, url: `${site.domain}/` }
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

  console.log(`[build] 构建完成: ${publicUrls.length} 个公开路由（含 ${allArticles.length} 篇完整长文与 23 家品牌详情页） + 404.html + robots.txt + sitemap.xml -> dist/`);
}

build().catch((err) => {
  console.error('[build] 构建失败:', err);
  process.exit(1);
});
