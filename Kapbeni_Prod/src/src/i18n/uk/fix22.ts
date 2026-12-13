// Übersetzungen Fix 22 (13.12.2026: „İlanlarımı indir“, kostenloser Export der eigenen İlanlar) – Ukrainisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Servertexte aus api/src/routes/ilanDisaAktarim.js.
const s: Record<string, string> = {
  "İlanlarımı indir": "Завантажити мої оголошення",
  "İlanlarınızı istediğiniz zaman ücretsiz indirebilir ve başka platformlarda kullanabilirsiniz.": "Ви можете будь-коли безкоштовно завантажити свої оголошення та використовувати їх на інших платформах.",
  "ZIP dosyası: ilanlar.json, Excel için ilanlar.csv ve her ilan için kendi fotoğraflarınız (1200 px Kap Beni filigranlı, 480 px filigransız). Mesajlar, teklifler ve değerlendirmeler dahil değildir. Günde en fazla 3 kez.": "ZIP-файл: ilanlar.json, ilanlar.csv для Excel і ваші власні фото для кожного оголошення (1200 px з водяним знаком Kap Beni, 480 px без водяного знака). Повідомлення, пропозиції та відгуки не включені. Не більше 3 разів на день.",
  "Hazırlanıyor…": "Підготовка…",
  "Dosyayı indir": "Завантажити файл",
  "{n} ilan, {f} fotoğraf.": "Оголошень: {n}, фото: {f}.",
  "Bağlantı {saat} saatine kadar geçerlidir, sonra dosya silinir.": "Посилання дійсне до {saat}, потім файл видаляється.",
  "İndirme başlatılamadı.": "Не вдалося розпочати завантаження.",
  "Tekrar deneme: {saat}": "Повторити можна: {saat}",
  "Günlük indirme sınırına ulaştınız (24 saatte 3). Lütfen daha sonra tekrar deneyin.": "Досягнуто денного ліміту (3 рази за 24 години). Будь ласка, спробуйте пізніше.",
  "İlanlarınız şu anda hazırlanamadı. Lütfen daha sonra tekrar deneyin.": "Зараз не вдалося підготувати ваші оголошення. Будь ласка, спробуйте пізніше.",
  "İndirme bağlantısının süresi doldu. Lütfen Hesabım › İlanlarım bölümünden yeniden oluşturun.": "Термін дії посилання минув. Створіть його знову в розділі Мій акаунт › Мої оголошення.",
  "İlanlarınız hazırlanıyor. Lütfen birkaç saniye sonra tekrar deneyin.": "Ваші оголошення готуються. Будь ласка, спробуйте за кілька секунд.",
}
export default s
