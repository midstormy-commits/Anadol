import { useApp, useData } from '../ctx.ts';
import { Card, Stat, Chart, money, num, pct } from '../ui.tsx';

export default function Home() {
  const { cat, me, go, city } = useApp();
  const news = useData<any[]>('/news');
  const assets = useData<any[]>('/assets');
  const market = useData<any[]>('/market');
  const w = me.worth, net = me.today.income - me.today.expense;
  const index = market ? market.reduce((s, m) => s + m.ref / (cat.products[m.id].base * 100), 0) / market.length : 1;
  const warnings = [
    ...me.shops.filter((s: any) => /Kapalı|Satış yok|yetmiyor/.test(s.status)).map((s: any) => `${s.name} (${city(s.city).name}): ${s.status}`),
    ...me.facilities.filter((f: any) => f.active && /Durdu|dolu|az$/.test(f.status)).map((f: any) => `${cat.facilities[f.type].name} (${city(f.city).name}): ${f.status}`),
    ...me.storage.filter((s: any) => s.used > s.capacity * 0.9).map((s: any) => `${city(s.city).name} deposu %${Math.round((s.used / s.capacity) * 100)} dolu`),
    ...me.loans.filter((l: any) => l.missed > 0).map(() => 'Ödenmemiş kredi taksiti var.'),
  ];
  const fresh = !me.shops.length && !me.facilities.length;
  return <>
    <Card>
      <span className="muted">Net varlık</span>
      <div className="hero">{money(w.total)}</div>
      <div className="stats">
        <Stat label="Nakit" value={money(w.cash)} />
        <Stat label="Dünkü gelir" value={money(me.today.income)} tone="up" />
        <Stat label="Dünkü gider" value={money(me.today.expense)} tone="down" />
        <Stat label="Net" value={money(net)} tone={net >= 0 ? 'up' : 'down'} />
      </div>
      <Chart data={me.history} />
    </Card>
    {fresh && <Card title="Nasıl başlanır?">
      <p>500.000 ₺ sermayeniz var. Bir yol seçin; sonra hepsini birleştirebilirsiniz.</p>
      <div className="actions">
        <button className="primary" onClick={() => go('business')}>Dükkân veya tarla</button>
        <button onClick={() => go('finance')}>Altın ve banka</button>
        <button onClick={() => go('map')}>İlleri incele</button>
      </div>
    </Card>}
    {w.cash < 2_000_000 && w.stock > 0 && <Card title="Nakit azaldı">
      <p>Depoda yaklaşık {money(w.stock)} değerinde malınız var. Satmazsanız kira ve maaş ödenemez.</p>
      <button className="primary wide" onClick={() => go('depot')}>Depoya git ve sat</button>
    </Card>}
    {warnings.length > 0 && <Card title="Dikkat gerektirenler">{warnings.slice(0, 8).map((t, i) => <p key={i} className="warn">{t}</p>)}</Card>}
    <Card title="Durum">
      <Stat label="Dükkân" value={num(me.shops.length)} />
      <Stat label="Üretim tesisi (üreten/büyüyen)" value={`${me.facilities.length} (${me.facilities.filter((f: any) => /Üretiyor|Büyüyor|Hasat|Düşük/.test(f.status)).length})`} />
      <Stat label="Bekleyen pazar emri" value={num(me.orders.length)} />
      <Stat label="Yoldaki sevkiyat" value={num(me.shipments.length)} />
    </Card>
    <Card title="Ekonomik göstergeler">
      <div className="stats">
        {assets?.filter((a) => ['altin', 'dolar', 'euro'].includes(a.id)).map((a) => {
          const h = a.history, prev = h[h.length - 2]?.value;
          return <Stat key={a.id} label={cat.assets[a.id].name} value={<>{money(a.mid)} {prev ? <em className={a.mid >= prev ? 'up' : 'down'}>{pct(a.mid / prev - 1)}</em> : null}</>} />;
        })}
        <Stat label="Fiyat endeksi" value={(index * 100).toFixed(1)} />
      </div>
    </Card>
    <Card title="Piyasa haberleri" right={<button className="ghost" onClick={() => go('news')}>Tümü</button>}>
      {news?.slice(0, 6).map((n, i) => <p key={i} className="news"><small>Gün {n.day}</small> {n.text}</p>)}
      {news && !news.length && <p className="muted">Henüz haber yok.</p>}
    </Card>
  </>;
}
