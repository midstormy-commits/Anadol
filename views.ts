// Okuma modelleri: servet, ana ekran, iller, pazar, sıralamalar.
import type { Q } from './db.ts';
import { SHOPS, FACILITIES, WAREHOUSE, TRADABLE } from './catalog.ts';
import { CITIES, distanceKm } from './cities.ts';
import * as E from './economy.ts';

export interface Worth {
  userId: number; username: string; cash: number; escrow: number; deposits: number; investments: number;
  stock: number; land: number; property: number; loans: number; total: number; trust: number;
  workers: number; facilities: number; shops: number; capacity: number; trade: number;
}

/** Net varlık = nakit + bloke + mevduat + yatırımlar + stok + arazi + tesisler − borçlar. Her varlık tek yerde sayılır. */
export async function netWorths(q: Q, only?: number): Promise<Worth[]> {
  const w = only ? ' WHERE user_id=$1' : '', p = only ? [only] : [];
  const and = only ? ' AND user_id=$1' : '';
  const users = await q(`SELECT id, username, trust FROM users${only ? ' WHERE id=$1' : ''}`, p);
  const map = new Map<number, Worth>(users.map((u) => [u.id, {
    userId: u.id, username: u.username, trust: u.trust, cash: 0, escrow: 0, deposits: 0, investments: 0, stock: 0, land: 0, property: 0, loans: 0, total: 0,
    workers: 0, facilities: 0, shops: 0, capacity: 0, trade: 0,
  }]));
  const add = (id: number, key: keyof Worth, v: number) => { const x = map.get(id); if (x) (x[key] as number) += v; };
  for (const a of await q(`SELECT user_id, code, balance FROM accounts WHERE user_id IS NOT NULL${and}`, p))
    add(a.user_id, a.code.endsWith(':cash') ? 'cash' : a.code.endsWith(':dep') ? 'deposits' : 'escrow', a.balance);
  const refs = Object.fromEntries((await q('SELECT id, ref FROM products')).map((r) => [r.id, r.ref]));
  const mids = Object.fromEntries((await q('SELECT id, mid FROM assets')).map((r) => [r.id, r.mid]));
  const goods = (id: number, product: string, n: number) => add(id, 'stock', Math.round(n * (refs[product] ?? 0) * 0.8));
  for (const r of await q(`SELECT user_id, product, qty FROM inventory${w}`, p)) goods(r.user_id, r.product, r.qty);
  for (const r of await q(`SELECT user_id, product, qty FROM shipments${w}`, p)) goods(r.user_id, r.product, r.qty);
  for (const r of await q(`SELECT user_id, product, qty_left FROM orders WHERE status='open' AND side='sell'${and}`, p)) goods(r.user_id, r.product, r.qty_left);
  for (const r of await q(`SELECT user_id, asset, qty FROM holdings${w}`, p)) add(r.user_id, 'investments', Math.round(r.qty * mids[r.asset]));
  for (const r of await q(`SELECT user_id, asset, qty FROM asset_orders WHERE status='open' AND side='sell'${and}`, p)) add(r.user_id, 'investments', Math.round(r.qty * mids[r.asset]));
  const inv = await E.investments(q);
  for (const r of await q(`SELECT user_id, city, type, area FROM land${w}`, p)) add(r.user_id, 'land', E.landPrice(r.city, r.type, inv[r.city]) * r.area);
  for (const r of await q(`SELECT user_id, type, level FROM facilities${w}`, p)) {
    const t = FACILITIES[r.type];
    add(r.user_id, 'property', Math.round(E.tl(t.cost) * (1 + 0.6 * (r.level - 1)) * 0.6));
    add(r.user_id, 'facilities', 1); add(r.user_id, 'workers', Math.round(t.workers * (1 + 0.4 * (r.level - 1))));
    add(r.user_id, 'capacity', Math.round(t.throughput * (1 + 0.6 * (r.level - 1))));
  }
  for (const r of await q(`SELECT user_id, type, level, total_revenue FROM shops${w}`, p)) {
    const t = SHOPS[r.type];
    add(r.user_id, 'property', Math.round(E.tl(t.cost) * (1 + 0.6 * (r.level - 1)) * 0.6));
    add(r.user_id, 'shops', 1); add(r.user_id, 'workers', Math.round(t.staff * (1 + 0.3 * (r.level - 1)))); add(r.user_id, 'trade', r.total_revenue);
  }
  for (const r of await q(`SELECT user_id, level FROM warehouses${w}`, p)) add(r.user_id, 'property', E.tl(WAREHOUSE.cost) * r.level * 0.6);
  for (const r of await q(only ? 'SELECT seller_id AS s, buyer_id AS b, price*qty AS v FROM trades WHERE seller_id=$1 OR buyer_id=$1' : 'SELECT seller_id AS s, buyer_id AS b, price*qty AS v FROM trades', p)) {
    add(r.s, 'trade', r.v); add(r.b, 'trade', r.v);
  }
  for (const r of await q(`SELECT user_id, remaining FROM loans WHERE status<>'closed'${and}`, p)) add(r.user_id, 'loans', r.remaining);
  for (const x of map.values()) x.total = x.cash + x.escrow + x.deposits + x.investments + x.stock + x.land + x.property - x.loans;
  return [...map.values()];
}

export async function me(q: Q, user: number) {
  const [u] = await q('SELECT id, username, home_city, credit_score, trust, created_at FROM users WHERE id=$1', [user]);
  const [world] = await q('SELECT day FROM world WHERE id=1');
  const worth = (await netWorths(q, user))[0];
  const inventory = await q('SELECT city, product, qty, cost, quality FROM inventory WHERE user_id=$1 ORDER BY city, product', [user]);
  const shops = await q('SELECT * FROM shops WHERE user_id=$1 ORDER BY id', [user]);
  const prices = await q('SELECT p.* FROM shop_prices p JOIN shops s ON s.id=p.shop_id WHERE s.user_id=$1', [user]);
  const facilities = await q('SELECT * FROM facilities WHERE user_id=$1 ORDER BY id', [user]);
  const cityIds = new Set<number>([u.home_city, ...inventory.map((r) => r.city), ...shops.map((r) => r.city), ...facilities.map((r) => r.city)]);
  const storage = [];
  for (const c of cityIds) storage.push({ city: c, capacity: await E.capacityKg(q, user, c), used: Math.ceil(await E.usedKg(q, user, c)) });
  const flows = await q(
    `SELECT t.kind, SUM(e.amount) AS total FROM ledger_entries e JOIN ledger_tx t ON t.id=e.tx_id JOIN accounts a ON a.id=e.account_id
     WHERE a.user_id=$1 AND t.day=$2 AND t.kind NOT IN ('escrow','deposit','loan','invest','grant','capex','land') GROUP BY t.kind`, [user, world.day - 1]);
  return {
    user: u, day: world.day, season: E.SEASONS[E.seasonOf(world.day)], worth,
    today: { income: flows.reduce((s, f) => s + Math.max(0, Number(f.total)), 0), expense: flows.reduce((s, f) => s - Math.min(0, Number(f.total)), 0) },
    shops: shops.map((s) => ({ ...s, prices: prices.filter((p) => p.shop_id === s.id) })),
    facilities, inventory, storage,
    land: await q('SELECT city, type, area FROM land WHERE user_id=$1 AND area>0 ORDER BY city', [user]),
    warehouses: await q('SELECT city, level FROM warehouses WHERE user_id=$1', [user]),
    orders: await q("SELECT * FROM orders WHERE user_id=$1 AND status='open' ORDER BY id DESC", [user]),
    shipments: await q('SELECT city, product, qty, arrive_day FROM shipments WHERE user_id=$1 ORDER BY arrive_day', [user]),
    rules: await q('SELECT * FROM rules WHERE user_id=$1 ORDER BY id', [user]),
    contracts: await q("SELECT k.*, c.username AS creator FROM contracts k JOIN users c ON c.id=k.creator_id WHERE (k.seller_id=$1 OR k.buyer_id=$1) AND k.status IN ('open','active') ORDER BY k.id DESC", [user]),
    holdings: await q('SELECT asset, qty, cost FROM holdings WHERE user_id=$1 AND qty>0', [user]),
    assetOrders: await q("SELECT * FROM asset_orders WHERE user_id=$1 AND status='open'", [user]),
    deposits: await q("SELECT * FROM deposits WHERE user_id=$1 AND status='open'", [user]),
    loans: await q("SELECT * FROM loans WHERE user_id=$1 AND status<>'closed'", [user]),
    loanLimit: Math.max(0, Math.floor(worth.total * 0.5) - worth.loans),
    history: (await q('SELECT day, value FROM networth_history WHERE user_id=$1 ORDER BY day DESC LIMIT 360', [user])).reverse(),
  };
}

export async function cities(q: Q) {
  const inv = await E.investments(q);
  const counts = await q(`SELECT city, COUNT(*) AS n, COUNT(DISTINCT user_id) AS players, 'shop' AS kind FROM shops GROUP BY city
                          UNION ALL SELECT city, COUNT(*) AS n, COUNT(DISTINCT user_id) AS players, 'facility' AS kind FROM facilities GROUP BY city`);
  const players = await q('SELECT city, COUNT(DISTINCT user_id) AS n FROM (SELECT city,user_id FROM shops UNION SELECT city,user_id FROM facilities) x GROUP BY city');
  const list = Object.values(CITIES).map((c) => ({
    ...c,
    dev: Math.round(E.devIndex(inv[c.id]) * 100) / 100,
    investment: inv[c.id] ?? 0,
    // Ekonomik güç: nüfusa dayalı taban + oyuncu yatırımları
    power: Math.round((c.pop * c.demandFactor) / 1000 + (inv[c.id] ?? 0) / 1000),
    land: Object.fromEntries((['tarim', 'orman', 'sanayi', 'maden'] as const).map((t) => [t, E.landPrice(c.id, t, inv[c.id])])),
    shops: counts.find((x) => x.city === c.id && x.kind === 'shop')?.n ?? 0,
    facilities: counts.find((x) => x.city === c.id && x.kind === 'facility')?.n ?? 0,
    players: players.find((x) => x.city === c.id)?.n ?? 0,
  }));
  [...list].sort((a, b) => b.power - a.power).forEach((c, i) => Object.assign(c, { rank: i + 1 }));
  return list;
}

export async function cityDetail(q: Q, id: number) {
  E.need(CITIES[id], 'Geçersiz il.');
  const [world] = await q('SELECT day FROM world WHERE id=1');
  const [{ v }] = await q('SELECT COALESCE(SUM(price*qty),0) AS v FROM trades WHERE (from_city=$1 OR to_city=$1) AND day > $2', [id, world.day - 30]);
  return {
    volume: Number(v),
    shops: await q('SELECT s.name, s.type, s.level, u.username FROM shops s JOIN users u ON u.id=s.user_id WHERE s.city=$1 ORDER BY s.id DESC LIMIT 100', [id]),
    facilities: await q('SELECT f.type, f.recipe, f.level, u.username FROM facilities f JOIN users u ON u.id=f.user_id WHERE f.city=$1 ORDER BY f.id DESC LIMIT 100', [id]),
    links: Object.values(CITIES).filter((c) => c.id !== id).map((c) => ({ id: c.id, km: distanceKm(id, c.id) })).sort((a, b) => a.km - b.km).slice(0, 6),
  };
}

export async function market(q: Q) {
  const [world] = await q('SELECT day FROM world WHERE id=1');
  const prev = Object.fromEntries((await q('SELECT product, ref FROM price_history WHERE day=$1', [world.day - 2])).map((r) => [r.product, r.ref]));
  return (await q('SELECT id, ref FROM products')).filter((r) => TRADABLE.includes(r.id)).map((r) => ({
    id: r.id, ref: Math.round(r.ref), change: prev[r.id] ? r.ref / prev[r.id] - 1 : 0,
    sysBuy: Math.ceil(r.ref * E.SYSTEM_BUY_SPREAD), sysSell: Math.floor(r.ref * E.SYSTEM_SELL_SPREAD),
  }));
}

export async function productDetail(q: Q, id: string) {
  E.need(TRADABLE.includes(id), 'Bilinmeyen ürün.');
  return {
    history: (await q('SELECT day, ref AS value, volume, produced, consumed FROM price_history WHERE product=$1 ORDER BY day DESC LIMIT 360', [id])).reverse(),
    book: await q("SELECT side, price, city, SUM(qty_left) AS qty FROM orders WHERE product=$1 AND status='open' GROUP BY side, price, city ORDER BY price LIMIT 100", [id]),
    trades: await q('SELECT t.price, t.qty, t.day, t.from_city, t.to_city, s.username AS seller, b.username AS buyer FROM trades t JOIN users s ON s.id=t.seller_id JOIN users b ON b.id=t.buyer_id WHERE t.product=$1 ORDER BY t.id DESC LIMIT 20', [id]),
  };
}

export async function assets(q: Q) {
  const rows = await q('SELECT id, mid FROM assets');
  return Promise.all(rows.map(async (r) => ({
    id: r.id, mid: Math.round(r.mid),
    history: (await q('SELECT day, mid AS value FROM asset_history WHERE asset=$1 ORDER BY day DESC LIMIT 360', [r.id])).reverse(),
  })));
}

export const news = (q: Q) => q('SELECT day, kind, text FROM news ORDER BY id DESC LIMIT 60');

export async function leaderboard(q: Q) {
  const all = await netWorths(q);
  const top = (key: keyof Worth) => [...all].sort((a, b) => (b[key] as number) - (a[key] as number)).slice(0, 10).map((x) => ({ username: x.username, value: x[key] as number, trust: x.trust }));
  return { rich: top('total'), trade: top('trade'), producers: top('capacity'), employers: top('workers'), investors: top('investments') };
}

export const openContracts = (q: Q) => q("SELECT k.*, u.username AS creator, u.trust FROM contracts k JOIN users u ON u.id=k.creator_id WHERE k.status='open' ORDER BY k.id DESC LIMIT 100");

export async function statement(q: Q, user: number) {
  const [world] = await q('SELECT day FROM world WHERE id=1');
  return q(`SELECT t.kind, SUM(e.amount) AS total FROM ledger_entries e JOIN ledger_tx t ON t.id=e.tx_id JOIN accounts a ON a.id=e.account_id
            WHERE a.user_id=$1 AND t.day > $2 AND t.kind NOT IN ('escrow','deposit') GROUP BY t.kind ORDER BY total DESC`, [user, world.day - 30]);
}

export const ledger = (q: Q, user: number, before: number) =>
  q(`SELECT e.id, e.amount, t.day, t.kind, t.memo, split_part(a.code,':',3) AS account FROM ledger_entries e JOIN ledger_tx t ON t.id=e.tx_id JOIN accounts a ON a.id=e.account_id
     WHERE a.user_id=$1 AND e.id < $2 ORDER BY e.id DESC LIMIT 40`, [user, before]);


