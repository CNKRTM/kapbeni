// ════════════════════════════════════════════════════════════════════════════
//  Push-Texte in der Gerätesprache (Paket D1, Sammelliste 4 P16, 07.12.2026).
//
//  Vereinbart: Push-Inhalte Türkisch. Wo hier ein Text in der Sprache des Geräts
//  (push_cihazlari.dil, kommt bei jeder Token-Registrierung mit) vorliegt, wird er
//  genommen, sonst Türkisch. Nur feste Vorlagen; Nutzerinhalte (Titel des İlan,
//  Nachrichtentext, Namen) werden nie übersetzt, nur eingesetzt.
//  Aufruf: push.gonder(userId, { ..., metin: { anahtar: 'mesaj_satici', p: { ad, ilan } } })
// ════════════════════════════════════════════════════════════════════════════
const M = {
  mesaj_satici: {
    tr: ['{ad} size mesaj gönderdi', '„{ilan}“ ilanınız hakkında yeni mesajınız var. Lütfen yanıtlayın.'],
    de: ['{ad} hat dir geschrieben', 'Neue Nachricht zu deiner Anzeige „{ilan}“. Bitte antworte.'],
    en: ['{ad} sent you a message', 'New message about your listing “{ilan}”. Please reply.'],
    ar: ['أرسل لك {ad} رسالة', 'لديك رسالة جديدة بخصوص إعلانك „{ilan}“. يرجى الرد.'],
    ru: ['{ad} написал(а) вам', 'Новое сообщение по вашему объявлению «{ilan}». Пожалуйста, ответьте.'],
    uk: ['{ad} написав(-ла) вам', 'Нове повідомлення щодо вашого оголошення «{ilan}». Будь ласка, дайте відповідь.'],
    az: ['{ad} sizə mesaj göndərdi', '„{ilan}“ elanınızla bağlı yeni mesajınız var. Zəhmət olmasa cavab verin.'],
  },
  mesaj_alici: {
    tr: ['{ad} size mesaj gönderdi', '„{ilan}“ ilanı hakkında yeni mesajınız var.'],
    de: ['{ad} hat dir geschrieben', 'Neue Nachricht zur Anzeige „{ilan}“.'],
    en: ['{ad} sent you a message', 'New message about the listing “{ilan}”.'],
    ar: ['أرسل لك {ad} رسالة', 'لديك رسالة جديدة بخصوص الإعلان „{ilan}“.'],
    ru: ['{ad} написал(а) вам', 'Новое сообщение по объявлению «{ilan}».'],
    uk: ['{ad} написав(-ла) вам', 'Нове повідомлення щодо оголошення «{ilan}».'],
    az: ['{ad} sizə mesaj göndərdi', '„{ilan}“ elanı ilə bağlı yeni mesajınız var.'],
  },
  teklif_yeni: {
    tr: ['Yeni teklif: {fiyat}', '{ad}, „{ilan}“ ilanınıza teklif verdi.'],
    de: ['Neues Angebot: {fiyat}', '{ad} hat ein Angebot für deine Anzeige „{ilan}“ gemacht.'],
    en: ['New offer: {fiyat}', '{ad} made an offer on your listing “{ilan}”.'],
    ar: ['عرض جديد: {fiyat}', 'قدّم {ad} عرضًا على إعلانك „{ilan}“.'],
    ru: ['Новое предложение: {fiyat}', '{ad} сделал(а) предложение по вашему объявлению «{ilan}».'],
    uk: ['Нова пропозиція: {fiyat}', '{ad} зробив(-ла) пропозицію щодо вашого оголошення «{ilan}».'],
    az: ['Yeni təklif: {fiyat}', '{ad} „{ilan}“ elanınıza təklif verdi.'],
  },
  deneme: {
    tr: ['Kap Beni deneme bildirimi', 'Bu bildirimi görüyor ve duyuyorsanız her şey hazır.'],
    de: ['Kap Beni Testbenachrichtigung', 'Wenn du diese Benachrichtigung siehst und hörst, ist alles bereit.'],
    en: ['Kap Beni test notification', 'If you can see and hear this notification, everything is ready.'],
    ar: ['إشعار تجريبي من Kap Beni', 'إذا كنت ترى هذا الإشعار وتسمعه فكل شيء جاهز.'],
    ru: ['Тестовое уведомление Kap Beni', 'Если вы видите и слышите это уведомление, всё готово.'],
    uk: ['Тестове сповіщення Kap Beni', 'Якщо ви бачите й чуєте це сповіщення, усе готово.'],
    az: ['Kap Beni sınaq bildirişi', 'Bu bildirişi görürsünüzsə və eşidirsinizsə, hər şey hazırdır.'],
  },
};

const DILLER = new Set(['tr', 'de', 'en', 'ar', 'ru', 'uk', 'az']);
const dilNorm = (d) => { const k = String(d || '').toLowerCase().split(/[-_]/)[0]; return DILLER.has(k) ? k : 'tr'; };
const doldur = (s, p) => { let t = s; for (const k of Object.keys(p || {})) t = t.split('{' + k + '}').join(String(p[k] ?? '')); return t; };

/** Liefert { baslik, icerik } in der Gerätesprache oder null (unbekannte Vorlage). */
function metin(anahtar, p, dil) {
  const v = M[anahtar]; if (!v) return null;
  const [b, i] = v[dilNorm(dil)] || v.tr;
  return { baslik: doldur(b, p), icerik: doldur(i, p) };
}

module.exports = { metin, dilNorm, DILLER };
