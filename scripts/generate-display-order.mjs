import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SERVICES_PATH = path.join(ROOT_DIR, 'src', 'data', 'services.json');
const DISPLAY_ORDER_PATH = path.join(ROOT_DIR, 'src', 'data', 'display-order.json');

function shuffleCrypto(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

async function main() {
  const force = process.argv.includes('--force');
  if (existsSync(DISPLAY_ORDER_PATH) && !force) {
    console.log('[display-order] 已存在锁定的 src/data/display-order.json，保持原有顺序不重新随机。');
    return;
  }

  const services = JSON.parse(await fs.readFile(SERVICES_PATH, 'utf8'));
  const byId = new Map(services.map((s) => [s.id, s]));
  if (byId.size !== 23) {
    throw new Error(`Expected 23 unique brand IDs in services.json, got ${byId.size}`);
  }

  const slot1 = 'shandianshu';
  const slot2 = 'dalaoyun';
  const pool3to6 = shuffleCrypto(['liulianyun', 'huanqiuti', 'shenxing', 'yunjiexian']);
  const slot7 = 'jilianyun';
  const fixedIds = new Set([slot1, slot2, ...pool3to6, slot7]);
  const pool8to23 = shuffleCrypto(services.map((s) => s.id).filter((id) => !fixedIds.has(id)));

  const orderedIds = [slot1, slot2, ...pool3to6, slot7, ...pool8to23];
  if (orderedIds.length !== 23 || new Set(orderedIds).size !== 23) {
    throw new Error('Generated display order does not contain 23 unique brand IDs');
  }

  const payload = {
    site: 'https://jichangjingxuan.homes',
    generatedAt: '2026-12-18',
    locked: true,
    keyField: 'id',
    order: orderedIds.map((id, idx) => ({
      displayOrder: idx + 1,
      id
    }))
  };

  await fs.writeFile(DISPLAY_ORDER_PATH, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log('[display-order] 已生成并锁定 23 家品牌展示顺序 -> src/data/display-order.json');
}

main().catch((err) => {
  console.error('[display-order] 生成失败:', err);
  process.exit(1);
});
