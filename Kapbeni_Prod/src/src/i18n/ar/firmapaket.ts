// Burak 24.12.2026: Firmenpakete (Anzeigen gleichzeitig), Sammel-Upload im Hintergrund. Schlüssel = türkischer Originaltext.
const s: Record<string, string> = {
  "Aynı anda {n} ilan": "{n} إعلانًا في الوقت نفسه",
  "İlan hakkın": "إعلاناتك",
  "{n} / {max} ilan yayında": "{n} من {max} إعلانًا منشورة",
  "Paketin: {ad}. Bitiş: {tarih}": "باقتك: {ad}. تنتهي في: {tarih}",
  "Paketin yok. Aynı anda {n} ilan ücretsiz.": "ليست لديك باقة. {n} إعلانًا في الوقت نفسه مجانًا.",
  "{tarih} tarihine kadar paket almazsan en eski {n} ilan duraklatılır. Hiçbir ilan silinmez.": "إذا لم تختر باقة حتى {tarih}، يُوقَف أقدم {n} من الإعلانات مؤقتًا. لا يُحذف أي إعلان.",
  "{n} ilanın duraklatıldı. Daha büyük bir paket alınca hemen yayına döner.": "{n} من إعلاناتك موقوفة مؤقتًا. تعود فورًا عند اختيار باقة أكبر.",
  "{tarih} tarihinden itibaren paketsiz sınır: {n} ilan.": "ابتداءً من {tarih} الحد بدون باقة: {n} إعلانًا.",
  "Başlangıç döneminde her kurumsal hesap aynı anda {n} ilanı ücretsiz yayınlayabilir. Paketin ilan sayısı bu dönem bitince önem kazanır.": "في فترة الإطلاق يمكن لكل حساب شركة نشر {n} إعلانًا في الوقت نفسه مجانًا. يصبح عدد إعلانات الباقة مهمًا بعد انتهاء هذه الفترة.",
  "Paketsiz aynı anda {n} ilan ücretsiz.": "بدون باقة: {n} إعلانًا في الوقت نفسه مجانًا.",
  "Aynı anda en fazla {n} ilanın yayında olabilir. Daha fazlası için bir paket seçebilirsin.": "يمكن أن يكون لديك {n} إعلانًا كحد أقصى منشورًا في الوقت نفسه. للمزيد يمكنك اختيار باقة.",
  "Paketleri gör": "عرض الباقات",
  "Sunucumuz şu an yoğun. Yükleme kendiliğinden devam eder.": "خادمنا مشغول الآن. سيستمر الرفع تلقائيًا.",
  "Şu anda çok yoğunuz. Birkaç dakika sonra tekrar dene.": "نحن مشغولون جدًا الآن. حاول مرة أخرى بعد بضع دقائق.",
  "Ürünlerini arka planda sırayla ekliyoruz. Sayfayı kapatabilirsin; bitince bildirim göndeririz.": "نضيف منتجاتك واحدًا تلو الآخر في الخلفية. يمكنك إغلاق الصفحة، وسنرسل إشعارًا عند الانتهاء.",
}
export default s
