// Übersetzungen Fix 24 (13.12.2026: Cayma hakkı / İade talebi für Pakete) – Deutsch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Quellen: components/CaymaOnay.tsx, components/IadeTalepSheet.tsx,
// pages/Dashboard.tsx, components/SuperKasse.tsx, Servermeldungen api/src/lib/caymaHakki.js und routes/odeme.js.
const s: Record<string, string> = {
  "Hizmetin hemen başlamasını onaylıyorum; başladıktan sonra cayma hakkımın olmadığını biliyorum.": "Ich stimme zu, dass die Leistung sofort beginnt; mir ist bekannt, dass ich nach dem Beginn kein Widerrufsrecht habe.",
  "İade ve Cayma Koşulları": "Rückerstattungs- und Widerrufsbedingungen",
  "Satın alma için hizmetin hemen başlamasını onaylamalısın.": "Für den Kauf musst du zustimmen, dass die Leistung sofort beginnt.",
  "İade talep et": "Rückerstattung beantragen",
  "İade talebin alındı": "Dein Erstattungsantrag ist eingegangen",
  "Talebin işleme alınır. Durumu Siparişlerim bölümünde görebilirsin; onaylanırsa {tutar} ödemede kullandığın karta iade edilir.": "Dein Antrag wird bearbeitet. Den Stand siehst du unter „Meine Bestellungen“; wird er bestätigt, werden {tutar} auf die Karte erstattet, mit der du bezahlt hast.",
  "Bu paket henüz başlamadığı için ödediğin tutarın tamamı iade edilir. Kesinti yapılmaz.": "Da dieses Paket noch nicht begonnen hat, wird der volle bezahlte Betrag erstattet. Es wird nichts abgezogen.",
  "İade yapıldığında paket hakların kullanım dışı kalır.": "Mit der Erstattung werden deine Paketrechte deaktiviert.",
  "Bu sipariş için iade talep ediyorum.": "Ich beantrage die Rückerstattung für diese Bestellung.",
  "İade talebi gönderilemedi": "Erstattungsantrag konnte nicht gesendet werden",
  "Talebi gönder": "Antrag senden",
  "İade talebi alındı": "Erstattungsantrag eingegangen",
  "İade talebi onaylandı": "Erstattungsantrag bestätigt",
  "İade talebi reddedildi": "Erstattungsantrag abgelehnt",
  "İade talebi için onay gerekli": "Für den Erstattungsantrag ist eine Bestätigung nötig",
  "Bu sipariş için zaten bir iade talebin var.": "Für diese Bestellung gibt es bereits einen Erstattungsantrag.",
  "Bu sipariş zaten iade edildi veya iade işlemi sürüyor.": "Diese Bestellung wurde bereits erstattet oder die Erstattung läuft.",
  "Yalnız ödenmiş siparişler için iade talep edilebilir.": "Eine Rückerstattung kann nur für bezahlte Bestellungen beantragt werden.",
  "Bu sipariş için iade edilecek tutar yok.": "Für diese Bestellung gibt es keinen zu erstattenden Betrag.",
  "İade talebi süresi (14 gün) doldu.": "Die Frist für den Erstattungsantrag (14 Tage) ist abgelaufen.",
  "Hizmet başladığı için bu sipariş iade edilemez.": "Da die Leistung bereits begonnen hat, kann diese Bestellung nicht erstattet werden.",
  "İade talep edilemiyor": "Rückerstattung kann nicht beantragt werden",
}
export default s
