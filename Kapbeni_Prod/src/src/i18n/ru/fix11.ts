// Übersetzungen Fix-Paket 11 (10.12.2026: N1 Kimlik im İşletme-Fenster, N3 Sicil Pflicht, N12 Firmenadresse, N13 Kabul-Rückfrage, G6) – Russisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Zwei Einträge sind Servermeldungen (api/src/routes/auth.js, kurumsal-kayit).
const s: Record<string, string> = {
  "Esnaf sicil numarasını gir.": "Введите номер реестра ремесленников.",
  "Ticaret sicil numarasını gir.": "Введите номер торгового реестра.",
  "Kayıtlı olduğun odayı gir.": "Введите палату, в которой вы зарегистрированы.",
  "MERSİS, KEP": "MERSİS, KEP",
  "Ticaret / esnaf sicil no zorunludur.": "Номер торгового реестра / реестра ремесленников обязателен.",
  "Kayıtlı olduğu oda zorunludur.": "Палата регистрации обязательна.",
  "Zorunlu ticari bilgiler tamamlanıp yetkili kişinin kimliği doğrulandığında profilinde “Kayıtlı satıcı” rozeti görünür. Bilgiler yalnızca biçim olarak kontrol edilir.": "Когда все обязательные данные о компании заполнены и личность уполномоченного лица подтверждена, в вашем профиле появляется значок «Зарегистрированный продавец». Данные проверяются только на формат.",
  "Önce kimliğini doğrula": "Сначала подтвердите личность",
  "Belge ve logo yüklemek için yetkili kişinin kimlik doğrulaması gereklidir. Adres ve sicil bilgilerini şimdiden kaydedebilirsin.": "Для загрузки документов и логотипа требуется подтверждение личности уполномоченного лица. Адрес и данные реестра можно сохранить уже сейчас.",
  "Kimlik doğrulamasından sonra yükleyebilirsin.": "Загрузить можно после подтверждения личности.",
  "Bilgileri kaydet": "Сохранить данные",
  "Profil Ayarları’ndaki işletme adresin; orada değiştirebilirsin.": "Адрес вашей компании из настроек профиля; изменить его можно там.",
  "Teklifi kabul et": "Принять предложение",
  "{fiyat} tutarındaki teklifi kabul ediyorsun. Karşı tarafa bildirim gider.": "Вы принимаете предложение на {fiyat}. Другая сторона получит уведомление.",
  "Mağazamı gör": "Посмотреть мой магазин",
  "Profilimi gör": "Посмотреть мой профиль",
}
export default s
