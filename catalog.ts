// Oyun kataloğu: ürünler, üretim reçeteleri, tesisler, dükkânlar, yatırım araçları.
// Para birimi: bu dosyada TL; motor içinde kuruş (tam sayı).

export interface Product { id: string; name: string; unit: string; base: number; kg: number; spoil: number; depth: number }

// [id, ad, birim, temel fiyat TL, birim ağırlık kg, günlük bozulma oranı]
const P: [string, string, string, number, number, number][] = [
  ['bugday','Buğday','kg',10,1,0.001], ['arpa','Arpa','kg',8,1,0.001], ['misir','Mısır','kg',9,1,0.002],
  ['pirinc','Pirinç','kg',45,1,0.001], ['pamuk','Pamuk','kg',35,1,0], ['aycicegi','Ayçiçeği','kg',20,1,0.002],
  ['pancar','Şeker pancarı','kg',3,1,0.01], ['patates','Patates','kg',12,1,0.008], ['domates','Domates','kg',20,1,0.05],
  ['biber','Biber','kg',30,1,0.05], ['sogan','Soğan','kg',10,1,0.008], ['findik','Fındık','kg',150,1,0.001],
  ['zeytin','Zeytin','kg',60,1,0.004], ['uzum','Üzüm','kg',35,1,0.04], ['cay','Yaş çay','kg',20,1,0.06],
  ['elma','Elma','kg',25,1,0.01], ['kiraz','Kiraz','kg',80,1,0.06], ['ceviz','Ceviz','kg',200,1,0.001],
  ['fistik','Antep fıstığı','kg',450,1,0.001], ['narenciye','Narenciye','kg',20,1,0.015], ['muz','Muz','kg',40,1,0.04],
  ['kayisi','Kayısı','kg',60,1,0.04], ['cicek','Çiçek','demet',80,0.5,0.1],
  ['buyukbas','Büyükbaş hayvan','baş',40000,500,0], ['kucukbas','Küçükbaş hayvan','baş',5000,50,0],
  ['tavuk','Canlı tavuk','adet',110,2,0], ['yumurta','Yumurta','adet',5,0.06,0.02], ['sut','Süt','lt',25,1,0.1],
  ['bal','Bal','kg',400,1,0], ['balik','Balık','kg',250,1,0.1],
  ['tomruk','Tomruk','m³',3000,700,0], ['demir_cevheri','Demir cevheri','ton',3000,1000,0],
  ['bakir_cevheri','Bakır cevheri','ton',6000,1000,0], ['kirectasi','Kireçtaşı','ton',500,1000,0],
  ['kum','Silis kumu','ton',400,1000,0], ['komur','Kömür','ton',4000,1000,0], ['ham_petrol','Ham petrol','varil',3000,140,0],
  ['kahve_cekirdegi','Kahve çekirdeği','kg',600,1,0.001],
  ['un','Un','kg',28,1,0.003], ['yem','Hayvan yemi','kg',18,1,0.002], ['seker','Şeker','kg',45,1,0],
  ['yag','Ayçiçek yağı','lt',110,1,0.001], ['zeytinyagi','Zeytinyağı','lt',600,1,0.001],
  ['et','Kırmızı et','kg',350,1,0.08], ['tavuk_eti','Tavuk eti','kg',130,1,0.09], ['deri','Ham deri','adet',1500,30,0.005],
  ['peynir','Peynir','kg',320,1,0.02], ['yogurt','Yoğurt','kg',60,1,0.04],
  ['iplik','İplik','kg',100,1,0], ['kumas','Kumaş','m',60,0.3,0], ['kereste','Kereste','m³',9500,600,0],
  ['mdf','MDF levha','adet',650,30,0], ['celik','Çelik','ton',18000,1000,0], ['bakir','Bakır','kg',400,1,0],
  ['cimento','Çimento','ton',3000,1000,0.002], ['plastik','Plastik','kg',65,1,0], ['kimyasal','Sanayi kimyasalı','kg',80,1,0.001],
  ['cam','Cam','m²',150,12,0], ['tugla','Tuğla','adet',5,2.5,0], ['seramik','Seramik','m²',300,18,0],
  ['akaryakit','Akaryakıt','lt',50,0.85,0],
  ['ekmek','Ekmek','adet',14,0.3,0.15], ['pasta','Pastane ürünü','adet',100,0.5,0.1], ['makarna','Makarna','kg',60,1,0],
  ['sucuk','Sucuk','kg',800,1,0.01], ['pastirma','Pastırma','kg',1200,1,0.008], ['cikolata','Çikolata','kg',180,1,0.003],
  ['konserve','Konserve','adet',50,1,0], ['icecek','Meyve suyu','lt',45,1,0.002], ['cay_paket','Paket çay','kg',250,1,0],
  ['giyim','Hazır giyim','adet',350,0.5,0], ['ayakkabi','Ayakkabı','çift',600,1,0], ['mobilya','Mobilya','adet',4500,50,0],
  ['elektronik','Elektronik cihaz','adet',1400,1,0], ['beyaz_esya','Beyaz eşya','adet',7000,60,0],
  ['kozmetik','Kozmetik','adet',220,0.3,0.001], ['temizlik','Temizlik ürünü','adet',110,1,0],
  ['ilac','Sağlık ürünü','adet',160,0.2,0.002], ['yedek_parca','Yedek parça','adet',700,3,0],
  ['alet','El aleti','adet',220,1,0], ['mama','Evcil hayvan maması','kg',90,1,0.002],
  ['yemek','Yemek porsiyonu','porsiyon',220,0.5,0.5], ['kahve','Kahve','fincan',80,0.3,0.5],
];

export const PRODUCTS: Record<string, Product> = Object.fromEntries(
  P.map(([id, name, unit, base, kg, spoil]) => [id, { id, name, unit, base, kg, spoil, depth: Math.max(50, Math.round(3_000_000 / base)) }]),
);
/** Dükkân mutfağında hazırlanır; pazarda alınıp satılamaz. */
export const MENU: Record<string, { per: number; inputs: Record<string, number> }> = {
  yemek: { per: 10, inputs: { et: 2, domates: 2, ekmek: 10, yag: 1 } },
  kahve: { per: 20, inputs: { kahve_cekirdegi: 1, sut: 4 } },
};
export const TRADABLE = Object.keys(PRODUCTS).filter((id) => !MENU[id]);

export interface Recipe { id: string; name: string; inputs: Record<string, number>; outputs: Record<string, number>; cycle: number }
const r = (id: string, name: string, inputs: Record<string, number>, outputs: Record<string, number>, cycle = 1): Recipe => ({ id, name, inputs, outputs, cycle });
const crop = (p: string, cycle: number) => r(p, PRODUCTS[p].name, {}, { [p]: 1 }, cycle);

export type LandType = 'tarim' | 'orman' | 'sanayi' | 'maden';
export const LAND: Record<LandType, { name: string; price: number }> = {
  tarim: { name: 'Tarım arazisi', price: 4000 }, orman: { name: 'Orman arazisi', price: 3000 },
  sanayi: { name: 'Sanayi arazisi', price: 6000 }, maden: { name: 'Maden sahası', price: 12000 },
};

export interface FacilityType {
  id: string; name: string; group: 'tarım' | 'hayvancılık' | 'doğal kaynak' | 'fabrika';
  land: LandType; area: number; cost: number; workers: number; energy: number;
  /** seviye 1'de günlük üretim değeri (temel fiyatla, TL) */
  throughput: number; recipes: Recipe[]; outdoor?: boolean;
}
const f = (id: string, name: string, group: FacilityType['group'], land: LandType, area: number, cost: number, workers: number,
  energy: number, throughput: number, recipes: Recipe[], outdoor = false): FacilityType =>
  ({ id, name, group, land, area, cost, workers, energy, throughput, recipes, outdoor });

export const FACILITIES: Record<string, FacilityType> = Object.fromEntries([
  f('tarla','Tarla','tarım','tarim',40,80000,4,50,22000,[crop('bugday',5),crop('arpa',5),crop('misir',6),crop('pirinc',6),crop('pamuk',6),crop('aycicegi',5),crop('pancar',6),crop('patates',4),crop('sogan',4),crop('cay',3)],true),
  f('bahce','Meyve bahçesi','tarım','tarim',30,120000,5,50,26000,[crop('findik',8),crop('zeytin',8),crop('uzum',6),crop('elma',6),crop('kiraz',5),crop('ceviz',8),crop('fistik',8),crop('narenciye',6),crop('kayisi',6)],true),
  f('sera','Sera','tarım','tarim',10,250000,8,400,42000,[crop('domates',3),crop('biber',3),crop('muz',6),crop('cicek',3)]),
  f('buyukbas_ciftligi','Büyükbaş çiftliği','hayvancılık','tarim',20,300000,6,150,60000,[r('sut','Süt',{yem:400},{sut:1000}),r('besi','Besi (hayvan)',{yem:1000},{buyukbas:1})]),
  f('kucukbas_ciftligi','Küçükbaş çiftliği','hayvancılık','tarim',20,180000,4,60,32000,[r('kucukbas','Küçükbaş',{yem:120},{kucukbas:1}),r('sut_koyun','Süt',{yem:40},{sut:100})]),
  f('tavuk_ciftligi','Tavuk çiftliği','hayvancılık','tarim',8,160000,4,200,30000,[r('yumurta','Yumurta',{yem:100},{yumurta:1000}),r('tavuk','Et tavuğu',{yem:250},{tavuk:100})]),
  f('arilik','Arılık','hayvancılık','tarim',5,110000,2,10,12000,[r('bal','Bal',{},{bal:1})],true),
  f('balik_ciftligi','Balık çiftliği','hayvancılık','tarim',10,220000,5,200,40000,[r('balik','Balık',{yem:3},{balik:1})]),
  f('orman_isletmesi','Orman işletmesi','doğal kaynak','orman',50,150000,6,80,36000,[r('tomruk','Tomruk',{},{tomruk:1})]),
  f('maden_ocagi','Maden ocağı','doğal kaynak','maden',20,450000,10,700,60000,[r('demir_cevheri','Demir cevheri',{},{demir_cevheri:1}),r('bakir_cevheri','Bakır cevheri',{},{bakir_cevheri:1}),r('kirectasi','Kireçtaşı',{},{kirectasi:1}),r('kum','Silis kumu',{},{kum:1}),r('komur','Kömür',{},{komur:1}),r('ham_petrol','Ham petrol',{},{ham_petrol:1})]),
  f('degirmen','Un ve yem fabrikası','fabrika','sanayi',5,250000,6,400,60000,[r('un','Un',{bugday:13},{un:10}),r('yem_misir','Yem (mısırdan)',{misir:1},{yem:1}),r('yem_arpa','Yem (arpadan)',{arpa:1},{yem:1})]),
  f('et_tesisi','Kesim ve et işleme','fabrika','sanayi',5,400000,8,500,110000,[r('dana','Büyükbaş kesim',{buyukbas:1},{et:250,deri:1}),r('kuzu','Küçükbaş kesim',{kucukbas:4},{et:100,deri:1}),r('pilic','Tavuk kesim',{tavuk:1},{tavuk_eti:2})]),
  f('sarkuteri','Sucuk-pastırma imalathanesi','fabrika','sanayi',4,300000,7,300,90000,[r('sucuk','Sucuk',{et:11},{sucuk:10}),r('pastirma','Pastırma',{et:3},{pastirma:2})]),
  f('sut_tesisi','Süt ürünleri tesisi','fabrika','sanayi',5,300000,7,400,70000,[r('peynir','Peynir',{sut:6},{peynir:1}),r('yogurt','Yoğurt',{sut:6},{yogurt:5})]),
  f('unlu_mamul','Ekmek ve unlu mamul fabrikası','fabrika','sanayi',4,220000,7,500,55000,[r('ekmek','Ekmek',{un:1},{ekmek:4}),r('pasta','Pastane ürünü',{un:3,seker:2,yumurta:30},{pasta:10}),r('makarna','Makarna',{un:1},{makarna:1})]),
  f('gida_fabrikasi','Gıda fabrikası','fabrika','sanayi',6,450000,10,700,90000,[r('seker','Şeker',{pancar:7},{seker:1}),r('yag','Ayçiçek yağı',{aycicegi:5},{yag:2}),r('zeytinyagi','Zeytinyağı',{zeytin:5},{zeytinyagi:1}),r('konserve','Konserve',{domates:1},{konserve:1}),r('meyve_suyu','Meyve suyu',{narenciye:1},{icecek:1}),r('cay','Paket çay',{cay:5},{cay_paket:1}),r('cikolata','Çikolata',{findik:2,seker:4,sut:5},{cikolata:10}),r('mama','Evcil hayvan maması',{tavuk_eti:3,misir:7},{mama:10})]),
  f('tekstil_fabrikasi','İplik ve dokuma fabrikası','fabrika','sanayi',8,500000,12,900,90000,[r('iplik','İplik',{pamuk:6},{iplik:5}),r('kumas','Kumaş',{iplik:1},{kumas:4})]),
  f('konfeksiyon','Konfeksiyon ve ayakkabı atölyesi','fabrika','sanayi',5,350000,14,400,95000,[r('giyim','Hazır giyim',{kumas:2},{giyim:1}),r('ayakkabi','Ayakkabı',{deri:1,plastik:4},{ayakkabi:8})]),
  f('ahsap_fabrikasi','Kereste ve MDF fabrikası','fabrika','sanayi',8,400000,9,800,95000,[r('kereste','Kereste',{tomruk:3},{kereste:2}),r('mdf','MDF',{tomruk:1},{mdf:10})]),
  f('mobilya_fabrikasi','Mobilya fabrikası','fabrika','sanayi',8,550000,14,600,120000,[r('mobilya','Mobilya',{kereste:1,mdf:10,kumas:5},{mobilya:10})]),
  f('metal_fabrikasi','Demir-çelik ve bakır tesisi','fabrika','sanayi',15,1200000,20,2500,220000,[r('celik','Çelik',{demir_cevheri:8,komur:3},{celik:5}),r('bakir','Bakır',{bakir_cevheri:5,komur:1},{bakir:200})]),
  f('yapi_fabrikasi','Yapı malzemeleri fabrikası','fabrika','sanayi',12,700000,14,1800,140000,[r('cimento','Çimento',{kirectasi:15,komur:1},{cimento:10}),r('cam','Cam',{kum:5,komur:1},{cam:150}),r('tugla','Tuğla',{kum:10,komur:1},{tugla:4000}),r('seramik','Seramik',{kum:10,komur:3},{seramik:120})]),
  f('petrokimya','Rafineri ve petrokimya','fabrika','sanayi',20,1500000,20,2500,260000,[r('akaryakit','Akaryakıt',{ham_petrol:1},{akaryakit:130}),r('plastik','Plastik',{ham_petrol:1},{plastik:100}),r('kimyasal','Kimyasal',{ham_petrol:1},{kimyasal:80})]),
  f('kimya_urunleri','Tüketim kimyası tesisi','fabrika','sanayi',5,400000,9,500,90000,[r('kozmetik','Kozmetik',{kimyasal:4,cicek:6,zeytinyagi:1},{kozmetik:20}),r('temizlik','Temizlik ürünü',{kimyasal:3},{temizlik:5}),r('ilac','Sağlık ürünü',{kimyasal:10,bal:1},{ilac:20})]),
  f('elektronik_fabrikasi','Elektronik ve beyaz eşya fabrikası','fabrika','sanayi',10,900000,18,1200,200000,[r('elektronik','Elektronik cihaz',{bakir:5,plastik:5,cam:1},{elektronik:5}),r('beyaz_esya','Beyaz eşya',{celik:3,plastik:500,bakir:100},{beyaz_esya:50})]),
  f('makine_fabrikasi','Makine ve yedek parça fabrikası','fabrika','sanayi',8,600000,14,1100,140000,[r('yedek_parca','Yedek parça',{celik:1,plastik:100},{yedek_parca:100}),r('alet','El aleti',{celik:3,kereste:2},{alet:800})]),
].map((x) => [x.id, x]));

export interface ShopType {
  id: string; name: string; cost: number; rent: number; staff: number; storage: number; revenue: number; kdv: number;
  sells: Record<string, number>;
}
const s = (id: string, name: string, cost: number, rent: number, staff: number, storage: number, revenue: number, sells: Record<string, number>, kdv = 0.1): ShopType =>
  ({ id, name, cost, rent, staff, storage, revenue, sells, kdv });

export const SHOPS: Record<string, ShopType> = Object.fromEntries([
  s('kasap','Kasap',150000,900,3,3000,35000,{et:0.55,sucuk:0.2,pastirma:0.1,tavuk_eti:0.15}),
  s('market','Market',350000,2500,8,20000,80000,{un:0.07,makarna:0.08,seker:0.08,yag:0.12,peynir:0.15,yogurt:0.08,yumurta:0.1,konserve:0.07,icecek:0.08,cay_paket:0.09,temizlik:0.08}),
  s('bakkal','Bakkal',90000,500,2,3000,20000,{ekmek:0.3,sut:0.15,yumurta:0.2,cay_paket:0.15,seker:0.1,icecek:0.1}),
  s('manav','Manav',80000,500,2,4000,18000,{domates:0.2,biber:0.1,patates:0.15,sogan:0.1,elma:0.1,narenciye:0.1,muz:0.1,uzum:0.05,kiraz:0.05,kayisi:0.05}),
  s('cicekci','Çiçekçi',70000,500,2,1000,15000,{cicek:1}),
  s('firin','Fırın',130000,700,4,3000,26000,{ekmek:0.85,pasta:0.15}),
  s('pastane','Pastane',180000,1000,4,2000,30000,{pasta:0.6,cikolata:0.4}),
  s('restoran','Restoran',300000,1800,8,4000,60000,{yemek:1}),
  s('kafe','Kafe',180000,1200,4,2000,32000,{kahve:0.6,pasta:0.4}),
  s('giyim','Giyim mağazası',260000,1800,4,4000,48000,{giyim:1}),
  s('ayakkabi','Ayakkabı mağazası',230000,1600,3,3000,42000,{ayakkabi:1}),
  s('elektronik','Elektronik mağazası',600000,3000,5,8000,110000,{elektronik:0.65,beyaz_esya:0.35},0.18),
  s('mobilya','Mobilya mağazası',500000,3000,5,30000,90000,{mobilya:1}),
  s('kozmetik','Kozmetik mağazası',200000,1400,3,1500,38000,{kozmetik:0.8,temizlik:0.2},0.18),
  s('yapi','Yapı malzemeleri dükkânı',350000,2000,4,100000,70000,{cimento:0.35,tugla:0.2,seramik:0.25,cam:0.2},0.18),
  s('eczane','Sağlık ürünleri (sanal eczane)',220000,1500,3,1000,40000,{ilac:0.8,kozmetik:0.2}),
  s('otoparca','Otomotiv yedek parça',280000,1600,3,8000,52000,{yedek_parca:1},0.18),
  s('akaryakit','Akaryakıt istasyonu',700000,3500,6,60000,130000,{akaryakit:1},0.18),
  s('hirdavat','Hırdavatçı',140000,900,2,8000,28000,{alet:0.75,cimento:0.25},0.18),
  s('petshop','Petshop',130000,900,2,3000,24000,{mama:1},0.18),
].map((x) => [x.id, x]));

export const ASSETS: Record<string, { id: string; name: string; unit: string; base: number; depth: number; sigma: number }> = {
  altin: { id: 'altin', name: 'Altın', unit: 'gr', base: 6000, depth: 40000, sigma: 0.008 },
  gumus: { id: 'gumus', name: 'Gümüş', unit: 'gr', base: 90, depth: 800000, sigma: 0.015 },
  dolar: { id: 'dolar', name: 'Dolar', unit: 'USD', base: 45, depth: 2000000, sigma: 0.004 },
  euro: { id: 'euro', name: 'Euro', unit: 'EUR', base: 52, depth: 1500000, sigma: 0.004 },
  petrol: { id: 'petrol', name: 'Petrol', unit: 'varil', base: 3000, depth: 50000, sigma: 0.018 },
};

/** Depo seviyesi başına ek kapasite (kg) ve maliyet (TL). */
export const WAREHOUSE = { capacity: 100000, cost: 120000, upkeep: 200 };
export const STARTING_CASH = 500000;
export const BASE_STORAGE = 5000;
export const DAILY_WAGE = 900;
export const KWH_PRICE = 4;
