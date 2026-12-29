// Para tutarları BIGINT (kuruş). Kullanıcı hesapları veritabanı kısıtıyla eksiye düşemez.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS world (id int PRIMARY KEY CHECK (id=1), day int NOT NULL, last_tick_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY, username text NOT NULL, username_key text NOT NULL UNIQUE, pass_hash text NOT NULL,
  home_city int NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), last_seen timestamptz NOT NULL DEFAULT now(),
  tax_carry bigint NOT NULL DEFAULT 0, credit_score int NOT NULL DEFAULT 60, trust int NOT NULL DEFAULT 100);
CREATE TABLE IF NOT EXISTS sessions (token_hash text PRIMARY KEY, user_id int NOT NULL REFERENCES users, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS accounts (
  id serial PRIMARY KEY, code text NOT NULL UNIQUE, user_id int REFERENCES users, balance bigint NOT NULL DEFAULT 0,
  allow_negative boolean NOT NULL DEFAULT false, CHECK (allow_negative OR balance >= 0));
CREATE TABLE IF NOT EXISTS ledger_tx (id bigserial PRIMARY KEY, day int NOT NULL, kind text NOT NULL, memo text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS ledger_entries (id bigserial PRIMARY KEY, tx_id bigint NOT NULL REFERENCES ledger_tx, account_id int NOT NULL REFERENCES accounts, amount bigint NOT NULL);
CREATE INDEX IF NOT EXISTS ledger_entries_account ON ledger_entries (account_id, id DESC);
CREATE INDEX IF NOT EXISTS ledger_tx_day ON ledger_tx (day);
CREATE TABLE IF NOT EXISTS inventory (
  user_id int NOT NULL REFERENCES users, city int NOT NULL, product text NOT NULL, qty bigint NOT NULL CHECK (qty >= 0),
  cost bigint NOT NULL DEFAULT 0, quality real NOT NULL DEFAULT 50, PRIMARY KEY (user_id, city, product));
CREATE TABLE IF NOT EXISTS land (user_id int NOT NULL REFERENCES users, city int NOT NULL, type text NOT NULL, area int NOT NULL CHECK (area >= 0), PRIMARY KEY (user_id, city, type));
CREATE TABLE IF NOT EXISTS shops (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users, city int NOT NULL, type text NOT NULL, name text NOT NULL,
  level int NOT NULL DEFAULT 1, wage real NOT NULL DEFAULT 1, brand real NOT NULL DEFAULT 0, reputation real NOT NULL DEFAULT 50,
  status text NOT NULL DEFAULT 'Yeni açıldı', last_revenue bigint NOT NULL DEFAULT 0, last_units int NOT NULL DEFAULT 0, total_revenue bigint NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS shops_city ON shops (city, type);
CREATE TABLE IF NOT EXISTS shop_prices (shop_id int NOT NULL REFERENCES shops ON DELETE CASCADE, product text NOT NULL, price bigint NOT NULL CHECK (price > 0), active boolean NOT NULL DEFAULT true, PRIMARY KEY (shop_id, product));
CREATE TABLE IF NOT EXISTS facilities (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users, city int NOT NULL, type text NOT NULL, recipe text NOT NULL,
  level int NOT NULL DEFAULT 1, wage real NOT NULL DEFAULT 1, active boolean NOT NULL DEFAULT true,
  progress double precision NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'Kuruldu', last_output text NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS warehouses (user_id int NOT NULL REFERENCES users, city int NOT NULL, level int NOT NULL, PRIMARY KEY (user_id, city));
CREATE TABLE IF NOT EXISTS products (id text PRIMARY KEY, ref double precision NOT NULL, produced bigint NOT NULL DEFAULT 0, consumed bigint NOT NULL DEFAULT 0, vol bigint NOT NULL DEFAULT 0, val bigint NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS price_history (product text NOT NULL, day int NOT NULL, ref double precision NOT NULL, volume bigint NOT NULL, produced bigint NOT NULL, consumed bigint NOT NULL, PRIMARY KEY (product, day));
CREATE TABLE IF NOT EXISTS system_volume (user_id int NOT NULL, product text NOT NULL, day int NOT NULL, qty bigint NOT NULL, PRIMARY KEY (user_id, product, day));
CREATE TABLE IF NOT EXISTS orders (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users, product text NOT NULL, city int NOT NULL, side text NOT NULL CHECK (side IN ('buy','sell')),
  price bigint NOT NULL CHECK (price > 0), qty bigint NOT NULL, qty_left bigint NOT NULL CHECK (qty_left >= 0), cost bigint NOT NULL DEFAULT 0,
  quality real NOT NULL DEFAULT 50, status text NOT NULL DEFAULT 'open', day int NOT NULL);
CREATE INDEX IF NOT EXISTS orders_book ON orders (product, side, status, price);
CREATE TABLE IF NOT EXISTS trades (id serial PRIMARY KEY, product text NOT NULL, price bigint NOT NULL, qty bigint NOT NULL, buyer_id int NOT NULL, seller_id int NOT NULL, from_city int NOT NULL, to_city int NOT NULL, day int NOT NULL);
CREATE INDEX IF NOT EXISTS trades_product ON trades (product, id DESC);
CREATE TABLE IF NOT EXISTS shipments (id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users, city int NOT NULL, product text NOT NULL, qty bigint NOT NULL, cost bigint NOT NULL, quality real NOT NULL, arrive_day int NOT NULL);
CREATE TABLE IF NOT EXISTS contracts (
  id serial PRIMARY KEY, creator_id int NOT NULL REFERENCES users, seller_id int, buyer_id int, product text NOT NULL,
  qty bigint NOT NULL, price bigint NOT NULL, days_left int NOT NULL, from_city int, to_city int, status text NOT NULL DEFAULT 'open', misses int NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS rules (id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users, kind text NOT NULL, city int NOT NULL, product text NOT NULL, threshold bigint NOT NULL, qty bigint NOT NULL, price bigint NOT NULL);
CREATE TABLE IF NOT EXISTS assets (id text PRIMARY KEY, mid double precision NOT NULL, fair double precision NOT NULL);
CREATE TABLE IF NOT EXISTS asset_history (asset text NOT NULL, day int NOT NULL, mid double precision NOT NULL, PRIMARY KEY (asset, day));
CREATE TABLE IF NOT EXISTS holdings (user_id int NOT NULL REFERENCES users, asset text NOT NULL, qty bigint NOT NULL CHECK (qty >= 0), cost bigint NOT NULL, PRIMARY KEY (user_id, asset));
CREATE TABLE IF NOT EXISTS asset_orders (id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users, asset text NOT NULL, side text NOT NULL, qty bigint NOT NULL, price bigint NOT NULL, reserved bigint NOT NULL, cost bigint NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'open');
CREATE TABLE IF NOT EXISTS deposits (id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users, amount bigint NOT NULL, rate real NOT NULL, end_day int NOT NULL, status text NOT NULL DEFAULT 'open');
CREATE TABLE IF NOT EXISTS loans (id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users, principal bigint NOT NULL, remaining bigint NOT NULL, daily bigint NOT NULL, missed int NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'open');
CREATE TABLE IF NOT EXISTS networth_history (user_id int NOT NULL, day int NOT NULL, value bigint NOT NULL, PRIMARY KEY (user_id, day));
CREATE TABLE IF NOT EXISTS events (id serial PRIMARY KEY, kind text NOT NULL, region text, target text, factor real NOT NULL, start_day int NOT NULL, end_day int NOT NULL, text text NOT NULL);
CREATE TABLE IF NOT EXISTS news (id serial PRIMARY KEY, day int NOT NULL, kind text NOT NULL, text text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS idempotency (user_id int NOT NULL, key text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, key));
CREATE TABLE IF NOT EXISTS audit_log (id bigserial PRIMARY KEY, user_id int, action text NOT NULL, detail text NOT NULL, ip text, at timestamptz NOT NULL DEFAULT now());
`;
