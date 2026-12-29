// Denge tablosu: seviye 1, ortalama il, temel fiyatlar. Geri ödeme süresi oyun günü cinsinden.
import { FACILITIES, SHOPS, PRODUCTS, LAND, MENU, DAILY_WAGE, KWH_PRICE } from '../server/catalog.ts';

const rows: any[] = [];
for (const t of Object.values(FACILITIES)) for (const r of t.recipes) {
  const value = Object.entries(r.outputs).reduce((s, [p, n]) => s + n * PRODUCTS[p].base, 0);
  const k = t.throughput / value;
  const inputs = Object.entries(r.inputs).reduce((s, [p, n]) => s + n * k * PRODUCTS[p].base, 0);
  const opex = t.workers * DAILY_WAGE + t.energy * KWH_PRICE + t.cost * 0.0015 + (r.cycle > 1 ? t.throughput * 0.2 : 0);
  const invest = t.cost + t.area * LAND[t.land].price;
  const viaSystem = t.throughput * 0.8 - inputs * 1.2 - opex, viaMarket = t.throughput - inputs - opex;
  rows.push({ tesis: t.id, uretim: r.id, girdiOrani: +(inputs / t.throughput).toFixed(2), toptanci: Math.round(viaSystem), pazar: Math.round(viaMarket),
    geriOdemeToptanci: viaSystem > 0 ? Math.round(invest / viaSystem) : 'ZARAR', geriOdemePazar: viaMarket > 0 ? Math.round(invest / viaMarket) : 'ZARAR' });
}
console.table(rows);
const shops = Object.values(SHOPS).map((s) => {
  // Perakende referans fiyatı = 1,8 × piyasa; mutfak ürünlerinde temel fiyat.
  const cogs = Object.entries(s.sells).reduce((sum, [p, w]) => {
    const units = (s.revenue * w) / (MENU[p] ? PRODUCTS[p].base : PRODUCTS[p].base * 1.8);
    const unit = MENU[p] ? Object.entries(MENU[p].inputs).reduce((a, [i, n]) => a + n * PRODUCTS[i].base, 0) / MENU[p].per : PRODUCTS[p].base;
    return sum + units * unit * 1.2;
  }, 0);
  const profit = s.revenue - cogs - (s.revenue * s.kdv) / (1 + s.kdv) - s.rent - s.staff * DAILY_WAGE;
  return { dukkan: s.id, kar: Math.round(profit), geriOdeme: profit > 0 ? Math.round(s.cost / profit) : 'ZARAR' };
});
console.table(shops);
