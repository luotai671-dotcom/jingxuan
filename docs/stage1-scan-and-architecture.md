# 机场精选评测网（Stage 1）项目扫描、品牌定位与全新架构文档

项目域名：`https://jichangjingxuan.homes`  
品牌名称：机场精选评测网（`JICHANG JINGXUAN`）  
阶段状态：第一阶段（项目扫描、架构设计、路由规划、关键词矩阵与项目脚手架搭建）  
日期：2026-12-18

---

## 一、项目扫描结果

1. **目录扫描结论**：对工作区 `C:\Users\ASUS\Desktop\机场精选评测网` 执行全目录扫描，初始状态为**完全空目录**（0 个文件、0 个子目录、无 `.git` 历史记录）。
2. **项目性质判定**：确认为**全新新建项目**，不存在需要保留的既有业务代码，也不存在旧博客模板、旧品牌名称（机场 Lens / Pilot / Scope / Atlas / 全球机场研究所 / 机场情报观察站）、旧导航、重复文章或失效路由。
3. **版本控制建立**：已在工作区根目录初始化 Git 仓库（主分支 `main`），配置 `.gitignore` 保护 `dist/` 构建产物及 `server/redirects.local.json` 私有服务端跳转配置，确保后续每个阶段均可安全回滚。
4. **工具链与依赖结构**：本地运行环境为 `Node.js v24.20.0`、`npm 11.19.0`、`git 2.55.0`。项目采用**零外部 npm 依赖**纯 Node ESM 架构，由 `data/` 结构化数据、`src/` 样式脚本与静态资源、`scripts/build.mjs` 静态站点生成器、`server/preview-server.mjs` 本地 HTTP 302 预览服务器及 `scripts/audit.mjs` 全站自动化校验脚本构成。

---

## 二、品牌定位与全新视觉体系（防复用设计）

- **视觉风格命名**：**Porcelain & Royal Cobalt Review Studio（瓷白靛蓝精选评测室）**
- **差异化要点**：彻底摒弃历史站点的深林绿侧栏（Scope）、石墨黑琥珀（Atlas）、深海墨绿（全球机场研究所）及暖砂岩信号橙（机场情报观察站），首次采用**冷瓷浅色可折叠左侧导航栏（`#EDF1F9`）+ 基准钴蓝主强调（`#1D4ED8`）+ 深海午夜蓝 Hero/页脚（`#0F1D3A`）+ 技术青碧（`#0E9F8B`）+ 审慎玫红（`#C2415E`）**的轻量现代评测工作室视觉体系。
- **合规基线**：
  - 严格执行 **规范四（品牌展示客观化）**：全站禁用固定排名宣传词；所有品牌卡片采用均等规格与客观字段模板；明确标注商业合作披露与按钮自然命名。
  - 严格执行 **规范五（无感服务端 302 直达）**：预留 `/go/<slug>` 服务端直达路由与 Cloudflare Pages Function 模板（`functions/go/[id].js`），零弹窗确认、零前端 AFF 泄露。
  - 严格执行 **规范六与规范七**：首页显式呈现 20 个全新核心研究问题及每题 3 个独立内容小节；全站 100% 使用相对站内路径与服务端 HTTP 协议，零 `file:///`，页脚隐藏 `sitemap.xml` 入口。

---

## 三、《标题差异化清单》（永久规范一前置核验）

本站左侧导航重组为 **5 大分组、共 21 项直达栏目**（结构与排序均独立于历史 4 组 22 项、4 组 24 项、6 组 45 项、5 组 29 项基线）：

| 编号 | 本站新分组 | 本站新导航标题 | 对应路由 | 历史博客相似旧标题（已禁止沿用） | 差异化说明 |
|---|---|---|---|---|---|
| 01 | 精选评鉴总览 | 精选评测首页 | `/` | 网站首页 / 图鉴首页 / 研究所首页 / 情报观察首页 | 突出「精选评测」核心品牌心智 |
| 02 | 精选评鉴总览 | 23家品牌评测名录 | `/directory/` | 23家机场档案 / 品牌名录 / 机场品牌档案 | 强调客观建档名录而非静态档案库 |
| 03 | 精选评鉴总览 | 2027 机场综合评鉴 | `/reviews/` | 机场测评 / 独立评测库 / 机场综合评测 | 引入 2027 年度评鉴口吻与分组结构 |
| 04 | 精选评鉴总览 | 套餐定价与性价比标尺 | `/pricing-guide/` | 机场价格对比 / 套餐价格分析 / 机场价格观察 | 从「标尺」视角切入真实单价与倍率 |
| 05 | 精选评鉴总览 | 免费、一元与高性价比专刊 | `/budget-tiers/` | 免费与一元观察 / 免费与低价机场 | 整合免费/一元/一分/便宜四档子专刊 |
| 06 | 专线架构与协议实验室 | 传输与线路技术专题 | `/tech-lab/` | 网络知识 / 现代传输协议栈 / 专线与中转技术 | 统一纳入实验评测语境 |
| 07 | 专线架构与协议实验室 | IEPL 专线深度解析 | `/tech-lab/iepl/` | IEPL 专线技术 / IEPL线路研究 / IEPL专线研究 | 聚焦二层 SLA 与抖动抑制深度解析 |
| 08 | 专线架构与协议实验室 | IPLC 独享电路解析 | `/tech-lab/iplc/` | IPLC 专线技术 / IPLC线路研究 / IPLC电路情报 | 聚焦独享电路溢价边界分析 |
| 09 | 专线架构与协议实验室 | VLESS 与 Reality 协议解析 | `/tech-lab/vless-reality/` | VLESS 与 Reality / VLESS与Reality技术 | 强化客户端兼容实测维度 |
| 10 | 专线架构与协议实验室 | 跨境测速与稳态基准 | `/tech-lab/speed-stability/` | 线路速度与稳定性 / 延迟与线路质量 / 网络稳定性 | 合并为可复现的吞吐与稳态基准 |
| 11 | 实测工具与 AI 资源 | 网络连通与链路诊断箱 | `/tools/diagnostics/` | 网络故障排查 / 常见故障速查 / 网络工具实验室 | 以实用诊断工具箱为核心定位 |
| 12 | 实测工具与 AI 资源 | 主流 AI 平台与工具导航 | `/ai-directory/` | AI 工具大全 / AI 工具导航 / AI工具观察 | 围绕 AI 平台 IP 要求与访问链路组织 |
| 13 | 六端客户端配置实操 | 多端代理软件总览 | `/clients/` | 软件教程 / 全端客户端总览 / 客户端教程中心 | 突出六大系统软件选型对照 |
| 14 | 六端客户端配置实操 | Windows 配置实操 | `/clients/windows/` | Windows 教程 / Windows 手册 / Windows客户端手册 | 统一为「配置实操」行动导向 |
| 15 | 六端客户端配置实操 | macOS 配置实操 | `/clients/macos/` | macOS 教程 / macOS 手册 / macOS客户端手册 | 聚焦 Apple Silicon 与终端联动 |
| 16 | 六端客户端配置实操 | Linux 配置实操 | `/clients/linux/` | Linux 教程 / Linux 手册 / Linux客户端手册 | 聚焦 systemd 与命令行容器代理 |
| 17 | 六端客户端配置实操 | iOS 配置实操 | `/clients/ios/` | iOS 教程 / iOS 手册 / iOS客户端手册 | 聚焦 50MB 内存控制与规则精简 |
| 18 | 六端客户端配置实操 | Android 配置实操 | `/clients/android/` | Android 教程 / Android 手册 / Android客户端手册 | 聚焦分应用代理与后台保活 |
| 19 | 六端客户端配置实操 | iPadOS 配置实操 | `/clients/ipados/` | iPadOS 教程 / iPadOS 手册 / iPadOS客户端手册 | 聚焦平板多任务与热点边界 |
| 20 | 评测动态与透明准则 | 精选评测动态流 | `/articles/` | 最新文章 / 最新发布流 / 最新研究文章 | 统一呈现最新实测文章与版本更新 |
| 21 | 评测动态与透明准则 | 关于精选网与评测准则 | `/about/` | 关于研究所 / 关于研究站 / 评测标准 | 合并公开团队方法论与评测披露口径 |

> 20 个核心研究问题（`JX-01` 至 `JX-20`，路径 `/benchmarks/<slug>/`）同样全部重新命题与编号，与全球机场研究所 `Q-01..Q-20`（`/research/`）及机场情报观察站 `D-01..D-20`（`/dossier/`）零标题复用、零路径冲突。

---

## 四、项目目录结构与路由概览

- `data/`：`site.json`, `navigation.json`, `routes.json`, `questions.json`, `keywords.json`, `brands.schema.json`
- `docs/`：`stage1-scan-and-architecture.md`, `keyword-matrix.md`
- `src/`：`assets/logo.svg`, `assets/favicon.svg`, `styles/tokens.css`, `styles/main.css`, `scripts/nav.js`
- `server/`：`redirects.template.json`, `preview-server.mjs`
- `functions/go/`：`[id].js`（Cloudflare Pages 服务端 302 边缘函数模板）
- `scripts/`：`build.mjs`, `audit.mjs`
- `dist/`：自动化构建输出的静态站点产物（包含 51 个公开路由 + `404.html` + `robots.txt` + `sitemap.xml`）
