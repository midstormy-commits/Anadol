// Oyuncu pazarı (fiyat-zaman öncelikli emir defteri), sevkiyat ve yatırım emirleri.
import type { Q } from './db.ts';
import { PRODUCTS, ASSETS, TRADABLE } from './catalog.ts';
import { transportCost, travelDays, CITIES } from './cities.ts';
import {
  need, tl, checkPriceBand, transfer, addStock, takeStock, needSpace, refPrice, quote, assetRow, activeEvents, eventFactor,
  cashOf, escrowOf, HOUSEHOLDS, TREASURY, MARKET,
} from './economy.ts';

export const MARKET_FEE = 0.01;

export async function ship(q: Q, day: number, user: number, from: number, to: number, product: string, qty: number, cost: number, quality: number) {
  const d = travelDays(from, to);
  if (d === 0) return addStock(q, user, to, product, qty, cost, quality);
  await q('INSERT INTO shipments(user_id,city,product,qty,cost,quality,arrive_day) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [user, to, product, qty, Math.round(cost), quality, day + d]);
}

export interface OrderInput { side: 'buy' | 'sell'; product: string; city: number; price: number; qty: number }

export async function placeOrder(q: Q, day: number, user: number, o: OrderInput) {
  need(TRADABLE.includes(o.product), 'Bu ürün pazarda işlem görmez.');
  need(CITIES[o.city], 'Geçersiz il.');
  const price = tl(o.price);
  const ref = await refPrice(q, o.product);
  await checkPriceBand(q, user, price, ref);
  const [{ n }] = await q("SELECT COUNT(*) AS n FROM orders WHERE user_id=$1 AND status='open'", [user]);
  need(n < 50, 'En fazla 50 açık emriniz olabilir.');
  let cost = 0, quality = 50;
  if (o.side === 'sell') ({ cost, quality } = await takeStock(q, user, o.city, o.product, o.qty));
  else {
    await needSpace(q, user, o.city, o.product, o.qty);
    await transfer(q, day, cashOf(user), escrowOf(user), price * o.qty, 'escrow', `Alış emri blokesi: ${PRODUCTS[o.product].name}`);
  }
  const [row] = await q(
    'INSERT INTO orders(user_id,product,city,side,price,qty,qty_left,cost,quality,day) VALUES($1,$2,$3,$4,$5,$6,$6,$7,$8,$9) RETURNING *',
    [user, o.product, o.city, o.side, price, o.qty, cost, quality, day]);
  const filled = await match(q, day, row);
  return { id: row.id, filled };
}

async function match(q: Q, day: number, taker: any): Promise<number> {
  const buying = taker.side === 'buy';
  const book = await q(
    `SELECT * FROM orders WHERE product=$1 AND side=$2 AND status='open' AND user_id<>$3 AND price ${buying ? '<=' : '>='} $4
     ORDER BY price ${buying ? 'ASC' : 'DESC'}, id LIMIT 200`,
    [taker.product, buying ? 'sell' : 'buy', taker.user_id, taker.price]);
  const factor = eventFactor(await activeEvents(q, day), 'lojistik');
  const p = PRODUCTS[taker.product];
  let left = taker.qty_left, sellCost = taker.cost, filled = 0;
  for (const maker of book) {
    if (left === 0) break;
    const n = Math.min(left, maker.qty_left);
    const sell = buying ? maker : taker, buy = buying ? taker : maker;
    const price = maker.price, gross = n * price;
    const fee = Math.floor(gross * MARKET_FEE);
    const transport = transportCost(sell.city, buy.city, n * p.kg, factor);
    if (fee + transport >= gross) continue; // nakliye satışı anlamsız kılıyor
    const sellLeft = buying ? maker.qty_left : left;
    const sellCostNow = buying ? maker.cost : sellCost;
    const goodsCost = Math.round((sellCostNow * n) / sellLeft);
    await transfer(q, day, escrowOf(buy.user_id), cashOf(sell.user_id), gross, 'market', `${p.name} satışı (${n} ${p.unit})`);
    await transfer(q, day, cashOf(sell.user_id), TREASURY, fee, 'tax', 'Borsa işlem ücreti');
    await transfer(q, day, cashOf(sell.user_id), HOUSEHOLDS, transport, 'transport', `Nakliye: ${CITIES[sell.city].name} → ${CITIES[buy.city].name}`);
    if (buy.price > price) await transfer(q, day, escrowOf(buy.user_id), cashOf(buy.user_id), (buy.price - price) * n, 'escrow', 'Fiyat farkı iadesi');
    await ship(q, day, buy.user_id, sell.city, buy.city, p.id, n, gross, sell.quality);
    await q("UPDATE orders SET qty_left=qty_left-$2, cost=cost-$3, status=CASE WHEN qty_left=$2 THEN 'filled' ELSE 'open' END WHERE id=$1",
      [maker.id, n, buying ? goodsCost : 0]);
    left -= n; filled += n;
    if (!buying) sellCost -= goodsCost;
    await q('UPDATE orders SET qty_left=$2, cost=$3, status=$4 WHERE id=$1', [taker.id, left, buying ? 0 : sellCost, left === 0 ? 'filled' : 'open']);
    await q('INSERT INTO trades(product,price,qty,buyer_id,seller_id,from_city,to_city,day) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [p.id, price, n, buy.user_id, sell.user_id, sell.city, buy.city, day]);
    await q('UPDATE products SET vol=vol+$2, val=val+$3 WHERE id=$1', [p.id, n, gross]);
  }
  return filled;
}

/** Emri kapatır: kalan mal stoğa, kalan para hesaba döner. */
export async function closeOrder(q: Q, day: number, o: any, status: 'cancelled' | 'expired') {
  if (o.side === 'sell') await addStock(q, o.user_id, o.city, o.product, o.qty_left, o.cost, o.quality);
  else await transfer(q, day, escrowOf(o.user_id), cashOf(o.user_id), o.price * o.qty_left, 'escrow', 'Alış emri iadesi');
  await q('UPDATE orders SET status=$2, qty_left=0, cost=0 WHERE id=$1', [o.id, status]);
}

// ---------- Yatırım araçları ----------
export const ASSET_SPREAD = 0.005;

export async function moveAsset(q: Q, asset: string, mid: number) {
  const base = tl(ASSETS[asset].base);
  await q('UPDATE assets SET mid=$2 WHERE id=$1', [asset, Math.min(base * 4, Math.max(base * 0.3, mid))]);
}

export async function addHolding(q: Q, user: number, asset: string, qty: number, cost: number) {
  await q(`INSERT INTO holdings(user_id,asset,qty,cost) VALUES($1,$2,$3,$4)
           ON CONFLICT (user_id,asset) DO UPDATE SET qty=holdings.qty+excluded.qty, cost=holdings.cost+excluded.cost`, [user, asset, qty, cost]);
}
export async function takeHolding(q: Q, user: number, asset: string, qty: number) {
  const [h] = await q('SELECT qty, cost FROM holdings WHERE user_id=$1 AND asset=$2', [user, asset]);
  need(h && h.qty >= qty, 'Portföyünüzde yeterli miktar yok.');
  const cost = Math.round((h.cost * qty) / h.qty);
  await q('UPDATE holdings SET qty=qty-$3, cost=cost-$4 WHERE user_id=$1 AND asset=$2', [user, asset, qty, cost]);
  return cost;
}

/** Fiyatı gelen limit emirlerini sırayla gerçekleştirir. */
export async function runAssetOrders(q: Q, day: number, asset: string) {
  const open = await q("SELECT * FROM asset_orders WHERE asset=$1 AND status='open' ORDER BY id LIMIT 500", [asset]);
  for (const o of open) {
    const { mid } = await assetRow(q, asset);
    const spread = o.side === 'buy' ? 1 + ASSET_SPREAD : 1 - ASSET_SPREAD;
    const x = quote(mid, ASSETS[asset].depth, o.qty, o.side, spread);
    if (o.side === 'buy') {
      if (x.total > o.reserved) continue;
      await transfer(q, day, escrowOf(o.user_id), MARKET, x.total, 'invest', `${ASSETS[asset].name} limit alış`);
      await transfer(q, day, escrowOf(o.user_id), cashOf(o.user_id), o.reserved - x.total, 'escrow', 'Limit emri fark iadesi');
      await addHolding(q, o.user_id, asset, o.qty, x.total);
    } else {
      if (x.total < o.price * o.qty * spread) continue;
      await transfer(q, day, MARKET, cashOf(o.user_id), x.total, 'invest', `${ASSETS[asset].name} limit satış`);
    }
    await q("UPDATE asset_orders SET status='filled' WHERE id=$1", [o.id]);
    await moveAsset(q, asset, x.newMid);
  }
}
