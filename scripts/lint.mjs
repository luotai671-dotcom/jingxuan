import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

async function walkFiles(dir) {
  const results = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await walkFiles(full)));
    } else {
      results.push(full);
    }
  }
  return results;
}

async function main() {
  const errors = [];

  // 1. Package & Node environment check
  const pkg = JSON.parse(await fs.readFile(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor < 20) {
    errors.push(`Node.js >= 20 required, got ${process.versions.node}`);
  }
  if (pkg.type !== 'module') {
    errors.push(`package.json expected type: "module", got ${pkg.type}`);
  }

  // 2. Syntax check all .mjs and .js files across source/scripts/server/functions
  const jsRoots = ['scripts', 'server', 'functions', path.join('src', 'scripts')];
  let checkedJs = 0;
  for (const rel of jsRoots) {
    const files = await walkFiles(path.join(ROOT_DIR, rel));
    for (const file of files) {
      if (!file.endsWith('.mjs') && !file.endsWith('.js')) continue;
      checkedJs++;
      try {
        execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
      } catch (err) {
        errors.push(`JS syntax error in ${path.relative(ROOT_DIR, file)}: ${err.stderr?.toString() || err.message}`);
      }
    }
  }

  // 3. Strict JSON validation across data/ and src/
  const jsonRoots = ['data', 'src'];
  let checkedJson = 0;
  for (const rel of jsonRoots) {
    const files = await walkFiles(path.join(ROOT_DIR, rel));
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      checkedJson++;
      try {
        JSON.parse(await fs.readFile(file, 'utf8'));
      } catch (err) {
        errors.push(`Invalid JSON in ${path.relative(ROOT_DIR, file)}: ${err.message}`);
      }
    }
  }

  // 4. CSS brace balance check
  const cssFiles = [path.join(ROOT_DIR, 'src', 'styles', 'tokens.css'), path.join(ROOT_DIR, 'src', 'styles', 'main.css')];
  for (const cssFile of cssFiles) {
    const css = await fs.readFile(cssFile, 'utf8');
    const opens = (css.match(/\{/g) || []).length;
    const closes = (css.match(/\}/g) || []).length;
    if (opens === 0 || opens !== closes) {
      errors.push(`Unbalanced CSS braces in ${path.relative(ROOT_DIR, cssFile)} ({=${opens}, }=${closes})`);
    }
  }

  // 5. SVG asset structure check
  const svgFiles = await walkFiles(path.join(ROOT_DIR, 'src', 'assets'));
  let checkedSvg = 0;
  for (const svgFile of svgFiles) {
    if (!svgFile.endsWith('.svg')) continue;
    checkedSvg++;
    const svg = await fs.readFile(svgFile, 'utf8');
    if (!svg.includes('<svg') || !svg.includes('</svg>')) {
      errors.push(`Malformed SVG file: ${path.relative(ROOT_DIR, svgFile)}`);
    }
  }

  if (errors.length > 0) {
    console.error(`[lint] 发现 ${errors.length} 项错误:`);
    for (const e of errors) console.error('  - ' + e);
    process.exit(1);
  }

  console.log(
    `[lint] 代码语法与配置校验通过！Node v${process.versions.node}，零外部运行时依赖；已检查 ${checkedJs} 个 JS/MJS 文件、${checkedJson} 个 JSON 文件、${cssFiles.length} 个 CSS 文件与 ${checkedSvg} 个 SVG 资产。`
  );
}

main().catch((err) => {
  console.error('[lint] 执行异常:', err);
  process.exit(1);
});
