import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBreadcrumbSchema, escapeHtml, renderLayout } from './templates.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const SRC_DIR = path.join(ROOT_DIR, 'src');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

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

function renderHomepageMain(site, questions) {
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
      <h1>${escapeHtml(site.brandName)}：客观实测、价格标尺与跨境线路技术研究</h1>
      <p class="hero-lead">
        拒绝固定排名话术与主观水文。我们围绕晚高峰连续性、IEPL/IPLC 专线架构、VLESS 与 Reality 协议兼容度、套餐真实单价及六大系统客户端配置，建立可公开核验的评测与技术知识体系。
      </p>
      <div class="hero-actions">
        <a class="btn btn-primary" href="/reviews/">进入 2027 机场综合评鉴</a>
        <a class="btn btn-teal" href="/directory/">浏览 23 家品牌评测名录</a>
        <a class="btn btn-ghost-light" href="#core-questions">直达 20 个核心研究问题</a>
      </div>
      <div class="hero-metrics">
        <div class="metric-chip">
          <strong>23 家</strong>
          <span>建档品牌客观档案结构</span>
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
          <span>服务端安全跳转 · 零确认弹窗</span>
        </div>
      </div>
    </section>

    <!-- 2. 机场推荐入口 -->
    <section class="section-block" id="recommendations">
      <div class="section-header">
        <div>
          <h2>2027 机场推荐与客观选型入口</h2>
          <p class="section-subtitle">按真实使用场景与预算分层切入，所有排序与对比均明确标注评价维度与样本窗口。</p>
        </div>
        <a class="btn btn-outline" href="/rankings/">查看独立排行与多维对比</a>
      </div>
      <div class="grid-3">
        <article class="card">
          <span class="badge badge-cobalt">年度评鉴</span>
          <h3>2027 机场综合评鉴中心</h3>
          <p>聚焦新手避坑、晚高峰稳态表现、远程办公与 AI 平台访问需求的综合选型矩阵。</p>
          <div class="card-footer-actions">
            <a class="btn btn-outline" href="/reviews/">查看综合评鉴</a>
          </div>
        </article>
        <article class="card">
          <span class="badge badge-teal">独立排行</span>
          <h3>多维度对比与指标拆解</h3>
          <p>以实测吞吐、丢包方差、倍率透明度与售后工单响应四维指标构建可核验对比表。</p>
          <div class="card-footer-actions">
            <a class="btn btn-outline" href="/rankings/">查看独立对比</a>
          </div>
        </article>
        <article class="card">
          <span class="badge badge-neutral">透明准则</span>
          <h3>评测口径与商业披露标准</h3>
          <p>公开数据采集时间窗口、测试方法与推广披露原则，确保商业合作不干涉实测参数。</p>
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
          <h2>23 家品牌评测名录与主推品牌专题</h2>
          <p class="section-subtitle">统一采用客观展示字段（起步价位、线路架构、协议支持、适用场景、已核实优缺点），禁止固定排名标签。</p>
        </div>
        <a class="btn btn-outline" href="/directory/">进入 23 家名录</a>
      </div>
      <div class="disclosure-banner">
        <strong>客观化与披露说明：</strong>${escapeHtml(site.disclosure.summary)}
      </div>
      <div class="grid-2">
        <article class="card" id="featured-brand">
          <span class="badge badge-teal">主推品牌专题 · 含商业合作披露</span>
          <h3>闪电鼠（Shandianshu）品牌专题档案</h3>
          <ul class="spec-list">
            <li><strong>档案状态：</strong>Stage 1 架构与跳转槽位已就绪，Stage 2 接入完整实测价格、线路与优缺点核验数据</li>
            <li><strong>展示规范：</strong>严格遵循规范四均等卡片规格与规范五服务端 <code>/go/shandianshu</code> HTTP 302 无感直达</li>
            <li><strong>适用参考：</strong>关注日常流媒体、AI 访问及多端兼容的备选考察品牌之一（建议先月付验证本地宽带）</li>
          </ul>
          <div class="card-footer-actions">
            <a class="btn btn-primary" href="/featured/shandianshu/">了解品牌详情</a>
            <a class="btn btn-outline" href="/go/shandianshu">查看套餐</a>
          </div>
        </article>
        <article class="card">
          <span class="badge badge-cobalt">23 家数据库框架</span>
          <h3>全库 23 家品牌客观对比档案</h3>
          <ul class="spec-list">
            <li><strong>覆盖字段：</strong>品牌名称、起步价、计费周期、线路架构、协议栈、服务特点、适用场景、已核实优缺点</li>
            <li><strong>结构校验：</strong>已通过 <code>brands.schema.json</code> 强约束，严禁预设排位或人为绑定名次的非客观字段</li>
            <li><strong>数据节奏：</strong>Stage 2 将同步接入全量 23 家真实参数并生成独立 <code>/brands/&lt;slug&gt;/</code> 详情页</li>
          </ul>
          <div class="card-footer-actions">
            <a class="btn btn-outline" href="/directory/">浏览名录架构</a>
          </div>
        </article>
      </div>
    </section>

    <!-- 5. 机场价格比较 -->
    <section class="section-block" id="price-comparison">
      <div class="section-header">
        <div>
          <h2>机场套餐价格带对比标尺</h2>
          <p class="section-subtitle">折算流量倍率与重置周期后的三档市场参考结构，帮助识别合理价格区间。</p>
        </div>
        <a class="btn btn-outline" href="/pricing-guide/">查看完整定价标尺</a>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>月付价格档位</th>
              <th>常见线路配置</th>
              <th>主流协议支持</th>
              <th>典型限制与注意项</th>
              <th>推荐人群</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>8–10 元入门档</strong></td>
              <td>单线/双线公网中转，部分节点高倍率</td>
              <td>Shadowsocks / Trojan / VLESS</td>
              <td>通常限制同时在线设备数，晚高峰核心地区可能波动</td>
              <td>轻度查资料、学生群体、备用兜底线路</td>
            </tr>
            <tr>
              <td><strong>11–20 元均衡档</strong></td>
              <td>多线 BGP 中转 + 精选 IEPL 节点</td>
              <td>VLESS + Reality / Trojan / Hysteria2</td>
              <td>需核对专线节点流量倍率与流媒体解锁稳定性</td>
              <td>日常办公、AI 对话、常规 4K 影音用户</td>
            </tr>
            <tr>
              <td><strong>21–30 元专线档</strong></td>
              <td>主力 IEPL / IPLC 专线接入，多地域冗余</td>
              <td>VLESS + Reality / Hysteria2 / 原生订阅</td>
              <td>单 GB 成本较高，需结合月实际消耗量防冗余浪费</td>
              <td>高频远程开发、跨国会议、对晚高峰零容忍用户</td>
            </tr>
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
          <p>通过倍率折算模型筛选 8–15 元真正兼顾稳态与真实单价的实用方案。</p>
          <div class="card-footer-actions"><a class="btn btn-outline" href="/budget-tiers/cheap/">进入专题</a></div>
        </article>
      </div>
    </section>

    <!-- 8. AI工具导航入口 & 10. 技术知识专题 -->
    <section class="section-block" id="ai-tools">
      <div class="section-header">
        <div>
          <h2>AI 工具导航与传输协议技术专题</h2>
          <p class="section-subtitle">打通主流生成式 AI 访问链路，并系统梳理专线电路与现代抗探测协议原理。</p>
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
          <p>深入对比二层以太网专线、独享国际电路及现代 TLS 伪装协议的真实性能边界。</p>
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
          <p class="section-subtitle">覆盖桌面端、移动端与平板系统的主流开源/原生代理软件配置指南。</p>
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
          <p class="section-subtitle">精选 20 项核心研究专题优先入口，Stage 2 将同步填充 23 家实测数据。</p>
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
          <p class="section-subtitle">提炼自新站选型、订阅安全、专线识别与客户端排障的高频问题。</p>
        </div>
        <a class="btn btn-outline" href="/faq/">查看完整 FAQ</a>
      </div>
      <div class="faq-list">
        <div class="faq-item">
          <h3>1. 为什么机场精选评测网不设人为预设的排位或置顶名次？</h3>
          <p>不同宽带运营商、所在地区与使用场景（AI、流媒体、远程办公）对线路的需求截然不同。预设排位会误导用户判断，因此本站统一采用客观指标展示并明确标注商业合作披露。</p>
        </div>
        <div class="faq-item">
          <h3>2. 新手第一次选购机场最稳妥的起步策略是什么？</h3>
          <p>建议先明确每月真实流量需求，选择支持主流开源客户端的月付套餐试测一周晚高峰表现，确认本地宽带稳态后再决定是否续费或升级季付。</p>
        </div>
        <div class="faq-item">
          <h3>3. 点击站内品牌套餐直达按钮会发生什么？</h3>
          <p>所有品牌直达入口均由服务端 <code>/go/&lt;slug&gt;</code> 直接返回 HTTP 302 跳转并完整保留原始邀请码，无任何浏览器确认弹窗、JS 中间跳转页或前端敏感参数泄露。</p>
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
          <h3>6. 20 个核心研究问题目前完成了哪些内容，后续阶段会补充什么？</h3>
          <p>第一阶段已完成全新独立架构、20 题及每题 3 个内容小节骨架与独立 URL 路由建设；后续阶段将填充 23 家真实品牌实测数据库、扩展每篇长文深度正文与 ≥200 字 FAQ 解答。</p>
        </div>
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
      <p>【Stage 1 结构锚点】本小节对应主题关键词：${q.targetKeywords.map((k) => `<code>${escapeHtml(k)}</code>`).join('、')}。后续阶段将在此补充多运营商晚高峰对比样本、实测数据包统计与操作截图。</p>`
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

function getChannelPagesData(site, questions) {
  return [
    {
      path: '/directory/',
      breadcrumb: '23家品牌评测名录',
      badge: '品牌名录 · Stage 1 Schema 就绪',
      title: '23 家机场品牌评测名录与客观建档标尺',
      description: '机场精选评测网 23 家品牌独立评测档案索引，严格遵循客观展示字段、均等视觉规格与商业披露原则。',
      sections: [
        {
          h2: '一、23 家品牌档案统一展示字段（规范四）',
          body: '<p>所有建档品牌均按同一结构化规范展示：品牌名称、起步价位（CNY）、计费周期、线路架构、协议支持、服务特点、适用场景、已核实的优缺点以及独立详情入口（<code>/brands/&lt;slug&gt;/</code>）。</p>'
        },
        {
          h2: '二、Stage 1 与 Stage 2 数据接入说明',
          body: '<p>当前第一阶段已完成 <code>data/brands.schema.json</code> 数据约束与主推品牌专题槽位构建；第二阶段将同步导入全部 23 家实测数据并开放逐一筛选与对比。</p><p><a class="btn btn-primary" href="/featured/shandianshu/">查看主推品牌专题（闪电鼠）</a> <a class="btn btn-outline" href="/reviews/">进入 2027 综合评鉴</a></p>'
        }
      ]
    },
    {
      path: '/reviews/',
      breadcrumb: '2027 机场综合评鉴',
      badge: '年度评鉴 · 2027',
      title: '2027 机场推荐与综合评鉴中心',
      description: '覆盖 2027 机场推荐、2027 梯子推荐与新手选型避雷，按晚高峰稳态、协议栈、价格带和客户端兼容度拆解评估。',
      sections: [
        {
          h2: '一、四维评鉴权重说明',
          body: '<p>本站 2027 年度评鉴围绕四个可验证维度展开：晚高峰跨网连续性（35%）、传输协议与客户端生态兼容度（25%）、倍率折算后真实流量单价（25%）、工单与条款透明度（15%）。</p>'
        },
        {
          h2: '二、核心必读评测专题',
          body: `<ul><li><a href="${questions[0].url}">${escapeHtml(questions[0].title)}</a></li><li><a href="${questions[1].url}">${escapeHtml(questions[1].title)}</a></li><li><a href="${questions[2].url}">${escapeHtml(questions[2].title)}</a></li></ul>`
        }
      ]
    },
    {
      path: '/rankings/',
      breadcrumb: '独立机场排行与对比',
      badge: '独立对比频道',
      title: '独立机场排行与多维客观对比参照',
      description: '机场排行与机场排名独立专题页，明确标注评价维度、样本采集时间窗口与商业披露原则，不做人为预设名次宣传。',
      sections: [
        {
          h2: '一、排行公开原则',
                    body: '<p>所有比较与排序均独立于首页品牌名录呈现，必须标明评价维度、测速样本窗口与更新日期，严禁将商业推广顺序伪装为实测榜首，也不做预设名次宣传。</p>'
        },
        {
          h2: '二、多维对比指标表（Stage 2 接入 23 家实测样本）',
          body: '<p>当前已建立四大对比轨道：<strong>稳定型专线轨道</strong>、<strong>高性价比入门轨道</strong>、<strong>AI 访问洁净度轨道</strong>及<strong>多设备并发家庭轨道</strong>。详情请参阅 <a href="/pricing-guide/">套餐定价标尺</a> 与 <a href="/tech-lab/speed-stability/">测速稳态基准</a>。</p>'
        }
      ]
    },
    {
      path: '/pricing-guide/',
      breadcrumb: '套餐定价与性价比标尺',
      badge: '价格研究',
      title: '机场价格对比与套餐性价比标尺',
      description: '深入拆解 8–10 元入门档、11–20 元均衡档与 21–30 元专线档的真实每 GB 单价、流量倍率及计费周期选择。',
      sections: [
        {
          h2: '一、真实单价核算公式',
          body: '<p>真实每 GB 成本 = 套餐月费 ÷（标称月流量 ÷ 常用主力节点平均倍率）。若某套餐标称 150GB 但主力 IEPL 节点采用 3x 倍率，则有效额度仅为 50GB。</p>'
        },
        {
          h2: '二、关联价格研究文章',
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
          body: '<div class="grid-2"><div class="card"><h3><a href="/budget-tiers/free/">免费机场专题</a></h3><p>公共节点存活周期与隐私安全红线。</p></div><div class="card"><h3><a href="/budget-tiers/one-yuan/">一元机场专题</a></h3><p>低价月付试错与隐性限速检查。</p></div><div class="card"><h3><a href="/budget-tiers/one-cent/">一分机场专题</a></h3><p>活动门槛与续费价格落差核验。</p></div><div class="card"><h3><a href="/budget-tiers/cheap/">便宜机场专题</a></h3><p>8–15 元实用高性价比筛选模型。</p></div></div>'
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
          body: '<p>免费节点因缺乏稳定带宽预算与运维保障，普遍存在高峰拥塞和短周期失效；禁止在未知运营方的免费出口下登录网银、主邮箱及工作后台。</p><p>延伸阅读：<a href="/benchmarks/free-airport-security-and-limits/">免费机场到底能不能长期用？全景评测</a></p>'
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
      badge: '高性价比筛选',
      title: '便宜机场与便宜梯子推荐：8–15 元实用筛选法则',
      description: '针对预算敏感用户提供科学的便宜机场筛选维度，在控制支出的同时规避过度超售与频繁断流。',
      sections: [
        {
          h2: '一、低价但不盲目踩坑的三个标准',
          body: '<p>优先选择支持月付试错、公开清晰流量倍率且提供有效备用订阅域名的品牌。</p><p>延伸阅读：<a href="/benchmarks/budget-airport-price-per-gb-model/">便宜机场和便宜梯子怎么算真实单价？</a></p>'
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
          body: '<div class="grid-2"><div class="card"><h3><a href="/tech-lab/iepl/">IEPL 专线深度解析</a></h3><p>二层以太网透传与晚高峰抖动抑制。</p></div><div class="card"><h3><a href="/tech-lab/iplc/">IPLC 独享电路解析</a></h3><p>点到点专有电路的溢价临界点。</p></div><div class="card"><h3><a href="/tech-lab/vless-reality/">VLESS 与 Reality 协议解析</a></h3><p>轻量化协议头与 TLS 指纹借用。</p></div><div class="card"><h3><a href="/tech-lab/speed-stability/">跨境测速与稳态基准</a></h3><p>单线程持续吞吐与丢包方差评测。</p></div></div>'
        }
      ]
    },
    {
      path: '/tech-lab/iepl/',
      breadcrumb: 'IEPL 专线深度解析',
      badge: '专线架构',
      title: 'IEPL 国际以太网专线深度解析',
      description: '详解 IEPL 内网专线的二层封装特性、国内入口 BGP 接入与跨境低抖动优势。',
      sections: [
        {
          h2: '一、为什么 IEPL 在晚高峰更具稳定性优势',
          body: '<p>IEPL 通过运营商预留的国际以太网电路转发跨境中段流量，有效规避常规公网出口排队丢包。</p><p>关联研究：<a href="/benchmarks/iepl-layer2-sla-and-peering/">IEPL专线在实际体验中强在哪？</a></p>'
        }
      ]
    },
    {
      path: '/tech-lab/iplc/',
      breadcrumb: 'IPLC 独享电路解析',
      badge: '专线架构',
      title: 'IPLC 国际私用出租电路解析与选型边界',
      description: '对比 IPLC 与 IEPL 的电路结构差异与成本门槛，帮助用户理性评估高溢价套餐。',
      sections: [
        {
          h2: '一、IPLC 的成本结构与适用场景',
          body: '<p>独享国际电路成本显著高于常规中转，对普通个人用户而言需权衡实际业务收益。</p><p>关联研究：<a href="/benchmarks/iplc-private-circuit-scenarios/">IPLC专线值得额外付溢价吗？</a></p>'
        }
      ]
    },
    {
      path: '/tech-lab/vless-reality/',
      breadcrumb: 'VLESS 与 Reality 协议解析',
      badge: '现代传输协议',
      title: 'VLESS 与 Reality 协议技术解析与兼容指南',
      description: '剖析 VLESS 去冗余加密设计与 Reality 借用外部目标站点 TLS 指纹的抗探测原理。',
      sections: [
        {
          h2: '一、内核升级与版本兼容检查',
          body: '<p>使用 VLESS+Reality 节点需确保本地客户端运行最新版 mihomo、sing-box 或 Xray-core 内核。</p><p>关联研究：<a href="/benchmarks/vless-reality-deployment-audit/">VLESS加Reality为什么成为主流标配？</a></p>'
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
      title: '机场精选评测网最新文章与 20 篇核心研究目录',
      description: '集中展示本站 20 篇核心研究专题文章与各频道最新更新索引，支持按专题快速检索阅读。',
      sections: [
        {
          h2: '一、全部 20 篇核心研究索引（JX-01 至 JX-20）',
          body: `<ul>${questions
            .map((q) => `<li><strong>${escapeHtml(q.id)}</strong> [<a href="${escapeHtml(q.url)}">${escapeHtml(q.title)}</a>] — ${escapeHtml(q.summary)}</li>`)
            .join('')}</ul>`
        }
      ]
    },
    {
      path: '/about/',
      breadcrumb: '关于精选网与评测准则',
      badge: '方法论与透明声明',
      title: '关于机场精选评测网及独立评测准则',
      description: '介绍机场精选评测网的建站宗旨、客观测试口径、商业合作披露机制以及各阶段开发维护计划。',
      sections: [
        {
          h2: '一、我们的独立评测三原则',
          body: '<ul><li><strong>客观展示</strong>：所有品牌按统一规格披露价格、架构、协议与已核实优缺点，不使用“固定第一名”或虚假席位诱导。</li><li><strong>透明披露</strong>：凡涉及商业推广或联盟返佣的入口均明确标注，且推广合作不得修改实测数据结论。</li><li><strong>隐私直达</strong>：所有跳转链接统一经由服务端 <code>/go/&lt;slug&gt;</code> 返回 HTTP 302，前端零暴露邀请参数。</li></ul>'
        }
      ]
    },
    {
      path: '/featured/shandianshu/',
      breadcrumb: '主推品牌专题：闪电鼠',
      badge: '主推品牌专题 · 含商业披露',
      title: '闪电鼠（Shandianshu）品牌专题档案与直达入口',
      description: '闪电鼠品牌在机场精选评测网的专题承接页，包含客观信息架构、商业合作披露及服务端 302 直达入口。',
      sections: [
        {
          h2: '一、商业合作与客观评估披露',
          body: '<p>闪电鼠为本站合作披露的重点关注品牌之一。本站保留站内介绍与套餐直达入口，但严格遵守规范四，不使用“固定第一名”或未经核实的性能保证影响用户独立判断。</p><p><a class="btn btn-primary" href="/go/shandianshu">查看套餐</a> <a class="btn btn-outline" href="/directory/">对比全部 23 家名录</a></p>'
        },
        {
          h2: '二、Stage 2 实测补充计划',
          body: '<p>第二阶段将填入闪电鼠核验后的套餐定价、线路架构、协议支持、适用场景及已核实优缺点清单，并与本地测试记录联动展示。</p>'
        }
      ]
    },
    {
      path: '/faq/',
      breadcrumb: '常见问题 FAQ',
      badge: '高频答疑中心',
      title: '机场选购、专线鉴别与客户端配置常见问题 FAQ',
      description: '汇总机场精选评测网关于选购策略、套餐倍率、DNS 防泄漏、302 跳转与客户端使用的高频解答。',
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
          body: `<p>${escapeHtml(site.disclosure.summary)}</p><p>用户通过站内 <code>/go/&lt;slug&gt;</code> 点击品牌套餐直达入口时，本站可能会在用户完成购买后获得相应推广分成，但这不会增加用户的购买成本，也不会改变实测数据呈现口径。</p>`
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
          body: '<p>本站为纯静态内容与评测研究平台，不要求访客注册账号，也不在前端植入跨站追踪脚本；左侧导航折叠状态仅保存在用户浏览器本地 <code>localStorage</code> 中。</p><p>服务端 <code>/go/&lt;slug&gt;</code> 跳转响应强制附带 <code>Referrer-Policy: no-referrer</code> 与 <code>Cache-Control: no-store</code>。</p>'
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
          body: '<p>本站发布的线路分析、价格区间与客户端配置资料均基于公开资料与特定时间窗口实测整理，供网络技术学习与客观对比参考。第三方服务商可能随时调整套餐条款或节点状况，请以购买前服务商官网实时说明为准。</p>'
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
        <a class="btn btn-outline" href="/articles/">浏览 20 篇核心研究目录</a>
      </div>
    </section>
  `;
}

async function build() {
  const site = await readJson(path.join(DATA_DIR, 'site.json'));
  const navigation = await readJson(path.join(DATA_DIR, 'navigation.json'));
  const questions = await readJson(path.join(DATA_DIR, 'questions.json'));

  await fs.rm(DIST_DIR, { recursive: true, force: true });
  await fs.mkdir(DIST_DIR, { recursive: true });

  // Copy static assets
  await copyDir(path.join(SRC_DIR, 'styles'), path.join(DIST_DIR, 'styles'));
  await copyDir(path.join(SRC_DIR, 'scripts'), path.join(DIST_DIR, 'scripts'));
  await copyDir(path.join(SRC_DIR, 'assets'), path.join(DIST_DIR, 'assets'));

  const publicUrls = [];

  // 1. Homepage
  const homeTitle = `${site.brandName} | 2027 独立机场推荐、价格标尺与跨境线路评测`;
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
    mainHtml: renderHomepageMain(site, questions)
  });
  await writeRouteHtml('/', homeHtml);
  publicUrls.push('/');

  // 2. All channel, topic & legal pages
  const channelPages = getChannelPagesData(site, questions);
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
      mainHtml: renderChannelPageMain(page)
    });
    await writeRouteHtml(page.path, html);
    publicUrls.push(page.path);
  }

  // 3. All 20 benchmark question pages (/benchmarks/<slug>/)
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

  // 4. 404.html
  const notFoundHtml = renderLayout({
    site,
    navigation,
    currentPath: '/404.html',
    title: `页面未找到 (404) - ${site.brandName}`,
    description: '您访问的页面不存在，请返回机场精选评测网首页或核心研究目录。',
    noindex: true,
    mainHtml: render404Main()
  });
  await fs.writeFile(path.join(DIST_DIR, '404.html'), notFoundHtml, 'utf8');

  // 5. robots.txt
  const robotsTxt = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /go/',
    '',
    `Sitemap: ${site.domain}/sitemap.xml`,
    ''
  ].join('\n');
  await fs.writeFile(path.join(DIST_DIR, 'robots.txt'), robotsTxt, 'utf8');

  // 6. sitemap.xml (kept for crawlers, never linked in visible UI/footer)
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

  console.log(`[build] 构建完成: ${publicUrls.length} 个公开路由 + 404.html + robots.txt + sitemap.xml -> dist/`);
}

build().catch((err) => {
  console.error('[build] 构建失败:', err);
  process.exit(1);
});
