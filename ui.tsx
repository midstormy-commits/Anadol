import { useState, type ReactNode, type FormEvent } from 'react';
import { useApp } from './ctx.ts';

const nf = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Kuruş → ₺ */
export const money = (k: number) => {
  const v = k / 100, a = Math.abs(v);
  if (a >= 1e9) return `₺${nf2.format(v / 1e9)} Mr`;
  if (a >= 1e6) return `₺${nf2.format(v / 1e6)} Mn`;
  return `₺${a < 1000 ? nf2.format(v) : nf.format(v)}`;
};
export const num = (n: number) => nf.format(n);
export const pct = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`;

export const Card = ({ title, right, children, onClick }: { title?: ReactNode; right?: ReactNode; children?: ReactNode; onClick?: () => void }) => (
  <section className={'card' + (onClick ? ' tap' : '')} onClick={onClick}>
    {(title || right) && <header><h3>{title}</h3><div>{right}</div></header>}
    {children}
  </section>
);
export const Stat = ({ label, value, tone }: { label: string; value: ReactNode; tone?: 'up' | 'down' }) => (
  <div className="stat"><span>{label}</span><b className={tone}>{value}</b></div>
);
export const Badge = ({ text }: { text: string }) => {
  const tone = /Durdu|Kapalı|Satış yok|yetmiyor|dolu|az$/.test(text) ? 'bad' : /Üretiyor|Satışta|Hasat yapıldı/.test(text) ? 'good' : 'mid';
  return <span className={'badge ' + tone}>{text}</span>;
};
export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;
export const Loading = () => <p className="empty">Yükleniyor…</p>;

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: [T, string][]; value: T; onChange: (v: T) => void }) {
  return <div className="tabs" role="tablist">{tabs.map(([k, label]) => <button key={k} role="tab" aria-selected={k === value} onClick={() => onChange(k)}>{label}</button>)}</div>;
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header><h2>{title}</h2><button className="ghost" onClick={onClose} aria-label="Kapat">✕</button></header>
        {children}
      </div>
    </div>
  );
}

export interface Field { name: string; label: string; type?: 'number' | 'text' | 'select' | 'password'; options?: [string | number, string][]; value?: string | number; step?: string }
export type Values = Record<string, any>;

/** Sayı alanları sayıya çevrilerek verilir. */
export function Form({ fields, submit, onSubmit, preview }: { fields: Field[]; submit: string; onSubmit: (v: Values) => unknown; preview?: (v: Values) => ReactNode }) {
  const [edited, setEdited] = useState<Values>({});
  const [busy, setBusy] = useState(false);
  const values: Values = {};
  for (const f of fields) {
    const raw = edited[f.name] ?? f.value ?? (f.type === 'select' ? f.options?.[0]?.[0] : '');
    const numeric = f.type === 'number' || (f.type === 'select' && typeof f.options?.[0]?.[0] === 'number');
    values[f.name] = numeric && raw !== '' ? Number(String(raw).replace(',', '.')) : raw;
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { await onSubmit(values); } finally { setBusy(false); }
  }
  return (
    <form className="form" onSubmit={send}>
      {fields.map((f) => (
        <label key={f.name}>
          <span>{f.label}</span>
          {f.type === 'select' ? (
            <select value={values[f.name]} onChange={(e) => setEdited({ ...edited, [f.name]: e.target.value })}>
              {f.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          ) : (
            <input type={f.type === 'password' ? 'password' : 'text'} inputMode={f.type === 'number' ? 'decimal' : undefined}
              value={edited[f.name] ?? f.value ?? ''} required autoCapitalize="none"
              onChange={(e) => setEdited({ ...edited, [f.name]: e.target.value })} />
          )}
        </label>
      ))}
      {preview && <div className="preview">{preview(values)}</div>}
      <button className="primary" disabled={busy}>{submit}</button>
    </form>
  );
}

export function useCityOptions(): [number, string][] {
  const { cities } = useApp();
  return [...cities].sort((a, b) => a.name.localeCompare(b.name, 'tr')).map((c) => [c.id, c.name]);
}

const RANGES: [number, string][] = [[2, '1G'], [7, '7G'], [30, '30G'], [90, '90G'], [360, '1Y']];
export function Chart({ data, format = money, height = 140 }: { data: { day: number; value: number }[]; format?: (v: number) => string; height?: number }) {
  const [range, setRange] = useState(30);
  const [hover, setHover] = useState<number>();
  const d = data.slice(-range);
  if (d.length < 2) return <Empty>Grafik için en az iki oyun günü gerekiyor.</Empty>;
  const vals = d.map((p) => p.value);
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1, W = 320;
  const x = (i: number) => (i / (d.length - 1)) * W, y = (v: number) => height - 8 - ((v - lo) / span) * (height - 16);
  const line = d.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const sel = d[hover ?? d.length - 1] ?? d[d.length - 1];
  const up = vals[vals.length - 1] >= vals[0];
  return (
    <div className="chart">
      <div className="chart-head"><b>{format(sel.value)}</b><span>Gün {sel.day}</span><span className={up ? 'up' : 'down'}>{pct(vals[0] ? vals[vals.length - 1] / vals[0] - 1 : 0)}</span></div>
      <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" style={{ height }} className={up ? 'rise' : 'fall'}
        onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.round(((e.clientX - r.left) / r.width) * (d.length - 1))); }}
        onPointerLeave={() => setHover(undefined)}>
        <polygon points={`0,${height} ${line} ${W},${height}`} />
        <polyline points={line} />
        {hover !== undefined && d[hover] && <line x1={x(hover)} x2={x(hover)} y1="0" y2={height} />}
      </svg>
      <div className="chart-foot"><span>En düşük {format(lo)}</span><span>En yüksek {format(hi)}</span></div>
      <div className="ranges">{RANGES.map(([n, l]) => <button key={n} aria-pressed={n === range} onClick={() => setRange(n)}>{l}</button>)}</div>
    </div>
  );
}
