// Oyuncu eylemleri. Her eylem: girdi şeması (zod) + atomik işlem. İstemciden yalnızca kimlik ve miktar kabul edilir.
import { z } from 'zod';
import type { Q } from './db.ts';
import { PRODUCTS, SHOPS, FACILITIES, LAND, ASSETS, TRADABLE, WAREHOUSE } from './catalog.ts';
import { CITIES, transportCost } from './cities.ts';
import * as E from './economy.ts';
import { need, tl, transfer, cashOf, escrowOf, depositOf, HOUSEHOLDS, WHOLESALE, BANK, MARKET } from './economy.ts';
import * as M from './market.ts';
import { netWorths } from './views.ts';

const id = z.number().int().positive();
const qty = z.number().int().positive().max(10_000_000);
const money = z.number().min(0.01).max(1e10);
const city = z.number().int().min(1).max(81);
const product = z.string().refine((p) => TRADABLE.includes(p), 'Geçersiz ürün.');
const wage = z.number().min(0.8).max(1.5);
const name = z.string().trim().min(2).max(30);
const side = z.enum(['buy', 'sell']);

export interface Ctx { q: Q; user: number; day: number }
interface Action<S extends z.ZodType> { schema: S; run(c: Ctx, i: z.infer<S>): Promise<unknown> }
const act = <S extends z.ZodType>(schema: S, run: (c: Ctx, i: z.infer<S>) => Promise<unknown>): Action<S> => ({ schema, run });

async function own(c: Ctx, table: 'shops' | 'facilities' | 'orders' | 'rules' | 'asset_orders' | 'deposits' | 'loans', rowId: number) {
  const [row] = await c.q(`SELECT * FROM ${table} WHERE id=$1 AND user_id=$2`, [rowId, c.user]);
  need(row, 'Kayıt bulunamadı.');
  return row;
}
export const DEPOSIT_RATES: Record<number, number> = { 7: 0.003, 30: 0.015, 90: 0.05 };
export const loanDailyRate = (score: number) => 0.0008 + (100 - score) * 0.00001;

async function freeLand(q: Q, user: number, cityId: number, type: string) {
  const [l] = await q('SELECT area FROM land WHERE user_id=$1 AND city=$2 AND type=$3', [user, cityId, type]);
  const used = (await q('SELECT type FROM facilities WHERE user_id=$1 AND city=$2', [user, cityId]))
    .filter((f) => FACILITIES[f.type].land === type).reduce((s, f) => s + FACILITIES[f.type].area, 0);
  return (l?.area ?? 0) - used;
}

async function systemLimit(c: Ctx, p: string, n: number) {
  const depth = PRODUCTS[p].depth;
  need(n <= Math.ceil(depth * 0.25), `Tek seferde en fazla ${Math.ceil(depth * 0.25)} ${PRODUCTS[p].unit}.`);
  const [v] = await c.q(
    `INSERT INTO system_volume(user_id,product,day,qty) VALUES($1,$2,$3,$4)
     ON CONFLICT (user_id,product,day) DO UPDATE SET qty=system_volume.qty+excluded.qty RETURNING qty`, [c.user, p, c.day, n]);
  need(v.qty <= Math.ceil(depth * 0.5), 'Bu ürün için günlük toptancı limitiniz doldu.');
}

export const ACTIONS: Record<string, Action<any>> = {
  // ---------- Dükkânlar ----------
  openShop: act(z.object({ type: z.string(), city, name }), async (c, i) => {
    const t = SHOPS[i.type]; need(t, 'Geçersiz işletme türü.');
    const [{ n }] = await c.q('SELECT COUNT(*) AS n FROM shops WHERE user_id=$1', [c.user]);
    need(n < 50, 'En fazla 50 şube.');
    await transfer(c.q, c.day, cashOf(c.user), HOUSEHOLDS, E.buildPrice(i.city, t.cost), 'capex', `${t.name} açılışı (${CITIES[i.city].name})`);
    const [s] = await c.q('INSERT INTO shops(user_id,city,type,name) VALUES($1,$2,$3,$4) RETURNING id', [c.user, i.city, t.id, i.name]);
    for (const p of Object.keys(t.sells))
      await c.q('INSERT INTO shop_prices(shop_id,product,price) VALUES($1,$2,$3)', [s.id, p, tl(PRODUCTS[p].base * 1.8)]);
    await E.addNews(c.q, c.day, 'yatırım', `${CITIES[i.city].name}: “${i.name}” adlı yeni ${t.name.toLocaleLowerCase('tr')} açıldı.`);
    return { id: s.id };
  }),
  setPrice: act(z.object({ id, product: z.string(), price: money, active: z.boolean() }), async (c, i) => {
    await own(c, 'shops', i.id);
    const r = await c.q('UPDATE shop_prices SET price=$3, active=$4 WHERE shop_id=$1 AND product=$2 RETURNING product', [i.id, i.product, tl(i.price), i.active]);
    need(r.length, 'Bu ürün bu dükkânda satılmıyor.');
  }),
  setShopWage: act(z.object({ id, wage }), async (c, i) => { await own(c, 'shops', i.id); await c.q('UPDATE shops SET wage=$2 WHERE id=$1', [i.id, i.wage]); }),
  upgradeShop: act(z.object({ id }), async (c, i) => {
    const s = await own(c, 'shops', i.id); need(s.level < 5, 'En yüksek seviye.');
    await transfer(c.q, c.day, cashOf(c.user), HOUSEHOLDS, E.buildPrice(s.city, SHOPS[s.type].cost * s.level * 0.8), 'capex', `${s.name} büyütme`);
    await c.q('UPDATE shops SET level=level+1 WHERE id=$1', [s.id]);
  }),
  closeShop: act(z.object({ id }), async (c, i) => {
    const s = await own(c, 'shops', i.id);
    await transfer(c.q, c.day, MARKET, cashOf(c.user), Math.round(tl(SHOPS[s.type].cost) * s.level * 0.4), 'capex', `${s.name} devir bedeli`);
    await c.q('DELETE FROM shops WHERE id=$1', [s.id]);
  }),
  advertise: act(z.object({ id, budget: money.min(1000) }), async (c, i) => {
    const s = await own(c, 'shops', i.id);
    await transfer(c.q, c.day, cashOf(c.user), HOUSEHOLDS, tl(i.budget), 'advertising', `Reklam: ${s.name}`);
    await c.q('UPDATE shops SET brand=LEAST(100, brand+$2) WHERE id=$1', [s.id, i.budget / 1000]);
  }),

  // ---------- Arazi ve tesisler ----------
  buyLand: act(z.object({ city, type: z.enum(['tarim', 'orman', 'sanayi', 'maden']), area: z.number().int().min(1).max(500) }), async (c, i) => {
    const [l] = await c.q('SELECT area FROM land WHERE user_id=$1 AND city=$2 AND type=$3', [c.user, i.city, i.type]);
    need((l?.area ?? 0) + i.area <= 2000, 'Bir ilde tür başına en fazla 2000 dönüm.');
    const price = E.landPrice(i.city, i.type, (await E.investments(c.q))[i.city]) * i.area;
    await transfer(c.q, c.day, cashOf(c.user), MARKET, price, 'land', `${i.area} dönüm ${LAND[i.type].name} (${CITIES[i.city].name})`);
    await c.q('INSERT INTO land(user_id,city,type,area) VALUES($1,$2,$3,$4) ON CONFLICT (user_id,city,type) DO UPDATE SET area=land.area+excluded.area', [c.user, i.city, i.type, i.area]);
  }),
  sellLand: act(z.object({ city, type: z.enum(['tarim', 'orman', 'sanayi', 'maden']), area: z.number().int().min(1).max(2000) }), async (c, i) => {
    need((await freeLand(c.q, c.user, i.city, i.type)) >= i.area, 'Bu kadar boş araziniz yok.');
    const price = Math.round(E.landPrice(i.city, i.type, (await E.investments(c.q))[i.city]) * i.area * 0.85);
    await transfer(c.q, c.day, MARKET, cashOf(c.user), price, 'land', `${i.area} dönüm arazi satışı`);
    await c.q('UPDATE land SET area=area-$4 WHERE user_id=$1 AND city=$2 AND type=$3', [c.user, i.city, i.type, i.area]);
  }),
  buildFacility: act(z.object({ type: z.string(), city, recipe: z.string() }), async (c, i) => {
    const t = FACILITIES[i.type]; need(t, 'Geçersiz tesis.');
    const rec = t.recipes.find((r) => r.id === i.recipe); need(rec, 'Geçersiz üretim seçimi.');
    const [{ n }] = await c.q('SELECT COUNT(*) AS n FROM facilities WHERE user_id=$1', [c.user]);
    need(n < 50, 'En fazla 50 tesis.');
    need((await freeLand(c.q, c.user, i.city, t.land)) >= t.area, `Önce ${CITIES[i.city].name} ilinde ${t.area} dönüm boş ${LAND[t.land].name.toLocaleLowerCase('tr')} gerekli.`);
    await transfer(c.q, c.day, cashOf(c.user), HOUSEHOLDS, E.buildPrice(i.city, t.cost), 'capex', `${t.name} inşası (${CITIES[i.city].name})`);
    const [f] = await c.q('INSERT INTO facilities(user_id,city,type,recipe) VALUES($1,$2,$3,$4) RETURNING id', [c.user, i.city, t.id, i.recipe]);
    await E.addNews(c.q, c.day, 'sanayi', `${CITIES[i.city].name}: yeni bir ${t.name.toLocaleLowerCase('tr')} faaliyete geçti (${rec!.name}).`);
    return { id: f.id };
  }),
  setFacility: act(z.object({ id, recipe: z.string().optional(), wage: wage.optional(), active: z.boolean().optional() }), async (c, i) => {
    const f = await own(c, 'facilities', i.id);
    if (i.recipe && i.recipe !== f.recipe) {
      need(FACILITIES[f.type].recipes.some((r) => r.id === i.recipe), 'Geçersiz üretim seçimi.');
      await c.q('UPDATE facilities SET recipe=$2, progress=0 WHERE id=$1', [f.id, i.recipe]);
    }
    await c.q('UPDATE facilities SET wage=$2, active=$3 WHERE id=$1', [f.id, i.wage ?? f.wage, i.active ?? f.active]);
  }),
  upgradeFacility: act(z.object({ id }), async (c, i) => {
    const f = await own(c, 'facilities', i.id); need(f.level < 5, 'En yüksek seviye.');
    const t = FACILITIES[f.type];
    await transfer(c.q, c.day, cashOf(c.user), HOUSEHOLDS, E.buildPrice(f.city, t.cost * 0.6 * f.level), 'capex', `${t.name} teknoloji yükseltme`);
    await c.q('UPDATE facilities SET level=level+1 WHERE id=$1', [f.id]);
  }),
  demolish: act(z.object({ id }), async (c, i) => {
    const f = await own(c, 'facilities', i.id);
    await transfer(c.q, c.day, MARKET, cashOf(c.user), Math.round(tl(FACILITIES[f.type].cost) * f.level * 0.3), 'capex', 'Tesis söküm/hurda bedeli');
    await c.q('DELETE FROM facilities WHERE id=$1', [f.id]);
  }),

  // ---------- Stok, toptancı, nakliye ----------
  upgradeWarehouse: act(z.object({ city }), async (c, i) => {
    const [w] = await c.q('SELECT level FROM warehouses WHERE user_id=$1 AND city=$2', [c.user, i.city]);
    const level = w?.level ?? 0; need(level < 10, 'En yüksek seviye.');
    await transfer(c.q, c.day, cashOf(c.user), HOUSEHOLDS, E.buildPrice(i.city, WAREHOUSE.cost * (1 + 0.5 * level)), 'capex', `Depo (${CITIES[i.city].name})`);
    await c.q('INSERT INTO warehouses(user_id,city,level) VALUES($1,$2,1) ON CONFLICT (user_id,city) DO UPDATE SET level=warehouses.level+1', [c.user, i.city]);
  }),
  buySystem: act(z.object({ city, product, qty }), async (c, i) => {
    await E.needSpace(c.q, c.user, i.city, i.product, i.qty);
    await systemLimit(c, i.product, i.qty);
    const x = E.quote(await E.refPrice(c.q, i.product), PRODUCTS[i.product].depth, i.qty, 'buy', E.SYSTEM_BUY_SPREAD);
    await transfer(c.q, c.day, cashOf(c.user), WHOLESALE, x.total, 'purchase', `Toptancıdan ${i.qty} ${PRODUCTS[i.product].name}`);
    await E.movePrice(c.q, i.product, x.newMid);
    await E.addStock(c.q, c.user, i.city, i.product, i.qty, x.total, 50);
    return { total: x.total };
  }),
  // upTo: stok ekrandakinden az kaldıysa (bozulma, otomatik satış) eldeki kadarını sat.
  sellSystem: act(z.object({ city, product, qty, upTo: z.boolean().optional() }), async (c, i) => {
    if (i.upTo) i.qty = Math.min(i.qty, await E.stockQty(c.q, c.user, i.city, i.product));
    need(i.qty > 0, `Stok kalmadı: ${PRODUCTS[i.product].name}.`);
    await systemLimit(c, i.product, i.qty);
    await E.takeStock(c.q, c.user, i.city, i.product, i.qty);
    const x = E.quote(await E.refPrice(c.q, i.product), PRODUCTS[i.product].depth, i.qty, 'sell', E.SYSTEM_SELL_SPREAD);
    await transfer(c.q, c.day, WHOLESALE, cashOf(c.user), x.total, 'sys_sale', `Toptancıya ${i.qty} ${PRODUCTS[i.product].name}`);
    await E.movePrice(c.q, i.product, x.newMid);
    return { total: x.total };
  }),
  transfer: act(z.object({ from: city, to: city, product, qty }), async (c, i) => {
    need(i.from !== i.to, 'Aynı il seçildi.');
    const goods = await E.takeStock(c.q, c.user, i.from, i.product, i.qty);
    await E.needSpace(c.q, c.user, i.to, i.product, i.qty);
    const fee = transportCost(i.from, i.to, PRODUCTS[i.product].kg * i.qty, E.eventFactor(await E.activeEvents(c.q, c.day), 'lojistik'));
    await transfer(c.q, c.day, cashOf(c.user), HOUSEHOLDS, fee, 'transport', `Nakliye: ${CITIES[i.from].name} → ${CITIES[i.to].name}`);
    await M.ship(c.q, c.day, c.user, i.from, i.to, i.product, i.qty, goods.cost + fee, goods.quality);
    return { fee };
  }),

  // ---------- Oyuncu pazarı ----------
  placeOrder: act(z.object({ side, product, city, price: money, qty }), (c, i) => M.placeOrder(c.q, c.day, c.user, i)),
  cancelOrder: act(z.object({ id }), async (c, i) => {
    const o = await own(c, 'orders', i.id); need(o.status === 'open', 'Emir zaten kapanmış.');
    await M.closeOrder(c.q, c.day, o, 'cancelled');
  }),

  // ---------- Otomasyon ----------
  addRule: act(z.object({ kind: z.enum(['auto_buy', 'auto_sell']), city, product, threshold: z.number().int().min(0).max(10_000_000), qty, price: money }), async (c, i) => {
    const [{ n }] = await c.q('SELECT COUNT(*) AS n FROM rules WHERE user_id=$1', [c.user]);
    need(n < 30, 'En fazla 30 kural.');
    await c.q('INSERT INTO rules(user_id,kind,city,product,threshold,qty,price) VALUES($1,$2,$3,$4,$5,$6,$7)', [c.user, i.kind, i.city, i.product, i.threshold, i.qty, tl(i.price)]);
  }),
  deleteRule: act(z.object({ id }), async (c, i) => { await own(c, 'rules', i.id); await c.q('DELETE FROM rules WHERE id=$1', [i.id]); }),

  // ---------- Tedarik sözleşmeleri ----------
  offerContract: act(z.object({ side, product, city, qty, price: money, days: z.number().int().min(3).max(90) }), async (c, i) => {
    const [{ n }] = await c.q("SELECT COUNT(*) AS n FROM contracts WHERE creator_id=$1 AND status IN ('open','active')", [c.user]);
    need(n < 20, 'En fazla 20 sözleşme.');
    const ref = await E.refPrice(c.q, i.product), price = tl(i.price);
    await E.checkPriceBand(c.q, c.user, price, ref);
    const sell = i.side === 'sell';
    await c.q('INSERT INTO contracts(creator_id,seller_id,buyer_id,product,qty,price,days_left,from_city,to_city) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [c.user, sell ? c.user : null, sell ? null : c.user, i.product, i.qty, price, i.days, sell ? i.city : null, sell ? null : i.city]);
  }),
  acceptContract: act(z.object({ id, city }), async (c, i) => {
    const [k] = await c.q("SELECT * FROM contracts WHERE id=$1 AND status='open'", [i.id]);
    need(k, 'Teklif artık açık değil.'); need(k.creator_id !== c.user, 'Kendi teklifinizi kabul edemezsiniz.');
    await E.checkPriceBand(c.q, c.user, k.price, await E.refPrice(c.q, k.product));
    if (k.seller_id === null) await c.q("UPDATE contracts SET seller_id=$2, from_city=$3, status='active' WHERE id=$1", [k.id, c.user, i.city]);
    else await c.q("UPDATE contracts SET buyer_id=$2, to_city=$3, status='active' WHERE id=$1", [k.id, c.user, i.city]);
  }),
  cancelContract: act(z.object({ id }), async (c, i) => {
    const [k] = await c.q("SELECT * FROM contracts WHERE id=$1 AND status IN ('open','active') AND (creator_id=$2 OR seller_id=$2 OR buyer_id=$2)", [i.id, c.user]);
    need(k, 'Sözleşme bulunamadı.');
    if (k.status === 'active') await c.q('UPDATE users SET trust=GREATEST(0, trust-5) WHERE id=$1', [c.user]);
    await c.q("UPDATE contracts SET status='cancelled' WHERE id=$1", [k.id]);
  }),

  // ---------- Yatırım ----------
  assetTrade: act(z.object({ asset: z.string(), side, qty }), async (c, i) => {
    const a = ASSETS[i.asset]; need(a, 'Bilinmeyen yatırım aracı.');
    need(i.qty <= a.depth * 0.1, `Tek işlemde en fazla ${a.depth * 0.1} ${a.unit}.`);
    const { mid } = await E.assetRow(c.q, i.asset);
    const x = E.quote(mid, a.depth, i.qty, i.side, i.side === 'buy' ? 1 + M.ASSET_SPREAD : 1 - M.ASSET_SPREAD);
    if (i.side === 'buy') {
      await transfer(c.q, c.day, cashOf(c.user), MARKET, x.total, 'invest', `${i.qty} ${a.unit} ${a.name} alışı`);
      await M.addHolding(c.q, c.user, i.asset, i.qty, x.total);
    } else {
      await M.takeHolding(c.q, c.user, i.asset, i.qty);
      await transfer(c.q, c.day, MARKET, cashOf(c.user), x.total, 'invest', `${i.qty} ${a.unit} ${a.name} satışı`);
    }
    await M.moveAsset(c.q, i.asset, x.newMid);
    await M.runAssetOrders(c.q, c.day, i.asset);
    return { total: x.total };
  }),
  assetLimit: act(z.object({ asset: z.string(), side, qty, price: money }), async (c, i) => {
    const a = ASSETS[i.asset]; need(a, 'Bilinmeyen yatırım aracı.');
    need(i.qty <= a.depth * 0.1, 'Miktar çok yüksek.');
    const [{ n }] = await c.q("SELECT COUNT(*) AS n FROM asset_orders WHERE user_id=$1 AND status='open'", [c.user]);
    need(n < 20, 'En fazla 20 açık limit emri.');
    let reserved = 0, cost = 0;
    if (i.side === 'buy') {
      reserved = Math.ceil(tl(i.price) * i.qty * (1 + M.ASSET_SPREAD));
      await transfer(c.q, c.day, cashOf(c.user), escrowOf(c.user), reserved, 'escrow', `${a.name} limit emri blokesi`);
    } else cost = await M.takeHolding(c.q, c.user, i.asset, i.qty);
    await c.q('INSERT INTO asset_orders(user_id,asset,side,qty,price,reserved,cost) VALUES($1,$2,$3,$4,$5,$6,$7)', [c.user, i.asset, i.side, i.qty, tl(i.price), reserved, cost]);
    await M.runAssetOrders(c.q, c.day, i.asset);
  }),
  cancelAssetOrder: act(z.object({ id }), async (c, i) => {
    const o = await own(c, 'asset_orders', i.id); need(o.status === 'open', 'Emir zaten kapanmış.');
    if (o.side === 'buy') await transfer(c.q, c.day, escrowOf(c.user), cashOf(c.user), o.reserved, 'escrow', 'Limit emri iadesi');
    else await M.addHolding(c.q, c.user, o.asset, o.qty, o.cost);
    await c.q("UPDATE asset_orders SET status='cancelled' WHERE id=$1", [o.id]);
  }),

  // ---------- Banka ----------
  openDeposit: act(z.object({ amount: money.min(1000), days: z.union([z.literal(7), z.literal(30), z.literal(90)]) }), async (c, i) => {
    await transfer(c.q, c.day, cashOf(c.user), depositOf(c.user), tl(i.amount), 'deposit', `${i.days} günlük vadeli hesap`);
    await c.q('INSERT INTO deposits(user_id,amount,rate,end_day) VALUES($1,$2,$3,$4)', [c.user, tl(i.amount), DEPOSIT_RATES[i.days], c.day + i.days]);
  }),
  breakDeposit: act(z.object({ id }), async (c, i) => {
    const d = await own(c, 'deposits', i.id); need(d.status === 'open', 'Hesap kapalı.');
    await transfer(c.q, c.day, depositOf(c.user), cashOf(c.user), d.amount, 'deposit', 'Vade bozma (faizsiz)');
    await c.q("UPDATE deposits SET status='broken' WHERE id=$1", [d.id]);
  }),
  takeLoan: act(z.object({ amount: money.min(1000), days: z.union([z.literal(30), z.literal(90)]) }), async (c, i) => {
    const [u] = await c.q('SELECT credit_score FROM users WHERE id=$1', [c.user]);
    const [bad] = await c.q("SELECT 1 AS x FROM loans WHERE user_id=$1 AND status='default'", [c.user]);
    need(!bad, 'Takipteki krediniz varken yeni kredi alamazsınız.');
    const w = (await netWorths(c.q, c.user))[0];
    const limit = Math.max(0, Math.floor(w.total * 0.5) - w.loans);
    const amount = tl(i.amount);
    need(amount <= limit, `Kredi limitiniz: ${Math.floor(limit / 100).toLocaleString('tr-TR')} TL.`);
    const total = Math.round(amount * (1 + loanDailyRate(u.credit_score) * i.days));
    await transfer(c.q, c.day, BANK, cashOf(c.user), amount, 'loan', `${i.days} gün vadeli kredi`);
    await c.q('INSERT INTO loans(user_id,principal,remaining,daily) VALUES($1,$2,$3,$4)', [c.user, amount, total, Math.ceil(total / i.days)]);
  }),
  repayLoan: act(z.object({ id }), async (c, i) => {
    const l = await own(c, 'loans', i.id); need(l.status !== 'closed', 'Kredi kapalı.');
    await transfer(c.q, c.day, cashOf(c.user), BANK, l.remaining, 'loan', 'Kredi erken kapama');
    await c.q("UPDATE loans SET remaining=0, status='closed' WHERE id=$1", [l.id]);
  }),
};

