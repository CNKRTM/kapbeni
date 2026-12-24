// Burak 24.12.2026: Firmenpakete (Anzeigen gleichzeitig), Sammel-Upload im Hintergrund. Schlüssel = türkischer Originaltext.
const s: Record<string, string> = {
  "Aynı anda {n} ilan": "{n} Anzeigen gleichzeitig",
  "İlan hakkın": "Deine Anzeigen",
  "{n} / {max} ilan yayında": "{n} von {max} Anzeigen online",
  "Paketin: {ad}. Bitiş: {tarih}": "Dein Paket: {ad}. Ende: {tarih}",
  "Paketin yok. Aynı anda {n} ilan ücretsiz.": "Du hast kein Paket. {n} Anzeigen gleichzeitig sind kostenlos.",
  "{tarih} tarihine kadar paket almazsan en eski {n} ilan duraklatılır. Hiçbir ilan silinmez.": "Wählst du bis zum {tarih} kein Paket, pausieren die ältesten {n} Anzeigen. Keine Anzeige wird gelöscht.",
  "{n} ilanın duraklatıldı. Daha büyük bir paket alınca hemen yayına döner.": "{n} Anzeigen sind pausiert. Mit einem größeren Paket sind sie sofort wieder online.",
  "{tarih} tarihinden itibaren paketsiz sınır: {n} ilan.": "Ab dem {tarih} gilt ohne Paket: {n} Anzeigen.",
  "Başlangıç döneminde her kurumsal hesap aynı anda {n} ilanı ücretsiz yayınlayabilir. Paketin ilan sayısı bu dönem bitince önem kazanır.": "In der Startphase kann jedes Firmenkonto {n} Anzeigen gleichzeitig kostenlos veröffentlichen. Die Anzeigenzahl des Pakets zählt erst nach dieser Phase.",
  "Paketsiz aynı anda {n} ilan ücretsiz.": "Ohne Paket sind {n} Anzeigen gleichzeitig kostenlos.",
  "Aynı anda en fazla {n} ilanın yayında olabilir. Daha fazlası için bir paket seçebilirsin.": "Du kannst höchstens {n} Anzeigen gleichzeitig online haben. Für mehr kannst du ein Paket wählen.",
  "Paketleri gör": "Pakete ansehen",
  "Sunucumuz şu an yoğun. Yükleme kendiliğinden devam eder.": "Unser Server ist gerade ausgelastet. Der Upload läuft von selbst weiter.",
  "Şu anda çok yoğunuz. Birkaç dakika sonra tekrar dene.": "Gerade ist sehr viel los. Versuche es in ein paar Minuten erneut.",
  "Ürünlerini arka planda sırayla ekliyoruz. Sayfayı kapatabilirsin; bitince bildirim göndeririz.": "Wir stellen deine Artikel im Hintergrund nacheinander ein. Du kannst die Seite schließen; wir melden uns, wenn alles fertig ist.",
}
export default s
