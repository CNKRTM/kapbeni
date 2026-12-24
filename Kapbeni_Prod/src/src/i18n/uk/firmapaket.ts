// Burak 24.12.2026: Firmenpakete (Anzeigen gleichzeitig), Sammel-Upload im Hintergrund. Schlüssel = türkischer Originaltext.
const s: Record<string, string> = {
  "Aynı anda {n} ilan": "Оголошень одночасно: {n}",
  "İlan hakkın": "Ваші оголошення",
  "{n} / {max} ilan yayında": "Опубліковано {n} з {max}",
  "Paketin: {ad}. Bitiş: {tarih}": "Ваш пакет: {ad}. До {tarih}",
  "Paketin yok. Aynı anda {n} ilan ücretsiz.": "У вас немає пакета. Безкоштовно одночасно: {n}.",
  "{tarih} tarihine kadar paket almazsan en eski {n} ilan duraklatılır. Hiçbir ilan silinmez.": "Якщо до {tarih} не обрати пакет, найстаріші оголошення ({n}) буде призупинено. Оголошення не видаляються.",
  "{n} ilanın duraklatıldı. Daha büyük bir paket alınca hemen yayına döner.": "Призупинено оголошень: {n}. З більшим пакетом вони одразу повернуться.",
  "{tarih} tarihinden itibaren paketsiz sınır: {n} ilan.": "З {tarih} ліміт без пакета: {n}.",
  "Başlangıç döneminde her kurumsal hesap aynı anda {n} ilanı ücretsiz yayınlayabilir. Paketin ilan sayısı bu dönem bitince önem kazanır.": "У стартовий період кожен бізнес-акаунт може безкоштовно публікувати одночасно оголошень: {n}. Кількість оголошень у пакеті важлива лише після цього періоду.",
  "Paketsiz aynı anda {n} ilan ücretsiz.": "Без пакета безкоштовно одночасно: {n}.",
  "Aynı anda en fazla {n} ilanın yayında olabilir. Daha fazlası için bir paket seçebilirsin.": "Одночасно може бути опубліковано не більше {n} оголошень. Якщо потрібно більше, оберіть пакет.",
  "Paketleri gör": "Переглянути пакети",
  "Sunucumuz şu an yoğun. Yükleme kendiliğinden devam eder.": "Наш сервер зараз завантажений. Завантаження продовжиться автоматично.",
  "Şu anda çok yoğunuz. Birkaç dakika sonra tekrar dene.": "Зараз високе навантаження. Спробуйте за кілька хвилин.",
  "Ürünlerini arka planda sırayla ekliyoruz. Sayfayı kapatabilirsin; bitince bildirim göndeririz.": "Ми додаємо ваші товари по черзі у фоновому режимі. Сторінку можна закрити: ми повідомимо, коли все буде готово.",
}
export default s
