// 81 il: gerçek nüfus/yüzölçümü/konum (data/provinces.json) + oyun dengesi için türetilen katsayılar.
import { readFileSync } from 'node:fs';
import { PRODUCTS } from './catalog.ts';

export interface City {
  id: number; name: string; pop: number; area: number; lat: number; lon: number; coastal: boolean; region: string;
  landFactor: number; laborFactor: number; energyFactor: number; demandFactor: number; rentFactor: number;
  bonuses: Record<string, number>; tourism: number;
}

// Plaka sırasıyla uzmanlıklar. İlk iki ürün %20, diğerleri %12 üretim bonusu alır.
const SPECIALTIES = `pamuk narenciye misir iplik|ham_petrol fistik pamuk|sucuk yumurta kirectasi patates|kucukbas buyukbas bal|elma sogan seker|bugday alet yedek_parca elektronik mobilya|domates muz biber narenciye cicek|bakir_cevheri bal cay tomruk|zeytin zeytinyagi pamuk|peynir sut tavuk zeytin zeytinyagi|seramik cam tugla|bal kucukbas|bal ceviz kucukbas|tavuk tomruk kereste|yumurta sut kirectasi|yedek_parca iplik kumas giyim konserve kiraz|domates zeytin seramik balik konserve|arpa yumurta kirectasi|un tugla bugday yumurta alet|kumas iplik bakir uzum giyim|pamuk bugday pirinc ham_petrol|pirinc aycicegi yag peynir|uzum bakir_cevheri kirectasi balik|peynir bal bakir_cevheri|buyukbas bal peynir patates|beyaz_esya seramik bugday yumurta|fistik iplik kumas makarna plastik alet|findik tomruk balik|bakir_cevheri bal|kucukbas bal ceviz|celik narenciye zeytinyagi biber|cicek elma kozmetik kiraz|muz narenciye domates cam akaryakit|giyim kozmetik elektronik ilac|zeytinyagi zeytin uzum akaryakit yedek_parca giyim|peynir buyukbas bal|pastirma tomruk kereste mdf kucukbas mobilya|mobilya sucuk pastirma iplik|aycicegi yag peynir cam|bugday ceviz yedek_parca|plastik kimyasal yedek_parca akaryakit celik|bugday un arpa seker pancar alet|seramik komur cam|kayisi iplik|uzum elektronik beyaz_esya zeytin komur|iplik kumas biber komur|bugday uzum arpa|bal balik narenciye komur|buyukbas pancar kucukbas|patates uzum|patates elma cimento|findik bal cikolata|cay cay_paket balik|yedek_parca findik misir mobilya|misir pirinc yag ilac|fistik bal kucukbas|balik tomruk bal|celik kucukbas patates|aycicegi yag giyim kumas|uzum domates konserve|findik cay balik kereste|bal kucukbas|pamuk fistik misir bugday|deri iplik seramik|kucukbas peynir balik|bugday arpa seker yem|komur celik|misir peynir yem yedek_parca|kucukbas bal arpa|elma un makarna cikolata|akaryakit celik alet|ham_petrol akaryakit pamuk|komur ham_petrol kucukbas|tomruk tugla balik|peynir bal buyukbas|kayisi pamuk domates|cicek kimyasal elma|celik demir_cevheri|zeytin zeytinyagi uzum|misir celik yag|findik tomruk tavuk mobilya`.split('|');

const TOURISM: Record<number, number> = { 7: 1.0, 48: 0.9, 34: 0.8, 35: 0.6, 50: 0.7, 61: 0.45, 9: 0.45, 33: 0.3, 10: 0.3, 17: 0.3, 8: 0.25, 53: 0.25 };
const ENERGY: Record<string, number> = { Marmara: 1.08, Ege: 1.02, Akdeniz: 1.02, 'İç Anadolu': 1.0, Karadeniz: 0.94, 'Doğu Anadolu': 0.92, 'Güneydoğu Anadolu': 0.95 };
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const round2 = (x: number) => Math.round(x * 100) / 100;

const raw = JSON.parse(readFileSync(new URL('../data/provinces.json', import.meta.url), 'utf8')) as any[];

export const CITIES: Record<number, City> = Object.fromEntries(raw.map((p) => {
  const density = p.pop / p.area;
  const demand = clamp((p.pop / 1_000_000) ** 0.25, 0.55, 2.0);
  const bonuses: Record<string, number> = {};
  SPECIALTIES[p.id - 1].split(' ').forEach((id, i) => { if (PRODUCTS[id]) bonuses[id] = i < 2 ? 0.2 : 0.12; });
  const city: City = {
    id: p.id, name: p.name, pop: p.pop, area: p.area, lat: p.lat, lon: p.lon, coastal: p.coastal, region: p.region,
    landFactor: round2(clamp(0.5 + 0.5 * Math.log10(density / 10), 0.6, 2.2)),
    laborFactor: round2(clamp(0.8 + 0.2 * Math.log10(Math.max(density, 10) / 10), 0.8, 1.35)),
    energyFactor: ENERGY[p.region] ?? 1,
    demandFactor: round2(demand),
    rentFactor: round2(clamp(demand ** 1.4, 0.5, 2.4)),
    bonuses, tourism: TOURISM[p.id] ?? 0.05,
  };
  return [p.id, city];
}));

export const CITY_PATHS: Record<number, string> = Object.fromEntries(raw.map((p) => [p.id, p.path]));

/** Karayolu mesafesi tahmini (km): kuş uçuşu × 1,3. */
export function distanceKm(a: number, b: number): number {
  if (a === b) return 0;
  const x = CITIES[a], y = CITIES[b], rad = Math.PI / 180;
  const h = Math.sin(((y.lat - x.lat) * rad) / 2) ** 2 + Math.cos(x.lat * rad) * Math.cos(y.lat * rad) * Math.sin(((y.lon - x.lon) * rad) / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)) * 1.3);
}

/** Nakliye: ton-km başına 2 TL; liman kentleri arasında %10 indirim. Sonuç kuruş. */
export function transportCost(from: number, to: number, kg: number, factor = 1): number {
  const km = distanceKm(from, to);
  if (km === 0 || kg <= 0) return 0;
  const port = CITIES[from].coastal && CITIES[to].coastal ? 0.9 : 1;
  return Math.ceil((kg / 1000) * km * 2 * port * factor * 100);
}
export const travelDays = (from: number, to: number) => Math.ceil(distanceKm(from, to) / 600);
