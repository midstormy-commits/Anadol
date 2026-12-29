// Yük ölçümü: N oyuncu (her biri 1 tarla + 1 bakkal + 1 değirmen) için bir oyun gününün süresi.
// Kullanım: DATABASE_URL=postgres://... npx tsx scripts/load-test.ts 500   (BOŞ bir veritabanında çalıştırın)
import { openDb } from '../server/db.ts';
import { seed, advance } from '../server/app.ts';
import { ACTIONS } from '../server/actions.ts';
import * as E from '../server/economy.ts';

const N = Number(process.argv[2]) || 200;
const db = await openDb({ url: process.env.DATABASE_URL });
await seed(db);
console.time('kurulum');
for (let i = 0; i < N; i++) {
  await db.tx(async (q) => {
    const city = 1 + (i % 81), name = `yuk${Date.now()}_${i}`;
    const [u] = await q('INSERT INTO users(username,username_key,pass_hash,home_city) VALUES($1,$1,$2,$3) RETURNING id', [name, '-', city]);
    for (const code of [E.cashOf(u.id), E.escrowOf(u.id), E.depositOf(u.id)]) await q('INSERT INTO accounts(code,user_id) VALUES($1,$2)', [code, u.id]);
    await E.transfer(q, 1, E.MINT, E.cashOf(u.id), E.tl(900000), 'grant', 'yük testi');
    const c = { q, user: u.id, day: 1 };
    await ACTIONS.buyLand.run(c, { city, type: 'tarim', area: 40 });
    await ACTIONS.buyLand.run(c, { city, type: 'sanayi', area: 5 });
    await ACTIONS.buildFacility.run(c, { city, type: 'tarla', recipe: 'bugday' });
    await ACTIONS.buildFacility.run(c, { city, type: 'degirmen', recipe: 'un' });
    await ACTIONS.openShop.run(c, { type: 'bakkal', city, name: 'Bakkal' });
    for (const [product, qty] of [['bugday', 500], ['ekmek', 200], ['sut', 50]] as const) await ACTIONS.buySystem.run(c, { city, product, qty });
  });
}
console.timeEnd('kurulum');
for (let d = 0; d < 3; d++) {
  const t = performance.now();
  await advance(db, {}, true);
  console.log(`${N} oyuncu, gün ${d + 1}: ${((performance.now() - t) / 1000).toFixed(2)} sn`);
}
const [{ s }] = await db.q('SELECT SUM(balance) AS s FROM accounts');
console.log('hesap toplamı (0 olmalı):', s);
await db.close();
