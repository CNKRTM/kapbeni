// Übersetzungen Fix-Paket 11 (10.12.2026: N1 Kimlik im İşletme-Fenster, N3 Sicil Pflicht, N12 Firmenadresse, N13 Kabul-Rückfrage, G6) – Deutsch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Zwei Einträge sind Servermeldungen (api/src/routes/auth.js, kurumsal-kayit).
const s: Record<string, string> = {
  "Esnaf sicil numarasını gir.": "Gib deine Handwerksregisternummer ein.",
  "Ticaret sicil numarasını gir.": "Gib deine Handelsregisternummer ein.",
  "Kayıtlı olduğun odayı gir.": "Gib die zuständige Kammer ein.",
  "MERSİS, KEP": "MERSİS, KEP",
  "Ticaret / esnaf sicil no zorunludur.": "Die Handels- bzw. Handwerksregisternummer ist erforderlich.",
  "Kayıtlı olduğu oda zorunludur.": "Die zuständige Kammer ist erforderlich.",
  "Zorunlu ticari bilgiler tamamlanıp yetkili kişinin kimliği doğrulandığında profilinde “Kayıtlı satıcı” rozeti görünür. Bilgiler yalnızca biçim olarak kontrol edilir.": "Sobald alle Pflichtangaben zum Gewerbe eingetragen sind und die Identität der vertretungsberechtigten Person geprüft ist, erscheint in deinem Profil das Abzeichen „Registrierter Verkäufer“. Die Angaben werden nur auf ihr Format geprüft.",
  "Önce kimliğini doğrula": "Bestätige zuerst deine Identität",
  "Belge ve logo yüklemek için yetkili kişinin kimlik doğrulaması gereklidir. Adres ve sicil bilgilerini şimdiden kaydedebilirsin.": "Für das Hochladen von Dokumenten und Logo ist die Identitätsprüfung der vertretungsberechtigten Person erforderlich. Adresse und Registerangaben kannst du schon jetzt speichern.",
  "Kimlik doğrulamasından sonra yükleyebilirsin.": "Nach der Identitätsprüfung kannst du hochladen.",
  "Bilgileri kaydet": "Angaben speichern",
  "Profil Ayarları’ndaki işletme adresin; orada değiştirebilirsin.": "Deine Geschäftsadresse aus den Profileinstellungen; dort kannst du sie ändern.",
  "Teklifi kabul et": "Angebot annehmen",
  "{fiyat} tutarındaki teklifi kabul ediyorsun. Karşı tarafa bildirim gider.": "Du nimmst das Angebot über {fiyat} an. Die andere Seite wird benachrichtigt.",
  "Mağazamı gör": "Meinen Shop ansehen",
  "Profilimi gör": "Mein Profil ansehen",
}
export default s
