// Günlük ekonomi döngüsü. Tek transaction içinde çalışır: ya gün tamamen işlenir ya hiç.
import type { Q } from './db.ts';
import { PRODUCTS, SHOPS, FACILITIES, ASSETS, MENU, TRADABLE, WAREHOUSE, DAILY_WAGE, KWH_PRICE, type ShopType } from './catalog.ts';
import { CITIES, transportCost } from './cities.ts';
import * as E from './economy.ts';
import { GameError, tl, transfer, cashOf, depositOf, HOUSEHOLDS, TREASURY, BANK, MINT, HOUSEHOLD_TARGET } from './economy.ts';
import * as M from './market.ts';
import { ACTIONS } from './actions.ts';
import { netWorths } from './views.ts';

export interface TickOpts { events?: boolean; offlineHours?: number; rng?: () => number }
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const SEASON_GROWTH = [1.1, 1.2, 0.9, 0.5];
const CROPS = new Set(['bugday','arpa','misir','pirinc','pamuk','aycicegi','pancar','patates','sogan','cay','findik','zeytin','uzum','elma','kiraz','ceviz','fistik','narenciye','kayisi']);
export const OPERATING = ['retail','tax','market','sys_sale','purchase','wage','rent','energy','maintenance','input','transport','advertising','contract'];
export const INCOME_TAX = 0.15, PROPERTY_TAX = 0.0003;

/** Bir SAVEPOINT içinde dener; oyun kuralı hatasında yalnızca o adımı geri alır. */
async function attempt(q: Q, fn: () => Promise<unknown>) {
  await q('SAVEPOINT step');
  try { await fn(); await q('RELEASE SAVEPOINT step'); return null; }
  catch (e) {
    await q('ROLLBACK TO SAVEPOINT step');
    if (e instanceof GameError) return e.message;
    throw e;
  }
}

export async function tick(q: Q, day: number, opts: TickOpts = {}) {
  const rng = opts.rng ?? Math.random;
  if (opts.events !== false) await spawnEvent(q, day, rng);
  const events = await E.activeEvents(q, day);
  const inv = await E.investments(q);
  const active = new Set((await q('SELECT id FROM users WHERE last_seen > now() - make_interval(hours => $1)', [opts.offlineHours ?? 72])).map((r) => r.id));
  const rules = (await q('SELECT * FROM rules ORDER BY id')).filter((r) => active.has(r.user_id));

  await runRules(q, day, rules.filter((r) => r.kind === 'auto_buy'));
  for (const f of await q('SELECT * FROM facilities WHERE active ORDER BY id'))
    if (active.has(f.user_id)) await produce(q, day, f, events, inv, rng);
  await runRules(q, day, rules.filter((r) => r.kind === 'auto_sell'));
  await runContracts(q, day, events);
  await runShops(q, day, active, events, inv, rng);
  await spoil(q, active);
  await runBank(q, day);
  for (const o of await q("SELECT * FROM orders WHERE status='open' AND day <= $1", [day - 60])) await M.closeOrder(q, day, o, 'expired');
  await updateAssets(q, day, rng);
  await updatePrices(q, day);
  await taxes(q, day, inv);
  await moneyFlows(q, day);
  for (const w of await netWorths(q))
    await q('INSERT INTO networth_history(user_id,day,value) VALUES($1,$2,$3) ON CONFLICT (user_id,day) DO UPDATE SET value=excluded.value', [w.userId, day, w.total]);
  for (const s of await q('DELETE FROM shipments WHERE arrive_day <= $1 RETURNING *', [day + 1]))
    await E.addStock(q, s.user_id, s.city, s.product, s.qty, s.cost, s.quality);
  await q('DELETE FROM system_volume WHERE day < $1', [day - 1]);
}

async function produce(q: Q, day: number, f: any, events: E.GameEvent[], inv: Record<number, number>, rng: () => number) {
  const t = FACILITIES[f.type], rec = t.recipes.find((r) => r.id === f.recipe)!, city = CITIES[f.city];
  const setStatus = (status: string, output = '') => q('UPDATE facilities SET status=$2, last_output=$3 WHERE id=$1', [f.id, status, output]);
  const L = f.level, sizeMult = 1 + 0.6 * (L - 1), crop = rec.cycle > 1;
  const wages = Math.ceil(t.workers * (1 + 0.4 * (L - 1)) * tl(DAILY_WAGE) * city.laborFactor * (1 + 0.08 * E.devIndex(inv[f.city])) * f.wage);
  const energy = Math.ceil(t.energy * (1 + 0.5 * (L - 1)) * tl(KWH_PRICE) * city.energyFactor * E.eventFactor(events, 'enerji'));
  const upkeep = Math.ceil(tl(t.cost) * L * 0.0015);
  const seeds = crop ? Math.ceil(tl(t.throughput) * sizeMult * 0.2) : 0;
  const opex = wages + energy + upkeep + seeds;
  if ((await E.balance(q, cashOf(f.user_id))) < opex) return setStatus('Durdu: nakit yetersiz');

  const productivity = 0.6 + 0.4 * f.wage;
  const outKeys = Object.keys(rec.outputs);
  const bonus = city.bonuses[outKeys[0]] ?? 0;
  const unitValue = outKeys.reduce((s, p) => s + rec.outputs[p] * tl(PRODUCTS[p].base), 0);
  const weather = t.outdoor
    ? SEASON_GROWTH[E.seasonOf(day)] * E.eventFactor(events, 'kuraklik', city.region) * E.eventFactor(events, 'bereket', city.region) * (0.85 + rng() * 0.3)
    : 1;
  const capacity = await E.capacityKg(q, f.user_id, f.city), used = await E.usedKg(q, f.user_id, f.city);

  const pay = async () => {
    const who = cashOf(f.user_id), label = `${t.name} (${city.name})`;
    await transfer(q, day, who, HOUSEHOLDS, wages, 'wage', `Maaş: ${label}`);
    await transfer(q, day, who, HOUSEHOLDS, energy, 'energy', `Elektrik: ${label}`);
    await transfer(q, day, who, HOUSEHOLDS, upkeep, 'maintenance', `Bakım: ${label}`);
    await transfer(q, day, who, HOUSEHOLDS, seeds, 'input', `Tohum ve gübre: ${label}`);
  };
  const quality = clamp(40 + 10 * L + (f.wage - 1) * 40, 10, 100);

  if (crop) {
    const growth = f.progress + weather * productivity;
    if (growth < rec.cycle) {
      await pay();
      await q('UPDATE facilities SET progress=$2 WHERE id=$1', [f.id, growth]);
      return setStatus(`Büyüyor: %${Math.floor((growth / rec.cycle) * 100)}`);
    }
    const p = outKeys[0];
    const n = Math.floor((tl(t.throughput) * sizeMult * rec.cycle * (1 + bonus)) / unitValue);
    if (n * PRODUCTS[p].kg > capacity - used) return setStatus('Hasat bekliyor: depo dolu');
    await pay();
    await E.addStock(q, f.user_id, f.city, p, n, opex * rec.cycle, quality);
    await q('UPDATE products SET produced=produced+$2 WHERE id=$1', [p, n]);
    await q('UPDATE facilities SET progress=0 WHERE id=$1', [f.id]);
    return setStatus('Hasat yapıldı', `${n} ${PRODUCTS[p].unit} ${PRODUCTS[p].name}`);
  }

  let k = (tl(t.throughput) * sizeMult * productivity * weather) / unitValue;
  const frac = f.progress;
  const needFor = (p: string, batches: number) => Math.floor((frac + batches) * rec.inputs[p]) - Math.floor(frac * rec.inputs[p]);
  const stock: Record<string, number> = {};
  let ratio = 1, missing = '';
  for (const p of Object.keys(rec.inputs)) {
    stock[p] = await E.stockQty(q, f.user_id, f.city, p);
    const n = needFor(p, k);
    if (n > stock[p] && stock[p] / n < ratio) { ratio = stock[p] / n; missing = PRODUCTS[p].name; }
  }
  k *= ratio;
  if (ratio < 0.05) return setStatus(`Durdu: hammadde yok (${missing})`);
  const outMult = (1 + bonus) * (1 + 0.03 * (L - 1));
  const outputs = outKeys.map((p) => [p, Math.floor((frac + k) * rec.outputs[p] * outMult) - Math.floor(frac * rec.outputs[p] * outMult)] as const);
  const inputs = Object.keys(rec.inputs).map((p) => [p, Math.min(stock[p], needFor(p, k))] as const);
  const delta = outputs.reduce((s, [p, n]) => s + n * PRODUCTS[p].kg, 0) - inputs.reduce((s, [p, n]) => s + n * PRODUCTS[p].kg, 0);
  if (delta > 0 && delta > capacity - used) return setStatus('Durdu: depo dolu');

  await pay();
  let cost = opex, qualitySum = 0, qualityN = 0;
  for (const [p, n] of inputs) {
    if (n <= 0) continue;
    const g = await E.takeStock(q, f.user_id, f.city, p, n);
    cost += g.cost; qualitySum += g.quality; qualityN++;
    await q('UPDATE products SET consumed=consumed+$2 WHERE id=$1', [p, n]);
  }
  const outQuality = qualityN ? (quality * 2 + qualitySum / qualityN) / 3 : quality;
  const value = outputs.reduce((s, [p, n]) => s + n * PRODUCTS[p].base, 0) || 1;
  const made: string[] = [];
  for (const [p, n] of outputs) {
    if (n <= 0) continue;
    await E.addStock(q, f.user_id, f.city, p, n, (cost * n * PRODUCTS[p].base) / value, outQuality);
    await q('UPDATE products SET produced=produced+$2 WHERE id=$1', [p, n]);
    made.push(`${n} ${PRODUCTS[p].unit} ${PRODUCTS[p].name}`);
  }
  await q('UPDATE facilities SET progress=$2 WHERE id=$1', [f.id, (frac + k) % 1]);
  return setStatus(ratio < 1 ? `Düşük kapasite: ${missing} az` : 'Üretiyor', made.join(', '));
}

export const consumerAnchor = (p: string, ref: number) => (MENU[p] ? tl(PRODUCTS[p].base) : Math.round(1.8 * (0.5 * tl(PRODUCTS[p].base) + 0.5 * ref)));

async function runShops(q: Q, day: number, active: Set<number>, events: E.GameEvent[], inv: Record<number, number>, rng: () => number) {
  const shops = await q('SELECT * FROM shops ORDER BY id');
  const prices = await q('SELECT * FROM shop_prices WHERE active');
  const refs = Object.fromEntries((await q('SELECT id, ref FROM products')).map((r) => [r.id, r.ref]));
  const byShop = new Map<number, any[]>();
  for (const p of prices) byShop.set(p.shop_id, [...(byShop.get(p.shop_id) ?? []), p]);
  // Aynı ildeki aynı tür dükkânlar birbirinin rakibidir.
  const rivals = new Map<string, number>(), avg = new Map<string, { s: number; n: number }>();
  for (const s of shops.filter((x) => active.has(x.user_id))) {
    const key = `${s.city}:${s.type}`;
    rivals.set(key, (rivals.get(key) ?? 0) + 1);
    for (const p of byShop.get(s.id) ?? []) {
      const a = avg.get(`${key}:${p.product}`) ?? { s: 0, n: 0 };
      avg.set(`${key}:${p.product}`, { s: a.s + p.price, n: a.n + 1 });
    }
  }
  const households = clamp((await E.balance(q, HOUSEHOLDS)) / HOUSEHOLD_TARGET, 0.5, 1.2);

  for (const s of shops) {
    if (!active.has(s.user_id)) continue;
    const t: ShopType = SHOPS[s.type], city = CITIES[s.city], L = s.level;
    const rent = Math.ceil(tl(t.rent) * city.rentFactor * (1 + 0.1 * E.devIndex(inv[s.city])) * (1 + 0.5 * (L - 1)));
    const wages = Math.ceil(t.staff * (1 + 0.3 * (L - 1)) * tl(DAILY_WAGE) * city.laborFactor * s.wage);
    if ((await E.balance(q, cashOf(s.user_id))) < rent + wages) {
      await q("UPDATE shops SET status='Kapalı: kira ve maaş ödenemiyor', reputation=GREATEST(0,reputation-3), last_revenue=0, last_units=0 WHERE id=$1", [s.id]);
      continue;
    }
    await transfer(q, day, cashOf(s.user_id), HOUSEHOLDS, rent, 'rent', `Kira: ${s.name}`);
    await transfer(q, day, cashOf(s.user_id), HOUSEHOLDS, wages, 'wage', `Maaş: ${s.name}`);

    const competition = 1 / (1 + ((rivals.get(`${s.city}:${s.type}`) ?? 1) - 1) * (0.2 / city.demandFactor));
    const season = s.type === 'restoran' || s.type === 'kafe' ? 1 + city.tourism * [0.2, 1.0, 0.3, 0][E.seasonOf(day)] : 1;
    let revenue = 0, units = 0, wanted = 0, qualitySum = 0, fairness = 0, lines = 0;

    for (const row of byShop.get(s.id) ?? []) {
      const p = row.product, anchor = consumerAnchor(p, refs[p] ?? 0);
      const a = avg.get(`${s.city}:${s.type}:${p}`)!;
      const relative = a.n > 1 ? clamp(a.s / a.n / row.price, 0.5, 1.5) : 1;
      const priceFactor = row.price > anchor * 2.5 ? 0 : Math.min(1.6, (anchor / row.price) ** 3) * relative;
      const menu = MENU[p];
      let available: number, quality = 50;
      if (menu) {
        available = Infinity;
        for (const [ing, amount] of Object.entries(menu.inputs))
          available = Math.min(available, Math.floor(((await E.stockQty(q, s.user_id, s.city, ing)) * menu.per) / amount));
      } else {
        const [st] = await q('SELECT qty, quality FROM inventory WHERE user_id=$1 AND city=$2 AND product=$3', [s.user_id, s.city, p]);
        available = st?.qty ?? 0; quality = st?.quality ?? 50;
      }
      const demand = ((tl(t.revenue) * t.sells[p]) / anchor) * city.demandFactor * season * priceFactor * competition * households
        * (0.8 + quality / 250) * (0.7 + s.reputation / 166) * (1 + s.brand / 200) * (0.7 + 0.3 * s.wage)
        * (1 + 0.35 * (L - 1)) * E.eventFactor(events, 'talep', city.region, s.type) * (0.9 + rng() * 0.2);
      const want = Math.floor(demand + rng());
      const sold = Math.min(want, available);
      wanted += want; units += sold; lines++; qualitySum += quality; fairness += Math.min(1, anchor / row.price);
      if (sold <= 0) continue;
      if (menu) {
        for (const [ing, amount] of Object.entries(menu.inputs)) {
          const n = Math.min(await E.stockQty(q, s.user_id, s.city, ing), Math.ceil((sold * amount) / menu.per));
          if (n > 0) { await E.takeStock(q, s.user_id, s.city, ing, n); await q('UPDATE products SET consumed=consumed+$2 WHERE id=$1', [ing, n]); }
        }
      } else {
        await E.takeStock(q, s.user_id, s.city, p, sold);
        await q('UPDATE products SET consumed=consumed+$2 WHERE id=$1', [p, sold]);
      }
      const gross = sold * row.price;
      await transfer(q, day, HOUSEHOLDS, cashOf(s.user_id), gross, 'retail', `Perakende: ${s.name}, ${sold} ${PRODUCTS[p].name}`);
      await transfer(q, day, cashOf(s.user_id), TREASURY, Math.floor((gross * t.kdv) / (1 + t.kdv)), 'tax', `KDV: ${s.name}`);
      revenue += gross;
    }
    const fill = wanted ? units / wanted : 0;
    const target = lines ? clamp(40 * fill + 0.3 * (qualitySum / lines) + 30 * (fairness / lines) + (s.wage - 1) * 20, 0, 100) : 0;
    const status = units === 0 ? (wanted > 0 ? 'Satış yok: stok tükendi' : 'Satış yok: fiyatlar çok yüksek') : fill < 0.9 ? 'Stok yetmiyor' : 'Satışta';
    await q('UPDATE shops SET status=$2, reputation=reputation+($3-reputation)*0.1, brand=brand*0.95, last_revenue=$4, last_units=$5, total_revenue=total_revenue+$4 WHERE id=$1',
      [s.id, status, target, revenue, units]);
  }
}

async function runRules(q: Q, day: number, rules: any[]) {
  for (const r of rules) {
    const have = await E.stockQty(q, r.user_id, r.city, r.product);
    const buy = r.kind === 'auto_buy';
    let n = buy ? (have < r.threshold ? r.qty : 0) : Math.min(r.qty, have - r.threshold);
    n = Math.min(n, Math.ceil(PRODUCTS[r.product].depth * 0.25));
    if (n <= 0) continue;
    const x = E.quote(await E.refPrice(q, r.product), PRODUCTS[r.product].depth, n, buy ? 'buy' : 'sell', buy ? E.SYSTEM_BUY_SPREAD : E.SYSTEM_SELL_SPREAD);
    if (buy ? x.total / n > r.price : x.total / n < r.price) continue;
    const action = ACTIONS[buy ? 'buySystem' : 'sellSystem'];
    await attempt(q, () => action.run({ q, day, user: r.user_id }, { city: r.city, product: r.product, qty: n }));
  }
}

async function runContracts(q: Q, day: number, events: E.GameEvent[]) {
  for (const k of await q("SELECT * FROM contracts WHERE status='active' ORDER BY id")) {
    const p = PRODUCTS[k.product], gross = k.qty * k.price;
    let failed = 0;
    const error = await attempt(q, async () => {
      failed = k.seller_id;
      const goods = await E.takeStock(q, k.seller_id, k.from_city, k.product, k.qty);
      failed = k.buyer_id;
      await E.needSpace(q, k.buyer_id, k.to_city, k.product, k.qty);
      await transfer(q, day, cashOf(k.buyer_id), cashOf(k.seller_id), gross, 'contract', `Sözleşme #${k.id}: ${k.qty} ${p.name}`);
      failed = k.seller_id;
      await transfer(q, day, cashOf(k.seller_id), HOUSEHOLDS, transportCost(k.from_city, k.to_city, k.qty * p.kg, E.eventFactor(events, 'lojistik')), 'transport', `Sözleşme #${k.id} nakliyesi`);
      await M.ship(q, day, k.buyer_id, k.from_city, k.to_city, k.product, k.qty, gross, goods.quality);
      await q('UPDATE products SET vol=vol+$2, val=val+$3 WHERE id=$1', [p.id, k.qty, gross]);
    });
    if (error) {
      await q('UPDATE users SET trust=GREATEST(0,trust-2) WHERE id=$1', [failed]);
      await q("UPDATE contracts SET misses=misses+1, days_left=days_left-1, status=CASE WHEN misses>=2 OR days_left<=1 THEN 'cancelled' ELSE 'active' END WHERE id=$1", [k.id]);
    } else await q("UPDATE contracts SET days_left=days_left-1, status=CASE WHEN days_left<=1 THEN 'done' ELSE 'active' END WHERE id=$1", [k.id]);
  }
}

/** Bozulma: depo kurulmuş illerde %60 daha az. Satış emrinde bekleyen mal da bozulur. */
async function spoil(q: Q, active: Set<number>) {
  const cold = new Set((await q('SELECT user_id, city FROM warehouses')).map((w) => `${w.user_id}:${w.city}`));
  const loss = (r: any, n: number) => !active.has(r.user_id) ? 0 : Math.floor(n * PRODUCTS[r.product].spoil * (cold.has(`${r.user_id}:${r.city}`) ? 0.4 : 1));
  for (const r of await q('SELECT user_id, city, product, qty FROM inventory')) {
    const n = loss(r, r.qty);
    if (n > 0) await E.takeStock(q, r.user_id, r.city, r.product, n);
  }
  for (const o of await q("SELECT * FROM orders WHERE status='open' AND side='sell'")) {
    const n = loss(o, o.qty_left);
    if (n > 0) await q("UPDATE orders SET cost=cost-$3, qty_left=qty_left-$2, status=CASE WHEN qty_left=$2 THEN 'filled' ELSE 'open' END WHERE id=$1", [o.id, n, Math.round((o.cost * n) / o.qty_left)]);
  }
}

async function runBank(q: Q, day: number) {
  for (const d of await q("SELECT * FROM deposits WHERE status='open' AND end_day <= $1", [day])) {
    await transfer(q, day, depositOf(d.user_id), cashOf(d.user_id), d.amount, 'deposit', 'Vadeli hesap anapara');
    await transfer(q, day, BANK, cashOf(d.user_id), Math.floor(d.amount * d.rate), 'interest', 'Mevduat faizi');
    await q("UPDATE deposits SET status='paid' WHERE id=$1", [d.id]);
  }
  for (const l of await q("SELECT * FROM loans WHERE status IN ('open','default') ORDER BY id")) {
    const due = Math.min(l.daily, l.remaining), cash = await E.balance(q, cashOf(l.user_id));
    if (l.status === 'default') {
      // Takipteki alacak: eldeki her nakit krediye mahsup edilir.
      const paid = Math.min(cash, l.remaining);
      await transfer(q, day, cashOf(l.user_id), BANK, paid, 'loan', 'Takipteki alacak tahsilatı');
      await q("UPDATE loans SET remaining=remaining-$2, status=CASE WHEN remaining=$2 THEN 'closed' ELSE 'default' END WHERE id=$1", [l.id, paid]);
    } else if (cash >= due) {
      await transfer(q, day, cashOf(l.user_id), BANK, due, 'loan', 'Kredi taksiti');
      await q("UPDATE loans SET remaining=remaining-$2, status=CASE WHEN remaining=$2 THEN 'closed' ELSE 'open' END WHERE id=$1", [l.id, due]);
      await q('UPDATE users SET credit_score=LEAST(100,credit_score+1) WHERE id=$1', [l.user_id]);
    } else {
      const penalty = Math.ceil(l.daily * 0.1), missed = l.missed + 1;
      await q('UPDATE loans SET missed=$2, remaining=remaining+$3, status=$4 WHERE id=$1', [l.id, missed, penalty, missed >= 7 ? 'default' : 'open']);
      await q('UPDATE users SET credit_score=GREATEST(0,credit_score-5) WHERE id=$1', [l.user_id]);
      if (missed >= 7) {
        for (const d of await q("SELECT * FROM deposits WHERE user_id=$1 AND status='open'", [l.user_id])) {
          await transfer(q, day, depositOf(l.user_id), cashOf(l.user_id), d.amount, 'deposit', 'Takip: vadeli hesap bozuldu');
          await q("UPDATE deposits SET status='broken' WHERE id=$1", [d.id]);
        }
      }
    }
  }
}

function gauss(rng: () => number) { return Math.sqrt(-2 * Math.log(Math.max(rng(), 1e-9))) * Math.cos(2 * Math.PI * rng()); }

async function updateAssets(q: Q, day: number, rng: () => number) {
  for (const a of Object.values(ASSETS)) {
    const { mid, fair } = await E.assetRow(q, a.id);
    const base = tl(a.base);
    const nextFair = fair * Math.exp(a.sigma * gauss(rng) - 0.02 * Math.log(fair / base));
    const nextMid = mid * (nextFair / fair) * Math.exp(0.05 * Math.log(nextFair / mid));
    await q('UPDATE assets SET fair=$2 WHERE id=$1', [a.id, nextFair]);
    await M.moveAsset(q, a.id, nextMid);
    await M.runAssetOrders(q, day, a.id);
    const now = (await E.assetRow(q, a.id)).mid;
    await q('INSERT INTO asset_history(asset,day,mid) VALUES($1,$2,$3) ON CONFLICT (asset,day) DO UPDATE SET mid=excluded.mid', [a.id, day, now]);
    if (Math.abs(now / mid - 1) > 0.025) await E.addNews(q, day, 'finans', `${a.name} ${now > mid ? 'yükselişte' : 'düşüşte'}: günlük %${((now / mid - 1) * 100).toFixed(1)}.`);
  }
}

/** fiyat' = fiyat → maliyet çıpasına dönüş → oyuncu işlem ortalaması → arz/talep dengesi */
async function updatePrices(q: Q, day: number) {
  const prev = Object.fromEntries((await q('SELECT product, ref FROM price_history WHERE day=$1', [day - 1])).map((r) => [r.product, r.ref]));
  for (const row of await q('SELECT * FROM products')) {
    if (!TRADABLE.includes(row.id)) continue;
    const p = PRODUCTS[row.id];
    const anchor = tl(p.base) * (CROPS.has(p.id) ? [1.0, 0.92, 0.98, 1.15][E.seasonOf(day)] : 1);
    let x = row.ref * Math.exp(-0.04 * Math.log(row.ref / anchor));
    if (row.vol > 0) { const w = Math.min(0.3, (row.vol / p.depth) * 5); x = x * (1 - w) + (row.val / row.vol) * w; }
    if (row.consumed + row.produced > 0) x *= Math.exp((0.03 * (row.consumed - row.produced)) / (row.consumed + row.produced + p.depth * 0.01));
    await E.movePrice(q, p.id, x);
    const ref = await E.refPrice(q, p.id);
    await q('INSERT INTO price_history(product,day,ref,volume,produced,consumed) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (product,day) DO UPDATE SET ref=excluded.ref',
      [p.id, day, ref, row.vol, row.produced, row.consumed]);
    if (prev[p.id] && Math.abs(ref / prev[p.id] - 1) > 0.05)
      await E.addNews(q, day, 'piyasa', `${p.name} fiyatı bir günde %${Math.abs((ref / prev[p.id] - 1) * 100).toFixed(1)} ${ref > prev[p.id] ? 'yükseldi' : 'düştü'}.`);
  }
  await q('UPDATE products SET produced=0, consumed=0, vol=0, val=0');
}

async function taxes(q: Q, day: number, inv: Record<number, number>) {
  const profits = Object.fromEntries((await q(
    `SELECT a.user_id, SUM(e.amount) AS p FROM ledger_entries e JOIN ledger_tx t ON t.id=e.tx_id JOIN accounts a ON a.id=e.account_id
     WHERE t.day=$1 AND a.user_id IS NOT NULL AND t.kind = ANY($2) GROUP BY a.user_id`, [day, OPERATING])).map((r) => [r.user_id, Number(r.p)]));
  for (const u of await q('SELECT id, tax_carry FROM users')) {
    const taxable = (profits[u.id] ?? 0) + u.tax_carry;
    if (taxable > 0) {
      const tax = Math.min(Math.floor(taxable * INCOME_TAX), await E.balance(q, cashOf(u.id)));
      await transfer(q, day, cashOf(u.id), TREASURY, tax, 'income_tax', 'Kazanç vergisi');
    }
    if (taxable < 0 || u.tax_carry !== 0) await q('UPDATE users SET tax_carry=$2 WHERE id=$1', [u.id, Math.min(0, taxable)]);
  }
  const dues = new Map<number, number>();
  for (const l of await q('SELECT * FROM land WHERE area > 0'))
    dues.set(l.user_id, (dues.get(l.user_id) ?? 0) + Math.floor(E.landPrice(l.city, l.type, inv[l.city]) * l.area * PROPERTY_TAX));
  for (const w of await q('SELECT * FROM warehouses')) dues.set(w.user_id, (dues.get(w.user_id) ?? 0) + tl(WAREHOUSE.upkeep) * w.level);
  for (const [user, amount] of dues)
    await transfer(q, day, cashOf(user), TREASURY, Math.min(amount, await E.balance(q, cashOf(user))), 'property_tax', 'Emlak vergisi ve depo gideri');
}

/** Para döngüsü: hazine harcaması ve hane halkı alım gücü dengelemesi. */
async function moneyFlows(q: Q, day: number) {
  await transfer(q, day, TREASURY, HOUSEHOLDS, Math.floor((await E.balance(q, TREASURY)) * 0.2), 'transfer', 'Kamu harcaması');
  const gap = HOUSEHOLD_TARGET - (await E.balance(q, HOUSEHOLDS));
  const step = Math.floor(Math.abs(gap) * 0.1);
  if (gap > 0) await transfer(q, day, MINT, HOUSEHOLDS, step, 'transfer', 'Hane geliri');
  else if (-gap > HOUSEHOLD_TARGET * 0.2) await transfer(q, day, HOUSEHOLDS, MINT, step, 'transfer', 'Hane tasarrufu');
}

const REGIONS = ['Marmara', 'Ege', 'Akdeniz', 'İç Anadolu', 'Karadeniz', 'Doğu Anadolu', 'Güneydoğu Anadolu'];
async function spawnEvent(q: Q, day: number, rng: () => number) {
  const [{ n }] = await q('SELECT COUNT(*) AS n FROM events WHERE end_day >= $1', [day]);
  if (n >= 2 || rng() > 0.08) return;
  const region = REGIONS[Math.floor(rng() * REGIONS.length)];
  const shop = Object.values(SHOPS)[Math.floor(rng() * Object.keys(SHOPS).length)];
  const list: [string, string | null, string | null, number, string][] = [
    ['kuraklik', region, null, 0.6, `${region} bölgesinde kuraklık: açık alan tarımı yavaşladı.`],
    ['bereket', region, null, 1.3, `${region} bölgesinde yağışlar iyi: hasat hızlandı.`],
    ['enerji', null, null, 1.4, 'Enerji krizi: elektrik maliyetleri %40 arttı.'],
    ['lojistik', null, null, 1.5, 'Tedarik zincirinde aksama: nakliye maliyetleri %50 arttı.'],
    ['talep', null, shop.id, 1.35, `Tüketici ilgisi arttı: ${shop.name} satışları yükseliyor.`],
    ['talep', null, null, 0.8, 'Talep daralması: tüketiciler harcamalarını kıstı.'],
  ];
  const [kind, reg, target, factor, text] = list[Math.floor(rng() * list.length)];
  await q('INSERT INTO events(kind,region,target,factor,start_day,end_day,text) VALUES($1,$2,$3,$4,$5,$6,$7)', [kind, reg, target, factor, day, day + 5 + Math.floor(rng() * 10), text]);
  await E.addNews(q, day, 'olay', text);
}

