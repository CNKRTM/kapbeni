// Burak 24.12.2026: Firmenpakete (Anzeigen gleichzeitig), Sammel-Upload im Hintergrund. Schlüssel = türkischer Originaltext.
const s: Record<string, string> = {
  "Aynı anda {n} ilan": "Объявлений одновременно: {n}",
  "İlan hakkın": "Ваши объявления",
  "{n} / {max} ilan yayında": "Опубликовано {n} из {max}",
  "Paketin: {ad}. Bitiş: {tarih}": "Ваш пакет: {ad}. До {tarih}",
  "Paketin yok. Aynı anda {n} ilan ücretsiz.": "У вас нет пакета. Бесплатно одновременно: {n}.",
  "{tarih} tarihine kadar paket almazsan en eski {n} ilan duraklatılır. Hiçbir ilan silinmez.": "Если до {tarih} не выбрать пакет, самые старые объявления ({n}) будут приостановлены. Объявления не удаляются.",
  "{n} ilanın duraklatıldı. Daha büyük bir paket alınca hemen yayına döner.": "Приостановлено объявлений: {n}. С большим пакетом они сразу вернутся.",
  "{tarih} tarihinden itibaren paketsiz sınır: {n} ilan.": "С {tarih} лимит без пакета: {n}.",
  "Başlangıç döneminde her kurumsal hesap aynı anda {n} ilanı ücretsiz yayınlayabilir. Paketin ilan sayısı bu dönem bitince önem kazanır.": "В стартовый период каждый бизнес-аккаунт может бесплатно публиковать одновременно объявлений: {n}. Количество объявлений в пакете важно только после этого периода.",
  "Paketsiz aynı anda {n} ilan ücretsiz.": "Без пакета бесплатно одновременно: {n}.",
  "Aynı anda en fazla {n} ilanın yayında olabilir. Daha fazlası için bir paket seçebilirsin.": "Одновременно может быть опубликовано не более {n} объявлений. Если нужно больше, выберите пакет.",
  "Paketleri gör": "Посмотреть пакеты",
  "Sunucumuz şu an yoğun. Yükleme kendiliğinden devam eder.": "Наш сервер сейчас загружен. Загрузка продолжится автоматически.",
  "Şu anda çok yoğunuz. Birkaç dakika sonra tekrar dene.": "Сейчас высокая нагрузка. Попробуйте через несколько минут.",
  "Ürünlerini arka planda sırayla ekliyoruz. Sayfayı kapatabilirsin; bitince bildirim göndeririz.": "Мы добавляем ваши товары по очереди в фоновом режиме. Страницу можно закрыть: мы сообщим, когда всё будет готово.",
}
export default s
