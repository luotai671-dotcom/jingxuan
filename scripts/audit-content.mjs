import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const CONTENT_DIR = path.join(ROOT_DIR, 'src', 'content');
const ARTICLES_DIR = path.join(CONTENT_DIR, 'articles');
const SRC_DATA_DIR = path.join(ROOT_DIR, 'src', 'data');

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

function charLen(text = '') {
  return String(text).replace(/\s+/g, '').length;
}

function cnCharLen(text = '') {
  return (String(text).match(/[\u4e00-\u9fff]/g) || []).length;
}

function getTrigrams(text = '') {
  const clean = String(text).replace(/[\s\p{P}]/gu, '');
  const set = new Set();
  for (let i = 0; i <= clean.length - 3; i++) {
    set.add(clean.slice(i, i + 3));
  }
  return set;
}

function jaccard(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let inter = 0;
  for (const x of setA) {
    if (setB.has(x)) inter += 1;
  }
  return inter / (setA.size + setB.size - inter);
}

function computeArticleText(article) {
  const parts = [article.opening];
  for (const sec of article.sections || []) {
    parts.push(sec.h2);
    for (const p of sec.paragraphs || []) parts.push(p);
    for (const sub of sec.h3s || []) {
      parts.push(sub.heading);
      for (const p of sub.paragraphs || []) parts.push(p);
    }
  }
  parts.push(article.closing);
  return parts.join('\n');
}

export async function runContentAudit() {
  const errors = [];
  const articleFiles = [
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

  const articles = (
    await Promise.all(articleFiles.map((f) => readJson(path.join(ARTICLES_DIR, f))))
  ).flat();

  const faqsByPath = await readJson(path.join(CONTENT_DIR, 'faqs.json'));
  const aiTools = await readJson(path.join(CONTENT_DIR, 'ai-tools.json'));
  const clients = await readJson(path.join(CONTENT_DIR, 'clients.json'));
  const questions = await readJson(path.join(DATA_DIR, 'questions.json'));
  const profiles = await readJson(path.join(SRC_DATA_DIR, 'brand-profiles.json'));
  const brandFaqs = await readJson(path.join(SRC_DATA_DIR, 'brand-faqs.json'));

  // 1. Article count & word count check
  if (articles.length < 86) {
    errors.push(`Expected >= 86 standalone articles, got ${articles.length}`);
  }

  const titleSet = new Set();
  const h2Owner = new Map();
  const paraOwner = new Map();
  const openingGrams = [];
  const closingGrams = [];
  const articleStats = [];

  for (const a of articles) {
    const bodyText = computeArticleText(a);
    const count = charLen(bodyText);
    articleStats.push({ id: a.id, url: a.url, title: a.title, chars: count });

    if (count < 1450) {
      errors.push(`Article ${a.id} (${a.url}) body too short: ${count} chars (expected >= 1450)`);
    }

    if (titleSet.has(a.title)) {
      errors.push(`Duplicate article title: "${a.title}"`);
    }
    titleSet.add(a.title);

    openingGrams.push({ id: a.id, grams: getTrigrams(a.opening) });
    closingGrams.push({ id: a.id, grams: getTrigrams(a.closing) });

    for (const sec of a.sections || []) {
      if (h2Owner.has(sec.h2)) {
        errors.push(`Duplicate H2 "${sec.h2}" in ${a.id} and ${h2Owner.get(sec.h2)}`);
      }
      h2Owner.set(sec.h2, a.id);

      const allParas = [
        ...(sec.paragraphs || []),
        ...((sec.h3s || []).flatMap((h) => h.paragraphs || []))
      ];
      for (const p of allParas) {
        const key = p.replace(/\s+/g, '');
        if (paraOwner.has(key)) {
          errors.push(`Duplicate body paragraph in ${a.id} and ${paraOwner.get(key)}`);
        }
        paraOwner.set(key, a.id);
      }
    }
  }

  // Opening & closing similarity checks
  let maxOpeningSim = 0;
  let maxClosingSim = 0;
  for (let i = 0; i < articles.length; i++) {
    for (let j = i + 1; j < articles.length; j++) {
      const simOpen = jaccard(openingGrams[i].grams, openingGrams[j].grams);
      const simClose = jaccard(closingGrams[i].grams, closingGrams[j].grams);
      if (simOpen > maxOpeningSim) maxOpeningSim = simOpen;
      if (simClose > maxClosingSim) maxClosingSim = simClose;
      if (simOpen >= 0.4) {
        errors.push(`High opening similarity (${simOpen.toFixed(2)}) between ${openingGrams[i].id} and ${openingGrams[j].id}`);
      }
      if (simClose >= 0.4) {
        errors.push(`High closing similarity (${simClose.toFixed(2)}) between ${closingGrams[i].id} and ${closingGrams[j].id}`);
      }
    }
  }

  // 2. Four budget topics >= 2 articles each
  const freeCount = articles.filter((a) => (a.topicTags || []).includes('免费机场')).length;
  const oneYuanCount = articles.filter((a) => (a.topicTags || []).includes('一元机场')).length;
  const oneCentCount = articles.filter((a) => (a.topicTags || []).includes('一分机场')).length;
  const cheapCount = articles.filter((a) => (a.topicTags || []).includes('便宜机场')).length;
  if (freeCount < 2) errors.push(`免费机场 articles < 2 (got ${freeCount})`);
  if (oneYuanCount < 2) errors.push(`一元机场 articles < 2 (got ${oneYuanCount})`);
  if (oneCentCount < 2) errors.push(`一分机场 articles < 2 (got ${oneCentCount})`);
  if (cheapCount < 2) errors.push(`便宜机场 articles < 2 (got ${cheapCount})`);

  const ieplCount = articles.filter((a) => a.id.startsWith('IEPL-')).length;
  const iplcCount = articles.filter((a) => a.id.startsWith('IPLC-')).length;
  const vlessCount = articles.filter((a) => a.id.startsWith('VLESS-')).length;
  const speedCount = articles.filter((a) => a.id.startsWith('SPEED-')).length;
  if (ieplCount < 8) errors.push(`IEPL tech articles < 8 (got ${ieplCount})`);
  if (iplcCount < 8) errors.push(`IPLC tech articles < 8 (got ${iplcCount})`);
  if (vlessCount < 8) errors.push(`VLESS tech articles < 8 (got ${vlessCount})`);
  if (speedCount < 8) errors.push(`SPEED tech articles < 8 (got ${speedCount})`);

  // 2.5 Technical articles strict quality gates (32 articles across 4 channels)
  const techArticles = articles.filter((a) => /^(IEPL|IPLC|VLESS|SPEED)-/.test(a.id));
  const seenAlts = new Set();
  const techStatsList = [];
  let minTechFaqCnChars = Infinity;
  let techFaqCount = 0;
  for (const a of techArticles) {
    const proseWithHeadings = [
      a.opening,
      a.closing,
      ...(a.sections || []).flatMap((s) => [
        s.h2,
        ...(s.paragraphs || []),
        ...(s.h3s || []).flatMap((h) => [h.heading, ...(h.paragraphs || [])])
      ])
    ].join('\n');
    const cnCount = cnCharLen(proseWithHeadings);
    techStatsList.push({ id: a.id, cnChars: cnCount, h2Count: (a.sections || []).length });
    if (cnCount < 1800) {
      errors.push(`Tech article ${a.id} pure Chinese chars ${cnCount} < 1800`);
    }
    if ((a.sections || []).length < 5) {
      errors.push(`Tech article ${a.id} expected >= 5 H2 sections, got ${(a.sections || []).length}`);
    }
    if (!a.diagram || !a.imageAlt || charLen(a.imageAlt) < 10) {
      errors.push(`Tech article ${a.id} missing diagram or descriptive imageAlt`);
    } else if (seenAlts.has(a.imageAlt)) {
      errors.push(`Duplicate imageAlt on tech article ${a.id}: "${a.imageAlt}"`);
    } else {
      seenAlts.add(a.imageAlt);
    }
    if (!Array.isArray(a.faqs) || a.faqs.length < 3) {
      errors.push(`Tech article ${a.id} expected >= 3 FAQs, got ${a.faqs?.length || 0}`);
    }
    for (const f of a.faqs || []) {
      techFaqCount++;
      const fCn = cnCharLen(f.a);
      if (fCn < minTechFaqCnChars) minTechFaqCnChars = fCn;
      if (fCn < 200) {
        errors.push(`Tech article ${a.id} FAQ answer pure Chinese chars ${fCn} < 200: "${f.q}"`);
      }
    }
  }
  const requiredTechKeywords = [
    'IEPL是什么', 'IPLC是什么', 'VLESS是什么', '跨境网络测速', '网络稳定性', '机场线路评测',
    'IEPL和IPLC区别', 'IEPL专线', 'IPLC独享电路', 'VLESS Reality', 'Reality与TLS区别',
    '网络延迟测试', '丢包率测试', '晚高峰测速', '跨境线路稳定性',
    'IEPL专线是否稳定', 'IPLC线路怎么测试', 'VLESS配置教程', 'Xray-core配置',
    'sing-box兼容性', '跨境网络延迟高怎么办', '网络抖动如何解决', '机场线路如何选择'
  ];
  const techCorpus = techArticles.map((a) => JSON.stringify(a)).join('\n');
  const missingTechKeywords = requiredTechKeywords.filter((k) => !techCorpus.includes(k));
  for (const k of missingTechKeywords) {
    errors.push(`Tech articles corpus missing required keyword: "${k}"`);
  }

  // 2.6 AI Directory articles strict quality gates (22 articles across 11 categories)
  const aiArticles = articles.filter((a) => a.id.startsWith('AI-'));
  if (aiArticles.length < 22) {
    errors.push(`Expected >= 22 AI directory articles, got ${aiArticles.length}`);
  }
  const aiStatsList = [];
  let minAiFaqCnChars = Infinity;
  let aiFaqCount = 0;
  for (const tool of aiTools) {
    const countForCat = aiArticles.filter((a) => a.aiCategoryId === tool.id).length;
    if (countForCat < 2) {
      errors.push(`AI category ${tool.id} expected >= 2 dedicated articles, got ${countForCat}`);
    }
  }
  for (const a of aiArticles) {
    const proseWithHeadings = [
      a.opening,
      a.closing,
      ...(a.sections || []).flatMap((s) => [
        s.h2,
        ...(s.paragraphs || []),
        ...(s.h3s || []).flatMap((h) => [h.heading, ...(h.paragraphs || [])])
      ])
    ].join('\n');
    const cnCount = cnCharLen(proseWithHeadings);
    aiStatsList.push({ id: a.id, cnChars: cnCount, h2Count: (a.sections || []).length });
    if (cnCount < 1800) {
      errors.push(`AI article ${a.id} pure Chinese chars ${cnCount} < 1800`);
    }
    if ((a.sections || []).length < 5) {
      errors.push(`AI article ${a.id} expected >= 5 H2 sections, got ${(a.sections || []).length}`);
    }
    if (!Array.isArray(a.faqs) || a.faqs.length < 3) {
      errors.push(`AI article ${a.id} expected >= 3 FAQs, got ${a.faqs?.length || 0}`);
    }
    for (const f of a.faqs || []) {
      aiFaqCount++;
      const fCn = cnCharLen(f.a);
      if (fCn < minAiFaqCnChars) minAiFaqCnChars = fCn;
      if (fCn < 200) {
        errors.push(`AI article ${a.id} FAQ answer pure Chinese chars ${fCn} < 200: "${f.q}"`);
      }
    }
  }
  const requiredAiKeywords = [
    'ChatGPT教程',
    'ChatGPT使用方法',
    'Claude教程',
    'Claude使用指南',
    'Gemini使用教程',
    'Gemini功能介绍',
    'Perplexity AI搜索教程',
    'Cursor使用教程',
    'Cursor AI编程',
    'GitHub Copilot教程',
    'Codex使用教程',
    '2027 AI工具推荐',
    '2027 AI编程工具推荐',
    'AI绘图工具推荐',
    'AI视频生成工具推荐',
    'AI语音工具推荐'
  ];
  const aiCorpus = aiArticles.map((a) => JSON.stringify(a)).join('\n');
  const missingAiKeywords = requiredAiKeywords.filter((k) => !aiCorpus.includes(k));
  for (const k of missingAiKeywords) {
    errors.push(`AI articles corpus missing required keyword: "${k}"`);
  }

  // 3. Homepage 20 core questions x 3 subsections check
  if (questions.length !== 20) errors.push(`Expected 20 homepage questions, got ${questions.length}`);
  let subCount = 0;
  for (const q of questions) {
    subCount += (q.subsections || []).length;
  }
  if (subCount !== 60) errors.push(`Expected 60 subsections across 20 questions, got ${subCount}`);

  // 4. Independent FAQ checks (>= 50 channel FAQs + all 23 brand FAQs + article FAQs, all >= 200 chars)
  const requiredFaqPages = [
    '/',
    '/directory/',
    '/pricing-guide/',
    '/budget-tiers/free/',
    '/budget-tiers/one-yuan/',
    '/budget-tiers/one-cent/',
    '/budget-tiers/cheap/',
    '/tech-lab/iepl/',
    '/tech-lab/iplc/',
    '/tech-lab/vless-reality/',
    '/ai-directory/',
    '/clients/windows/',
    '/clients/macos/',
    '/clients/linux/',
    '/clients/ios/',
    '/clients/android/',
    '/clients/ipados/'
  ];

  const channelFaqs = [];
  for (const p of requiredFaqPages) {
    const list = faqsByPath[p];
    if (!Array.isArray(list) || list.length === 0) {
      errors.push(`Missing FAQs for required page ${p}`);
    } else {
      for (const f of list) channelFaqs.push({ source: p, ...f });
    }
  }

  const brandFaqList = [];
  const brandIds = Object.keys(profiles);
  if (brandIds.length !== 23) errors.push(`Expected 23 brands in brand-profiles.json, got ${brandIds.length}`);
  for (const id of brandIds) {
    const list = brandFaqs[id];
    if (!Array.isArray(list) || list.length < 2) {
      errors.push(`Missing deep FAQs in brand-faqs.json for brand ${id}`);
    } else {
      for (const f of list) brandFaqList.push({ source: `/brands/${id}/`, ...f });
    }
  }

  const articleFaqs = articles.flatMap((a) => (a.faqs || []).map((f) => ({ source: a.url, ...f })));
  const aiToolFaqs = aiTools.flatMap((t) =>
    (t.faqs || []).map((f) => ({ source: t.route || `/ai-directory/${t.id}/`, ...f }))
  );
  const allFaqs = [...channelFaqs, ...brandFaqList, ...articleFaqs, ...aiToolFaqs];

  if (channelFaqs.length < 50) {
    errors.push(`Channel FAQs count ${channelFaqs.length} < 50`);
  }

  let minFaqChars = Infinity;
  let totalFaqChars = 0;
  const faqQuestionsSeen = new Set();
  const faqAnswerGrams = [];

  for (const f of allFaqs) {
    const len = charLen(f.a);
    totalFaqChars += len;
    if (len < minFaqChars) minFaqChars = len;
    if (len < 200) {
      errors.push(`FAQ answer < 200 chars (${len}) on ${f.source}: "${f.q}"`);
    }
    const qKey = f.q.trim();
    if (faqQuestionsSeen.has(qKey)) {
      errors.push(`Duplicate FAQ question on ${f.source}: "${f.q}"`);
    }
    faqQuestionsSeen.add(qKey);
    faqAnswerGrams.push({ source: f.source, q: f.q, grams: getTrigrams(f.a) });
  }

  let maxFaqSim = 0;
  for (let i = 0; i < faqAnswerGrams.length; i++) {
    for (let j = i + 1; j < faqAnswerGrams.length; j++) {
      const sim = jaccard(faqAnswerGrams[i].grams, faqAnswerGrams[j].grams);
      if (sim > maxFaqSim) maxFaqSim = sim;
      if (sim >= 0.45) {
        errors.push(
          `High FAQ answer similarity (${sim.toFixed(2)}) between ${faqAnswerGrams[i].source} and ${faqAnswerGrams[j].source}`
        );
      }
    }
  }

  // 5. Brand intro/route differentiation check
  let maxBrandSim = 0;
  const brandGrams = brandIds.map((id) => ({
    id,
    grams: getTrigrams(`${profiles[id].intro} ${profiles[id].routeSummary}`)
  }));
  for (let i = 0; i < brandGrams.length; i++) {
    for (let j = i + 1; j < brandGrams.length; j++) {
      const sim = jaccard(brandGrams[i].grams, brandGrams[j].grams);
      if (sim > maxBrandSim) maxBrandSim = sim;
      if (sim >= 0.55) {
        errors.push(`High brand profile similarity (${sim.toFixed(2)}) between ${brandGrams[i].id} and ${brandGrams[j].id}`);
      }
    }
  }

  // 6. AI Directory 11 tools check
  const requiredAiNames = [
    'ChatGPT',
    'Claude',
    'Gemini',
    'Perplexity',
    'Cursor',
    'GitHub Copilot',
    'Codex',
    'AI编程工具',
    'AI图像工具',
    'AI视频工具',
    'AI语音工具'
  ];
  const articleUrlSet = new Set(articles.map((a) => a.url));
  const aiNamesSet = new Set(aiTools.map((t) => t.name));
  for (const name of requiredAiNames) {
    if (!aiNamesSet.has(name)) errors.push(`AI Directory missing required tool/category: ${name}`);
  }
  for (const t of aiTools) {
    for (const field of ['positioning', 'audience', 'features', 'workflow', 'networkRequirements', 'troubleshooting', 'route', 'tagline']) {
      if (!t[field] || charLen(t[field]) < 15) {
        errors.push(`AI tool ${t.name} missing or short field: ${field}`);
      }
    }
    if (!Array.isArray(t.summaryParagraphs) || t.summaryParagraphs.length < 2) {
      errors.push(`AI tool ${t.name} missing summaryParagraphs (>= 2)`);
    }
    if (!Array.isArray(t.featuredArticles) || t.featuredArticles.length < 2) {
      errors.push(`AI tool ${t.name} expected >= 2 featuredArticles`);
    } else {
      for (const art of t.featuredArticles) {
        if (!articleUrlSet.has(art.url)) {
          errors.push(`AI tool ${t.name} references non-existent article URL: ${art.url}`);
        }
      }
    }
    if (!Array.isArray(t.relatedLinks) || t.relatedLinks.length < 2) {
      errors.push(`AI tool ${t.name} expected >= 2 relatedLinks`);
    }
    if (!Array.isArray(t.faqs) || t.faqs.length < 2) {
      errors.push(`AI tool ${t.name} expected >= 2 FAQs`);
    }
  }

  // 7. 6 OS client tutorials check (each 9 prose sections + FAQ = 10 sections)
  const requiredOs = ['windows', 'macos', 'linux', 'ios', 'android', 'ipados'];
  for (const os of requiredOs) {
    const c = clients.find((item) => item.os === os);
    if (!c) {
      errors.push(`Missing client tutorial for OS: ${os}`);
      continue;
    }
    if (!c.sections || c.sections.length !== 9) {
      errors.push(`Client tutorial ${os} expected 9 prose sections (+FAQ=10), got ${c.sections?.length}`);
    }
  }

  return {
    errors,
    summary: {
      articleCount: articles.length,
      articleStats,
      minArticleChars: Math.min(...articleStats.map((s) => s.chars)),
      maxArticleChars: Math.max(...articleStats.map((s) => s.chars)),
      channelFaqCount: channelFaqs.length,
      brandFaqCount: brandFaqList.length,
      articleFaqCount: articleFaqs.length,
      totalFaqCount: allFaqs.length,
      minFaqChars,
      avgFaqChars: Math.round(totalFaqChars / allFaqs.length),
      maxOpeningSim: Number(maxOpeningSim.toFixed(3)),
      maxClosingSim: Number(maxClosingSim.toFixed(3)),
      maxFaqSim: Number(maxFaqSim.toFixed(3)),
      maxBrandSim: Number(maxBrandSim.toFixed(3)),
      budgetTopicCounts: { freeCount, oneYuanCount, oneCentCount, cheapCount },
      techTrackCounts: { ieplCount, iplcCount, vlessCount, speedCount },
      techQualitySummary: {
        minCnChars: Math.min(...techStatsList.map((s) => s.cnChars)),
        maxCnChars: Math.max(...techStatsList.map((s) => s.cnChars)),
        techFaqCount,
        minTechFaqCnChars,
        missingTechKeywords
      },
      aiQualitySummary: {
        aiArticleCount: aiArticles.length,
        minCnChars: Math.min(...aiStatsList.map((s) => s.cnChars)),
        maxCnChars: Math.max(...aiStatsList.map((s) => s.cnChars)),
        aiFaqCount,
        minAiFaqCnChars,
        missingAiKeywords
      }
    }
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runContentAudit()
    .then(({ errors, summary }) => {
      console.log(JSON.stringify(summary, null, 2));
      if (errors.length > 0) {
        console.error(`[audit-content] 发现 ${errors.length} 项内容/去重问题:`);
        for (const e of errors) console.error('  - ' + e);
        process.exit(1);
      }
      console.log('[audit-content] Stage 3 内容质量与去重检查全部通过！');
    })
    .catch((err) => {
      console.error('[audit-content] 异常:', err);
      process.exit(1);
    });
}
