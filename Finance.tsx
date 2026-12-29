import { useState } from 'react';
import { api, useApp, useData } from '../ctx.ts';
import { Card, Stat, Empty, Loading, Tabs, Form, Chart, money, num } from '../ui.tsx';

export const KINDS: Record<string, string> = {
  retail: 'Perakende satış', market: 'Oyuncu pazarı', sys_sale: 'Toptancıya satış', purchase: 'Toptancıdan alış', wage: 'Personel', rent: 'Kira',
  energy: 'Enerji', maintenance: 'Bakım', input: 'Tohum ve gübre', transport: 'Nakliye', advertising: 'Reklam', tax: 'KDV ve komisyon',
  income_tax: 'Kazanç vergisi', property_tax: 'Emlak vergisi ve depo', contract: 'Sözleşmeler', capex: 'Yatırım harcaması', land: 'Arazi',
  invest: 'Yatırım araçları', interest: 'Faiz geliri', loan: 'Kredi', grant: 'Başlangıç sermayesi',
};

function Bank() {
  const { cat, me, act } = useApp();
  const w = me.worth;
  return <>
    <Card title="Hesaplarım">
      <div className="stats">
        <Stat label="Vadesiz" value={money(w.cash)} />
        <Stat label="Vadeli" value={money(w.deposits)} />
        <Stat label="Bloke (emirler)" value={money(w.escrow)} />
        <Stat label="Kredi borcu" value={money(w.loans)} tone={w.loans ? 'down' : undefined} />
      </div>
    </Card>
    <Card title="Vadeli mevduat">
      {me.deposits.map((d: any) => (
        <div className="line" key={d.id}>
          <span>{money(d.amount)}<small>Gün {d.end_day} vadesinde +{money(d.amount * d.rate)}</small></span>
          <button onClick={() => confirm('Vade bozulursa faiz ödenmez. Devam?') && act('breakDeposit', { id: d.id }, 'Hesap bozuldu.')}>Boz</button>
        </div>
      ))}
      <Form submit="Vadeli hesap aç"
        fields={[
          { name: 'amount', label: 'Tutar (₺)', type: 'number' },
          { name: 'days', label: 'Vade', type: 'select', options: Object.entries(cat.depositRates).map(([d, r]) => [Number(d), `${d} gün — %${(r * 100).toFixed(1)} getiri`] as [number, string]) },
        ]}
        onSubmit={(v) => act('openDeposit', v, 'Vadeli hesap açıldı.')} />
    </Card>
    <Card title="Kredi">
      <div className="stats">
        <Stat label="Kredi notu" value={`${me.user.credit_score}/100`} />
        <Stat label="Limit" value={money(me.loanLimit)} />
        <Stat label="Günlük faiz" value={`%${(me.loanRate * 100).toFixed(3)}`} />
      </div>
      {me.loans.map((l: any) => (
        <div className="line" key={l.id}>
          <span>Kalan {money(l.remaining)}<small>Günlük taksit {money(l.daily)}{l.status === 'default' ? ' · TAKİPTE' : l.missed ? ` · ${l.missed} gecikme` : ''}</small></span>
          <button onClick={() => act('repayLoan', { id: l.id }, 'Kredi kapatıldı.')}>Kapat</button>
        </div>
      ))}
      <Form submit="Kredi çek"
        fields={[{ name: 'amount', label: 'Tutar (₺)', type: 'number' }, { name: 'days', label: 'Vade', type: 'select', options: [[30, '30 gün'], [90, '90 gün']] }]}
        preview={(v) => <Stat label="Toplam geri ödeme" value={money((Number(v.amount) || 0) * 100 * (1 + me.loanRate * v.days))} />}
        onSubmit={(v) => act('takeLoan', v, 'Kredi hesabınıza geçti.')} />
    </Card>
  </>;
}

function Invest() {
  const { cat, me, act } = useApp();
  const list = useData<any[]>('/assets');
  const [id, setId] = useState('altin');
  const a = list?.find((x) => x.id === id);
  if (!list || !a) return <Loading />;
  const meta = cat.assets[id], h = me.holdings.find((x: any) => x.asset === id);
  return <>
    <Tabs tabs={list.map((x) => [x.id, cat.assets[x.id].name] as [string, string])} value={id} onChange={setId} />
    <Card title={meta.name} right={<span className="muted">1 {meta.unit} · sanal fiyat</span>}>
      <Chart data={a.history} />
      <div className="stats">
        <Stat label="Güncel" value={money(a.mid)} />
        <Stat label="Portföyüm" value={`${num(h?.qty ?? 0)} ${meta.unit}`} />
        {h && <Stat label="Kâr / zarar" value={money(h.qty * a.mid - h.cost)} tone={h.qty * a.mid >= h.cost ? 'up' : 'down'} />}
      </div>
    </Card>
    <Card title="Piyasa emri">
      <Form key={id} submit="Gerçekleştir"
        fields={[{ name: 'side', label: 'Yön', type: 'select', options: [['buy', 'Al'], ['sell', 'Sat']] }, { name: 'qty', label: `Miktar (${meta.unit})`, type: 'number' }]}
        preview={(v) => <Stat label="Yaklaşık tutar" value={money(a.mid * (Number(v.qty) || 0))} />}
        onSubmit={(v) => act('assetTrade', { ...v, asset: id }, 'İşlem tamamlandı.')} />
    </Card>
    <Card title="Limit emri">
      {me.assetOrders.filter((o: any) => o.asset === id).map((o: any) => (
        <div className="line" key={o.id}>
          <span>{o.side === 'buy' ? 'Alış' : 'Satış'} {num(o.qty)} {meta.unit} @ {money(o.price)}</span>
          <button onClick={() => act('cancelAssetOrder', { id: o.id }, 'Emir iptal edildi.')}>İptal</button>
        </div>
      ))}
      <Form key={id} submit="Limit emri ver"
        fields={[{ name: 'side', label: 'Yön', type: 'select', options: [['buy', 'Fiyat düşünce al'], ['sell', 'Fiyat yükselince sat']] }, { name: 'qty', label: 'Miktar', type: 'number' }, { name: 'price', label: 'Hedef fiyat (₺)', type: 'number' }]}
        onSubmit={(v) => act('assetLimit', { ...v, asset: id }, 'Limit emri kaydedildi.')} />
    </Card>
  </>;
}

function Statement() {
  const { me } = useApp();
  const rows = useData<any[]>('/statement');
  const w = me.worth;
  const assets: [string, number][] = [['Nakit ve bloke', w.cash + w.escrow], ['Vadeli mevduat', w.deposits], ['Yatırım araçları', w.investments], ['Stok', w.stock], ['Arazi', w.land], ['Tesis ve dükkânlar', w.property]];
  const operating = (rows ?? []).filter((r) => !['capex', 'land', 'invest', 'loan', 'grant'].includes(r.kind));
  return <>
    <Card title="Gelir tablosu (son 30 gün)">
      {!rows ? <Loading /> : operating.map((r) => <Stat key={r.kind} label={KINDS[r.kind] ?? r.kind} value={money(Number(r.total))} tone={r.total >= 0 ? 'up' : 'down'} />)}
      <Stat label="Net faaliyet sonucu" value={money(operating.reduce((s, r) => s + Number(r.total), 0))} />
    </Card>
    <Card title="Bilanço">
      {assets.map(([l, v]) => <Stat key={l} label={l} value={money(v)} />)}
      <Stat label="Borçlar (kredi)" value={money(-w.loans)} />
      <Stat label="Net varlık" value={money(w.total)} />
    </Card>
    <Card title="Yatırım nakit akışı (son 30 gün)">
      {(rows ?? []).filter((r) => ['capex', 'land', 'invest', 'loan', 'grant'].includes(r.kind)).map((r) => <Stat key={r.kind} label={KINDS[r.kind]} value={money(Number(r.total))} />)}
    </Card>
  </>;
}

function Ledger() {
  const first = useData<any[]>('/ledger');
  const [older, setOlder] = useState<any[]>([]);
  if (!first) return <Loading />;
  const seen = new Set(first.map((r) => r.id));
  const all = [...first, ...older.filter((r) => !seen.has(r.id))];
  return (
    <Card title="Hesap hareketleri">
      {all.map((r) => (
        <div className="line" key={r.id}>
          <span>{r.memo}<small>Gün {r.day}{r.account === 'escrow' ? ' · bloke hesap' : r.account === 'dep' ? ' · vadeli hesap' : ''}</small></span>
          <b className={r.amount >= 0 ? 'up' : 'down'}>{money(r.amount)}</b>
        </div>
      ))}
      {all.length >= 40 && <button className="ghost wide" onClick={async () => setOlder([...older, ...(await api<any[]>(`/ledger?before=${all[all.length - 1].id}`))])}>Daha eskisi</button>}
      {!all.length && <Empty>Hareket yok.</Empty>}
    </Card>
  );
}

export default function Finance() {
  const [tab, setTab] = useState<'bank' | 'invest' | 'statement' | 'ledger'>('bank');
  return <>
    <Tabs tabs={[['bank', 'Banka'], ['invest', 'Yatırım'], ['statement', 'Tablolar'], ['ledger', 'Hareketler']]} value={tab} onChange={setTab} />
    {tab === 'bank' ? <Bank /> : tab === 'invest' ? <Invest /> : tab === 'statement' ? <Statement /> : <Ledger />}
  </>;
}
