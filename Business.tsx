import { useState } from 'react';
import { useApp, useData } from '../ctx.ts';
import { Card, Stat, Badge, Empty, Tabs, Sheet, Form, money, num, useCityOptions } from '../ui.tsx';
import { SellSheet } from './More.tsx';

const buildPrice = (base: number, city: any) => base * 100 * (0.8 + 0.2 * city.landFactor);

export function NewShop({ cityId, onClose }: { cityId?: number; onClose: () => void }) {
  const { cat, me, act, city } = useApp();
  const cities = useCityOptions();
  const types = Object.values(cat.shops).map((s) => [s.id, `${s.name} — ${money(s.cost * 100)}`] as [string, string]);
  return (
    <Sheet title="Yeni dükkân aç" onClose={onClose}>
      <Form submit="Dükkânı aç"
        fields={[
          { name: 'type', label: 'İş kolu', type: 'select', options: types, value: 'bakkal' },
          { name: 'city', label: 'İl', type: 'select', options: cities, value: cityId ?? me.user.home_city },
          { name: 'name', label: 'Tabela adı' },
        ]}
        preview={(v) => {
          const t = cat.shops[v.type], c = city(v.city);
          return <>
            <Stat label="Kuruluş bedeli" value={money(buildPrice(t.cost, c))} />
            <Stat label="Günlük kira (yaklaşık)" value={money(t.rent * 100 * c.rentFactor)} />
            <Stat label="Günlük maaş (yaklaşık)" value={money(t.staff * 900 * 100 * c.laborFactor)} />
            <p>Satılan ürünler: {Object.keys(t.sells).map((p) => cat.products[p].name).join(', ')}. İlde {c.shops} dükkân var.</p>
          </>;
        }}
        onSubmit={async (v) => { if (await act('openShop', v, 'Dükkân açıldı. Şimdi stok alın.')) onClose(); }} />
    </Sheet>
  );
}

export function NewFacility({ cityId, onClose }: { cityId?: number; onClose: () => void }) {
  const { cat, me, act, city } = useApp();
  const cities = useCityOptions();
  const [type, setType] = useState('tarla');
  const [where, setWhere] = useState(cityId ?? me.user.home_city);
  const t = cat.facilities[type], c = city(where);
  const owned = me.land.find((l: any) => l.city === where && l.type === t.land)?.area ?? 0;
  const used = me.facilities.filter((f: any) => f.city === where && cat.facilities[f.type].land === t.land).reduce((s: number, f: any) => s + cat.facilities[f.type].area, 0);
  const missing = Math.max(0, t.area - (owned - used));
  return (
    <Sheet title="Yeni üretim tesisi" onClose={onClose}>
      <div className="form">
        <label><span>Tesis türü</span>
          <select value={type} onChange={(e) => setType(e.target.value)}>
            {['tarım', 'hayvancılık', 'doğal kaynak', 'fabrika'].map((g) => (
              <optgroup key={g} label={g.toLocaleUpperCase('tr')}>
                {Object.values(cat.facilities).filter((f) => f.group === g).map((f) => <option key={f.id} value={f.id}>{f.name} — {money(f.cost * 100)}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label><span>İl</span>
          <select value={where} onChange={(e) => setWhere(Number(e.target.value))}>{cities.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
      </div>
      <Stat label="İnşaat bedeli" value={money(buildPrice(t.cost, c))} />
      <Stat label="Çalışan / elektrik" value={`${t.workers} kişi / ${t.energy} kWh`} />
      <Stat label={`Gereken ${cat.land[t.land].name.toLocaleLowerCase('tr')}`} value={`${t.area} dönüm`} />
      {missing > 0 ? (
        <button className="primary" onClick={() => act('buyLand', { city: where, type: t.land, area: missing }, 'Arazi alındı.')}>
          Önce {missing} dönüm arazi al — {money(c.land[t.land] * missing)}
        </button>
      ) : (
        <Form key={type} submit="Tesisi kur"
          fields={[{ name: 'recipe', label: 'Ne üretilecek?', type: 'select', options: t.recipes.map((r) => [r.id, r.name + (c.bonuses[Object.keys(r.outputs)[0]] ? ` (+%${Math.round(c.bonuses[Object.keys(r.outputs)[0]] * 100)} il bonusu)` : '')] as [string, string]) }]}
          preview={(v) => {
            const r = t.recipes.find((x) => x.id === v.recipe) ?? t.recipes[0];
            const list = (o: Record<string, number>) => Object.entries(o).map(([p, n]) => `${n} ${cat.products[p].name}`).join(' + ');
            return <p>{Object.keys(r.inputs).length ? `Reçete: ${list(r.inputs)} → ${list(r.outputs)}` : r.cycle > 1 ? `Hasat süresi yaklaşık ${r.cycle} gün (mevsime bağlı).` : 'Ham madde gerektirmez.'}</p>;
          }}
          onSubmit={async (v) => { if (await act('buildFacility', { type, city: where, recipe: v.recipe }, 'Tesis kuruldu.')) onClose(); }} />
      )}
    </Sheet>
  );
}

/** Seçili üründen toptancıdan hızlı alım. */
function QuickBuy({ cityId, product }: { cityId: number; product: string }) {
  const { cat, me, act } = useApp();
  const [qty, setQty] = useState('');
  const have = me.inventory.find((i: any) => i.city === cityId && i.product === product)?.qty ?? 0;
  const p = cat.products[product];
  return (
    <div className="line">
      <span>{p.name}<small>Stok: {num(have)} {p.unit}</small></span>
      <input inputMode="numeric" placeholder="adet" aria-label={`${p.name} miktarı`} value={qty} onChange={(e) => setQty(e.target.value)} />
      <button onClick={async () => { if (await act('buySystem', { city: cityId, product, qty: Number(qty) }, 'Mal alındı.')) setQty(''); }}>Al</button>
    </div>
  );
}

function ShopCard({ s }: { s: any }) {
  const { cat, act, city } = useApp();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [ad, setAd] = useState('');
  const market = useData<any[]>('/market');
  const t = cat.shops[s.type];
  const anchor = (p: string) => cat.menu[p] ? cat.products[p].base * 100 : 1.8 * (0.5 * cat.products[p].base * 100 + 0.5 * (market?.find((m) => m.id === p)?.ref ?? cat.products[p].base * 100));
  const supplies = [...new Set(s.prices.flatMap((r: any) => cat.menu[r.product] ? Object.keys(cat.menu[r.product].inputs) : [r.product]))] as string[];
  return (
    <Card title={s.name} right={<Badge text={s.status} />}>
      <p className="muted">{t.name} · {city(s.city).name} · Seviye {s.level}</p>
      <div className="stats">
        <Stat label="Dünkü ciro" value={money(s.last_revenue)} />
        <Stat label="Satış" value={num(s.last_units)} />
        <Stat label="İtibar" value={Math.round(s.reputation)} />
        <Stat label="Marka" value={Math.round(s.brand)} />
      </div>
      <button className="ghost wide" onClick={() => setOpen(!open)}>{open ? 'Kapat ▲' : 'Yönet: fiyat, stok, personel ▼'}</button>
      {open && <>
        <h4>Satış fiyatları</h4>
        {s.prices.map((r: any) => (
          <div className="line" key={r.product}>
            <span>{cat.products[r.product].name}<small>Piyasaya uygun ≈ {money(anchor(r.product))}</small></span>
            <input inputMode="decimal" aria-label={`${cat.products[r.product].name} fiyatı`} value={draft[r.product] ?? r.price / 100} onChange={(e) => setDraft({ ...draft, [r.product]: e.target.value })} />
            <button onClick={() => act('setPrice', { id: s.id, product: r.product, price: Number(String(draft[r.product] ?? r.price / 100).replace(',', '.')), active: true }, 'Fiyat güncellendi.')}>✓</button>
          </div>
        ))}
        <h4>Toptancıdan stok</h4>
        {supplies.map((p) => <QuickBuy key={p} cityId={s.city} product={p} />)}
        <h4>Personel ve büyüme</h4>
        <label className="range">Maaş düzeyi: ×{s.wage.toFixed(2)}
          <input type="range" min="0.8" max="1.5" step="0.05" defaultValue={s.wage} onPointerUp={(e) => act('setShopWage', { id: s.id, wage: Number(e.currentTarget.value) }, 'Maaş güncellendi.')} onKeyUp={(e) => act('setShopWage', { id: s.id, wage: Number(e.currentTarget.value) })} />
        </label>
        <div className="line">
          <span>Reklam bütçesi (₺)<small>En az 1.000</small></span>
          <input inputMode="numeric" aria-label="Reklam bütçesi" value={ad} onChange={(e) => setAd(e.target.value)} />
          <button onClick={async () => { if (await act('advertise', { id: s.id, budget: Number(ad) }, 'Reklam yayında.')) setAd(''); }}>Ver</button>
        </div>
        <div className="actions">
          {s.level < 5 && <button onClick={() => act('upgradeShop', { id: s.id }, 'Dükkân büyütüldü.')}>Büyüt — {money(buildPrice(t.cost * s.level * 0.8, city(s.city)))}</button>}
          <button className="danger" onClick={() => confirm(`${s.name} kapatılsın mı?`) && act('closeShop', { id: s.id }, 'Dükkân devredildi.')}>Kapat</button>
        </div>
      </>}
    </Card>
  );
}

/** Tesisin ürettiği mal: stok, elle satış ve otomatik satış anahtarı. */
function Output({ cityId, product }: { cityId: number; product: string }) {
  const { cat, me, act } = useApp();
  const market = useData<any[]>('/market');
  const [selling, setSelling] = useState(false);
  const p = cat.products[product];
  const have = me.inventory.find((i: any) => i.city === cityId && i.product === product)?.qty ?? 0;
  const rule = me.rules.find((r: any) => r.kind === 'auto_sell' && r.city === cityId && r.product === product);
  const toggle = () => rule
    ? act('deleteRule', { id: rule.id }, 'Otomatik satış kapatıldı.')
    : act('addRule', { kind: 'auto_sell', city: cityId, product, threshold: 0, qty: Math.ceil(p.depth * 0.25), price: Math.max(0.01, Math.round((market?.find((m) => m.id === product)?.ref ?? p.base * 100) * 0.55) / 100) }, 'Her gün toptancıya otomatik satılacak.');
  return <>
    <div className="line">
      <span>{p.name}<small>Stok: {num(have)} {p.unit}</small></span>
      <button aria-pressed={!!rule} onClick={toggle}>Oto-sat {rule ? 'açık' : 'kapalı'}</button>
      <button disabled={!have} onClick={() => setSelling(true)}>Sat</button>
    </div>
    {selling && <SellSheet cityId={cityId} product={product} onClose={() => setSelling(false)} />}
  </>;
}

function FacilityCard({ f }: { f: any }) {
  const { cat, act, city } = useApp();
  const [open, setOpen] = useState(false);
  const t = cat.facilities[f.type], rec = t.recipes.find((r) => r.id === f.recipe)!;
  return (
    <Card title={`${t.name}: ${rec.name}`} right={<Badge text={f.active ? f.status : 'Durdurdunuz'} />}>
      <p className="muted">{city(f.city).name} · Seviye {f.level}{f.last_output && ` · Son üretim: ${f.last_output}`}</p>
      <button className="ghost wide" onClick={() => setOpen(!open)}>{open ? 'Kapat ▲' : 'Yönet ▼'}</button>
      {open && <>
        {t.recipes.length > 1 && <label className="range">Üretim seçimi
          <select value={f.recipe} onChange={(e) => act('setFacility', { id: f.id, recipe: e.target.value }, 'Üretim değiştirildi.')}>
            {t.recipes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>}
        <h4>Ürettiklerim</h4>
        {Object.keys(rec.outputs).map((p) => <Output key={p} cityId={f.city} product={p} />)}
        {Object.keys(rec.inputs).length > 0 && <><h4>Ham madde</h4>{Object.keys(rec.inputs).map((p) => <QuickBuy key={p} cityId={f.city} product={p} />)}</>}
        <label className="range">Maaş düzeyi: ×{f.wage.toFixed(2)} (verim ve kaliteyi etkiler)
          <input type="range" min="0.8" max="1.5" step="0.05" defaultValue={f.wage} onPointerUp={(e) => act('setFacility', { id: f.id, wage: Number(e.currentTarget.value) }, 'Maaş güncellendi.')} onKeyUp={(e) => act('setFacility', { id: f.id, wage: Number(e.currentTarget.value) })} />
        </label>
        <div className="actions">
          <button onClick={() => act('setFacility', { id: f.id, active: !f.active }, f.active ? 'Üretim durduruldu.' : 'Üretim başlatıldı.')}>{f.active ? 'Durdur' : 'Başlat'}</button>
          {f.level < 5 && <button onClick={() => act('upgradeFacility', { id: f.id }, 'Teknoloji yükseltildi.')}>Yükselt — {money(buildPrice(t.cost * 0.6 * f.level, city(f.city)))}</button>}
          <button className="danger" onClick={() => confirm('Tesis sökülsün mü?') && act('demolish', { id: f.id }, 'Tesis söküldü.')}>Sök</button>
        </div>
      </>}
    </Card>
  );
}

function LandTab() {
  const { cat, me, act, city } = useApp();
  const cities = useCityOptions();
  const types = Object.entries(cat.land).map(([k, v]) => [k, v.name] as [string, string]);
  return <>
    <Card title="Arazilerim">
      {me.land.length === 0 && <Empty>Henüz araziniz yok.</Empty>}
      {me.land.map((l: any) => (
        <div className="line" key={`${l.city}${l.type}`}>
          <span>{city(l.city).name} — {cat.land[l.type].name}<small>{l.area} dönüm · değeri {money(city(l.city).land[l.type] * l.area)}</small></span>
          <button onClick={() => confirm('Boş arazinin tamamı satılsın mı? (değerin %85’i)') && act('sellLand', { city: l.city, type: l.type, area: l.area }, 'Arazi satıldı.')}>Sat</button>
        </div>
      ))}
    </Card>
    <Card title="Arazi al">
      <Form submit="Satın al"
        fields={[
          { name: 'city', label: 'İl', type: 'select', options: cities, value: me.user.home_city },
          { name: 'type', label: 'Tür', type: 'select', options: types },
          { name: 'area', label: 'Dönüm', type: 'number', value: 40 },
        ]}
        preview={(v) => <Stat label="Tutar" value={money(city(v.city).land[v.type] * (Number(v.area) || 0))} />}
        onSubmit={(v) => act('buyLand', v, 'Arazi alındı.')} />
    </Card>
  </>;
}

export default function Business() {
  const { me } = useApp();
  const [tab, setTab] = useState<'shops' | 'facilities' | 'land'>('shops');
  const [creating, setCreating] = useState(false);
  return <>
    <Tabs tabs={[['shops', `Dükkânlar (${me.shops.length})`], ['facilities', `Üretim (${me.facilities.length})`], ['land', 'Arazi']]} value={tab} onChange={setTab} />
    {tab !== 'land' && <button className="primary wide" onClick={() => setCreating(true)}>{tab === 'shops' ? '+ Yeni dükkân' : '+ Yeni üretim tesisi'}</button>}
    {tab === 'shops' && (me.shops.length ? me.shops.map((s: any) => <ShopCard key={s.id} s={s} />) : <Empty>İlk dükkânınızı açın: bakkal ve manav en düşük sermayeyle başlar.</Empty>)}
    {tab === 'facilities' && (me.facilities.length ? me.facilities.map((f: any) => <FacilityCard key={f.id} f={f} />) : <Empty>Tarla, çiftlik, maden veya fabrika kurarak üretime başlayın.</Empty>)}
    {tab === 'land' && <LandTab />}
    {creating && tab === 'shops' && <NewShop onClose={() => setCreating(false)} />}
    {creating && tab === 'facilities' && <NewFacility onClose={() => setCreating(false)} />}
  </>;
}
