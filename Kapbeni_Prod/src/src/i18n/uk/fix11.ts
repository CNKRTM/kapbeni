// Übersetzungen Fix-Paket 11 (10.12.2026: N1 Kimlik im İşletme-Fenster, N3 Sicil Pflicht, N12 Firmenadresse, N13 Kabul-Rückfrage, G6) – Ukrainisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Zwei Einträge sind Servermeldungen (api/src/routes/auth.js, kurumsal-kayit).
const s: Record<string, string> = {
  "Esnaf sicil numarasını gir.": "Введіть номер реєстру ремісників.",
  "Ticaret sicil numarasını gir.": "Введіть номер торговельного реєстру.",
  "Kayıtlı olduğun odayı gir.": "Введіть палату, у якій ви зареєстровані.",
  "MERSİS, KEP": "MERSİS, KEP",
  "Ticaret / esnaf sicil no zorunludur.": "Номер торговельного реєстру / реєстру ремісників обовʼязковий.",
  "Kayıtlı olduğu oda zorunludur.": "Палата реєстрації обовʼязкова.",
  "Zorunlu ticari bilgiler tamamlanıp yetkili kişinin kimliği doğrulandığında profilinde “Kayıtlı satıcı” rozeti görünür. Bilgiler yalnızca biçim olarak kontrol edilir.": "Коли всі обовʼязкові дані про компанію заповнені й особу уповноваженої особи підтверджено, у вашому профілі зʼявляється значок «Зареєстрований продавець». Дані перевіряються лише на формат.",
  "Önce kimliğini doğrula": "Спершу підтвердьте особу",
  "Belge ve logo yüklemek için yetkili kişinin kimlik doğrulaması gereklidir. Adres ve sicil bilgilerini şimdiden kaydedebilirsin.": "Для завантаження документів і логотипа потрібне підтвердження особи уповноваженої особи. Адресу й дані реєстру можна зберегти вже зараз.",
  "Kimlik doğrulamasından sonra yükleyebilirsin.": "Завантажити можна після підтвердження особи.",
  "Bilgileri kaydet": "Зберегти дані",
  "Profil Ayarları’ndaki işletme adresin; orada değiştirebilirsin.": "Адреса вашої компанії з налаштувань профілю; змінити її можна там.",
  "Teklifi kabul et": "Прийняти пропозицію",
  "{fiyat} tutarındaki teklifi kabul ediyorsun. Karşı tarafa bildirim gider.": "Ви приймаєте пропозицію на {fiyat}. Інша сторона отримає сповіщення.",
  "Mağazamı gör": "Переглянути мій магазин",
  "Profilimi gör": "Переглянути мій профіль",
}
export default s
