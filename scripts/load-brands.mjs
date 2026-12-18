import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

export async function loadOrderedBrands() {
  const servicesPath = path.join(ROOT_DIR, 'src', 'data', 'services.json');
  const orderPath = path.join(ROOT_DIR, 'src', 'data', 'display-order.json');
  const profilesPath = path.join(ROOT_DIR, 'src', 'data', 'brand-profiles.json');
  const brandFaqsPath = path.join(ROOT_DIR, 'src', 'data', 'brand-faqs.json');

  const [services, displayOrderDoc, profiles, brandFaqs] = await Promise.all([
    fs.readFile(servicesPath, 'utf8').then(JSON.parse),
    fs.readFile(orderPath, 'utf8').then(JSON.parse),
    fs.readFile(profilesPath, 'utf8').then(JSON.parse),
    fs.readFile(brandFaqsPath, 'utf8').then(JSON.parse)
  ]);

  if (!Array.isArray(services) || services.length !== 23) {
    throw new Error(`services.json must contain exactly 23 entries (got ${services?.length})`);
  }

  const serviceById = new Map();
  for (const svc of services) {
    if (!svc.id || serviceById.has(svc.id)) {
      throw new Error(`Duplicate or missing brand id in services.json: ${svc.id}`);
    }
    serviceById.set(svc.id, svc);
  }

  const orderList = displayOrderDoc?.order;
  if (!Array.isArray(orderList) || orderList.length !== 23) {
    throw new Error(`display-order.json must contain 23 ordered entries`);
  }

  const seenOrderIds = new Set();
  const publicBrands = [];
  const serverRedirects = {};

  for (let i = 0; i < orderList.length; i++) {
    const entry = orderList[i];
    if (entry.displayOrder !== i + 1) {
      throw new Error(`displayOrder mismatch at index ${i}: got ${entry.displayOrder}`);
    }
    if (seenOrderIds.has(entry.id)) {
      throw new Error(`Duplicate id in display-order.json: ${entry.id}`);
    }
    seenOrderIds.add(entry.id);

    const svc = serviceById.get(entry.id);
    if (!svc) {
      throw new Error(`display-order.json references unknown service id: ${entry.id}`);
    }

    const rawProfile = profiles[entry.id];
    if (!rawProfile) {
      throw new Error(`Missing editorial profile in brand-profiles.json for id: ${entry.id}`);
    }
    const profile = {
      ...rawProfile,
      faqs: brandFaqs[entry.id] || rawProfile.faqs
    };

    // Server-side redirect map keeps exact raw target URL (never passed to publicBrands)
    serverRedirects[svc.id] = {
      target: svc.url,
      name: svc.name
    };

    const routeDisplay = svc.route && svc.route.trim() ? svc.route.trim() : '待核验（暂未披露完整线路类型）';
    const routeType = svc.route.includes('IPLC')
      ? 'iplc'
      : svc.route.includes('IEPL')
      ? 'iepl'
      : 'unverified';
    const priceTier =
      svc.price <= 10 ? 'entry8' : svc.price <= 18 ? 'mid15_18' : svc.price <= 22 ? 'mid20_22' : 'high24_30';

    publicBrands.push({
      displayOrder: entry.displayOrder,
      displayCode: String(entry.displayOrder).padStart(2, '0'),
      id: svc.id,
      name: svc.name,
      price: svc.price,
      priceTier,
      coupon: svc.coupon || '',
      hasCoupon: Boolean(svc.coupon && svc.coupon.trim()),
      route: svc.route || '',
      routeDisplay,
      routeType,
      protocol: svc.protocol,
      originalRank: svc.originalRank,
      detailUrl: `/brands/${svc.id}/`,
      goRoute: `/go/${svc.id}`,
      profile
    });
  }

  if (publicBrands.length !== 23) {
    throw new Error(`Expected 23 merged brands, got ${publicBrands.length}`);
  }

  return { publicBrands, serverRedirects };
}
