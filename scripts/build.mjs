import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadOrderedBrands } from './load-brands.mjs';
import { buildBreadcrumbSchema, escapeHtml, renderLayout } from './templates.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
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

function renderHomepageMain(site, questions, brands) {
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
          <a class="btn btn-outline" href="${escapeHtml(q.url)}">阅读专题与 FAQ</a>
        </div>
      </article>`;
    })
    .join('\n');

  const latestItems = questions.slice(0, 6);
  const latestHtml = latestItems
    .map(
      (q) => `<article class="card">
        <span class="badge badge-neutral">${escapeHtml(q.id)} · ${escapeHtml(q.category)}</span>
        <h3><a href="${escapeHtml(q.url)}">${escapeHtml(q.title)}</a></h3>
        <p>${escapeHtml(q.summary)}</p>
      </article>`
    )
    .join('\n');

  return `
    <!-- 1. 全新品牌视觉主视觉区域 -->
    <section class="hero-panel" id="hero">
      <div class="hero-eyebrow">${escapeHtml(site.englishBrand)} · 2027 独立机场评测与技术基准平台</div>
      <h1>${escapeHtml(site.brandName)}：23 家建档名录、客观价格标尺与跨境线路评测</h1>
      <p class="hero-lead">
        拒绝人为预设名次与主观水文。全站统一读取锁定展示顺序，客观呈现 23 家机场品牌起步价格、线路定位、VLESS 协议支持与已核实/待核验边界，并提供服务端 HTTP 302 无感直达与 20 项核心技术研究。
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
          <strong>20 篇</strong>
          <span>核心问题 × 3 节结构化研究</span>
        </div>
        <div class="metric-chip">
          <strong>6 平台</strong>
          <span>全端客户端配置实操指南</span>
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
          <span class="badge badge-teal">独立排行</span>
          <h3>23 家多维度对比与指标拆解</h3>
          <p>全库 23 家统一采用锁定展示顺序与客观表格字段对照，明示待核验测速与口碑边界。</p>
          <div class="card-footer-actions">
            <a class="btn btn-outline" href="/rankings/">查看独立对比</a>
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
          <h2>20 个核心研究问题（含三节结构化实测拆解）</h2>
          <p class="section-subtitle">每道核心问题对应独立原创研究页面（<code>/benchmarks/&lt;slug&gt;/</code>），首页显式展示三大内容小节与直达入口。</p>
        </div>
        <a class="btn btn-outline" href="/articles/">查看全站研究目录</a>
      </div>
      <div class="questions-grid">
        ${questionCardsHtml}
      </div>
    </section>

    <!-- 7. 免费机场、一元机场、一分机场、便宜机场专题 -->
    <section class="section-block" id="budget-tiers">
      <div class="section-header">
        <div>
          <h2>免费、一元、一分与便宜机场专刊</h2>
          <p class="section-subtitle">客观区分低门槛试错渠道与安全边界，避免被极端营销词误导。</p>
        </div>
        <a class="btn btn-outline" href="/budget-tiers/">查看低价专刊总览</a>
      </div>
      <div class="grid-4">
        <article class="card">
          <span class="badge badge-rose">风险核查</span>
          <h3>免费机场专题</h3>
          <p>评估公共节点的存活周期、带宽争抢以及不登录敏感账号的安全红线。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/budget-tiers/free/">进入专题</a></div>
        </article>
        <article class="card">
          <span class="badge badge-cobalt">低价试错</span>
          <h3>一元机场专题</h3>
          <p>解析一元月付套餐的隐性限速阈值、节点数量与正价续费落差。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/budget-tiers/one-yuan/">进入专题</a></div>
        </article>
        <article class="card">
          <span class="badge badge-neutral">活动核验</span>
          <h3>一分机场专题</h3>
          <p>核验一分钱试用活动的设备绑定门槛、自动续费条款与风控提示。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/budget-tiers/one-cent/">进入专题</a></div>
        </article>
        <article class="card">
          <span class="badge badge-teal">性价比精选</span>
          <h3>便宜机场专题</h3>
          <p>汇总 8–15 元建档品牌与倍率折算模型，筛选真正高性价比的实用方案。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/budget-tiers/cheap/">进入专题</a></div>
        </article>
      </div>
    </section>

    <!-- 8. AI工具导航入口 & 10. 技术知识专题 -->
    <section class="section-block" id="ai-tools">
      <div class="section-header">
        <div>
          <h2>AI 工具导航与传输协议技术专题</h2>
          <p class="section-subtitle">打通主流生成式 AI 访问链路，并系统梳理专线电路与 VLESS 现代协议原理。</p>
        </div>
      </div>
      <div class="grid-3">
        <article class="card">
          <span class="badge badge-teal">AI 资源导航</span>
          <h3>主流 AI 平台与工具导航</h3>
          <p>汇总 ChatGPT、Claude、Gemini、Perplexity 等平台的开放区域、IP 纯净度要求与固定分流策略。</p>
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
          <h2>六大平台客户端配置实操入口</h2>
          <p class="section-subtitle">全部 23 家建档品牌均支持 VLESS 协议，可按下方系统教程完成客户端导入与规则配置。</p>
        </div>
        <a class="btn btn-outline" href="/clients/">软件总览</a>
      </div>
      <div class="grid-3">
        <article class="card">
          <h3>Windows 配置实操</h3>
          <p>Clash Verge Rev、v2rayN 选型、TUN 虚拟网卡、UWP 回环与 WSL2 联动。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/clients/windows/">进入 Windows 教程</a></div>
        </article>
        <article class="card">
          <h3>macOS 配置实操</h3>
          <p>Apple Silicon 原生端、网络扩展放行、合盖休眠重连与 zsh 终端代理。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/clients/macos/">进入 macOS 教程</a></div>
        </article>
        <article class="card">
          <h3>Linux 配置实操</h3>
          <p>sing-box / mihomo 内核、systemd 守护进程与 Docker 容器代理设置。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/clients/linux/">进入 Linux 教程</a></div>
        </article>
        <article class="card">
          <h3>iOS 配置实操</h3>
          <p>Shadowrocket、Stash、Loon 选型与 50MB Network Extension 规则瘦身。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/clients/ios/">进入 iOS 教程</a></div>
        </article>
        <article class="card">
          <h3>Android 配置实操</h3>
          <p>分应用代理绕过国内网银、私人 DNS 协调及国产 ROM 后台保活设置。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/clients/android/">进入 Android 教程</a></div>
        </article>
        <article class="card">
          <h3>iPadOS 配置实操</h3>
          <p>平板横屏多任务分流、通用购买共享及外接个人热点的代理行为边界。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/clients/ipados/">进入 iPadOS 教程</a></div>
        </article>
      </div>
    </section>

    <!-- 11. 最新文章 -->
    <section class="section-block" id="latest-articles">
      <div class="section-header">
        <div>
          <h2>最新研究与评测动态</h2>
          <p class="section-subtitle">精选 20 项核心研究专题优先入口，配合 23 家品牌独立详情页同步交叉索引。</p>
        </div>
        <a class="btn btn-outline" href="/articles/">查看全部动态</a>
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
          <p class="section-subtitle">提炼自选型、展示顺序说明、待核验口径、302 跳转与 VLESS 客户端排障的高频问题。</p>
        </div>
        <a class="btn btn-outline" href="/faq/">查看完整 FAQ</a>
      </div>
      <div class="faq-list">
        <div class="faq-item">
          <h3>1. 为什么名录中不少具体体验指标（如晚高峰速率、月流量）标为“待核验”？</h3>
          <p>机场精选评测网严格遵守不虚构原则，当前 Stage 2 已完整导入 23 家品牌起步价、优惠码、线路定位与 VLESS 协议数据；实际测速与条款细节将在后续采样核验后逐项补充，绝不凭空编造体验数值。</p>
        </div>
        <div class="faq-item">
          <h3>2. 23 家品牌的展示顺序是如何确定的？刷新页面会变化吗？</h3>
          <p>本站已将展示顺序固化至独立配置文件，锁定闪电鼠第 1、大佬云第 2、榴莲云/环球梯/神行加速/云界线第 3–6 随机锁定、极连云第 7、其余 16 家第 8–23 随机锁定；首页、名录、排行榜与详情页统一读取同一顺序，刷新不会重新洗牌。</p>
        </div>
        <div class="faq-item">
          <h3>3. 点击“前往品牌官网”或“官方购买入口”会发生什么？</h3>
          <p>所有品牌直达按钮均指向站内 <code>/go/&lt;id&gt;</code>，由服务端直接返回 HTTP 302 跳转并完整保留原始邀请码参数，无任何浏览器确认弹窗、JS 中间跳转页或前端原始 AFF URL 暴露。</p>
        </div>
        <div class="faq-item">
          <h3>4. 一元机场、一分机场或免费机场可以作为主力长期使用吗？</h3>
          <p>不建议作为承载重要办公或账号业务的主力。免费节点存在公共拥塞与隐私风险，而超低价引流套餐通常伴随带宽限制、高倍率或续费涨价，更适合明确边界后的临时测试。</p>
        </div>
        <div class="faq-item">
          <h3>5. 为什么部分节点看视频很快，但打开 ChatGPT 或 Claude 却提示受限？</h3>
          <p>AI 平台会校验出口 IP 所在国家/地区及数据中心风控信誉，部分香港或高共享机房 IP 不在支持列表。建议在客户端内为 AI 域名单独分流至洁净美/日/新节点。</p>
        </div>
        <div class="faq-item">
          <h3>6. 23 家全部采用 VLESS 协议，老款客户端还能用吗？</h3>
          <p>如果仍在使用停止维护的旧版 Clash，可能无法识别新特性参数。建议升级至 Clash Verge Rev（mihomo 内核）、v2rayN、sing-box 或新版 Shadowrocket / Stash。</p>
        </div>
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
  const faqHtml = brand.profile.faqs
    .map(
      (f) => `<div class="faq-item">
        <h3>${escapeHtml(f.q)}</h3>
        <p>${escapeHtml(f.a)}</p>
      </div>`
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

    <section class="section-block">
      <div class="section-header">
        <div>
          <h2>10. ${escapeHtml(brand.name)} 独立 FAQ</h2>
          <p class="section-subtitle">覆盖价格、优惠码、客户端兼容与待核验指标说明。</p>
        </div>
      </div>
      <div class="faq-list">
        ${faqHtml}
      </div>
    </section>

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

function renderBenchmarkPage(site, q, allQuestions) {
  const idx = allQuestions.findIndex((item) => item.id === q.id);
  const related = [
    allQuestions[(idx + 1) % allQuestions.length],
    allQuestions[(idx + 2) % allQuestions.length],
    allQuestions[(idx + 3) % allQuestions.length]
  ];

  const subsectionsHtml = q.subsections
    .map(
      (sub) => `<h2>${sub.index}. ${escapeHtml(sub.heading)}</h2>
      <p>${escapeHtml(sub.brief)}</p>
      <p>本小节关联核心检索词：${q.targetKeywords.map((k) => `<code>${escapeHtml(k)}</code>`).join('、')}。可结合 <a href="/directory/">23 家建档名录</a> 与 <a href="/pricing-guide/">套餐价格标尺</a> 对照品牌实况。</p>`
    )
    .join('\n');

  const faqHtml = q.faqPlan
    .map(
      (f) => `<div class="faq-item">
        <h3>${escapeHtml(f.q)}</h3>
        <p>${escapeHtml(f.a)}</p>
      </div>`
    )
    .join('\n');

  const relatedHtml = related
    .map(
      (r) => `<article class="card">
        <span class="badge badge-neutral">${escapeHtml(r.id)} · ${escapeHtml(r.category)}</span>
        <h3><a href="${escapeHtml(r.url)}">${escapeHtml(r.title)}</a></h3>
        <p>${escapeHtml(r.summary)}</p>
      </article>`
    )
    .join('\n');

  return `
    <section class="page-header-card">
      <span class="badge badge-cobalt">${escapeHtml(q.id)} · ${escapeHtml(q.category)}</span>
      <h1>${escapeHtml(q.title)}</h1>
      <p>${escapeHtml(q.summary)}</p>
    </section>

    <article class="content-article">
      ${subsectionsHtml}
    </article>

    <section class="section-block">
      <div class="section-header">
        <div>
          <h2>常见问题 FAQ</h2>
          <p class="section-subtitle">围绕 ${escapeHtml(q.id)} 核心疑问的实操解答。</p>
        </div>
      </div>
      <div class="faq-list">
        ${faqHtml}
      </div>
    </section>

    <section class="section-block">
      <div class="section-header">
        <div>
          <h2>关联研究问题</h2>
          <p class="section-subtitle">继续阅读相邻专题或返回首页查看全部 20 个研究问题。</p>
        </div>
        <a class="btn btn-outline" href="/#core-questions">返回 20 题总览</a>
      </div>
      <div class="grid-3">
        ${relatedHtml}
      </div>
    </section>
  `;
}

function getChannelPagesData(site, questions, brands) {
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

  return [
    {
      path: '/directory/',
      breadcrumb: '23家品牌评测名录',
      badge: '全量 23 家名录 · 锁定展示顺序',
      title: '23 家机场品牌评测名录与实时筛选目录',
      description: '完整收录 23 家建档机场品牌（按锁定展示顺序 #01–#23 排列），支持按价位档、IEPL/IPLC 线路与优惠码实时筛选。',
      extraScripts: ['/scripts/filter.js'],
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
          h2: '三、核心必读评测专题',
          body: `<ul><li><a href="${questions[0].url}">${escapeHtml(questions[0].title)}</a></li><li><a href="${questions[1].url}">${escapeHtml(questions[1].title)}</a></li><li><a href="${questions[2].url}">${escapeHtml(questions[2].title)}</a></li></ul>`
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
      description: '基于 23 家真实起步价（¥8 至 ¥30）对比真实单价、公开优惠码与流量倍率陷阱。',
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
          h2: '三、关联价格研究文章',
          body: `<ul><li><a href="${questions[7].url}">${escapeHtml(questions[7].title)}</a></li><li><a href="${questions[10].url}">${escapeHtml(questions[10].title)}</a></li></ul>`
        }
      ]
    },
    {
      path: '/budget-tiers/',
      breadcrumb: '免费、一元与高性价比专刊',
      badge: '低价与试错专刊',
      title: '免费机场、一元机场、一分机场与便宜机场专刊总览',
      description: '集中评测免费、一元、一分体验与高性价比便宜机场的实际限制、风险边界与适用场景。',
      sections: [
        {
          h2: '一、四类低门槛入口直达',
          body: '<div class="grid-2"><div class="card"><h3><a href="/budget-tiers/free/">免费机场专题</a></h3><p>公共节点存活周期与隐私安全红线。</p></div><div class="card"><h3><a href="/budget-tiers/one-yuan/">一元机场专题</a></h3><p>低价月付试错与隐性限速检查。</p></div><div class="card"><h3><a href="/budget-tiers/one-cent/">一分机场专题</a></h3><p>活动门槛与续费价格落差核验。</p></div><div class="card"><h3><a href="/budget-tiers/cheap/">便宜机场专题</a></h3><p>8–15 元建档品牌实用筛选模型。</p></div></div>'
        }
      ]
    },
    {
      path: '/budget-tiers/free/',
      breadcrumb: '免费机场专题',
      badge: '安全边界核查',
      title: '免费机场专题：公共节点可用率与隐私安全红线',
      description: '客观解析免费机场及公益节点的真实稳定性、带宽争抢现象以及切勿登录敏感账号的安全原则。',
      sections: [
        {
          h2: '一、免费节点的适用与禁区',
          body: '<p>免费节点因缺乏稳定带宽预算与运维保障，普遍存在高峰拥塞和短周期失效；禁止在未知运营方的免费出口下登录网银、主邮箱及工作后台。</p><p>延伸阅读：<a href="/benchmarks/free-airport-security-and-limits/">免费机场到底能不能长期用？全景评测</a> · <a href="/budget-tiers/cheap/">对比 ¥8 起步正规低价档</a></p>'
        }
      ]
    },
    {
      path: '/budget-tiers/one-yuan/',
      breadcrumb: '一元机场专题',
      badge: '低价试错实务',
      title: '一元机场专题：低价试错、限速阈值与续费核验',
      description: '拆解一元机场套餐的真实带宽、节点倍率与风控策略，指导用户将其合理定位为轻量备用线路。',
      sections: [
        {
          h2: '一、一元档位核查清单',
          body: '<p>选购前重点核查单端口限速、3x 以上高倍率节点占比以及是否支持主流 Clash/sing-box 订阅。</p><p>延伸阅读：<a href="/benchmarks/one-yuan-one-cent-trial-guide/">一元机场与一分机场值不值得试？</a></p>'
        }
      ]
    },
    {
      path: '/budget-tiers/one-cent/',
      breadcrumb: '一分机场专题',
      badge: '活动真实性核验',
      title: '一分机场专题：体验活动规则与续费落差排查',
      description: '辨析一分钱试用活动背后的注册绑定限制、体验流量上限以及转正续费后的真实套餐价格。',
      sections: [
        {
          h2: '一、试用活动三项核对',
          body: '<p>一、确认是否绑定默认续费；二、核对试用有效期（如 24 小时或 3 天）；三、评估正价月付是否仍在个人预算之内。</p><p>延伸阅读：<a href="/benchmarks/one-yuan-one-cent-trial-guide/">一元机场与一分机场值不值得试？</a></p>'
        }
      ]
    },
    {
      path: '/budget-tiers/cheap/',
      breadcrumb: '便宜机场专题',
      badge: '高性价比筛选 · ¥8–¥15 建档品牌',
      title: '便宜机场与便宜梯子推荐：8–15 元建档品牌汇总',
      description: '汇总 23 家名录中起步价位于 ¥8 至 ¥15 的低门槛品牌，并结合倍率折算模型评估真实单价。',
      sections: [
        {
          h2: '一、低价但不盲目踩坑的三个标准',
          body: '<p>优先选择支持月付试错、公开清晰流量倍率且支持 VLESS 主流开源客户端的品牌。</p><p>深度阅读：<a href="/benchmarks/budget-airport-price-per-gb-model/">便宜机场和便宜梯子怎么算真实单价？</a></p>'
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
      sections: [
        {
          h2: '一、为什么 IEPL 在晚高峰更具稳定性优势',
          body: '<p>IEPL 通过运营商预留的国际以太网电路转发跨境中段流量，有效规避常规公网出口排队丢包。</p><p>关联研究：<a href="/benchmarks/iepl-layer2-sla-and-peering/">IEPL专线在实际体验中强在哪？</a></p>'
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
      sections: [
        {
          h2: '一、IPLC 的成本结构与适用场景',
          body: '<p>独享国际电路成本显著高于常规中转，对普通个人用户而言需权衡实际业务收益。</p><p>关联研究：<a href="/benchmarks/iplc-private-circuit-scenarios/">IPLC专线值得额外付溢价吗？</a></p>'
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
      sections: [
        {
          h2: '一、内核升级与全库兼容检查',
          body: '<p>本次建档的全部 23 家品牌均确认支持 <strong>VLESS</strong> 协议。使用前请确保本地客户端运行最新版 mihomo、sing-box 或 Xray-core 内核。</p><p>关联研究：<a href="/benchmarks/vless-reality-deployment-audit/">VLESS加Reality为什么成为主流标配？</a> · <a href="/directory/">查看 23 家完整名录</a></p>'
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
          body: '<p>在 20:00–23:30 窗口记录单线程持续下载速度、连续 Ping 丢包率及长连接 SSH 保活表现。</p><p>关联研究：<a href="/benchmarks/bandwidth-speed-and-single-thread-test/">机场测速图怎么看才不被误导？</a></p>'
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
          body: '<ol><li>核对本地系统时间误差是否在 30 秒内；</li><li>确认客户端处于规则模式而非全局错误分流；</li><li>排查系统私人 DNS 或浏览器安全 DNS 抢答；</li><li>验证订阅域名直连或备用域名可拉取；</li><li>切换不同接入协议（如 TCP/Reality 与 QUIC/Hysteria2）。</li></ol><p>深入指南：<a href="/benchmarks/split-routing-and-dns-leak-defense/">分流规则配置与DNS防泄漏实战</a> · <a href="/benchmarks/subscription-format-and-node-hygiene/">订阅链接无法更新排查</a></p>'
        }
      ]
    },
    {
      path: '/ai-directory/',
      breadcrumb: '主流 AI 平台与工具导航',
      badge: 'AI 连通导航',
      title: '主流 AI 平台与生产力工具导航',
      description: '整理 ChatGPT、Claude、Gemini、Perplexity 等海外 AI 工具的地区支持、IP 纯净度要求及分流节点设置要点。',
      sections: [
        {
          h2: '一、常见 AI 平台出口节点地区匹配表',
          body: '<div class="table-wrap"><table><thead><tr><th>平台名称</th><th>常见稳定可用地区</th><th>风控关键点</th></tr></thead><tbody><tr><td>ChatGPT (OpenAI)</td><td>美国、日本、新加坡、台湾</td><td>避免频繁跳变节点地区，降低触发人机验证概率</td></tr><tr><td>Claude (Anthropic)</td><td>美国、英国、日本</td><td>对高共享脏 IP 敏感，建议锁定固定洁净节点</td></tr><tr><td>Gemini (Google)</td><td>美国、日本、新加坡、欧洲</td><td>需同时匹配对应地区的 Google 账户区域策略</td></tr><tr><td>Perplexity AI</td><td>全球多数主流地区</td><td>常规洁净中转节点即可稳定交互</td></tr></tbody></table></div><p style="margin-top:14px;">实操指南：<a href="/benchmarks/streaming-4k-and-ai-unlock-check/">流媒体解锁与AI平台访问双兼顾指南</a></p>'
        }
      ]
    },
    {
      path: '/clients/',
      breadcrumb: '多端代理软件总览',
      badge: '全平台客户端',
      title: '六大操作系统代理客户端选型与实操总览',
      description: '覆盖 Windows、macOS、Linux、iOS、Android 与 iPadOS 六大平台的主流客户端下载来源核验与配置入口。',
      sections: [
        {
          h2: '一、按操作系统进入配置实操',
          body: '<div class="grid-3"><div class="card"><h3><a href="/clients/windows/">Windows 实操</a></h3><p>Clash Verge Rev / v2rayN / TUN</p></div><div class="card"><h3><a href="/clients/macos/">macOS 实操</a></h3><p>Apple Silicon 原生 / 休眠自愈</p></div><div class="card"><h3><a href="/clients/linux/">Linux 实操</a></h3><p>sing-box / systemd / Docker</p></div><div class="card"><h3><a href="/clients/ios/">iOS 实操</a></h3><p>Shadowrocket / Stash / 50MB 规则瘦身</p></div><div class="card"><h3><a href="/clients/android/">Android 实操</a></h3><p>分应用绕过 / 电池白名单保活</p></div><div class="card"><h3><a href="/clients/ipados/">iPadOS 实操</a></h3><p>台前调度分流与热点行为边界</p></div></div>'
        }
      ]
    },
    {
      path: '/clients/windows/',
      breadcrumb: 'Windows 配置实操',
      badge: 'Windows 10 / 11',
      title: 'Windows 客户端下载核验与 TUN 模式配置实操',
      description: 'Windows 环境下 Clash Verge Rev、FlClash 与 v2rayN 的安全获取、TUN 虚拟网卡开启及 WSL2 代理联动。',
      sections: [
        {
          h2: '一、标准安装与配置步骤',
          body: '<p>优先从官方 GitHub Releases 下载并核对 SHA256 校验值；需要接管命令行和桌面客户端时开启 TUN 服务模式。</p><p>完整专题：<a href="/benchmarks/windows-client-tun-and-terminal-setup/">Windows端机场客户端精选与深度调优</a></p>'
        }
      ]
    },
    {
      path: '/clients/macos/',
      breadcrumb: 'macOS 配置实操',
      badge: 'macOS / Apple Silicon',
      title: 'macOS 客户端选型、系统扩展放行与终端代理联动',
      description: '针对 Intel 与 Apple Silicon Mac 梳理客户端架构选型、首次打开授权及合盖唤醒不断流配置。',
      sections: [
        {
          h2: '一、Apple Silicon 实操要点',
          body: '<p>选择 arm64 原生构建版本，按系统隐私与安全提示放行网络扩展权限，并为 zsh 配置按需代理别名。</p><p>完整专题：<a href="/benchmarks/macos-apple-silicon-client-tuning/">macOS端代理软件选型与稳态优化</a></p>'
        }
      ]
    },
    {
      path: '/clients/linux/',
      breadcrumb: 'Linux 配置实操',
      badge: 'Linux Desktop & CLI',
      title: 'Linux 桌面与命令行代理客户端部署实操',
      description: '讲解 Ubuntu/Debian/Arch 环境下 mihomo 与 sing-box 的 systemd 服务守护、环境变量及容器代理。',
      sections: [
        {
          h2: '一、服务器与桌面通用规范',
          body: '<p>通过 systemd 管理守护进程生命周期，并分别针对 apt、curl 与 dockerd 配置代理出口。</p><p>完整专题：<a href="/benchmarks/linux-cli-and-transparent-proxy/">Linux桌面与服务器代理部署指南</a></p>'
        }
      ]
    },
    {
      path: '/clients/ios/',
      breadcrumb: 'iOS 配置实操',
      badge: 'iPhone / iOS',
      title: 'iOS 代理客户端选购与省电稳态配置实操',
      description: 'iPhone 端 Shadowrocket、Stash 与 Loon 对比选型，解决 Network Extension 50MB 内存回收断连问题。',
      sections: [
        {
          h2: '一、50MB 内存上限治理',
          body: '<p>切忌导入过于臃肿的合并规则集；保持规则精简并合理配置按需连接可显著提升后台稳定性与续航。</p><p>完整专题：<a href="/benchmarks/ios-ipados-client-and-rule-optimization/">iOS与iPadOS客户端选购及省电配置</a></p>'
        }
      ]
    },
    {
      path: '/clients/android/',
      breadcrumb: 'Android 配置实操',
      badge: 'Android / 国产 ROM',
      title: 'Android 分应用代理与后台防杀配置实操',
      description: 'Android 端 Clash Meta 与 v2rayNG 分应用绕过设置、系统私人 DNS 协调及多品牌 ROM 后台保活步骤。',
      sections: [
        {
          h2: '一、国内 App 绕过与防断连设置',
          body: '<p>将国内银行与常用流媒体 App 加入分应用绕过列表，关闭冲突私人 DNS 并设置电池优化为无限制。</p><p>完整专题：<a href="/benchmarks/android-per-app-routing-and-keepalive/">Android手机代理深度配置攻略</a></p>'
        }
      ]
    },
    {
      path: '/clients/ipados/',
      breadcrumb: 'iPadOS 配置实操',
      badge: 'iPad / iPadOS',
      title: 'iPadOS 平板客户端多任务分流配置实操',
      description: '结合 iPadOS 大屏分屏流媒体、外区 App Store 通用购买与个人热点代理边界的实用操作指南。',
      sections: [
        {
          h2: '一、平板端使用注意边界',
          body: '<p>同外区 Apple ID 下支持通用购买的应用可在 iPhone 与 iPad 共享；开启个人热点时下游设备不会自动继承 iPad 本机 VPN 代理。</p><p>完整专题：<a href="/benchmarks/ios-ipados-client-and-rule-optimization/">iOS与iPadOS客户端选购及省电配置</a></p>'
        }
      ]
    },
    {
      path: '/articles/',
      breadcrumb: '精选评测动态流',
      badge: '全站内容索引',
      title: '机场精选评测网最新文章、20 篇核心研究与 23 家档案目录',
      description: '集中展示本站 20 篇核心研究专题文章与 23 家机场品牌详情索引，支持按专题快速检索阅读。',
      sections: [
        {
          h2: '一、全部 20 篇核心研究索引（JX-01 至 JX-20）',
          body: `<ul>${questions
            .map((q) => `<li><strong>${escapeHtml(q.id)}</strong> [<a href="${escapeHtml(q.url)}">${escapeHtml(q.title)}</a>] — ${escapeHtml(q.summary)}</li>`)
            .join('')}</ul>`
        },
        {
          h2: '二、23 家品牌独立档案快速索引（#01 至 #23）',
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
      badge: '高频答疑中心',
      title: '机场选购、专线鉴别与客户端配置常见问题 FAQ',
      description: '汇总机场精选评测网关于选购策略、23 家数据口径、DNS 防泄漏、302 跳转与客户端使用的高频解答。',
      sections: [
        {
          h2: '一、精选高频问题合集',
          body: questions
            .slice(0, 8)
            .map(
              (q) =>
                `<div class="faq-item" style="margin-bottom:10px;"><h3>${escapeHtml(q.faqPlan[0].q)}</h3><p>${escapeHtml(q.faqPlan[0].a)} （详见 <a href="${escapeHtml(q.url)}">${escapeHtml(q.id)}</a>）</p></div>`
            )
            .join('')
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
    .map((sec) => `<h2>${escapeHtml(sec.h2)}</h2>\n${sec.body}`)
    .join('\n');

  return `
    <section class="page-header-card">
      <span class="badge badge-cobalt">${escapeHtml(page.badge)}</span>
      <h1>${escapeHtml(page.title)}</h1>
      <p>${escapeHtml(page.description)}</p>
    </section>
    <article class="content-article">
      ${sectionsHtml}
    </article>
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

async function build() {
  const site = await readJson(path.join(DATA_DIR, 'site.json'));
  const navigation = await readJson(path.join(DATA_DIR, 'navigation.json'));
  const questions = await readJson(path.join(DATA_DIR, 'questions.json'));
  const { publicBrands, serverRedirects } = await loadOrderedBrands();

  // Generate server-only redirect map module under functions/go/ (never copied into dist/)
  await fs.mkdir(FUNCTIONS_GO_DIR, { recursive: true });
  const redirectsModuleCode = `// Auto-generated server-side redirect map by scripts/build.mjs. Never bundle into dist/.\nexport const REDIRECT_MAP = ${JSON.stringify(serverRedirects, null, 2)};\n`;
  await fs.writeFile(path.join(FUNCTIONS_GO_DIR, '_redirects-map.js'), redirectsModuleCode, 'utf8');

  await fs.rm(DIST_DIR, { recursive: true, force: true });
  await fs.mkdir(DIST_DIR, { recursive: true });

  // Copy static assets (strictly styles, scripts, assets — NEVER src/data)
  await copyDir(path.join(SRC_DIR, 'styles'), path.join(DIST_DIR, 'styles'));
  await copyDir(path.join(SRC_DIR, 'scripts'), path.join(DIST_DIR, 'scripts'));
  await copyDir(path.join(SRC_DIR, 'assets'), path.join(DIST_DIR, 'assets'));

  const publicUrls = [];

  // 1. Homepage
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
    jsonLd: [homeSchema],
    mainHtml: renderHomepageMain(site, questions, publicBrands)
  });
  await writeRouteHtml('/', homeHtml);
  publicUrls.push('/');

  // 2. All channel, topic & legal pages
  const channelPages = getChannelPagesData(site, questions, publicBrands);
  for (const page of channelPages) {
    const crumbs = [
      { label: '首页', url: '/' },
      { label: page.breadcrumb, url: page.path }
    ];
    const html = renderLayout({
      site,
      navigation,
      currentPath: page.path,
      title: `${page.title} - ${site.brandName}`,
      description: page.description,
      breadcrumbs: crumbs,
      jsonLd: [buildBreadcrumbSchema(site, crumbs)],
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
    const faqSchema = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: brand.profile.faqs.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: f.a
        }
      }))
    };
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
      jsonLd: [buildBreadcrumbSchema(site, crumbs), faqSchema],
      mainHtml: renderBrandDetailPage(site, brand, publicBrands, questions)
    });
    await writeRouteHtml(brand.detailUrl, html);
    publicUrls.push(brand.detailUrl);
  }

  // 4. All 20 benchmark question pages (/benchmarks/<slug>/)
  for (const q of questions) {
    const crumbs = [
      { label: '首页', url: '/' },
      { label: '研究目录', url: '/articles/' },
      { label: q.id, url: q.url }
    ];
    const articleSchema = {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: q.title,
      description: q.summary,
      datePublished: site.updatedAt,
      dateModified: site.updatedAt,
      mainEntityOfPage: `${site.domain}${q.url}`,
      author: {
        '@type': 'Organization',
        name: site.brandName
      },
      publisher: {
        '@type': 'Organization',
        name: site.brandName,
        url: `${site.domain}/`
      }
    };
    const faqSchema = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: q.faqPlan.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: f.a
        }
      }))
    };

    const html = renderLayout({
      site,
      navigation,
      currentPath: q.url,
      title: `${q.title} - ${site.brandName}`,
      description: q.summary,
      ogType: 'article',
      breadcrumbs: crumbs,
      jsonLd: [articleSchema, buildBreadcrumbSchema(site, crumbs), faqSchema],
      mainHtml: renderBenchmarkPage(site, q, questions)
    });
    await writeRouteHtml(q.url, html);
    publicUrls.push(q.url);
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

  // 7. sitemap.xml (kept for crawlers, never linked in visible UI/footer)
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

  console.log(`[build] 构建完成: ${publicUrls.length} 个公开路由（含 23 家品牌详情页） + 404.html + robots.txt + sitemap.xml -> dist/`);
}

build().catch((err) => {
  console.error('[build] 构建失败:', err);
  process.exit(1);
});
