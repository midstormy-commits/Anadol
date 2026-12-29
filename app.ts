// HTTP API, kimlik doğrulama, güvenlik ve oyun saati.
import express, { type Request, type Response, type NextFunction } from 'express';
import { rateLimit } from 'express-rate-limit';
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { Db, Q } from './db.ts';
import { PRODUCTS, SHOPS, FACILITIES, LAND, ASSETS, MENU, TRADABLE, WAREHOUSE, STARTING_CASH } from './catalog.ts';
import { CITY_PATHS } from './cities.ts';
import * as E from './economy.ts';
import { ACTIONS, DEPOSIT_RATES, loanDailyRate } from './actions.ts';
import * as V from './views.ts';
import { tick, type TickOpts } from './sim.ts';

z.config(z.locales.tr());
const scrypt = promisify(scryptCb) as (p: string, s: string, n: number) => Promise<Buffer>;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const SESSION_DAYS = 30;
/** i/ı/I/İ aynı sayılır: DENETCI ile denetci aynı hesaptır, taklit adlar açılamaz. */
const userKey = (name: string) => name.toLocaleLowerCase('tr').replaceAll('ı', 'i');

export interface AppOpts { daySeconds?: number; tick?: TickOpts; production?: boolean; rateLimit?: boolean; broadcast?: (msg: object) => void }

/** Sistem hesapları, fiyatlar ve dünya saati (ilk açılışta). */
export async function seed(db: Db) {
  await db.tx(async (q) => {
    await q('INSERT INTO world(id,day,last_tick_at) VALUES(1,1,now()) ON CONFLICT DO NOTHING');
    for (const code of [E.HOUSEHOLDS, E.TREASURY, E.WHOLESALE, E.BANK, E.MARKET, E.MINT])
      await q('INSERT INTO accounts(code,allow_negative) VALUES($1,true) ON CONFLICT DO NOTHING', [code]);
    if ((await E.balance(q, E.HOUSEHOLDS)) === 0) await E.transfer(q, 1, E.MINT, E.HOUSEHOLDS, E.HOUSEHOLD_TARGET, 'transfer', 'Başlangıç hane geliri');
    for (const p of Object.values(PRODUCTS)) await q('INSERT INTO products(id,ref) VALUES($1,$2) ON CONFLICT DO NOTHING', [p.id, E.tl(p.base)]);
    for (const a of Object.values(ASSETS)) await q('INSERT INTO assets(id,mid,fair) VALUES($1,$2,$2) ON CONFLICT DO NOTHING', [a.id, E.tl(a.base)]);
  });
}

/** Gün süresi dolduysa (veya force) bir oyun günü işler. Sunucu saati tek kaynaktır. */
export async function advance(db: Db, opts: AppOpts, force = false): Promise<number | null> {
  const seconds = opts.daySeconds ?? 600;
  return db.tx(async (q) => {
    const [w] = await q('SELECT day, EXTRACT(EPOCH FROM (now() - last_tick_at)) AS elapsed FROM world WHERE id=1');
    const elapsed = Number(w.elapsed);
    if (!force && elapsed < seconds) return null;
    await tick(q, w.day, opts.tick);
    // Sunucu kapalı kaldıysa en fazla 6 gün telafi edilir.
    const credit = force ? elapsed : Math.min(elapsed, seconds * 6) - seconds;
    await q('UPDATE world SET day=day+1, last_tick_at = now() - make_interval(secs => $1) WHERE id=1', [Math.max(0, credit)]);
    return w.day + 1;
  });
}

export function createApp(db: Db, opts: AppOpts = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    });
    next();
  });
  app.use(express.json({ limit: '20kb' }));
  if (opts.rateLimit !== false) {
    app.use('/api/auth', rateLimit({ windowMs: 15 * 60_000, limit: 30, message: { error: 'Çok fazla deneme. Biraz bekleyin.' } }));
    app.use('/api', rateLimit({ windowMs: 60_000, limit: 600, message: { error: 'Çok fazla istek.' } }));
  }
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // CSRF: tarayıcı başka siteden bu özel başlığı ön kontrol olmadan gönderemez.
    if (req.method !== 'GET' && req.get('x-game') !== '1') return res.status(403).json({ error: 'İstek reddedildi.' });
    next();
  });

  const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).then((out) => { if (!res.headersSent) res.json(out ?? { ok: true }); }).catch(next);
  };
  const token = (req: Request) => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie ?? '')?.[1];
  async function userId(req: Request): Promise<number> {
    const t = token(req);
    const [s] = t ? await db.q('SELECT user_id FROM sessions WHERE token_hash=$1 AND expires_at > now()', [sha(t)]) : [];
    if (!s) throw Object.assign(new E.GameError('Oturum açmanız gerekiyor.'), { status: 401 });
    return s.user_id;
  }
  async function startSession(q: Q, res: Response, user: number) {
    const t = randomBytes(32).toString('hex');
    await q('DELETE FROM sessions WHERE expires_at < now()');
    await q('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2, now() + make_interval(days => $3))', [sha(t), user, SESSION_DAYS]);
    res.cookie('sid', t, { httpOnly: true, sameSite: 'lax', secure: opts.production, maxAge: SESSION_DAYS * 86400_000, path: '/' });
  }

  const credentials = z.object({ username: z.string().trim().regex(/^[\p{L}\p{N}_]{3,20}$/u, 'Kullanıcı adı 3-20 harf/rakam olmalı.'), password: z.string().min(8, 'Şifre en az 8 karakter olmalı.').max(100) });

  app.post('/api/auth/register', wrap(async (req, res) => {
    const i = credentials.extend({ city: z.number().int().min(1).max(81) }).parse(req.body);
    const salt = randomBytes(16).toString('hex');
    const hash = `${salt}:${(await scrypt(i.password, salt, 64)).toString('hex')}`;
    const key = userKey(i.username);
    await db.tx(async (q) => {
      E.need(!(await q('SELECT 1 AS x FROM users WHERE username_key=$1', [key])).length, 'Bu kullanıcı adı alınmış.');
      const [u] = await q('INSERT INTO users(username,username_key,pass_hash,home_city) VALUES($1,$2,$3,$4) RETURNING id', [i.username, key, hash, i.city]);
      for (const code of [E.cashOf(u.id), E.escrowOf(u.id), E.depositOf(u.id)]) await q('INSERT INTO accounts(code,user_id) VALUES($1,$2)', [code, u.id]);
      const [w] = await q('SELECT day FROM world WHERE id=1');
      await E.transfer(q, w.day, E.MINT, E.cashOf(u.id), E.tl(STARTING_CASH), 'grant', 'Başlangıç sermayesi');
      await startSession(q, res, u.id);
    });
  }));
  app.post('/api/auth/login', wrap(async (req, res) => {
    const i = credentials.parse(req.body);
    const [u] = await db.q('SELECT id, pass_hash FROM users WHERE username_key=$1', [userKey(i.username)]);
    const [salt, hash] = (u?.pass_hash ?? `0:${'0'.repeat(128)}`).split(':');
    const ok = timingSafeEqual(await scrypt(i.password, salt, 64), Buffer.from(hash, 'hex'));
    E.need(u && ok, 'Kullanıcı adı veya şifre hatalı.');
    await db.tx((q) => startSession(q, res, u.id));
  }));
  app.post('/api/auth/logout', wrap(async (req, res) => {
    const t = token(req);
    if (t) await db.q('DELETE FROM sessions WHERE token_hash=$1', [sha(t)]);
    res.clearCookie('sid', { path: '/' });
  }));

  // Herkese açık statik veriler
  app.get('/api/catalog', wrap(async () => ({ products: PRODUCTS, shops: SHOPS, facilities: FACILITIES, land: LAND, assets: ASSETS, menu: MENU, tradable: TRADABLE, warehouse: WAREHOUSE, depositRates: DEPOSIT_RATES, daySeconds: opts.daySeconds ?? 600 })));
  app.get('/api/map', wrap(async () => CITY_PATHS));
  app.get('/api/health', wrap(async () => ({ ok: true, day: (await db.q('SELECT day FROM world WHERE id=1'))[0].day, db: db.kind })));

  app.get('/api/me', wrap(async (req) => {
    const u = await userId(req);
    await db.q("UPDATE users SET last_seen=now() WHERE id=$1 AND last_seen < now() - interval '1 minute'", [u]);
    const data = await V.me(db.q, u);
    return { ...data, loanRate: loanDailyRate(data.user.credit_score) };
  }));
  const read = (path: string, fn: (req: Request, user: number) => Promise<unknown>) => app.get(path, wrap(async (req) => fn(req, await userId(req))));
  read('/api/cities', () => V.cities(db.q));
  read('/api/cities/:id', (r) => V.cityDetail(db.q, Number(r.params.id)));
  read('/api/market', () => V.market(db.q));
  read('/api/market/:id', (r) => V.productDetail(db.q, String(r.params.id)));
  read('/api/assets', () => V.assets(db.q));
  read('/api/news', () => V.news(db.q));
  read('/api/leaderboard', () => V.leaderboard(db.q));
  read('/api/contracts', () => V.openContracts(db.q));
  read('/api/statement', (_r, u) => V.statement(db.q, u));
  read('/api/ledger', (r, u) => V.ledger(db.q, u, Number(r.query.before) || Number.MAX_SAFE_INTEGER));

  app.post('/api/act/:name', wrap(async (req) => {
    const user = await userId(req);
    const name = String(req.params.name);
    E.need(Object.hasOwn(ACTIONS, name), 'Bilinmeyen işlem.');
    const action = ACTIONS[name];
    const input = action.schema.parse(req.body);
    const key = req.get('x-idempotency-key')?.slice(0, 64);
    const out = await db.tx(async (q) => {
      if (key) E.need((await q('INSERT INTO idempotency(user_id,key) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING key', [user, key])).length, 'Bu işlem zaten gerçekleştirildi.');
      const [w] = await q('SELECT day FROM world WHERE id=1');
      const result = await action.run({ q, user, day: w.day }, input);
      await q('INSERT INTO audit_log(user_id,action,detail,ip) VALUES($1,$2,$3,$4)', [user, name, JSON.stringify(input), req.ip ?? null]);
      await q('UPDATE users SET last_seen=now() WHERE id=$1', [user]);
      return result;
    });
    opts.broadcast?.({ t: 'change' });
    return out ?? { ok: true };
  }));

  app.use('/api', (_req, res) => { res.status(404).json({ error: 'Bulunamadı.' }); });
  const dist = fileURLToPath(new URL('../dist', import.meta.url));
  if (existsSync(dist)) app.use(express.static(dist));

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.issues[0]?.message ?? 'Geçersiz giriş.' });
    if (err instanceof E.GameError) return res.status((err as any).status ?? 400).json({ error: err.message });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Geçersiz istek.' });
    console.error(err);
    res.status(500).json({ error: 'Sunucu hatası.' });
  });

  return app;
}
