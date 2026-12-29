# Anadolu Ticaret

81 ilde geçen, çok oyunculu ekonomi, ticaret, üretim ve finans simülasyonu (ilk sürüm).
Neyin yapıldığı ve neyin yapılmadığı: [DURUM.md](DURUM.md)

## Teknolojiler

| Katman | Kullanılan |
|---|---|
| Sunucu | Node.js 22, TypeScript (tsx), Express 5, ws (WebSocket), zod |
| Veritabanı | PostgreSQL (`DATABASE_URL`), yoksa gömülü PostgreSQL (PGlite) |
| Arayüz | React 19 + Vite, mobil öncelikli, ek grafik kütüphanesi yok |

Redis ve NestJS kullanılmadı; bu ölçekte gerekmiyorlar.

## Bilgisayarda çalıştırma

Node.js 20 veya üstü gerekir.

```bash
npm ci
npm run build
npm start          # http://localhost:3000
```

Ayar vermezsen veriler `.data/` klasörüne yazılır. Sunucuyu bir kez durdurup açtığında kalır.

## Ayarlar (ortam değişkenleri)

| Değişken | Varsayılan | Anlamı |
|---|---|---|
| `DATABASE_URL` | yok | PostgreSQL bağlantısı. Gerçek kullanımda ver. |
| `PORT` | 3000 | Sunucu portu |
| `NODE_ENV` | yok | `production` olursa oturum çerezi yalnızca HTTPS ile çalışır |
| `GAME_DAY_SECONDS` | 600 | Bir oyun gününün gerçek süresi (sn) |
| `OFFLINE_HOURS` | 72 | Bu süre girmeyen oyuncunun işletmeleri duraklar |
| `DATA_DIR` | `.data` | Gömülü veritabanı klasörü |

## İnternete açma (telefondan yapılabilir)

Oyunun çalışması için bir sunucu gerekir. Denemek için ücretsiz bir yol (Aralık 2026 koşulları):

1. **Veritabanı:** [neon.com](https://neon.com) üzerinde ücretsiz proje aç, bağlantı adresini kopyala.
2. **Kod:** Bu klasörü GitHub'da bir depoya yükle.
3. **Sunucu:** [render.com](https://render.com) → New → Blueprint → depoyu seç.
   `render.yaml` ayarları hazır getirir; `DATABASE_URL` sorulunca Neon adresini yapıştır.

Ücretsiz planın sınırları:

- Render, 15 dakika istek almayan sunucuyu uyutur. İlk açılış yaklaşık bir dakika sürebilir.
- Sunucu uyurken oyun saati durur; uyanınca en fazla 6 oyun günü telafi edilir.
- Render'ın ücretsiz veritabanı 30 gün sonra sona erdiği için Neon önerilir.

Sürekli açık bir dünya için ücretli (her zaman açık) sunucu gerekir.
Docker kullanan bir yer için `Dockerfile` de hazır.

**Yedek:** Kod içinde otomatik yedekleme yok. Veritabanı sağlayıcısının yedeğini aç veya düzenli `pg_dump` al.

## Test

```bash
npm run typecheck
npm test                                          # gömülü veritabanı
TEST_DATABASE_URL=postgres://... npm test         # boş bir PostgreSQL veritabanı
npx tsx scripts/balance.ts                        # tesis ve dükkân kârlılık tablosu
DATABASE_URL=postgres://... npx tsx scripts/load-test.ts   # yalnızca BOŞ veritabanında
```

## Klasörler

```
server/   API, ekonomi motoru (sim.ts), piyasa (market.ts), şema
client/   React arayüzü
data/     81 il verisi ve harita yolları
test/     uçtan uca testler
scripts/  denge tablosu ve yük testi
```

## Ekonomi ve güvenlik temelleri

- Para tam sayı (kuruş) tutulur; her hareket çift taraflı muhasebe defterine yazılır.
- Bütün hesaplar sunucudadır. Yazma işlemleri tek kilit altında, atomiktir; çift harcama engellenir.
- Şifreler scrypt ile saklanır; HttpOnly çerez, CSRF başlığı, istek sınırı, denetim kaydı vardır.
- Yeni hesaplar (ilk 72 saat) piyasa fiyatından çok uzak emir veremez.

## Veri kaynakları

- İl verileri: [ubeydeozdmr/turkiye-api](https://github.com/ubeydeozdmr/turkiye-api) (MIT)
- Harita çizimleri: [turkey-map-react](https://www.npmjs.com/package/turkey-map-react) (MIT)

Lisans metinleri `data/` klasöründedir. İl uzmanlıkları ve oyun fiyatları oyun dengesi için
belirlenmiş yaklaşık değerlerdir; resmî istatistik veya güncel piyasa verisi değildir.
