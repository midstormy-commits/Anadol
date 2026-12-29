// Veritabanı: DATABASE_URL varsa PostgreSQL, yoksa gömülü PostgreSQL (PGlite).
// Tüm yazma işlemleri tek bir "ekonomi kilidi" altında, atomik transaction içinde çalışır.
import { SCHEMA } from './schema.ts';

export type Q = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;
export interface Db {
  kind: 'postgres' | 'pglite';
  q: Q;
  tx<T>(fn: (q: Q) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const ECONOMY_LOCK = 727274;

export async function openDb(opts: { url?: string; dir?: string } = {}): Promise<Db> {
  if (opts.url) {
    const { default: pg } = await import('pg');
    pg.types.setTypeParser(20, Number);
    pg.types.setTypeParser(1700, Number);
    const pool = new pg.Pool({ connectionString: opts.url, max: 10, ssl: /sslmode=require/.test(opts.url) ? { rejectUnauthorized: true } : undefined });
    pool.on('error', (e) => console.error('pg pool', e.message));
    await pool.query(SCHEMA);
    return {
      kind: 'postgres',
      q: async (sql, params) => (await pool.query(sql, params as any[])).rows,
      async tx(fn) {
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          await c.query('SELECT pg_advisory_xact_lock($1)', [ECONOMY_LOCK]);
          const out = await fn(async (sql, params) => (await c.query(sql, params as any[])).rows);
          await c.query('COMMIT');
          return out;
        } catch (e) {
          await c.query('ROLLBACK').catch(() => {});
          throw e;
        } finally {
          c.release();
        }
      },
      close: () => pool.end(),
    };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite(opts.dir, { parsers: { 20: Number, 1700: Number } });
  await db.exec(SCHEMA);
  return {
    kind: 'pglite',
    q: async (sql, params) => (await db.query(sql, params as any[])).rows as any[],
    tx: (fn) => db.transaction((t) => fn(async (sql, params) => (await t.query(sql, params as any[])).rows as any[])) as Promise<any>,
    close: () => db.close(),
  };
}
