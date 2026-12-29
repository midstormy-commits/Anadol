import { useMemo, useState } from 'react';
import { useApp, useData } from '../ctx.ts';
import { Card, Stat, Sheet, Loading, Empty, money, num, useCityOptions } from '../ui.tsx';
import { NewShop, NewFacility } from './Business.tsx';
import { WarehouseButton } from './More.tsx';

type Metric = 'power' | 'tarim' | 'labor' | 'investment' | 'bonus';

function center(path: string): [number, number] {
  const n = path.match(/-?\d+(\.\d+)?/g)!.map(Number);
  const xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

export default function TurkeyMap() {
  const { cat, me, cities, city } = useApp();
  const paths = useData<Record<string, string>>('/map');
  const options = useCityOptions();
  const [metric, setMetric] = useState<Metric>('power');
  const [product, setProduct] = useState('bugday');
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<number>();
  const centers = useMemo(() => Object.fromEntries(Object.entries(paths ?? {}).map(([id, p]) => [id, center(p)])), [paths]);
  if (!paths) return <Loading />;

  const value = (c: any) => metric === 'power' ? Math.log(c.power) : metric === 'tarim' ? c.land.tarim : metric === 'labor' ? c.laborFactor : metric === 'investment' ? Math.log1p(c.investment) : c.bonuses[product] ?? 0;
  const values = cities.map(value), lo = Math.min(...values), hi = Math.max(...values);
  const color = (c: any) => {
    const x = hi > lo ? (value(c) - lo) / (hi - lo) : 0;
    return `hsl(${165 - x * 120} ${35 + x * 45}% ${24 + x * 30}%)`;
  };
  const marks = new Map<number, number>();
  for (const x of [...me.shops, ...me.facilities, ...me.warehouses]) marks.set(x.city, (marks.get(x.city) ?? 0) + 1);

  return <>
    <div className="form two">
      <label><span>Haritada göster</span>
        <select value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
          <option value="power">Ekonomik güç</option><option value="tarim">Tarım arazisi fiyatı</option><option value="labor">İşçilik maliyeti</option>
          <option value="investment">Oyuncu yatırımı</option><option value="bonus">Üretim avantajı</option>
        </select>
      </label>
      {metric === 'bonus' && <label><span>Ürün</span>
        <select value={product} onChange={(e) => setProduct(e.target.value)}>{cat.tradable.map((p) => <option key={p} value={p}>{cat.products[p].name}</option>)}</select>
      </label>}
      <label><span>İl ara</span>
        <select value="" onChange={(e) => setSelected(Number(e.target.value))}><option value="" disabled>İl seçin</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </label>
    </div>
    <div className="map">
      <svg viewBox="18 138 1016 456" style={{ width: `${zoom * 100}%` }} role="img" aria-label="Türkiye il haritası">
        {cities.map((c) => <path key={c.id} d={paths[c.id]} fill={color(c)} className={c.id === selected ? 'sel' : ''} onClick={() => setSelected(c.id)}><title>{c.name}</title></path>)}
        {zoom > 1 && cities.map((c) => <text key={c.id} x={centers[c.id][0]} y={centers[c.id][1]}>{c.name}</text>)}
        {[...marks].map(([id, n]) => <g key={id} className="mark" onClick={() => setSelected(id)}><circle cx={centers[id][0]} cy={centers[id][1] + 6} r="7" /><text x={centers[id][0]} y={centers[id][1] + 9}>{n}</text></g>)}
      </svg>
    </div>
    <div className="ranges">{[1, 2, 3].map((z) => <button key={z} aria-pressed={z === zoom} onClick={() => setZoom(z)}>{z}× yakınlık</button>)}</div>
    <p className="muted">Açıktan sıcağa: düşükten yükseğe. Beyaz daireler varlıklarınız.</p>
    <Card title="Ekonomik gelişim sıralaması">
      {[...cities].sort((a, b) => a.rank - b.rank).slice(0, 10).map((c) => (
        <button className="row" key={c.id} onClick={() => setSelected(c.id)}><span>{c.rank}. {c.name}<small>{num(c.shops)} dükkân · {num(c.facilities)} tesis</small></span><b>{num(c.players)} oyuncu</b></button>
      ))}
    </Card>
    {selected && <CitySheet c={city(selected)} onClose={() => setSelected(undefined)} />}
  </>;
}

function CitySheet({ c, onClose }: { c: any; onClose: () => void }) {
  const { cat, city } = useApp();
  const d = useData<any>(`/cities/${c.id}`);
  const [create, setCreate] = useState<'shop' | 'facility'>();
  if (create === 'shop') return <NewShop cityId={c.id} onClose={() => setCreate(undefined)} />;
  if (create === 'facility') return <NewFacility cityId={c.id} onClose={() => setCreate(undefined)} />;
  return (
    <Sheet title={c.name} onClose={onClose}>
      <p className="muted">{c.region}{c.coastal ? ' · Kıyı ili' : ''} · Gelişim sırası {c.rank}/81</p>
      <div className="actions">
        <button className="primary" onClick={() => setCreate('shop')}>Dükkân aç</button>
        <button className="primary" onClick={() => setCreate('facility')}>Tesis kur</button>
        <WarehouseButton cityId={c.id} />
      </div>
      <div className="chips">{Object.entries(c.bonuses).map(([p, b]) => <span key={p}>{cat.products[p].name} +%{Math.round((b as number) * 100)}</span>)}</div>
      <Stat label="Nüfus" value={num(c.pop)} />
      <Stat label="İşçilik maliyeti" value={`×${c.laborFactor.toFixed(2)}`} />
      <Stat label="Enerji maliyeti" value={`×${c.energyFactor.toFixed(2)}`} />
      <Stat label="Tüketici talebi" value={`×${c.demandFactor.toFixed(2)}`} />
      <Stat label="Dükkân kirası" value={`×${c.rentFactor.toFixed(2)}`} />
      {Object.entries(cat.land).map(([k, v]) => <Stat key={k} label={`${v.name} (dönüm)`} value={money(c.land[k])} />)}
      <Stat label="Oyuncu yatırımı" value={money(c.investment * 100)} />
      {!d ? <Loading /> : <>
        <Stat label="30 günlük ticaret hacmi" value={money(d.volume)} />
        <h4>En yakın lojistik bağlantıları</h4>
        <p className="muted">{d.links.map((l: any) => `${city(l.id).name} ${l.km} km`).join(' · ')}</p>
        <h4>İldeki işletmeler</h4>
        {!d.shops.length && !d.facilities.length && <Empty>Henüz yatırım yok. İlk siz olun.</Empty>}
        {d.facilities.map((f: any, i: number) => <p className="muted" key={`f${i}`}>{cat.facilities[f.type].name} (sv. {f.level}) — {f.username}</p>)}
        {d.shops.map((s: any, i: number) => <p className="muted" key={`s${i}`}>{s.name}, {cat.shops[s.type].name} — {s.username}</p>)}
      </>}
    </Sheet>
  );
}
