// Çekirdek muhasebe: çift kayıt defteri, stok, depo kapasitesi ve fiyat matematiği.
import type { Q } from './db.ts';
import { PRODUCTS, SHOPS, FACILITIES, LAND, ASSETS, BASE_STORAGE, WAREHOUSE, type LandType } from './catalog.ts';
import { CITIES } from './cities.ts';

export class GameError extends Error {}
export const need = (cond: unknown, msg: string): void => { if (!cond) throw new GameError(msg); };
export const tl = (x: number) => Math.round(x * 100);
export const cashOf = (u: number) => `u:${u}:cash`;
export const escrowOf = (u: number) => `u:${u}:escrow`;
export const depositOf = (u: number) => `u:${u}:dep`;
export const HOUSEHOLDS = 'sys:households', TREASURY = 'sys:treasury', WHOLESALE = 'sys:wholesale', BANK = 'sys:bank', MARKET = 'sys:market', MINT = 'sys:mint';
export const HOUSEHOLD_TARGET = tl(2_000_000_000);
export const DEPTH_HOUSEHOLD = HOUSEHOLD_TARGET;

export async function balance(q: Q, code: string): Promise<number> {
  return (await q('SELECT balance FROM accounts WHERE code=$1', [code]))[0]?.balance ?? 0;
}

/** Para hareketi: borç ve alacak aynı işlemde yazılır; toplam her zaman sıfırdır. */
export async function transfer(q: Q, day: number, from: string, to: string, amount: number, kind: string, memo: string) {
  if (amount === 0) return;
  need(Number.isSafeInteger(amount) && amount > 0, 'Geçersiz tutar.');
  const a = await q('UPDATE accounts SET balance = balance - $1 WHERE code=$2 AND (allow_negative OR balance >= $1) RETURNING id', [amount, from]);
  need(a.length, 'Yetersiz bakiye.');
  const b = await q('UPDATE accounts SET balance = balance + $1 WHERE code=$2 RETURNING id', [amount, to]);
  if (!b.length) throw new Error('hesap yok: ' + to);
  const [t] = await q('INSERT INTO ledger_tx(day,kind,memo) VALUES($1,$2,$3) RETURNING id', [day, kind, memo]);
  await q('INSERT INTO ledger_entries(tx_id,account_id,amount) VALUES($1,$2,$3),($1,$4,$5)', [t.id, a[0].id, -amount, b[0].id, amount]);
}

// ---------- Stok ----------
export async function capacityKg(q: Q, user: number, city: number): Promise<number> {
  let cap = BASE_STORAGE;
  for (const s of await q('SELECT type, level FROM shops WHERE user_id=$1 AND city=$2', [user, city])) cap += SHOPS[s.type].storage * s.level;
  const [f] = await q('SELECT COALESCE(SUM(level),0) AS n FROM facilities WHERE user_id=$1 AND city=$2', [user, city]);
  cap += Number(f.n) * 30000;
  const [w] = await q('SELECT level FROM warehouses WHERE user_id=$1 AND city=$2', [user, city]);
  return cap + (w?.level ?? 0) * WAREHOUSE.capacity;
}

/** Depodaki mallar + satış emrinde bekleyen + yoldaki + açık alış emirleri (yer ayrılır). */
export async function usedKg(q: Q, user: number, city: number): Promise<number> {
  const rows = await q(
    `SELECT product, qty FROM inventory WHERE user_id=$1 AND city=$2
     UNION ALL SELECT product, qty_left AS qty FROM orders WHERE user_id=$1 AND city=$2 AND status='open'
     UNION ALL SELECT product, qty FROM shipments WHERE user_id=$1 AND city=$2`, [user, city]);
  return rows.reduce((s, r) => s + PRODUCTS[r.product].kg * r.qty, 0);
}

export async function needSpace(q: Q, user: number, city: number, product: string, qty: number) {
  const free = (await capacityKg(q, user, city)) - (await usedKg(q, user, city));
  need(PRODUCTS[product].kg * qty <= free, `Depoda yer yok (boş kapasite ${Math.max(0, Math.floor(free))} kg). Depo kurabilir veya stok satabilirsiniz.`);
}

export async function stockQty(q: Q, user: number, city: number, product: string): Promise<number> {
  return (await q('SELECT qty FROM inventory WHERE user_id=$1 AND city=$2 AND product=$3', [user, city, product]))[0]?.qty ?? 0;
}

export async function addStock(q: Q, user: number, city: number, product: string, qty: number, cost: number, quality: number) {
  if (qty <= 0) return;
  await q(
    `INSERT INTO inventory(user_id,city,product,qty,cost,quality) VALUES($1,$2,$3,$4,$5,$6)
     ON CONFLICT (user_id,city,product) DO UPDATE SET
       quality = (inventory.quality*inventory.qty + excluded.quality*excluded.qty)/(inventory.qty+excluded.qty),
       qty = inventory.qty + excluded.qty, cost = inventory.cost + excluded.cost`,
    [user, city, product, qty, Math.round(cost), quality]);
}

export async function takeStock(q: Q, user: number, city: number, product: string, qty: number) {
  need(Number.isSafeInteger(qty) && qty > 0, 'Geçersiz miktar.');
  const [row] = await q('SELECT qty, cost, quality FROM inventory WHERE user_id=$1 AND city=$2 AND product=$3', [user, city, product]);
  need(row && row.qty >= qty, `Yetersiz stok: ${PRODUCTS[product].name}.`);
  const cost = Math.round((row.cost * qty) / row.qty);
  if (row.qty === qty) await q('DELETE FROM inventory WHERE user_id=$1 AND city=$2 AND product=$3', [user, city, product]);
  else await q('UPDATE inventory SET qty=qty-$4, cost=cost-$5 WHERE user_id=$1 AND city=$2 AND product=$3', [user, city, product, qty, cost]);
  return { cost, quality: row.quality as number };
}

// ---------- Fiyat ----------
export const SEASONS = ['İlkbahar', 'Yaz', 'Sonbahar', 'Kış'];
export const seasonOf = (day: number) => Math.floor(((day - 1) % 360) / 90);
export const SYSTEM_BUY_SPREAD = 1.2, SYSTEM_SELL_SPREAD = 0.8;

export async function refPrice(q: Q, product: string): Promise<number> {
  return (await q('SELECT ref FROM products WHERE id=$1', [product]))[0].ref;
}
export async function movePrice(q: Q, product: string, newRef: number) {
  const base = tl(PRODUCTS[product].base);
  await q('UPDATE products SET ref=$2 WHERE id=$1', [product, Math.min(base * 3, Math.max(base * 0.4, newRef))]);
}

/** Derinliğe bağlı fiyat etkisi (üstel). Emri parçalara bölmek avantaj sağlamaz. */
export function quote(mid: number, depth: number, qty: number, side: 'buy' | 'sell', spread: number) {
  const i = qty / depth;
  const dir = side === 'buy' ? 1 : -1;
  const avg = i === 0 ? mid : (mid * (Math.exp(dir * i) - 1)) / (dir * i);
  const total = side === 'buy' ? Math.ceil(avg * qty * spread) : Math.floor(avg * qty * spread);
  return { total, newMid: mid * Math.exp(dir * i) };
}

export async function assetRow(q: Q, asset: string) {
  need(ASSETS[asset], 'Bilinmeyen yatırım aracı.');
  return (await q<{ mid: number; fair: number }>('SELECT mid, fair FROM assets WHERE id=$1', [asset]))[0];
}

export async function addNews(q: Q, day: number, kind: string, text: string) {
  await q('INSERT INTO news(day,kind,text) VALUES($1,$2,$3)', [day, kind, text]);
}

// ---------- Fiyat bandı ----------
export const NEW_PLAYER_HOURS = 72;
/** Piyasa fiyatının ×0,25–×4'ü; ilk 72 saatte ×0,7–×1,3 (yan hesapla para aktarımını sınırlar). */
export async function checkPriceBand(q: Q, user: number, price: number, ref: number) {
  const [u] = await q('SELECT created_at > now() - make_interval(hours => $2) AS fresh FROM users WHERE id=$1', [user, NEW_PLAYER_HOURS]);
  const [lo, hi] = u.fresh ? [0.7, 1.3] : [0.25, 4];
  need(price >= ref * lo && price <= ref * hi,
    u.fresh ? 'Yeni hesaplar ilk 3 gün piyasa fiyatının %30 altı ile %30 üstü arasında işlem yapabilir.' : 'Fiyat, piyasa fiyatının çok dışında (×0,25 – ×4 arası olmalı).');
}

// ---------- Şehir gelişimi ----------
/** Her ilde oyuncu yatırımı (TL): tesis ve dükkân kuruluş değerleri. */
export async function investments(q: Q): Promise<Record<number, number>> {
  const out: Record<number, number> = {};
  const add = (c: number, v: number) => { out[c] = (out[c] ?? 0) + v; };
  for (const r of await q('SELECT city, type, SUM(level) AS n FROM shops GROUP BY city, type')) add(r.city, SHOPS[r.type].cost * Number(r.n));
  for (const r of await q('SELECT city, type, SUM(level) AS n FROM facilities GROUP BY city, type')) add(r.city, FACILITIES[r.type].cost * Number(r.n));
  return out;
}
export const devIndex = (inv = 0) => Math.log10(1 + inv / 10_000_000);
export const landPrice = (city: number, type: LandType, inv = 0) =>
  Math.round(tl(LAND[type].price) * CITIES[city].landFactor * (1 + 0.25 * devIndex(inv)));
export const buildPrice = (city: number, base: number) => Math.round(tl(base) * (0.8 + 0.2 * CITIES[city].landFactor));

// ---------- Olaylar ----------
export interface GameEvent { kind: string; region: string | null; target: string | null; factor: number }
export const activeEvents = (q: Q, day: number) => q<GameEvent>('SELECT kind, region, target, factor FROM events WHERE start_day <= $1 AND end_day >= $1', [day]);
export const eventFactor = (ev: GameEvent[], kind: string, region?: string, target?: string) =>
  ev.filter((e) => e.kind === kind && (!e.region || e.region === region) && (!e.target || e.target === target)).reduce((f, e) => f * e.factor, 1);
