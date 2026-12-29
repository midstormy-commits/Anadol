import { useState } from 'react';
import { api, useApp, useData } from '../ctx.ts';
import { Card, Stat, Empty, Loading, Tabs, Form, Sheet, money, num, useCityOptions } from '../ui.tsx';

/** Stoktaki malı satma: toptancıya hemen veya oyuncu pazarında emirle. */
export function SellSheet({ cityId, product, onClose }: { cityId: number; product: string; onClose: () => void }) {
  const { cat, me, act, city, go } = useApp();
  const market = useData<any[]>('/market');
  const p = cat.products[product], row = market?.find((m) => m.id === product);
  const have = me.inventory.find((i: any) => i.city === cityId && i.product === product)?.qty ?? 0;
  return (
    <Sheet title={`${p.name} sat (${city(cityId).name})`} onClose={onClose}>
      {!row ? <Loading /> : <>
        <Stat label="Stok" value={`${num(have)} ${p.unit}`} />
        <Stat label="Toptancı alış fiyatı" value={money(row.sysSell)} />
        <Stat label="Oyuncu piyasası fiyatı" value={money(row.ref)} />
        <Form submit="Toptancıya sat"
          fields={[{ name: 'qty', label: 'Miktar', type: 'number', value: Math.min(have, Math.ceil(p.depth * 0.25)) }]}
          preview={(v) => <Stat label="Yaklaşık gelir" value={money(row.sysSell * (Number(v.qty) || 0))} />}
          onSubmit={async (v) => { if (await act('sellSystem', { city: cityId, product, qty: v.qty, upTo: true }, 'Satıldı.')) onClose(); }} />
        <button className="wide" onClick={() => { onClose(); go(`market/${product}`); }}>Daha iyi fiyat için pazarda emir ver →</button>
      </>}
    </Sheet>
  );
}

export function WarehouseButton({ cityId }: { cityId: number }) {
  const { cat, me, act, city } = useApp();
  const level = me.warehouses.find((w: any) => w.city === cityId)?.level ?? 0;
  if (level >= 10) return <span className="muted">Depo en üst seviyede</span>;
  const price = cat.warehouse.cost * (1 + 0.5 * level) * 100 * (0.8 + 0.2 * city(cityId).landFactor);
  return <button onClick={() => act('upgradeWarehouse', { city: cityId }, 'Depo kapasitesi arttı.')}>{level ? 'Depoyu büyüt' : 'Depo kur'} — {money(price)}</button>;
}

export function Depot() {
  const { cat, me, act, city } = useApp();
  const cities = useCityOptions();
  const goods = cat.tradable.map((p) => [p, cat.products[p].name] as [string, string]);
  const owned = me.inventory.filter((i: any) => cat.tradable.includes(i.product));
  const [selling, setSelling] = useState<{ city: number; product: string }>();
  return <>
    {selling && <SellSheet cityId={selling.city} product={selling.product} onClose={() => setSelling(undefined)} />}
    {me.storage.map((s: any) => (
      <Card key={s.city} title={`${city(s.city).name} deposu`} right={<WarehouseButton cityId={s.city} />}>
        <div className="bar"><i style={{ width: `${Math.min(100, (s.used / s.capacity) * 100)}%` }} /></div>
        <p className="muted">{num(s.used)} / {num(s.capacity)} kg{me.warehouses.find((w: any) => w.city === s.city) ? ' · depo var (bozulma az)' : ''}</p>
        {me.inventory.filter((i: any) => i.city === s.city).map((i: any) => (
          <div className="line" key={i.product}>
            <span>{cat.products[i.product].name}<small>Kalite {Math.round(i.quality)} · birim maliyet {money(i.cost / i.qty)}</small></span>
            <b>{num(i.qty)} {cat.products[i.product].unit}</b>
            <button onClick={() => setSelling({ city: i.city, product: i.product })}>Sat</button>
          </div>
        ))}
      </Card>
    ))}
    {me.shipments.length > 0 && <Card title="Yoldaki mallar">
      {me.shipments.map((s: any, i: number) => <p className="muted" key={i}>{num(s.qty)} {cat.products[s.product].name} → {city(s.city).name}, gün {s.arrive_day}</p>)}
    </Card>}
    {owned.length > 0 && <Card title="Başka ile nakliye">
      <Form submit="Gönder"
        fields={[
          { name: 'item', label: 'Mal', type: 'select', options: owned.map((i: any) => [`${i.city}:${i.product}`, `${cat.products[i.product].name} (${city(i.city).name}: ${num(i.qty)})`] as [string, string]) },
          { name: 'to', label: 'Varış ili', type: 'select', options: cities, value: me.user.home_city },
          { name: 'qty', label: 'Miktar', type: 'number' },
        ]}
        onSubmit={(v) => { const [from, product] = v.item.split(':'); return act('transfer', { from: Number(from), to: v.to, product, qty: v.qty }, 'Sevkiyat yola çıktı.'); }} />
    </Card>}
    <Card title="Otomasyon kuralları">
      {me.rules.map((r: any) => (
        <div className="line" key={r.id}>
          <span>{city(r.city).name}: {cat.products[r.product].name}
            <small>{r.kind === 'auto_buy' ? `Stok ${num(r.threshold)} altına düşünce ${num(r.qty)} al (en çok ${money(r.price)})` : `${num(r.threshold)} üstü stoğu sat, en çok ${num(r.qty)} (en az ${money(r.price)})`}</small></span>
          <button onClick={() => act('deleteRule', { id: r.id }, 'Kural silindi.')}>Sil</button>
        </div>
      ))}
      <Form submit="Kural ekle"
        fields={[
          { name: 'kind', label: 'Kural', type: 'select', options: [['auto_buy', 'Stok azalınca toptancıdan al'], ['auto_sell', 'Fazla stoğu toptancıya sat']] },
          { name: 'city', label: 'İl', type: 'select', options: cities, value: me.user.home_city },
          { name: 'product', label: 'Ürün', type: 'select', options: goods },
          { name: 'threshold', label: 'Eşik (alışta alt sınır, satışta elde kalacak)', type: 'number', value: 100 },
          { name: 'qty', label: 'Bir günde en çok', type: 'number', value: 500 },
          { name: 'price', label: 'Fiyat sınırı (₺): alışta en çok, satışta en az', type: 'number' },
        ]}
        onSubmit={(v) => act('addRule', v, 'Kural eklendi.')} />
    </Card>
  </>;
}

export function Contracts() {
  const { cat, me, act, city } = useApp();
  const open = useData<any[]>('/contracts');
  const cities = useCityOptions();
  if (!open) return <Loading />;
  const describe = (k: any) => `${num(k.qty)} ${cat.products[k.product].unit} ${cat.products[k.product].name} / gün × ${money(k.price)}, ${k.days_left} gün`;
  return <>
    <Card title="Sözleşmelerim">
      {!me.contracts.length && <Empty>Sözleşmeniz yok. Pazar → ürün sayfasından teklif verebilirsiniz.</Empty>}
      {me.contracts.map((k: any) => (
        <div className="line" key={k.id}>
          <span>{describe(k)}<small>{k.status === 'open' ? 'Teklif açık' : 'Yürürlükte'} · {k.seller_id === me.user.id ? 'satıcı' : 'alıcı'}{k.misses ? ` · ${k.misses} aksama` : ''}</small></span>
          <button onClick={() => confirm(k.status === 'active' ? 'Fesih güven puanınızı düşürür. Devam?' : 'Teklif geri çekilsin mi?') && act('cancelContract', { id: k.id }, 'İptal edildi.')}>İptal</button>
        </div>
      ))}
    </Card>
    <h4>Açık teklifler</h4>
    {!open.filter((k) => k.creator_id !== me.user.id).length && <Empty>Başka oyuncuların açık teklifi yok.</Empty>}
    {open.filter((k) => k.creator_id !== me.user.id).map((k) => (
      <Card key={k.id} title={`${k.creator} ${k.seller_id ? 'satıyor' : 'almak istiyor'}`} right={<span className="muted">Güven {k.trust}</span>}>
        <p>{describe(k)} · {city(k.from_city ?? k.to_city).name}</p>
        <Form submit="Kabul et" fields={[{ name: 'city', label: k.seller_id ? 'Teslim alacağım il' : 'Göndereceğim il', type: 'select', options: cities, value: me.user.home_city }]}
          onSubmit={(v) => act('acceptContract', { id: k.id, city: v.city }, 'Sözleşme başladı.')} />
      </Card>
    ))}
  </>;
}

export function News() {
  const news = useData<any[]>('/news');
  if (!news) return <Loading />;
  return <Card title="Ekonomi haberleri">
    {news.map((n, i) => <p key={i} className="news"><small>Gün {n.day} · {n.kind}</small> {n.text}</p>)}
    {!news.length && <Empty>Henüz haber yok.</Empty>}
  </Card>;
}

export function Ranking() {
  const data = useData<any>('/leaderboard');
  const [tab, setTab] = useState<'rich' | 'trade' | 'producers' | 'employers' | 'investors'>('rich');
  if (!data) return <Loading />;
  return <>
    <Tabs tabs={[['rich', 'Servet'], ['trade', 'Ticaret'], ['producers', 'Üretim'], ['employers', 'İstihdam'], ['investors', 'Yatırım']]} value={tab} onChange={setTab} />
    <Card>
      {data[tab].map((r: any, i: number) => (
        <div className="line" key={r.username}><span>{i + 1}. {r.username}<small>Güven {r.trust}</small></span>
          <b>{tab === 'employers' ? `${num(r.value)} kişi` : tab === 'producers' ? `${money(r.value * 100)}/gün` : money(r.value)}</b></div>
      ))}
    </Card>
  </>;
}

export function Profile() {
  const { cat, me, city } = useApp();
  const w = me.worth;
  const provinces = new Set([...me.shops, ...me.facilities].map((x: any) => x.city)).size;
  const goals: [string, boolean][] = [
    ['İlk dükkân', me.shops.length > 0], ['İlk üretim tesisi', me.facilities.length > 0], ['İlk fabrika', me.facilities.some((f: any) => cat.facilities[f.type].group === 'fabrika')],
    ['5 farklı ilde yatırım', provinces >= 5], ['10 milyon ₺ net varlık', w.total >= 1_000_000_000],
  ];
  return <>
    <Card title={me.user.username}>
      <p className="muted">Merkez: {city(me.user.home_city).name}</p>
      <Stat label="Net varlık" value={money(w.total)} />
      <Stat label="Toplam ticaret hacmi" value={money(w.trade)} />
      <Stat label="Çalışan sayısı" value={num(w.workers)} />
      <Stat label="Üretim kapasitesi (günlük)" value={money(w.capacity * 100)} />
      <Stat label="Güven puanı" value={`${me.user.trust}/100`} />
      <Stat label="Kredi notu" value={`${me.user.credit_score}/100`} />
    </Card>
    <Card title="Başarılar">{goals.map(([g, ok]) => <p key={g} className={ok ? 'up' : 'muted'}>{ok ? '✓' : '○'} {g}</p>)}</Card>
    <button className="danger wide" onClick={async () => { await api('/auth/logout', {}); location.reload(); }}>Çıkış yap</button>
  </>;
}
