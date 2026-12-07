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
      metin: '„{baslik}“ başlıklı ilanınız kapbeni.com’da yayına girdi ve artık ziyaretçiler tarafından görülebilir.',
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
      metin: 'تم نشر إعلانك „{baslik}“ على kapbeni.com وأصبح مرئيًا للزوار.',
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
      metin: '„{baslik}“ adlı elanınız kapbeni.com-da yayımlandı və artıq ziyarətçilər tərəfindən görünür.',
      buton: 'Elanlarım',
      superButon: 'Süper İlan-a çevir',
      ilanLink: 'Elana bax',
      not: 'Elanınızı istənilən vaxt „Elanlarım“ bölməsində redaktə edə və ya yayımdan çıxara bilərsiniz.',
      altBilgi: 'Bu məlumat e-poçtunu kapbeni.com-da elan yerləşdirdiyiniz üçün aldınız.',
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
