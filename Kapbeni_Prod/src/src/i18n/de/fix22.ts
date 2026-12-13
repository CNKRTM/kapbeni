// Übersetzungen Fix 22 (13.12.2026: „İlanlarımı indir“, kostenloser Export der eigenen İlanlar) – Deutsch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Servertexte aus api/src/routes/ilanDisaAktarim.js.
const s: Record<string, string> = {
  "İlanlarımı indir": "Meine Anzeigen herunterladen",
  "İlanlarınızı istediğiniz zaman ücretsiz indirebilir ve başka platformlarda kullanabilirsiniz.": "Du kannst deine Anzeigen jederzeit kostenlos herunterladen und auf anderen Plattformen verwenden.",
  "ZIP dosyası: ilanlar.json, Excel için ilanlar.csv ve her ilan için kendi fotoğraflarınız (1200 px Kap Beni filigranlı, 480 px filigransız). Mesajlar, teklifler ve değerlendirmeler dahil değildir. Günde en fazla 3 kez.": "ZIP-Datei: ilanlar.json, ilanlar.csv für Excel und für jede Anzeige deine eigenen Fotos (1200 px mit Kap-Beni-Wasserzeichen, 480 px ohne Wasserzeichen). Nachrichten, Angebote und Bewertungen sind nicht enthalten. Höchstens 3-mal pro Tag.",
  "Hazırlanıyor…": "Wird vorbereitet …",
  "Dosyayı indir": "Datei herunterladen",
  "{n} ilan, {f} fotoğraf.": "{n} Anzeigen, {f} Fotos.",
  "Bağlantı {saat} saatine kadar geçerlidir, sonra dosya silinir.": "Der Link gilt bis {saat} Uhr, danach wird die Datei gelöscht.",
  "İndirme başlatılamadı.": "Der Download konnte nicht gestartet werden.",
  "Tekrar deneme: {saat}": "Erneut möglich: {saat}",
  "Günlük indirme sınırına ulaştınız (24 saatte 3). Lütfen daha sonra tekrar deneyin.": "Du hast das Tageslimit erreicht (3 in 24 Stunden). Bitte versuche es später erneut.",
  "İlanlarınız şu anda hazırlanamadı. Lütfen daha sonra tekrar deneyin.": "Deine Anzeigen konnten gerade nicht vorbereitet werden. Bitte versuche es später erneut.",
  "İndirme bağlantısının süresi doldu. Lütfen Hesabım › İlanlarım bölümünden yeniden oluşturun.": "Der Download-Link ist abgelaufen. Bitte erstelle ihn unter Mein Konto › Meine Anzeigen neu.",
  "İlanlarınız hazırlanıyor. Lütfen birkaç saniye sonra tekrar deneyin.": "Deine Anzeigen werden vorbereitet. Bitte versuche es in ein paar Sekunden erneut.",
}
export default s
