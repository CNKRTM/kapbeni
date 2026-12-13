// Übersetzungen Fix 24 (13.12.2026: Cayma hakkı / İade talebi für Pakete) – Aserbaidschanisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Quellen: components/CaymaOnay.tsx, components/IadeTalepSheet.tsx,
// pages/Dashboard.tsx, components/SuperKasse.tsx, Servermeldungen api/src/lib/caymaHakki.js und routes/odeme.js.
const s: Record<string, string> = {
  "Hizmetin hemen başlamasını onaylıyorum; başladıktan sonra cayma hakkımın olmadığını biliyorum.": "Xidmətin dərhal başlamasını təsdiq edirəm; başladıqdan sonra imtina hüququmun olmadığını bilirəm.",
  "İade ve Cayma Koşulları": "Geri qaytarma və imtina şərtləri",
  "Satın alma için hizmetin hemen başlamasını onaylamalısın.": "Alış üçün xidmətin dərhal başlamasını təsdiq etməlisən.",
  "İade talep et": "Geri qaytarma tələb et",
  "İade talebin alındı": "Geri qaytarma tələbin qəbul edildi",
  "Talebin işleme alınır. Durumu Siparişlerim bölümünde görebilirsin; onaylanırsa {tutar} ödemede kullandığın karta iade edilir.": "Tələbin emal olunur. Vəziyyəti Sifarişlərim bölməsində görə bilərsən; təsdiqlənərsə, {tutar} ödəniş etdiyin karta qaytarılır.",
  "Bu paket henüz başlamadığı için ödediğin tutarın tamamı iade edilir. Kesinti yapılmaz.": "Bu paket hələ başlamadığı üçün ödədiyin məbləğin hamısı qaytarılır. Heç nə tutulmur.",
  "İade yapıldığında paket hakların kullanım dışı kalır.": "Geri qaytarma edildikdə paket hüquqların deaktiv olur.",
  "Bu sipariş için iade talep ediyorum.": "Bu sifariş üçün geri qaytarma tələb edirəm.",
  "İade talebi gönderilemedi": "Geri qaytarma tələbi göndərilmədi",
  "Talebi gönder": "Tələbi göndər",
  "İade talebi alındı": "Geri qaytarma tələbi qəbul edildi",
  "İade talebi onaylandı": "Geri qaytarma tələbi təsdiqləndi",
  "İade talebi reddedildi": "Geri qaytarma tələbi rədd edildi",
  "İade talebi için onay gerekli": "Geri qaytarma tələbi üçün təsdiq lazımdır",
  "Bu sipariş için zaten bir iade talebin var.": "Bu sifariş üçün artıq geri qaytarma tələbin var.",
  "Bu sipariş zaten iade edildi veya iade işlemi sürüyor.": "Bu sifariş artıq geri qaytarılıb və ya geri qaytarma davam edir.",
  "Yalnız ödenmiş siparişler için iade talep edilebilir.": "Geri qaytarma yalnız ödənilmiş sifarişlər üçün tələb edilə bilər.",
  "Bu sipariş için iade edilecek tutar yok.": "Bu sifariş üçün qaytarılacaq məbləğ yoxdur.",
  "İade talebi süresi (14 gün) doldu.": "Geri qaytarma tələbi müddəti (14 gün) bitdi.",
  "Hizmet başladığı için bu sipariş iade edilemez.": "Xidmət artıq başladığı üçün bu sifariş geri qaytarıla bilməz.",
  "İade talep edilemiyor": "Geri qaytarma tələb etmək olmur",
}
export default s
