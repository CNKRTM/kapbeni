// Übersetzungen Fix 24 (13.12.2026: Cayma hakkı / İade talebi für Pakete) – Englisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Quellen: components/CaymaOnay.tsx, components/IadeTalepSheet.tsx,
// pages/Dashboard.tsx, components/SuperKasse.tsx, Servermeldungen api/src/lib/caymaHakki.js und routes/odeme.js.
const s: Record<string, string> = {
  "Hizmetin hemen başlamasını onaylıyorum; başladıktan sonra cayma hakkımın olmadığını biliyorum.": "I agree that the service starts immediately; I understand that I have no right of withdrawal once it has started.",
  "İade ve Cayma Koşulları": "Refund and Withdrawal Terms",
  "Satın alma için hizmetin hemen başlamasını onaylamalısın.": "To buy, you must agree that the service starts immediately.",
  "İade talep et": "Request a refund",
  "İade talebin alındı": "Your refund request has been received",
  "Talebin işleme alınır. Durumu Siparişlerim bölümünde görebilirsin; onaylanırsa {tutar} ödemede kullandığın karta iade edilir.": "Your request is being processed. You can see its status under My orders; if it is approved, {tutar} will be refunded to the card you paid with.",
  "Bu paket henüz başlamadığı için ödediğin tutarın tamamı iade edilir. Kesinti yapılmaz.": "Since this package has not started yet, the full amount you paid will be refunded. Nothing is deducted.",
  "İade yapıldığında paket hakların kullanım dışı kalır.": "When the refund is made, your package rights are deactivated.",
  "Bu sipariş için iade talep ediyorum.": "I request a refund for this order.",
  "İade talebi gönderilemedi": "The refund request could not be sent",
  "Talebi gönder": "Send request",
  "İade talebi alındı": "Refund request received",
  "İade talebi onaylandı": "Refund request approved",
  "İade talebi reddedildi": "Refund request rejected",
  "İade talebi için onay gerekli": "Confirmation is required for the refund request",
  "Bu sipariş için zaten bir iade talebin var.": "You already have a refund request for this order.",
  "Bu sipariş zaten iade edildi veya iade işlemi sürüyor.": "This order has already been refunded or a refund is in progress.",
  "Yalnız ödenmiş siparişler için iade talep edilebilir.": "A refund can only be requested for paid orders.",
  "Bu sipariş için iade edilecek tutar yok.": "There is no amount to refund for this order.",
  "İade talebi süresi (14 gün) doldu.": "The period for a refund request (14 days) has expired.",
  "Hizmet başladığı için bu sipariş iade edilemez.": "This order cannot be refunded because the service has already started.",
  "İade talep edilemiyor": "A refund cannot be requested",
}
export default s
