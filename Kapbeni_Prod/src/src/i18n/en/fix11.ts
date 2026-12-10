// Übersetzungen Fix-Paket 11 (10.12.2026: N1 Kimlik im İşletme-Fenster, N3 Sicil Pflicht, N12 Firmenadresse, N13 Kabul-Rückfrage, G6) – Englisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Zwei Einträge sind Servermeldungen (api/src/routes/auth.js, kurumsal-kayit).
const s: Record<string, string> = {
  "Esnaf sicil numarasını gir.": "Enter your craftsmen registry number.",
  "Ticaret sicil numarasını gir.": "Enter your trade registry number.",
  "Kayıtlı olduğun odayı gir.": "Enter the chamber you are registered with.",
  "MERSİS, KEP": "MERSİS, KEP",
  "Ticaret / esnaf sicil no zorunludur.": "Trade / craftsmen registry number is required.",
  "Kayıtlı olduğu oda zorunludur.": "Registered chamber is required.",
  "Zorunlu ticari bilgiler tamamlanıp yetkili kişinin kimliği doğrulandığında profilinde “Kayıtlı satıcı” rozeti görünür. Bilgiler yalnızca biçim olarak kontrol edilir.": "Once all mandatory business details are complete and the authorised person’s identity is verified, the “Registered seller” badge appears on your profile. Details are only checked for format.",
  "Önce kimliğini doğrula": "Verify your identity first",
  "Belge ve logo yüklemek için yetkili kişinin kimlik doğrulaması gereklidir. Adres ve sicil bilgilerini şimdiden kaydedebilirsin.": "Uploading documents and a logo requires identity verification of the authorised person. You can already save your address and registry details.",
  "Kimlik doğrulamasından sonra yükleyebilirsin.": "You can upload after identity verification.",
  "Bilgileri kaydet": "Save details",
  "Profil Ayarları’ndaki işletme adresin; orada değiştirebilirsin.": "Your business address from Profile Settings; you can change it there.",
  "Teklifi kabul et": "Accept offer",
  "{fiyat} tutarındaki teklifi kabul ediyorsun. Karşı tarafa bildirim gider.": "You are accepting the offer of {fiyat}. The other party will be notified.",
  "Mağazamı gör": "View my shop",
  "Profilimi gör": "View my profile",
}
export default s
