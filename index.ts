import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { openDb } from './db.ts';
import { createApp, seed, advance, type AppOpts } from './app.ts';

const production = process.env.NODE_ENV === 'production';
const url = process.env.DATABASE_URL;
if (production && !url) console.warn('UYARI: DATABASE_URL yok. Gömülü veritabanı kullanılıyor; disk kalıcı değilse veriler silinir.');
const db = await openDb({ url, dir: url ? undefined : (process.env.DATA_DIR ?? '.data') });
await seed(db);

let wss: WebSocketServer;
let pending: ReturnType<typeof setTimeout> | undefined;
const send = (msg: object) => { for (const c of wss.clients) if (c.readyState === 1) c.send(JSON.stringify(msg)); };
const opts: AppOpts = {
  production,
  daySeconds: Number(process.env.GAME_DAY_SECONDS) || 600,
  tick: { offlineHours: Number(process.env.OFFLINE_HOURS) || 72 },
  // Yoğun işlemde istemcileri saniyede en fazla bir kez uyar.
  broadcast: () => { pending ??= setTimeout(() => { pending = undefined; send({ t: 'change' }); }, 1000); },
};
const server = createServer(createApp(db, opts));
wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 });

let running = false;
let due = 0; // sıradaki gün dolmadan veritabanına hiç gitme
const clock = setInterval(async () => {
  if (running || Date.now() < due) return;
  running = true;
  try {
    const day = await advance(db, opts);
    if (day) send({ t: 'tick', day });
    const [w] = await db.q('SELECT EXTRACT(EPOCH FROM (now() - last_tick_at)) AS elapsed FROM world WHERE id=1');
    due = Date.now() + Math.max(0, opts.daySeconds! - Number(w.elapsed)) * 1000;
  } catch (e) { console.error('tick', e); }
  finally { running = false; }
}, 2000);

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => console.log(`Anadolu Ticaret http://localhost:${port}  (veritabanı: ${db.kind}, 1 oyun günü = ${opts.daySeconds} sn)`));
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, async () => { clearInterval(clock); server.close(); await db.close(); process.exit(0); });
