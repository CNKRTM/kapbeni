// Übersetzungen Fix 24 (13.12.2026: Cayma hakkı / İade talebi für Pakete) – Ukrainisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Quellen: components/CaymaOnay.tsx, components/IadeTalepSheet.tsx,
// pages/Dashboard.tsx, components/SuperKasse.tsx, Servermeldungen api/src/lib/caymaHakki.js und routes/odeme.js.
const s: Record<string, string> = {
  "Hizmetin hemen başlamasını onaylıyorum; başladıktan sonra cayma hakkımın olmadığını biliyorum.": "Я погоджуюся, що послуга почнеться одразу; я знаю, що після її початку в мене немає права на відмову.",
  "İade ve Cayma Koşulları": "Умови повернення та відмови",
  "Satın alma için hizmetin hemen başlamasını onaylamalısın.": "Для покупки потрібно погодитися з негайним початком послуги.",
  "İade talep et": "Запросити повернення",
  "İade talebin alındı": "Запит на повернення отримано",
  "Talebin işleme alınır. Durumu Siparişlerim bölümünde görebilirsin; onaylanırsa {tutar} ödemede kullandığın karta iade edilir.": "Запит обробляється. Статус видно в розділі «Мої замовлення»; у разі схвалення {tutar} повернуться на картку, якою ви оплатили.",
  "Bu paket henüz başlamadığı için ödediğin tutarın tamamı iade edilir. Kesinti yapılmaz.": "Оскільки пакет ще не розпочався, сплачену суму повертають повністю. Нічого не утримується.",
  "İade yapıldığında paket hakların kullanım dışı kalır.": "Після повернення одиниці пакета деактивуються.",
  "Bu sipariş için iade talep ediyorum.": "Я запитую повернення за цим замовленням.",
  "İade talebi gönderilemedi": "Не вдалося надіслати запит на повернення",
  "Talebi gönder": "Надіслати запит",
  "İade talebi alındı": "Запит на повернення отримано",
  "İade talebi onaylandı": "Запит на повернення схвалено",
  "İade talebi reddedildi": "Запит на повернення відхилено",
  "İade talebi için onay gerekli": "Для запиту на повернення потрібне підтвердження",
  "Bu sipariş için zaten bir iade talebin var.": "За цим замовленням уже є запит на повернення.",
  "Bu sipariş zaten iade edildi veya iade işlemi sürüyor.": "За цим замовленням уже здійснено повернення або воно виконується.",
  "Yalnız ödenmiş siparişler için iade talep edilebilir.": "Повернення можна запросити лише за оплаченими замовленнями.",
  "Bu sipariş için iade edilecek tutar yok.": "За цим замовленням немає суми для повернення.",
  "İade talebi süresi (14 gün) doldu.": "Строк для запиту на повернення (14 днів) минув.",
  "Hizmet başladığı için bu sipariş iade edilemez.": "Це замовлення не можна повернути, бо послуга вже почалася.",
  "İade talep edilemiyor": "Запросити повернення не можна",
}
export default s
