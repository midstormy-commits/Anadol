import { useState } from 'react';
import { useApp, useData } from '../ctx.ts';
import { Card, Stat, Empty, Loading, Form, Chart, money, num, pct, useCityOptions } from '../ui.tsx';

export default function Market() {
  const { cat, me, go } = useApp();
  const rows = useData<any[]>('/market');
  const [search, setSearch] = useState('');
  const [mine, setMine] = useState(false);
  if (!rows) return <Loading />;
  const have = new Set(me.inventory.map((i: any) => i.product));
  const list = rows
    .filter((r) => (!mine || have.has(r.id)) && cat.products[r.id].name.toLocaleLowerCase('tr').includes(search.toLocaleLowerCase('tr')))
    .sort((a, b) => cat.products[a.id].name.localeCompare(cat.products[b.id].name, 'tr'));
  return <>
    <div className="search">
      <input placeholder="Ürün ara" aria-label="Ürün ara" value={search} onChange={(e) => setSearch(e.target.value)} />
      <button aria-pressed={mine} onClick={() => setMine(!mine)}>Stoğumda</button>
    </div>
    <Card>
      {list.length === 0 && <Empty>Ürün bulunamadı.</Empty>}
      {list.map((r) => (
        <button className="row" key={r.id} onClick={() => go(`market/${r.id}`)}>
          <span>{cat.products[r.id].name}<small>1 {cat.products[r.id].unit}</small></span>
          <b>{money(r.ref)}</b>
          <em className={r.change >= 0 ? 'up' : 'down'}>{pct(r.change)}</em>
        </button>
      ))}
    </Card>
  </>;
}

export function ProductPage({ id }: { id: string }) {
  const { cat, me, act, go, city } = useApp();
  const cities = useCityOptions();
  const data = useData<any>(`/market/${id}`);
  const rows = useData<any[]>('/market');
  const p = cat.products[id], row = rows?.find((r) => r.id === id);
  if (!data || !row || !p) return <Loading />;
  const stock = me.inventory.filter((i: any) => i.product === id);
  const home = stock[0]?.city ?? me.user.home_city;
  const asks = data.book.filter((b: any) => b.side === 'sell'), bids = data.book.filter((b: any) => b.side === 'buy').reverse();
  const orders = me.orders.filter((o: any) => o.product === id);
  const cityField = { name: 'city', label: 'İl', type: 'select' as const, options: cities, value: home };
  return <>
    <button className="ghost" onClick={() => go('market')}>← Pazar</button>
    <Card title={p.name} right={<span className="muted">1 {p.unit}</span>}>
      <Chart data={data.history} />
      <div className="stats">
        <Stat label="Piyasa fiyatı" value={money(row.ref)} />
        <Stat label="Toptancıdan alış" value={money(row.sysBuy)} />
        <Stat label="Toptancıya satış" value={money(row.sysSell)} />
        <Stat label="Stoğum" value={num(stock.reduce((s: number, i: any) => s + i.qty, 0))} />
      </div>
      {stock.map((i: any) => <p className="muted" key={i.city}>{city(i.city).name}: {num(i.qty)} {p.unit}, ortalama maliyet {money(i.cost / i.qty)}</p>)}
    </Card>
    <Card title="Toptancı (hemen)">
      <Form submit="İşlemi yap"
        fields={[{ name: 'op', label: 'İşlem', type: 'select', options: [['buySystem', 'Satın al'], ['sellSystem', 'Sat']] }, cityField, { name: 'qty', label: 'Miktar', type: 'number' }]}
        preview={(v) => <Stat label="Yaklaşık tutar (büyük emir fiyatı oynatır)" value={money((v.op === 'buySystem' ? row.sysBuy : row.sysSell) * (Number(v.qty) || 0))} />}
        onSubmit={(v) => act(v.op, { city: v.city, product: id, qty: v.qty }, 'İşlem tamamlandı.')} />
    </Card>
    <Card title="Oyuncu pazarı emri">
      <Form submit="Emri ver"
        fields={[
          { name: 'side', label: 'Yön', type: 'select', options: [['sell', 'Satış emri'], ['buy', 'Alış emri']] }, cityField,
          { name: 'price', label: `Birim fiyat (₺)`, type: 'number', value: (row.ref / 100).toFixed(2) },
          { name: 'qty', label: 'Miktar', type: 'number' },
        ]}
        preview={(v) => <p>{v.side === 'sell' ? 'Mal emre bloke edilir. Nakliyeyi ve %1 komisyonu satıcı öder.' : 'Para bloke edilir. Uzak ilden gelen mal yolda zaman alır.'} Toplam: {money((Number(v.price) || 0) * (Number(v.qty) || 0) * 100)}</p>}
        onSubmit={(v) => act('placeOrder', { ...v, product: id }, 'Emir verildi.')} />
    </Card>
    <Card title="Emir defteri">
      {!data.book.length && <Empty>Açık emir yok. İlk emri siz verin.</Empty>}
      {[...asks].reverse().map((b: any, i: number) => <div className="book sell" key={`a${i}`}><span>{city(b.city).name}</span><span>{num(b.qty)}</span><b>{money(b.price)}</b></div>)}
      {bids.map((b: any, i: number) => <div className="book buy" key={`b${i}`}><span>{city(b.city).name}</span><span>{num(b.qty)}</span><b>{money(b.price)}</b></div>)}
    </Card>
    {orders.length > 0 && <Card title="Açık emirlerim">
      {orders.map((o: any) => (
        <div className="line" key={o.id}>
          <span>{o.side === 'sell' ? 'Satış' : 'Alış'} · {num(o.qty_left)} × {money(o.price)}<small>{city(o.city).name}</small></span>
          <button onClick={() => act('cancelOrder', { id: o.id }, 'Emir iptal edildi.')}>İptal</button>
        </div>
      ))}
    </Card>}
    <Card title="Tedarik sözleşmesi teklif et">
      <Form submit="Teklifi yayınla"
        fields={[
          { name: 'side', label: 'Ben', type: 'select', options: [['sell', 'Tedarik edeceğim'], ['buy', 'Satın alacağım']] }, cityField,
          { name: 'qty', label: 'Günlük miktar', type: 'number' },
          { name: 'price', label: 'Birim fiyat (₺)', type: 'number', value: (row.ref / 100).toFixed(2) },
          { name: 'days', label: 'Süre (oyun günü)', type: 'number', value: 10 },
        ]}
        onSubmit={(v) => act('offerContract', { ...v, product: id }, 'Teklif yayınlandı.')} />
    </Card>
    <Card title="Son işlemler">
      {!data.trades.length && <Empty>Henüz oyuncular arası işlem yok.</Empty>}
      {data.trades.map((t: any, i: number) => <p className="muted" key={i}>Gün {t.day}: {t.seller} → {t.buyer}, {num(t.qty)} × {money(t.price)}</p>)}
    </Card>
  </>;
}
