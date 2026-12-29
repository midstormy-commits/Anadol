# Proje durumu (29 Aralık 2026)

Kaldığı yerden devam etmek için önce bu dosyayı ve [README.md](README.md) dosyasını oku.

## Çalışanlar (zorunlu ilk sürümün 18 maddesi)

1. Kayıt ve giriş
2. Oyuncu profili, başarı listesi, sıralamalar
3. 81 il, tıklanabilir harita
4. İl seçimi ve il bonusları
5. Başlangıç sermayesi (500.000 TL)
6. İşletme açma (20 dükkân türü), seviye, çalışan ücreti, basit reklam/marka
7. Ürün satın alma
8. Ürün satma
9. Stok, depo, bozulma, iller arası nakliye
10. Temel üretim
11. Tarım ve arazi, mevsim etkisi
12. Fabrika ve hayvancılık tesisleri, üretim zincirleri
13. Oyuncular arası ticaret: emir defteri ve tedarik sözleşmeleri
14. Arz-talebe göre değişen fiyatlar
15. Banka: vadeli mevduat, kredi, kredi puanı
16. Altın, gümüş, döviz, petrol (sanal), anlık ve limit emir
17. Finansal işlem geçmişi
18. Ana ekran ve grafikler

Ayrıca: otomasyon kuralları, çevrim dışı ilerleme (sınırlı), ekonomik olaylar ve haberler, vergiler,
para arzı dengeleme, WebSocket ile anlık yenileme.

## Doğrulananlar

- Tip denetimi ve 6 uçtan uca test (gömülü veritabanı ve PostgreSQL 16).
- Telefon boyutunda tarayıcı denemesi: kayıt, dükkân, alım, arazi, tesis, emir, mevduat, satış, harita.
- Yük denemesi: 500 yapay oyuncuyla bir oyun günü hesabı 3,7–7,2 sn (PostgreSQL, tek makine).
  Bu, eşzamanlı kullanıcı testi **değildir**. Binlerce oyuncu kapasitesi kanıtlanmadı.

## Yapılmayanlar

- Halka arz, borsa, şirket satın alma
- Oyuncu bankaları, holding, fonlar
- Uluslararası ithalat ve ihracat
- Enerji santralleri, gayrimenkul (inşaat, kira), turizm işletmeleri
- Ar-Ge, sigorta, açık artırma, ihaleler
- Mesajlaşma, arkadaşlık, ortaklık
- Günlük ve haftalık görevler
- Yapay zekâ şirketleri (toptancı ve hane halkı sistem hesabıdır)
- Sanal hükümet ve seçimler
- Ayrıntılı insan kaynakları, araç filosu
- Ses ve animasyonlar
- Gerçek dünya verisinden otomatik haber veya fiyat akışı
- Şifre sıfırlama, iki aşamalı giriş, yönetici paneli, otomatik yedekleme

## Bilinen sınırlar

- Tüm yazma işlemleri tek kilitten geçer. Basit ve güvenli, ama büyük oyuncu sayısında darboğaz olur.
- Çoklu hesap suistimali yalnızca kısmen engellenir (yeni hesap fiyat bandı ve istek sınırı).
- Denge yalnızca tablo hesabıyla ayarlandı; gerçek oyuncularla denenmedi. Ekmek, mama ve zeytinyağı
  üretimi toptancıya satışta yavaş kazandırır, oyuncu pazarında belirgin kârlıdır.

## Sıradaki mantıklı adımlar

1. Yayına alıp birkaç gerçek oyuncuyla denge denemesi
2. Şifre sıfırlama, yedekleme ve yönetici paneli
3. Borsa ve holding
4. Uluslararası ticaret ve enerji
