// Uçtan uca testler: gerçek HTTP API + gerçek PostgreSQL (TEST_DATABASE_URL) veya PGlite.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { openDb, type Db } from '../server/db.ts';
import { createApp, seed, advance, type AppOpts } from '../server/app.ts';

let db: Db, base = '', server: ReturnType<typeof createServer>;
const opts: AppOpts = { rateLimit: false, tick: { events: false, rng: () => 0.5 } };

before(async () => {
  db = await openDb({ url: process.env.TEST_DATABASE_URL });
  await seed(db);
  server = createServer(createApp(db, opts));
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
});
after(async () => { server.close(); await db.close(); });

async function call(cookie: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { cookie, 'content-type': 'application/json', 'x-game': '1', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json()) as any, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
}
async function player(username: string, city: number) {
  const r = await call('', '/api/auth/register', { username, password: 'gizli-sifre-1', city });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const c = r.cookie;
  return {
    act: async (name: string, body: unknown) => {
      const x = await call(c, `/api/act/${name}`, body);
      assert.equal(x.status, 200, `${name}: ${x.data.error}`);
      return x.data;
    },
    try: (name: string, body: unknown, headers?: Record<string, string>) => call(c, `/api/act/${name}`, body, headers),
    me: async () => (await call(c, '/api/me')).data,
    get: async (path: string) => (await call(c, path)).data,
    stock: async (product: string, city_?: number) => ((await call(c, '/api/me')).data.inventory as any[]).filter((i) => i.product === product && (!city_ || i.city === city_)).reduce((s, i) => s + i.qty, 0),
  };
}
const days = async (n: number) => { for (let i = 0; i < n; i++) await advance(db, opts, true); };

/** Muhasebe değişmezleri: para yoktan var olmaz, kaybolmaz. */
async function invariants() {
  const [{ s }] = await db.q('SELECT COALESCE(SUM(balance),0) AS s FROM accounts');
  assert.equal(Number(s), 0, 'tüm hesapların toplamı sıfır olmalı');
  const bad = await db.q('SELECT a.code FROM accounts a LEFT JOIN ledger_entries e ON e.account_id=a.id GROUP BY a.id HAVING a.balance <> COALESCE(SUM(e.amount),0)');
  assert.deepEqual(bad, [], 'bakiye defter kayıtlarıyla uyuşmalı');
  const unbalanced = await db.q('SELECT tx_id FROM ledger_entries GROUP BY tx_id HAVING SUM(amount) <> 0');
  assert.deepEqual(unbalanced, [], 'her işlem dengeli olmalı');
  assert.equal((await db.q('SELECT 1 FROM accounts WHERE user_id IS NOT NULL AND balance < 0')).length, 0);
}

test('81 il, harita ve kimlik doğrulama', async () => {
  const p = await player('denetci', 37);
  const cities = await p.get('/api/cities');
  assert.equal(cities.length, 81);
  assert.equal(Object.keys(await p.get('/api/map')).length, 81);
  assert.ok(cities.every((c: any) => c.land.tarim > 0 && Object.keys(c.bonuses).length));
  assert.equal((await call('', '/api/me')).status, 401);
  assert.equal((await call('', '/api/auth/login', { username: 'denetci', password: 'yanlis-sifre' })).status, 400);
  assert.equal((await call('', '/api/auth/login', { username: 'DENETCI', password: 'gizli-sifre-1' })).status, 200);
  assert.equal((await call('', '/api/auth/register', { username: 'Denetci', password: 'gizli-sifre-1', city: 6 })).status, 400);
  const me = await p.me();
  assert.equal(me.worth.cash, 500000_00);
  // CSRF başlığı olmadan yazma reddedilir
  const res = await fetch(base + '/api/act/takeLoan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 403);
});

test('üretim zinciri: buğday → un → ekmek → perakende, üç ayrı oyuncu', async () => {
  const farmer = await player('ciftci', 42), miller = await player('degirmenci', 42), baker = await player('firinci', 6);

  await farmer.act('buyLand', { city: 42, type: 'tarim', area: 40 });
  await farmer.act('buildFacility', { city: 42, type: 'tarla', recipe: 'bugday' });
  await days(8);
  const wheat = await farmer.stock('bugday');
  assert.ok(wheat > 1000, `hasat bekleniyordu, stok ${wheat}`);

  // Çiftçi satışa koyar: stok emre bloke edilir
  await farmer.act('placeOrder', { side: 'sell', product: 'bugday', city: 42, price: 10, qty: 1000 });
  assert.equal(await farmer.stock('bugday'), wheat - 1000);
  const before = (await farmer.me()).worth.cash;
  const r = await miller.act('placeOrder', { side: 'buy', product: 'bugday', city: 42, price: 10, qty: 1000 });
  assert.equal(r.filled, 1000);
  assert.equal(await miller.stock('bugday'), 1000, 'aynı ilde teslim anında');
  assert.equal((await farmer.me()).worth.cash - before, 1000 * 1000 - 100_00, 'satış bedeli eksi %1 komisyon');

  await miller.act('buyLand', { city: 42, type: 'sanayi', area: 5 });
  await miller.act('buildFacility', { city: 42, type: 'degirmen', recipe: 'un' });
  await days(1);
  const flour = await miller.stock('un');
  assert.ok(flour > 100, `un bekleniyordu: ${flour}`);
  assert.ok((await miller.stock('bugday')) < 1000, 'buğday tüketildi');

  // Un Ankara'daki fırıncıya gider: nakliye süresi ve maliyeti var
  await miller.act('placeOrder', { side: 'sell', product: 'un', city: 42, price: 28, qty: 200 });
  await baker.act('placeOrder', { side: 'buy', product: 'un', city: 6, price: 30, qty: 200 });
  assert.equal(await baker.stock('un'), 0, 'yolda');
  assert.equal((await baker.me()).shipments[0].qty, 200);
  await days(1);
  assert.equal(await baker.stock('un'), 200);

  await baker.act('buyLand', { city: 6, type: 'sanayi', area: 4 });
  await baker.act('buildFacility', { city: 6, type: 'unlu_mamul', recipe: 'ekmek' });
  await baker.act('openShop', { type: 'firin', city: 6, name: 'Başkent Fırını' });
  await days(3);
  const me = await baker.me();
  const [{ total }] = await db.q("SELECT COALESCE(SUM(total_revenue),0) AS total FROM shops");
  assert.ok(Number(total) > 0, `fırın ekmek satmalı: ${me.shops[0].status} / ${me.facilities[0].status}`);
  await invariants();
});

test('çift harcama ve eşzamanlı alım engellenir', async () => {
  const seller = await player('satici', 34), a = await player('alici_a', 34), b = await player('alici_b', 34);
  await seller.act('buySystem', { city: 34, product: 'seker', qty: 100 });
  await seller.act('placeOrder', { side: 'sell', product: 'seker', city: 34, price: 45, qty: 100 });
  const [x, y] = await Promise.all([a.act('placeOrder', { side: 'buy', product: 'seker', city: 34, price: 45, qty: 100 }), b.act('placeOrder', { side: 'buy', product: 'seker', city: 34, price: 45, qty: 100 })]);
  assert.equal(x.filled + y.filled, 100, 'aynı mal iki kez satılamaz');
  assert.equal((await a.stock('seker')) + (await b.stock('seker')), 100);

  // Aynı parayla iki kez yatırım yapılamaz
  const cash = (await a.me()).worth.cash / 100;
  const amount = Math.floor(cash * 0.8);
  const results = await Promise.all([a.try('openDeposit', { amount, days: 7 }), a.try('openDeposit', { amount, days: 7 })]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);

  // Aynı istek anahtarı ikinci kez işlenmez
  const h = { 'x-idempotency-key': 'abc' };
  assert.equal((await b.try('buySystem', { city: 34, product: 'seker', qty: 1 }, h)).status, 200);
  assert.equal((await b.try('buySystem', { city: 34, product: 'seker', qty: 1 }, h)).status, 400);
  // Eksi/kesirli miktarlar ve başkasının kaydı reddedilir
  assert.equal((await b.try('buySystem', { city: 34, product: 'seker', qty: -5 })).status, 400);
  assert.equal((await b.try('sellSystem', { city: 34, product: 'seker', qty: 1.5 })).status, 400);
  await seller.act('openShop', { type: 'bakkal', city: 34, name: 'Köşe Bakkal' });
  assert.equal((await b.try('closeShop', { id: (await seller.me()).shops[0].id })).status, 400);
  await invariants();
});

test('yeni hesap fiyat bandı, stok kadar satış ve çevrim dışı duraklama', async () => {
  const p = await player('yeni_oyuncu', 1);
  const over = await p.try('placeOrder', { side: 'buy', product: 'findik', city: 1, price: 450, qty: 10 });
  assert.equal(over.status, 400, 'yeni hesap ×3 fiyatla para aktaramaz');
  await p.act('buySystem', { city: 1, product: 'findik', qty: 10 });
  assert.equal((await p.try('sellSystem', { city: 1, product: 'findik', qty: 50 })).status, 400);
  await p.act('sellSystem', { city: 1, product: 'findik', qty: 50, upTo: true });
  assert.equal(await p.stock('findik'), 0);

  await p.act('openShop', { type: 'manav', city: 1, name: 'Uyuyan Manav' });
  const cash = (await p.me()).worth.cash;
  await db.q("UPDATE users SET last_seen = now() - interval '10 days' WHERE username_key='yeni_oyuncu'");
  await days(2);
  const [{ balance }] = await db.q("SELECT a.balance FROM accounts a JOIN users u ON a.code = 'u:'||u.id||':cash' WHERE u.username_key='yeni_oyuncu'");
  assert.equal(balance, cash, 'uzun süre girmeyen oyuncudan kira/maaş kesilmez');
  await invariants();
});

test('fiyatlar arz-talebe tepki verir; al-sat döngüsü para basamaz', async () => {
  const t = await player('tuccar', 16);
  const price = async (id: string) => (await t.get('/api/market')).find((m: any) => m.id === id).ref;
  const start = await price('pamuk'), cash = (await t.me()).worth.cash;
  await t.act('buySystem', { city: 16, product: 'pamuk', qty: 4000 });
  const high = await price('pamuk');
  assert.ok(high > start, 'alım fiyatı yükseltir');
  await t.act('sellSystem', { city: 16, product: 'pamuk', qty: 4000 });
  assert.ok((await price('pamuk')) < high, 'satış fiyatı düşürür');
  assert.ok((await t.me()).worth.cash < cash, 'gidiş-dönüş zarar ettirir');

  const gold = async () => (await t.get('/api/assets')).find((a: any) => a.id === 'altin').mid;
  const g0 = await gold();
  await t.act('assetTrade', { asset: 'altin', side: 'buy', qty: 40 });
  assert.ok((await gold()) > g0);
  await t.act('assetTrade', { asset: 'altin', side: 'sell', qty: 40 });
  assert.ok(Math.abs((await gold()) - g0) < 2);
  // Limit emri: fiyat uygun olmadığı sürece beklemede, para blokede
  await t.act('assetLimit', { asset: 'altin', side: 'buy', qty: 1, price: 1000 });
  const me = await t.me();
  assert.equal(me.assetOrders.length, 1);
  await t.act('cancelAssetOrder', { id: me.assetOrders[0].id });
  await invariants();
});

test('banka, sözleşme, otomasyon, depo nakli ve sıralama', async () => {
  const s = await player('tedarikci', 27), c = await player('musteri', 63);
  await s.act('takeLoan', { amount: 100000, days: 30 });
  await s.act('openDeposit', { amount: 50000, days: 7 });
  assert.equal((await s.try('takeLoan', { amount: 5_000_000, days: 30 })).status, 400);
  await s.act('buySystem', { city: 27, product: 'makarna', qty: 500 });
  await s.act('offerContract', { side: 'sell', product: 'makarna', city: 27, qty: 50, price: 65, days: 3 });
  const [offer] = await c.get('/api/contracts');
  await c.act('acceptContract', { id: offer.id, city: 63 });
  await c.act('addRule', { kind: 'auto_buy', city: 63, product: 'un', threshold: 100, qty: 200, price: 100 });
  await s.act('transfer', { from: 27, to: 63, product: 'makarna', qty: 100 });
  await days(8);
  assert.equal(await c.stock('makarna'), 150, '3 günlük sözleşme teslimatı');
  assert.equal(await s.stock('makarna'), 500 - 150 - 100 + 100);
  assert.equal(await c.stock('un'), 200, 'otomatik alım bir kez tetiklenir');
  const me = await s.me();
  assert.equal(me.deposits.length, 0, 'vade doldu');
  assert.ok(me.loans[0].remaining < 103000_00, 'taksit ödendi');
  assert.ok(me.history.length > 0);
  const lb = await s.get('/api/leaderboard');
  assert.ok(lb.rich.length >= 5);
  assert.ok((await s.get('/api/statement')).length > 0);
  assert.ok((await s.get('/api/ledger')).length > 0);
  await invariants();
});
