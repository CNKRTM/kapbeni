// Übersetzungen Fix 22 (13.12.2026: „İlanlarımı indir“, kostenloser Export der eigenen İlanlar) – Arabisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Servertexte aus api/src/routes/ilanDisaAktarim.js.
const s: Record<string, string> = {
  "İlanlarımı indir": "تنزيل إعلاناتي",
  "İlanlarınızı istediğiniz zaman ücretsiz indirebilir ve başka platformlarda kullanabilirsiniz.": "يمكنك تنزيل إعلاناتك مجانًا في أي وقت واستخدامها على منصات أخرى.",
  "ZIP dosyası: ilanlar.json, Excel için ilanlar.csv ve her ilan için kendi fotoğraflarınız (1200 px Kap Beni filigranlı, 480 px filigransız). Mesajlar, teklifler ve değerlendirmeler dahil değildir. Günde en fazla 3 kez.": "ملف ZIP: ‏ilanlar.json و‏ilanlar.csv لبرنامج Excel وصورك الخاصة لكل إعلان (1200 بكسل مع علامة Kap Beni المائية، و480 بكسل بدون علامة مائية). لا تشمل الرسائل والعروض والتقييمات. 3 مرات يوميًا كحد أقصى.",
  "Hazırlanıyor…": "جارٍ التحضير…",
  "Dosyayı indir": "تنزيل الملف",
  "{n} ilan, {f} fotoğraf.": "{n} إعلان، {f} صورة.",
  "Bağlantı {saat} saatine kadar geçerlidir, sonra dosya silinir.": "الرابط صالح حتى الساعة {saat}، وبعد ذلك يُحذف الملف.",
  "İndirme başlatılamadı.": "تعذّر بدء التنزيل.",
  "Tekrar deneme: {saat}": "يمكن المحاولة مجددًا: {saat}",
  "Günlük indirme sınırına ulaştınız (24 saatte 3). Lütfen daha sonra tekrar deneyin.": "لقد بلغت الحد اليومي (3 مرات خلال 24 ساعة). يرجى المحاولة لاحقًا.",
  "İlanlarınız şu anda hazırlanamadı. Lütfen daha sonra tekrar deneyin.": "تعذّر تحضير إعلاناتك الآن. يرجى المحاولة لاحقًا.",
  "İndirme bağlantısının süresi doldu. Lütfen Hesabım › İlanlarım bölümünden yeniden oluşturun.": "انتهت صلاحية رابط التنزيل. يرجى إنشاؤه من جديد من حسابي › إعلاناتي.",
  "İlanlarınız hazırlanıyor. Lütfen birkaç saniye sonra tekrar deneyin.": "يجري تحضير إعلاناتك. يرجى المحاولة بعد بضع ثوانٍ.",
}
export default s
