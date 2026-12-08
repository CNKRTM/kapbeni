// ════════════════════════════════════════════════════════════════════════════
//  Info-Mails und Konto-Benachrichtigungen aus dem Admin (P5 Admin-Schnellfixes, 08.12.2026).
//
//  Vorlagen in 7 Sprachen (TR Standard und Rückfall, DE, EN, AR (RTL), RU, UK, AZ):
//    destek_yanit  – Admin hat ein Destek-Ticket beantwortet
//    admin_mesaj   – Kundenakte › „Mesaj gönder“
//    ilan_durum    – Yayın Yönetimi: Askıda / Süresi doldu / Kaldırıldı / wieder Yayında
//  Sprache: users.dil → zuletzt gesehenes App-Gerät (push_cihazlari.dil) → Türkisch.
//  Admin-Texte (Antwort, Mesaj, Gerekçe) sind Nutzerinhalte: nie übersetzt, immer escaped.
//  Nie an Testkonten (test_verisi) oder Testadressen (@test.kapbeni.com, .invalid, .local).
//  Reine Service-Information zum eigenen Konto/İlan: keine Werbung, kein Preis.
//  Nirgends güvence, güvenli ödeme, Treuhand, Kargo takibi oder „ilan incelenir“.
// ════════════════════════════════════════════════════════════════════════════
const { query } = require('../db/pool');
const { sendMail } = require('../utils/mailer');
const { RTL, dilKod, doldur } = require('./mailMetin');

const SITE = () => (process.env.APP_PUBLIC_URL || 'https://kapbeni.com').replace(/\/+$/, '');
const TEST_ADRES = /@test\.kapbeni\.com$|\.invalid$|\.local$/i;
const R = { red: '#E53935', bg: '#F6F7F9', ink: '#1A1D23', ink2: '#4B5260', mute: '#8A909C', line: '#E7E9EE', soft: '#F8FAFC' };
const FONT = "'Plus Jakarta Sans',Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Gemeinsame Teile je Sprache
const ORTAK = {
  tr: { selam: 'Merhaba {ad},', selamAdsiz: 'Merhaba,', destekNot: 'Sorularınız için kapbeni.com’daki Destek bölümünü kullanabilirsiniz.' },
  de: { selam: 'Hallo {ad},', selamAdsiz: 'Hallo,', destekNot: 'Bei Fragen nutze bitte den Bereich „Support“ auf kapbeni.com.' },
  en: { selam: 'Hello {ad},', selamAdsiz: 'Hello,', destekNot: 'If you have any questions, please use the Support section on kapbeni.com.' },
  ar: { selam: 'مرحبًا {ad}،', selamAdsiz: 'مرحبًا،', destekNot: 'لأي استفسار، يُرجى استخدام قسم الدعم على kapbeni.com.' },
  ru: { selam: 'Здравствуйте, {ad}!', selamAdsiz: 'Здравствуйте!', destekNot: 'Если у вас есть вопросы, воспользуйтесь разделом «Поддержка» на kapbeni.com.' },
  uk: { selam: 'Вітаємо, {ad}!', selamAdsiz: 'Вітаємо!', destekNot: 'Якщо у вас є запитання, скористайтеся розділом «Підтримка» на kapbeni.com.' },
  az: { selam: 'Salam, {ad}!', selamAdsiz: 'Salam!', destekNot: 'Suallarınız üçün kapbeni.com-dakı Dəstək bölməsindən istifadə edə bilərsiniz.' },
};

const M = {
  destek_yanit: {
    tr: { konu: 'Destek talebiniz yanıtlandı – {no}', baslik: 'Destek talebiniz yanıtlandı', metin: '{no} numaralı destek talebiniz Kap Beni ekibi tarafından yanıtlandı:',
      alintiEtiket: 'Yanıt', buton: 'Talebi görüntüle', not: 'Yanıt vermek için talebinizi kapbeni.com’da Destek bölümünden açabilirsiniz.',
      altBilgi: 'Bu e-postayı kapbeni.com’da bir destek talebi oluşturduğunuz için aldınız.' },
    de: { konu: 'Deine Support-Anfrage wurde beantwortet – {no}', baslik: 'Deine Support-Anfrage wurde beantwortet', metin: 'Das Kap-Beni-Team hat deine Support-Anfrage {no} beantwortet:',
      alintiEtiket: 'Antwort', buton: 'Anfrage ansehen', not: 'Um zu antworten, öffne deine Anfrage auf kapbeni.com im Bereich „Support“.',
      altBilgi: 'Du erhältst diese E-Mail, weil du auf kapbeni.com eine Support-Anfrage gestellt hast.' },
    en: { konu: 'Your support request has been answered – {no}', baslik: 'Your support request has been answered', metin: 'The Kap Beni team has answered your support request {no}:',
      alintiEtiket: 'Reply', buton: 'View request', not: 'To reply, open your request in the Support section on kapbeni.com.',
      altBilgi: 'You are receiving this email because you created a support request on kapbeni.com.' },
    ar: { konu: 'تم الرد على طلب الدعم الخاص بك – {no}', baslik: 'تم الرد على طلب الدعم الخاص بك', metin: 'قام فريق Kap Beni بالرد على طلب الدعم رقم {no}:',
      alintiEtiket: 'الرد', buton: 'عرض الطلب', not: 'للرد، افتح طلبك من قسم الدعم على kapbeni.com.',
      altBilgi: 'تلقيت هذه الرسالة لأنك أنشأت طلب دعم على kapbeni.com.' },
    ru: { konu: 'На ваше обращение в поддержку получен ответ – {no}', baslik: 'На ваше обращение получен ответ', metin: 'Команда Kap Beni ответила на ваше обращение {no}:',
      alintiEtiket: 'Ответ', buton: 'Открыть обращение', not: 'Чтобы ответить, откройте обращение в разделе «Поддержка» на kapbeni.com.',
      altBilgi: 'Вы получили это письмо, потому что создали обращение в поддержку на kapbeni.com.' },
    uk: { konu: 'На ваше звернення до підтримки надійшла відповідь – {no}', baslik: 'На ваше звернення надійшла відповідь', metin: 'Команда Kap Beni відповіла на ваше звернення {no}:',
      alintiEtiket: 'Відповідь', buton: 'Відкрити звернення', not: 'Щоб відповісти, відкрийте звернення в розділі «Підтримка» на kapbeni.com.',
      altBilgi: 'Ви отримали цей лист, тому що створили звернення до підтримки на kapbeni.com.' },
    az: { konu: 'Dəstək müraciətinizə cavab verildi – {no}', baslik: 'Dəstək müraciətinizə cavab verildi', metin: 'Kap Beni komandası {no} nömrəli dəstək müraciətinizə cavab verdi:',
      alintiEtiket: 'Cavab', buton: 'Müraciətə bax', not: 'Cavab yazmaq üçün müraciətinizi kapbeni.com-da Dəstək bölməsində açın.',
      altBilgi: 'Bu e-poçtu kapbeni.com-da dəstək müraciəti yaratdığınız üçün aldınız.' },
  },
  admin_mesaj: {
    tr: { konu: 'Kap Beni ekibinden mesaj: {konu}', baslik: 'Kap Beni ekibinden mesaj', metin: 'Kap Beni ekibi hesabınızla ilgili size bir mesaj gönderdi:',
      alintiEtiket: 'Mesaj', buton: 'Hesabıma git', altBilgi: 'Bu e-postayı kapbeni.com hesabınızla ilgili olduğu için aldınız.' },
    de: { konu: 'Nachricht vom Kap-Beni-Team: {konu}', baslik: 'Nachricht vom Kap-Beni-Team', metin: 'Das Kap-Beni-Team hat dir eine Nachricht zu deinem Konto geschickt:',
      alintiEtiket: 'Nachricht', buton: 'Zu meinem Konto', altBilgi: 'Du erhältst diese E-Mail, weil sie dein Konto auf kapbeni.com betrifft.' },
    en: { konu: 'Message from the Kap Beni team: {konu}', baslik: 'Message from the Kap Beni team', metin: 'The Kap Beni team has sent you a message about your account:',
      alintiEtiket: 'Message', buton: 'Go to my account', altBilgi: 'You are receiving this email because it concerns your kapbeni.com account.' },
    ar: { konu: 'رسالة من فريق Kap Beni: {konu}', baslik: 'رسالة من فريق Kap Beni', metin: 'أرسل إليك فريق Kap Beni رسالة بخصوص حسابك:',
      alintiEtiket: 'الرسالة', buton: 'الانتقال إلى حسابي', altBilgi: 'تلقيت هذه الرسالة لأنها تتعلق بحسابك على kapbeni.com.' },
    ru: { konu: 'Сообщение от команды Kap Beni: {konu}', baslik: 'Сообщение от команды Kap Beni', metin: 'Команда Kap Beni отправила вам сообщение о вашем аккаунте:',
      alintiEtiket: 'Сообщение', buton: 'Перейти в аккаунт', altBilgi: 'Вы получили это письмо, потому что оно касается вашего аккаунта на kapbeni.com.' },
    uk: { konu: 'Повідомлення від команди Kap Beni: {konu}', baslik: 'Повідомлення від команди Kap Beni', metin: 'Команда Kap Beni надіслала вам повідомлення щодо вашого акаунта:',
      alintiEtiket: 'Повідомлення', buton: 'Перейти до акаунта', altBilgi: 'Ви отримали цей лист, тому що він стосується вашого акаунта на kapbeni.com.' },
    az: { konu: 'Kap Beni komandasından mesaj: {konu}', baslik: 'Kap Beni komandasından mesaj', metin: 'Kap Beni komandası hesabınızla bağlı sizə mesaj göndərdi:',
      alintiEtiket: 'Mesaj', buton: 'Hesabıma keç', altBilgi: 'Bu e-poçtu kapbeni.com hesabınıza aid olduğu üçün aldınız.' },
  },
  // Paket 26-G: Rechnung vom CNKRT-Gateway (fatura.hazir), PDF als Anhang. Rechnungssteller Compendus.
  fatura_hazir: {
    tr: { konu: 'Faturanız – {no} · Kap Beni', baslik: 'Faturanız hazır', metin: '{no} numaralı siparişiniz ({urun}) için {tip} faturanız düzenlendi. Fatura no: {fatura_no}. Fatura bu e-postanın ekinde PDF olarak yer alıyor.',
      buton: 'Hesabıma git', not: 'Faturayı düzenleyen: Compendus Bilişim Teknolojileri İthalat ve İhracat Ltd. Şti. Kap Beni yalnızca ilan platformudur.',
      altBilgi: 'Bu e-postayı kapbeni.com’da bir ödeme yaptığınız için aldınız.' },
    de: { konu: 'Deine Rechnung – {no} · Kap Beni', baslik: 'Deine Rechnung ist da', metin: 'Für deine Bestellung {no} ({urun}) wurde deine {tip}-Rechnung ausgestellt. Rechnungsnummer: {fatura_no}. Die Rechnung liegt dieser E-Mail als PDF bei.',
      buton: 'Zu meinem Konto', not: 'Rechnungssteller: Compendus Bilişim Teknolojileri İthalat ve İhracat Ltd. Şti. Kap Beni ist nur eine Anzeigenplattform.',
      altBilgi: 'Du erhältst diese E-Mail, weil du auf kapbeni.com eine Zahlung getätigt hast.' },
    en: { konu: 'Your invoice – {no} · Kap Beni', baslik: 'Your invoice is ready', metin: 'Your {tip} invoice for order {no} ({urun}) has been issued. Invoice number: {fatura_no}. The invoice is attached to this email as a PDF.',
      buton: 'Go to my account', not: 'Issued by: Compendus Bilişim Teknolojileri İthalat ve İhracat Ltd. Şti. Kap Beni is only a listings platform.',
      altBilgi: 'You are receiving this email because you made a payment on kapbeni.com.' },
    ar: { konu: 'فاتورتك – {no} · Kap Beni', baslik: 'فاتورتك جاهزة', metin: 'تم إصدار فاتورة {tip} لطلبك رقم {no} ({urun}). رقم الفاتورة: {fatura_no}. الفاتورة مرفقة بهذه الرسالة بصيغة PDF.',
      buton: 'الانتقال إلى حسابي', not: 'جهة إصدار الفاتورة: Compendus Bilişim Teknolojileri İthalat ve İhracat Ltd. Şti. ‏Kap Beni منصة إعلانات فقط.',
      altBilgi: 'تلقيت هذه الرسالة لأنك أجريت دفعة على kapbeni.com.' },
    ru: { konu: 'Ваш счёт – {no} · Kap Beni', baslik: 'Ваш счёт готов', metin: 'По вашему заказу {no} ({urun}) выставлен счёт {tip}. Номер счёта: {fatura_no}. Счёт приложен к этому письму в формате PDF.',
      buton: 'Перейти в аккаунт', not: 'Счёт выставил: Compendus Bilişim Teknolojileri İthalat ve İhracat Ltd. Şti. Kap Beni — только площадка объявлений.',
      altBilgi: 'Вы получили это письмо, потому что совершили оплату на kapbeni.com.' },
    uk: { konu: 'Ваш рахунок – {no} · Kap Beni', baslik: 'Ваш рахунок готовий', metin: 'За вашим замовленням {no} ({urun}) виставлено рахунок {tip}. Номер рахунку: {fatura_no}. Рахунок додано до цього листа у форматі PDF.',
      buton: 'Перейти до акаунта', not: 'Рахунок виставив: Compendus Bilişim Teknolojileri İthalat ve İhracat Ltd. Şti. Kap Beni — лише майданчик оголошень.',
      altBilgi: 'Ви отримали цей лист, тому що здійснили оплату на kapbeni.com.' },
    az: { konu: 'Fakturanız – {no} · Kap Beni', baslik: 'Fakturanız hazırdır', metin: '{no} nömrəli sifarişiniz ({urun}) üçün {tip} fakturanız tərtib edildi. Faktura nömrəsi: {fatura_no}. Faktura bu e-poçta PDF olaraq əlavə edilib.',
      buton: 'Hesabıma keç', not: 'Fakturanı tərtib edən: Compendus Bilişim Teknolojileri İthalat ve İhracat Ltd. Şti. Kap Beni yalnız elan platformasıdır.',
      altBilgi: 'Bu e-poçtu kapbeni.com-da ödəniş etdiyiniz üçün aldınız.' },
  },
  ilan_durum: {
    tr: { konu: '{durumBaslik}: {baslik}', alintiEtiket: 'Gerekçe', buton: 'İlanlarım', altBilgi: 'Bu bilgilendirme e-postasını, kapbeni.com’daki ilanınızla ilgili olduğu için aldınız.',
      askida: 'İlanınız askıya alındı', askida_metin: '„{baslik}“ başlıklı ilanınız Kap Beni ekibi tarafından askıya alındı ve şu anda ziyaretçilere gösterilmiyor.',
      sona_erdi: 'İlanınızın yayın süresi sona erdi', sona_erdi_metin: '„{baslik}“ başlıklı ilanınızın yayını Kap Beni ekibi tarafından sona erdirildi; ilan artık ziyaretçilere gösterilmiyor.',
      kaldirildi: 'İlanınız yayından kaldırıldı', kaldirildi_metin: '„{baslik}“ başlıklı ilanınız Kap Beni ekibi tarafından yayından kaldırıldı.',
      canli: 'İlanınız yeniden yayında', canli_metin: '„{baslik}“ başlıklı ilanınız yeniden yayında ve ziyaretçiler tarafından görülebilir.' },
    de: { konu: '{durumBaslik}: {baslik}', alintiEtiket: 'Begründung', buton: 'Meine Anzeigen', altBilgi: 'Du erhältst diese Info-Mail, weil sie deine Anzeige auf kapbeni.com betrifft.',
      askida: 'Deine Anzeige wurde pausiert', askida_metin: 'Deine Anzeige „{baslik}“ wurde vom Kap-Beni-Team pausiert und ist für Besucher derzeit nicht sichtbar.',
      sona_erdi: 'Deine Anzeige ist abgelaufen', sona_erdi_metin: 'Das Kap-Beni-Team hat die Laufzeit deiner Anzeige „{baslik}“ beendet; sie ist für Besucher nicht mehr sichtbar.',
      kaldirildi: 'Deine Anzeige wurde entfernt', kaldirildi_metin: 'Deine Anzeige „{baslik}“ wurde vom Kap-Beni-Team offline genommen.',
      canli: 'Deine Anzeige ist wieder online', canli_metin: 'Deine Anzeige „{baslik}“ ist wieder online und für Besucher sichtbar.' },
    en: { konu: '{durumBaslik}: {baslik}', alintiEtiket: 'Reason', buton: 'My listings', altBilgi: 'You are receiving this information email because it concerns your listing on kapbeni.com.',
      askida: 'Your listing has been suspended', askida_metin: 'Your listing “{baslik}” has been suspended by the Kap Beni team and is currently not shown to visitors.',
      sona_erdi: 'Your listing has expired', sona_erdi_metin: 'The Kap Beni team has ended the run of your listing “{baslik}”; it is no longer shown to visitors.',
      kaldirildi: 'Your listing has been removed', kaldirildi_metin: 'Your listing “{baslik}” has been unpublished by the Kap Beni team.',
      canli: 'Your listing is live again', canli_metin: 'Your listing “{baslik}” is live again and visible to visitors.' },
    ar: { konu: '{durumBaslik}: {baslik}', alintiEtiket: 'السبب', buton: 'إعلاناتي', altBilgi: 'تلقيت رسالة المعلومات هذه لأنها تتعلق بإعلانك على kapbeni.com.',
      askida: 'تم تعليق إعلانك', askida_metin: 'قام فريق Kap Beni بتعليق إعلانك «{baslik}»، وهو غير ظاهر للزوار حاليًا.',
      sona_erdi: 'انتهت مدة نشر إعلانك', sona_erdi_metin: 'أنهى فريق Kap Beni مدة نشر إعلانك «{baslik}»؛ ولم يعد ظاهرًا للزوار.',
      kaldirildi: 'تمت إزالة إعلانك', kaldirildi_metin: 'قام فريق Kap Beni بإزالة إعلانك «{baslik}» من النشر.',
      canli: 'إعلانك منشور مجددًا', canli_metin: 'إعلانك «{baslik}» منشور مجددًا وظاهر للزوار.' },
    ru: { konu: '{durumBaslik}: {baslik}', alintiEtiket: 'Причина', buton: 'Мои объявления', altBilgi: 'Вы получили это информационное письмо, потому что оно касается вашего объявления на kapbeni.com.',
      askida: 'Ваше объявление приостановлено', askida_metin: 'Команда Kap Beni приостановила ваше объявление «{baslik}», сейчас оно не показывается посетителям.',
      sona_erdi: 'Срок вашего объявления истёк', sona_erdi_metin: 'Команда Kap Beni завершила показ вашего объявления «{baslik}»; оно больше не показывается посетителям.',
      kaldirildi: 'Ваше объявление снято с публикации', kaldirildi_metin: 'Команда Kap Beni сняла ваше объявление «{baslik}» с публикации.',
      canli: 'Ваше объявление снова опубликовано', canli_metin: 'Ваше объявление «{baslik}» снова опубликовано и доступно посетителям.' },
    uk: { konu: '{durumBaslik}: {baslik}', alintiEtiket: 'Причина', buton: 'Мої оголошення', altBilgi: 'Ви отримали цей інформаційний лист, тому що він стосується вашого оголошення на kapbeni.com.',
      askida: 'Ваше оголошення призупинено', askida_metin: 'Команда Kap Beni призупинила ваше оголошення «{baslik}», зараз воно не показується відвідувачам.',
      sona_erdi: 'Термін вашого оголошення завершився', sona_erdi_metin: 'Команда Kap Beni завершила показ вашого оголошення «{baslik}»; воно більше не показується відвідувачам.',
      kaldirildi: 'Ваше оголошення знято з публікації', kaldirildi_metin: 'Команда Kap Beni зняла ваше оголошення «{baslik}» з публікації.',
      canli: 'Ваше оголошення знову опубліковане', canli_metin: 'Ваше оголошення «{baslik}» знову опубліковане й доступне відвідувачам.' },
    az: { konu: '{durumBaslik}: {baslik}', alintiEtiket: 'Səbəb', buton: 'Elanlarım', altBilgi: 'Bu məlumat e-poçtunu kapbeni.com-dakı elanınıza aid olduğu üçün aldınız.',
      askida: 'Elanınız dayandırıldı', askida_metin: '„{baslik}“ adlı elanınız Kap Beni komandası tərəfindən dayandırıldı və hazırda ziyarətçilərə göstərilmir.',
      sona_erdi: 'Elanınızın müddəti bitdi', sona_erdi_metin: 'Kap Beni komandası „{baslik}“ adlı elanınızın yayımını bitirdi; elan artıq ziyarətçilərə göstərilmir.',
      kaldirildi: 'Elanınız yayımdan çıxarıldı', kaldirildi_metin: '„{baslik}“ adlı elanınız Kap Beni komandası tərəfindən yayımdan çıxarıldı.',
      canli: 'Elanınız yenidən yayımdadır', canli_metin: '„{baslik}“ adlı elanınız yenidən yayımdadır və ziyarətçilər tərəfindən görünür.' },
  },
};

/** Texte einer Vorlage in der Sprache (Rückfall TR je Feld). */
function metinler(anahtar, dil) {
  const d = dilKod(dil) || 'tr';
  if (!M[anahtar]) throw new Error('bilgiMail: unbekannte Vorlage ' + anahtar);
  return { ...ORTAK.tr, ...M[anahtar].tr, ...(ORTAK[d] || {}), ...(M[anahtar][d] || {}) };
}

/** Empfängerdaten: Vorname, Mail, Sprache, Testkonto? (null, wenn gelöscht/unbekannt). */
async function alici(userId) {
  if (!userId) return null;
  const { rows } = await query(
    `SELECT u.id, u.ad, u.email, u.durum, u.test_verisi, u.silindi_at,
            COALESCE(u.dil, (SELECT c.dil FROM push_cihazlari c WHERE c.user_id=u.id AND c.dil IS NOT NULL ORDER BY c.son_gorulme DESC NULLS LAST LIMIT 1)) AS dil
       FROM users u WHERE u.id=$1`, [userId]);
  const u = rows[0];
  if (!u || u.silindi_at || u.durum === 'silindi') return null;
  return { ...u, dil: dilKod(u.dil) || 'tr', ad: String(u.ad || '').trim().split(/\s+/)[0] || null };
}

/** Darf an diese Adresse gemailt werden? (keine Testkonten, keine Testadressen) */
const mailErlaubt = (email, test) => !!email && !test && !TEST_ADRES.test(String(email));

/**
 * Mail bauen. p = Platzhalter ({no}, {konu}, {baslik}, {durumBaslik}); metin = fertiger Absatz;
 * alinti = Nutzerinhalt (Antwort/Mesaj/Gerekçe), link = Ziel des Knopfs (Hash-Route der SPA).
 */
function olustur(anahtar, dil, { ad, p = {}, baslik, metin, alinti, link }) {
  const d = dilKod(dil) || 'tr';
  const m = metinler(anahtar, d);
  const rtl = RTL.has(d), yon = rtl ? 'rtl' : 'ltr', sol = rtl ? 'right' : 'left';
  const site = SITE(), hedef = site + (link || '/#/panel'), yil = new Date().getFullYear();
  const h1 = baslik || m.baslik;
  const satir = metin || doldur(m.metin, p);
  const selam = ad ? doldur(m.selam, { ad }) : m.selamAdsiz;
  const konu = doldur(m.konu, p).slice(0, 200);
  const not = m.not || m.destekNot;
  const html = `<!DOCTYPE html>
<html lang="${d}" dir="${yon}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(konu)}</title></head>
<body style="margin:0;padding:0;background:${R.bg};" dir="${yon}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${R.bg}" style="background:${R.bg};" dir="${yon}"><tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;">
    <tr><td align="center" style="padding:4px 0 18px 0;"><a href="${site}" target="_blank" style="text-decoration:none;"><img src="${site}/mail/kapbeni-logo-mail.png" width="180" height="60" alt="Kap Beni" style="display:block;border:0;width:180px;height:60px;"></a></td></tr>
    <tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;border:1px solid ${R.line};border-radius:16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr><td height="6" bgcolor="${R.red}" style="height:6px;line-height:6px;font-size:0;background:${R.red};border-radius:16px 16px 0 0;">&nbsp;</td></tr>
        <tr><td align="${sol}" dir="${yon}" style="padding:28px 36px 8px 36px;font-family:${FONT};text-align:${sol};">
          <h1 style="margin:0 0 16px 0;font-size:24px;line-height:30px;font-weight:800;color:${R.ink};font-family:${FONT};">${esc(h1)}</h1>
          <p style="margin:0 0 10px 0;font-size:15px;line-height:23px;color:${R.ink};">${esc(selam)}</p>
          <p style="margin:0 0 16px 0;font-size:15px;line-height:23px;color:${R.ink2};">${esc(satir)}</p>
        </td></tr>
        ${alinti ? `<tr><td style="padding:0 36px 8px 36px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${R.line};border-radius:12px;background:${R.soft};">
            <tr><td align="${sol}" dir="${yon}" style="padding:14px 16px;font-family:${FONT};text-align:${sol};">
              <p style="margin:0 0 6px 0;font-size:12px;line-height:16px;font-weight:700;color:${R.mute};">${esc(m.alintiEtiket)}</p>
              <p style="margin:0;font-size:15px;line-height:22px;color:${R.ink};white-space:pre-wrap;" dir="auto">${esc(alinti)}</p>
            </td></tr></table></td></tr>` : ''}
        <tr><td align="center" style="padding:20px 36px 6px 36px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td align="center" bgcolor="${R.red}" style="background:${R.red};border-radius:12px;">
            <a href="${esc(hedef)}" target="_blank" style="display:inline-block;padding:14px 34px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px;background:${R.red};">${esc(m.buton)}</a>
          </td></tr></table></td></tr>
        <tr><td align="${sol}" dir="${yon}" style="padding:18px 36px 28px 36px;font-family:${FONT};text-align:${sol};">
          <p style="margin:0;font-size:13px;line-height:20px;color:${R.ink2};">${esc(not)}</p></td></tr>
      </table></td></tr>
    <tr><td align="center" dir="${yon}" style="padding:20px 24px 8px 24px;font-family:${FONT};">
      <p style="margin:0 0 8px 0;font-size:12px;line-height:18px;color:${R.mute};">${esc(m.altBilgi)}</p>
      <p style="margin:0;font-size:11px;line-height:16px;color:${R.mute};" dir="ltr">&copy; ${yil} Kap Beni · Compendus Ltd. Şti. · <a href="${site}" target="_blank" style="color:${R.mute};text-decoration:none;">kapbeni.com</a></p>
    </td></tr>
  </table></td></tr></table>
</body></html>`;
  const text = [h1, '', selam, '', satir, ...(alinti ? ['', `${m.alintiEtiket}:`, String(alinti)] : []), '', `${m.buton}: ${hedef}`, '', not, '', '—', m.altBilgi,
    `© ${yil} Kap Beni · Compendus Ltd. Şti. · kapbeni.com`].join('\n');
  return { konu, html, text, dil: d, m, satir, baslik: h1 };
}

/** Senden (wirft nie). Rückgabe: Ergebnis von sendMail oder { gonderildi:false, atlandi }. */
async function gonder({ to, test, konu, html, text }) {
  if (!mailErlaubt(to, test)) return { gonderildi: false, atlandi: 'test_veya_adres_yok' };
  try { return await sendMail({ to, subject: konu, html, text }); }
  catch (e) { console.error('[bilgiMail]', e.message); return { gonderildi: false, hata: e.message }; }
}

module.exports = { M, metinler, olustur, alici, gonder, mailErlaubt, esc, TEST_ADRES };
