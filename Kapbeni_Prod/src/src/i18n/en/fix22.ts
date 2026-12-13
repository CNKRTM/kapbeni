// Übersetzungen Fix 22 (13.12.2026: „İlanlarımı indir“, kostenloser Export der eigenen İlanlar) – Englisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Servertexte aus api/src/routes/ilanDisaAktarim.js.
const s: Record<string, string> = {
  "İlanlarımı indir": "Download my listings",
  "İlanlarınızı istediğiniz zaman ücretsiz indirebilir ve başka platformlarda kullanabilirsiniz.": "You can download your listings free of charge at any time and use them on other platforms.",
  "ZIP dosyası: ilanlar.json, Excel için ilanlar.csv ve her ilan için kendi fotoğraflarınız (1200 px Kap Beni filigranlı, 480 px filigransız). Mesajlar, teklifler ve değerlendirmeler dahil değildir. Günde en fazla 3 kez.": "ZIP file: ilanlar.json, ilanlar.csv for Excel and your own photos for each listing (1200 px with Kap Beni watermark, 480 px without watermark). Messages, offers and reviews are not included. Up to 3 times a day.",
  "Hazırlanıyor…": "Preparing…",
  "Dosyayı indir": "Download file",
  "{n} ilan, {f} fotoğraf.": "{n} listings, {f} photos.",
  "Bağlantı {saat} saatine kadar geçerlidir, sonra dosya silinir.": "The link is valid until {saat}; after that the file is deleted.",
  "İndirme başlatılamadı.": "The download could not be started.",
  "Tekrar deneme: {saat}": "Try again from: {saat}",
  "Günlük indirme sınırına ulaştınız (24 saatte 3). Lütfen daha sonra tekrar deneyin.": "You have reached the daily limit (3 in 24 hours). Please try again later.",
  "İlanlarınız şu anda hazırlanamadı. Lütfen daha sonra tekrar deneyin.": "Your listings could not be prepared right now. Please try again later.",
  "İndirme bağlantısının süresi doldu. Lütfen Hesabım › İlanlarım bölümünden yeniden oluşturun.": "The download link has expired. Please create a new one under My account › My listings.",
  "İlanlarınız hazırlanıyor. Lütfen birkaç saniye sonra tekrar deneyin.": "Your listings are being prepared. Please try again in a few seconds.",
}
export default s
