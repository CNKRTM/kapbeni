// Übersetzungen Fix 22 (13.12.2026: „İlanlarımı indir“, kostenloser Export der eigenen İlanlar) – Russisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Servertexte aus api/src/routes/ilanDisaAktarim.js.
const s: Record<string, string> = {
  "İlanlarımı indir": "Скачать мои объявления",
  "İlanlarınızı istediğiniz zaman ücretsiz indirebilir ve başka platformlarda kullanabilirsiniz.": "Вы можете в любое время бесплатно скачать свои объявления и использовать их на других платформах.",
  "ZIP dosyası: ilanlar.json, Excel için ilanlar.csv ve her ilan için kendi fotoğraflarınız (1200 px Kap Beni filigranlı, 480 px filigransız). Mesajlar, teklifler ve değerlendirmeler dahil değildir. Günde en fazla 3 kez.": "ZIP-файл: ilanlar.json, ilanlar.csv для Excel и ваши собственные фото для каждого объявления (1200 px с водяным знаком Kap Beni, 480 px без водяного знака). Сообщения, предложения и отзывы не включены. Не более 3 раз в день.",
  "Hazırlanıyor…": "Подготовка…",
  "Dosyayı indir": "Скачать файл",
  "{n} ilan, {f} fotoğraf.": "Объявлений: {n}, фото: {f}.",
  "Bağlantı {saat} saatine kadar geçerlidir, sonra dosya silinir.": "Ссылка действует до {saat}, затем файл удаляется.",
  "İndirme başlatılamadı.": "Не удалось начать загрузку.",
  "Tekrar deneme: {saat}": "Повторить можно: {saat}",
  "Günlük indirme sınırına ulaştınız (24 saatte 3). Lütfen daha sonra tekrar deneyin.": "Достигнут дневной лимит (3 раза за 24 часа). Пожалуйста, попробуйте позже.",
  "İlanlarınız şu anda hazırlanamadı. Lütfen daha sonra tekrar deneyin.": "Сейчас не удалось подготовить ваши объявления. Пожалуйста, попробуйте позже.",
  "İndirme bağlantısının süresi doldu. Lütfen Hesabım › İlanlarım bölümünden yeniden oluşturun.": "Срок действия ссылки истёк. Создайте её заново в разделе Мой аккаунт › Мои объявления.",
  "İlanlarınız hazırlanıyor. Lütfen birkaç saniye sonra tekrar deneyin.": "Ваши объявления готовятся. Пожалуйста, попробуйте через несколько секунд.",
}
export default s
