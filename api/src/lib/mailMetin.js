// ════════════════════════════════════════════════════════════════════════════
//  Mail-Texte in 7 Sprachen (TR Standard und Rückfall, DE, EN, AR (RTL), RU, UK, AZ).
//  Erste Vorlage: Info-Mail „İlanınız yayında“ (07.12.2026, lib/ilanYayindaMail.js).
//
//  Reine Information über die eigene Anzeige: kein Kaufangebot, kein Preis, keine
//  Werbung (Werbemails brauchen Einwilligung + İYS, Gesetz 6563). Nirgends güvence,
//  güvenli ödeme, Treuhand, Kargo takibi oder „ilan incelenir“.
//  Platzhalter {ad}, {baslik}; Nutzerinhalte werden nie übersetzt, nur eingesetzt.
//  superButon (Burak 07.12.2026): Knopf „Süper İlan'a çevir“ – macht die Mail zur ticari elektronik
//  ileti (İYS + Einwilligung nötig). Erscheint nur mit Admin-Schalter ilan_yayinda_super_buton = '1'
//  und nur, wenn die Anzeige im Moment des Versands keinen aktiven Boost hat. Nie ein Preis.
//  Neue Mails: weiteren Schlüssel unter M anlegen, immer alle 7 Sprachen.
// ════════════════════════════════════════════════════════════════════════════
const DILLER = ['tr', 'de', 'en', 'ar', 'ru', 'uk', 'az'];
const RTL = new Set(['ar']);

const M = {
  ilan_yayinda: {
    tr: {
      konu: 'İlanınız yayında: {baslik}',
      onizleme: 'İlanınız kapbeni.com’da yayına girdi.',
      baslik: 'İlanınız yayında',
      selam: 'Merhaba {ad},',
      selamAdsiz: 'Merhaba,',
      metin: '"{baslik}" başlıklı ilanınız kapbeni.com’da yayına girdi ve artık ziyaretçiler tarafından görülebilir.',
      buton: 'İlanlarım',
      superButon: "Süper İlan'a çevir",
      ilanLink: 'İlanı görüntüle',
      not: 'İlanınızı istediğiniz zaman İlanlarım bölümünden düzenleyebilir veya yayından kaldırabilirsiniz.',
      altBilgi: 'Bu bilgilendirme e-postasını, kapbeni.com’da bir ilan yayınladığınız için aldınız.',
      ayarlar: 'E-posta bildirimlerini Hesabım › Ayarlar bölümünden kapatabilirsiniz.',
    },
    de: {
      konu: 'Deine Anzeige ist online: {baslik}',
      onizleme: 'Deine Anzeige ist jetzt auf kapbeni.com online.',
      baslik: 'Deine Anzeige ist online',
      selam: 'Hallo {ad},',
      selamAdsiz: 'Hallo,',
      metin: 'Deine Anzeige „{baslik}“ ist jetzt auf kapbeni.com online und für Besucher sichtbar.',
      buton: 'Meine Anzeigen',
      superButon: 'In Süper İlan umwandeln',
      ilanLink: 'Anzeige ansehen',
      not: 'Du kannst deine Anzeige jederzeit unter „Meine Anzeigen“ bearbeiten oder offline nehmen.',
      altBilgi: 'Du erhältst diese Info-Mail, weil du auf kapbeni.com eine Anzeige veröffentlicht hast.',
      ayarlar: 'E-Mail-Benachrichtigungen kannst du unter Mein Konto › Einstellungen ausschalten.',
    },
    en: {
      konu: 'Your listing is live: {baslik}',
      onizleme: 'Your listing is now live on kapbeni.com.',
      baslik: 'Your listing is live',
      selam: 'Hello {ad},',
      selamAdsiz: 'Hello,',
      metin: 'Your listing “{baslik}” is now live on kapbeni.com and visible to visitors.',
      buton: 'My listings',
      superButon: 'Turn into Süper İlan',
      ilanLink: 'View listing',
      not: 'You can edit or unpublish your listing at any time under “My listings”.',
      altBilgi: 'You are receiving this information email because you published a listing on kapbeni.com.',
      ayarlar: 'You can turn off email notifications under My account › Settings.',
    },
    ar: {
      konu: 'إعلانك منشور الآن: {baslik}',
      onizleme: 'تم نشر إعلانك على kapbeni.com.',
      baslik: 'إعلانك منشور الآن',
      selam: 'مرحبًا {ad}،',
      selamAdsiz: 'مرحبًا،',
      metin: 'تم نشر إعلانك "{baslik}" على kapbeni.com وأصبح مرئيًا للزوار.',
      buton: 'إعلاناتي',
      superButon: 'تحويل إلى Süper İlan',
      ilanLink: 'عرض الإعلان',
      not: 'يمكنك تعديل إعلانك أو إيقاف نشره في أي وقت من قسم «إعلاناتي».',
      altBilgi: 'تصلك رسالة المعلومات هذه لأنك نشرت إعلانًا على kapbeni.com.',
      ayarlar: 'يمكنك إيقاف إشعارات البريد الإلكتروني من حسابي › الإعدادات.',
    },
    ru: {
      konu: 'Ваше объявление опубликовано: {baslik}',
      onizleme: 'Ваше объявление опубликовано на kapbeni.com.',
      baslik: 'Ваше объявление опубликовано',
      selam: 'Здравствуйте, {ad}!',
      selamAdsiz: 'Здравствуйте!',
      metin: 'Ваше объявление «{baslik}» опубликовано на kapbeni.com и теперь доступно посетителям.',
      buton: 'Мои объявления',
      superButon: 'Сделать Süper İlan',
      ilanLink: 'Открыть объявление',
      not: 'Вы можете в любой момент изменить объявление или снять его с публикации в разделе «Мои объявления».',
      altBilgi: 'Вы получили это информационное письмо, потому что опубликовали объявление на kapbeni.com.',
      ayarlar: 'Уведомления по e-mail можно отключить в разделе «Мой аккаунт › Настройки».',
    },
    uk: {
      konu: 'Ваше оголошення опубліковано: {baslik}',
      onizleme: 'Ваше оголошення опубліковано на kapbeni.com.',
      baslik: 'Ваше оголошення опубліковано',
      selam: 'Вітаємо, {ad}!',
      selamAdsiz: 'Вітаємо!',
      metin: 'Ваше оголошення «{baslik}» опубліковано на kapbeni.com і тепер доступне відвідувачам.',
      buton: 'Мої оголошення',
      superButon: 'Зробити Süper İlan',
      ilanLink: 'Переглянути оголошення',
      not: 'Ви можете будь-коли змінити оголошення або зняти його з публікації в розділі «Мої оголошення».',
      altBilgi: 'Ви отримали цей інформаційний лист, тому що опублікували оголошення на kapbeni.com.',
      ayarlar: 'Сповіщення електронною поштою можна вимкнути в розділі «Мій акаунт › Налаштування».',
    },
    az: {
      konu: 'Elanınız yayımdadır: {baslik}',
      onizleme: 'Elanınız kapbeni.com-da yayımlandı.',
      baslik: 'Elanınız yayımdadır',
      selam: 'Salam, {ad}!',
      selamAdsiz: 'Salam!',
      metin: '"{baslik}" adlı elanınız kapbeni.com-da yayımlandı və artıq ziyarətçilər tərəfindən görünür.',
      buton: 'Elanlarım',
      superButon: 'Süper İlan-a çevir',
      ilanLink: 'Elana bax',
      not: 'Elanınızı istənilən vaxt "Elanlarım" bölməsində redaktə edə və ya yayımdan çıxara bilərsiniz.',
      altBilgi: 'Bu məlumat e-poçtunu kapbeni.com-da elan yerləşdirdiyiniz üçün aldınız.',
      ayarlar: 'E-poçt bildirişlərini Hesabım › Ayarlar bölməsində söndürə bilərsiniz.',
    },
  },
  // Sitzung 24 (07.12.2026): Mail mit Login-Link, die der Kunde in der App selbst anfordert
  // („Süper İlan'a çevirmek ister misiniz?“). Gleiche HTML-Vorlage wie ilan_yayinda (lib/ilanYayindaMail.js).
  // Kein Preis. Der Link gilt 30 Minuten, einmal, nur für İlanlarım und Kasse.
  super_baglanti: {
    tr: {
      konu: 'Süper İlan bağlantınız: {baslik}',
      onizleme: 'İlanınızı Süper İlan’a çevirmek için bağlantınız.',
      baslik: 'Süper İlan bağlantınız',
      selam: 'Merhaba {ad},',
      selamAdsiz: 'Merhaba,',
      metin: 'Kap Beni uygulamasında "{baslik}" ilanı için istediğiniz bağlantı aşağıdadır. Bağlantı 30 dakika geçerlidir ve yalnızca bir kez kullanılabilir. Bağlantıyla yalnızca İlanlarım ve Süper İlan ödemesi açılır; diğer işlemler için giriş yapmanız gerekir.',
      buton: 'İlanlarım',
      superButon: "Süper İlan'a çevir",
      ilanLink: 'İlanı görüntüle',
      not: 'Bu isteği siz yapmadıysanız bu e-postayı dikkate almayın; bağlantı kendiliğinden geçersiz olur.',
      altBilgi: 'Bu e-postayı Kap Beni uygulamasında istediğiniz için aldınız.',
      ayarlar: 'E-posta bildirimlerini Hesabım › Ayarlar bölümünden kapatabilirsiniz.',
    },
    de: {
      konu: 'Dein Link für die Super-Anzeige: {baslik}',
      onizleme: 'Dein Link, um deine Anzeige zur Super-Anzeige zu machen.',
      baslik: 'Dein Link für die Super-Anzeige',
      selam: 'Hallo {ad},',
      selamAdsiz: 'Hallo,',
      metin: 'Hier ist der Link, den du in der Kap-Beni-App für die Anzeige „{baslik}“ angefordert hast. Er gilt 30 Minuten und nur einmal. Mit dem Link öffnen sich nur „Meine Anzeigen“ und die Zahlung der Super-Anzeige; für alles andere musst du dich anmelden.',
      buton: 'Meine Anzeigen',
      superButon: 'Zur Super-Anzeige machen',
      ilanLink: 'Anzeige ansehen',
      not: 'Wenn du das nicht angefordert hast, ignoriere diese E-Mail; der Link verfällt von selbst.',
      altBilgi: 'Du erhältst diese E-Mail, weil du sie in der Kap-Beni-App angefordert hast.',
      ayarlar: 'E-Mail-Benachrichtigungen kannst du unter Mein Konto › Einstellungen abschalten.',
    },
    en: {
      konu: 'Your Super listing link: {baslik}',
      onizleme: 'Your link to turn your listing into a Super listing.',
      baslik: 'Your Super listing link',
      selam: 'Hello {ad},',
      selamAdsiz: 'Hello,',
      metin: 'Here is the link you requested in the Kap Beni app for the listing “{baslik}”. It is valid for 30 minutes and can be used only once. The link only opens My listings and the Super listing payment; for everything else you need to sign in.',
      buton: 'My listings',
      superButon: 'Make it a Super listing',
      ilanLink: 'View listing',
      not: 'If you did not request this, please ignore this email; the link expires on its own.',
      altBilgi: 'You received this email because you requested it in the Kap Beni app.',
      ayarlar: 'You can turn off email notifications under My account › Settings.',
    },
    ar: {
      konu: 'رابط الإعلان المميز: {baslik}',
      onizleme: 'رابطك لتحويل إعلانك إلى إعلان مميز.',
      baslik: 'رابط الإعلان المميز',
      selam: 'مرحبًا {ad}،',
      selamAdsiz: 'مرحبًا،',
      metin: 'إليك الرابط الذي طلبته في تطبيق Kap Beni للإعلان "{baslik}". الرابط صالح لمدة 30 دقيقة ولمرة واحدة فقط. يفتح الرابط صفحة إعلاناتي ودفع الإعلان المميز فقط؛ ولأي إجراء آخر يجب عليك تسجيل الدخول.',
      buton: 'إعلاناتي',
      superButon: 'حوّله إلى إعلان مميز',
      ilanLink: 'عرض الإعلان',
      not: 'إذا لم تطلب ذلك، فتجاهل هذه الرسالة؛ ستنتهي صلاحية الرابط تلقائيًا.',
      altBilgi: 'تلقيت هذه الرسالة لأنك طلبتها في تطبيق Kap Beni.',
      ayarlar: 'يمكنك إيقاف إشعارات البريد الإلكتروني من حسابي › الإعدادات.',
    },
    ru: {
      konu: 'Ваша ссылка для Супер-объявления: {baslik}',
      onizleme: 'Ваша ссылка, чтобы сделать объявление Супер-объявлением.',
      baslik: 'Ваша ссылка для Супер-объявления',
      selam: 'Здравствуйте, {ad}!',
      selamAdsiz: 'Здравствуйте!',
      metin: 'Вот ссылка, которую вы запросили в приложении Kap Beni для объявления «{baslik}». Она действует 30 минут и только один раз. По ссылке открываются только «Мои объявления» и оплата Супер-объявления; для всего остального нужно войти в аккаунт.',
      buton: 'Мои объявления',
      superButon: 'Сделать Супер-объявлением',
      ilanLink: 'Посмотреть объявление',
      not: 'Если вы этого не запрашивали, просто проигнорируйте письмо; ссылка перестанет действовать сама.',
      altBilgi: 'Вы получили это письмо, потому что запросили его в приложении Kap Beni.',
      ayarlar: 'Уведомления по электронной почте можно отключить в разделе «Мой аккаунт › Настройки».',
    },
    uk: {
      konu: 'Ваше посилання для Супер-оголошення: {baslik}',
      onizleme: 'Ваше посилання, щоб зробити оголошення Супер-оголошенням.',
      baslik: 'Ваше посилання для Супер-оголошення',
      selam: 'Вітаємо, {ad}!',
      selamAdsiz: 'Вітаємо!',
      metin: 'Ось посилання, яке ви запросили в застосунку Kap Beni для оголошення «{baslik}». Воно діє 30 хвилин і лише один раз. За посиланням відкриваються лише «Мої оголошення» та оплата Супер-оголошення; для всього іншого потрібно увійти.',
      buton: 'Мої оголошення',
      superButon: 'Зробити Супер-оголошенням',
      ilanLink: 'Переглянути оголошення',
      not: 'Якщо ви цього не запитували, просто проігноруйте лист; посилання перестане діяти саме.',
      altBilgi: 'Ви отримали цей лист, тому що запросили його в застосунку Kap Beni.',
      ayarlar: 'Сповіщення електронною поштою можна вимкнути в розділі «Мій акаунт › Налаштування».',
    },
    az: {
      konu: 'Süper İlan linkiniz: {baslik}',
      onizleme: 'Elanınızı Süper İlan-a çevirmək üçün linkiniz.',
      baslik: 'Süper İlan linkiniz',
      selam: 'Salam, {ad}!',
      selamAdsiz: 'Salam!',
      metin: 'Kap Beni tətbiqində "{baslik}" elanı üçün istədiyiniz link aşağıdadır. Link 30 dəqiqə etibarlıdır və yalnız bir dəfə istifadə oluna bilər. Link yalnız "Elanlarım" və Süper İlan ödənişini açır; digər əməliyyatlar üçün daxil olmalısınız.',
      buton: 'Elanlarım',
      superButon: 'Süper İlan-a çevir',
      ilanLink: 'Elana bax',
      not: 'Bunu siz istəməmisinizsə, bu e-poçtu nəzərə almayın; link özü etibarsız olacaq.',
      altBilgi: 'Bu e-poçtu Kap Beni tətbiqində istədiyiniz üçün aldınız.',
      ayarlar: 'E-poçt bildirişlərini Hesabım › Ayarlar bölməsində söndürə bilərsiniz.',
    },
  },
};

/** Sprachcode normalisieren ('de-DE' → 'de'); unbekannt → null. */
function dilKod(v) {
  const k = String(v || '').toLowerCase().split(/[-_,;]/)[0].trim();
  return DILLER.includes(k) ? k : null;
}

/** Texte einer Vorlage in der Sprache (Rückfall TR je Feld). */
function metinler(anahtar, dil) {
  const v = M[anahtar];
  if (!v) throw new Error('mailMetin: unbekannte Vorlage ' + anahtar);
  return { ...v.tr, ...(v[dilKod(dil) || 'tr'] || {}) };
}

function doldur(s, p = {}) {
  return String(s).replace(/\{(\w+)\}/g, (_, k) => (p[k] != null ? String(p[k]) : ''));
}

module.exports = { DILLER, RTL, M, dilKod, metinler, doldur };
