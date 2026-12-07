// ════════════════════════════════════════════════════════════════════════════
//  Info-Mail „İlanınız yayında“ (Burak 07.12.2026)
//
//  Warum: Süper İlan wird wegen der Google-Play-Regeln in der App nicht verkauft und die
//  App darf auf keinen anderen Zahlungsweg verweisen. Der Kunde bekommt stattdessen eine
//  reine Info-Mail über seine eigene Anzeige: Titel, Titelbild, Link „İlanlarım“ (Hauptknopf,
//  #/panel/ilanlarim?super=1) und klein der Link zur Anzeige. Kein Kaufangebot, kein Preis,
//  keine Werbung (Werbemails brauchen Einwilligung + İYS, Gesetz 6563 – kommt später).
//
//  Auslöser: Cron-Job „ilan_yayinda_mail“ (lib/cron.js, jede Minute). Er nimmt jede aktive,
//  öffentliche Anzeige mit ilanlar.yayinda_mail_at IS NULL, die seit mindestens 2 Minuten
//  besteht (Zeit für die Foto-Moderation im Hintergrund). Damit sind alle Wege abgedeckt,
//  auf denen eine Anzeige aktiv wird: Anlegen, Kimlik-Freigabe (kimlikBekleme.yayinla),
//  Admin „İlan Onayı“ (eigener Prozess kapbeni-admin) und Statuswechsel im SPA-Admin.
//  Die Spalte wird vor dem Versand atomar gesetzt → je Anzeige genau einmal, auch nach
//  Bearbeiten, Pasif/Yeniden oder einem Neustart. Bestand beim Einführen: Migration
//  20261207_01_ilan_yayinda_mail.sql markiert alle bisherigen Anzeigen als erledigt.
//  Ein Fehler beim Mailen blockiert nie das Einstellen (läuft getrennt im Cron).
//
//  Kein Versand (Spalte trotzdem gesetzt, Grund in yayinda_mail_durum):
//   - Admin-Schalter site_ayarlari.ilan_yayinda_eposta = '0' (leer/fehlt = an)
//   - Nutzer hat „E-posta bildirimleri“ aus (users.bildirim_email = false)
//   - Testkonto (users.test_verisi), gelöschtes/gesperrtes Konto, keine/ungültige Adresse
//
//  Süper-Knopf (Burak 07.12.2026): „Süper İlan'a çevir“ → #/panel/ilanlarim?super=1&ilan=<uuid>, nur mit
//  Admin-Schalter ilan_yayinda_super_buton='1' (Code-Standard aus, ticari ileti → İYS/onay) und nur ohne
//  aktiven Boost im Moment des Versands. Ohne Knopf bleibt die Mail reine Information.
//  P6 (07.12.2026): zusätzlich nur, wenn der Kunde unter Ayarlar › İletişim Tercihleri „Promosyon e-postaları“
//  eingeschaltet hat (users.bildirim_promosyon, Standard aus). Die Info-Mail selbst hängt weiter an bildirim_email.
//
//  Sprache: users.dil (gespeichert aus der SPA/App, Header X-Kb-Dil) → Sprache des zuletzt
//  gesehenen App-Geräts (push_cihazlari.dil) → Türkisch.
// ════════════════════════════════════════════════════════════════════════════
const { query } = require('../db/pool');
const { RTL, dilKod, metinler, doldur } = require('./mailMetin');

const SITE = () => (process.env.APP_PUBLIC_URL || 'https://kapbeni.com').replace(/\/+$/, '');
const BEKLE_DAKIKA = 2;
const PARTI = 20;

// Farben/Schrift von kapbeni.com (Entwurf A „Pazar“, styles/kb.css) – in Mails nur inline
const R = { gold: '#F2A900', red: '#E53935', red2: '#B61722', redsoft: '#FDECEC', bg: '#F6F7F9', ink: '#1A1D23', ink2: '#4B5260', mute: '#8A909C', line: '#E7E9EE' };
const FONT = "'Plus Jakarta Sans',Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Absolute Bild-Adresse (nur eigene Uploads oder https). */
function bildUrl(url) {
  if (!url) return null;
  if (/^https:\/\/[^\s"'<>]+$/.test(url)) return url;
  if (/^\/uploads\/[^\s"'<>]+$/.test(url)) return SITE() + url;
  return null;
}

/** Links der Mail (SPA-Hash-Routen, siehe Kapbeni_Prod/src/src/navigation.ts). */
function linkler(uuid, girisToken = null) {
  // superIlan: İlanlarım mit vorausgewählter Anzeige (Auswahl in İlanlarım, Sitzung 24).
  // girisToken (Sitzung 24): Login-Link (einmal, 30 min, nur İlanlarım + Kasse) → &gb=<token>
  const s = SITE();
  const gb = girisToken ? `&gb=${encodeURIComponent(girisToken)}` : '';
  return {
    ilanlarim: `${s}/#/panel/ilanlarim?super=1${gb}`,
    superIlan: `${s}/#/panel/ilanlarim?super=1&ilan=${encodeURIComponent(uuid)}${gb}`,
    ilan: `${s}/#/ilan/${encodeURIComponent(uuid)}`,
    ayarlar: `${s}/#/ayarlar`,
    logo: `${s}/mail/kapbeni-logo-mail.png`,
    site: s,
  };
}

/**
 * Mail bauen. ilan = { uuid, baslik, foto_url }, ad = Vorname (optional).
 * Rückgabe { konu, html, text, dil }.
 */
function olustur({ ilan, ad, dil, konuOnEk = '', superButon = false, metinAnahtar = 'ilan_yayinda', girisToken = null }) {
  // metinAnahtar 'super_baglanti' (Sitzung 24): Mail mit Login-Link, die der Kunde in der App anfordert – gleiche Vorlage
  const d = dilKod(dil) || 'tr';
  const m = metinler(metinAnahtar, d);
  const rtl = RTL.has(d);
  const L = linkler(ilan.uuid, girisToken);
  const baslik = String(ilan.baslik || '').slice(0, 140);
  const foto = bildUrl(ilan.foto_url);
  const selam = ad ? doldur(m.selam, { ad }) : m.selamAdsiz;
  const metin = doldur(m.metin, { baslik });
  const konu = konuOnEk + doldur(m.konu, { baslik });
  const yon = rtl ? 'rtl' : 'ltr';
  const sol = rtl ? 'right' : 'left';
  const yil = new Date().getFullYear();

  // HTML: Tabellen-Layout mit Inline-Styles (Gmail, Outlook), 600 px, kein base64, keine Fremd-CDNs
  const html = `<!DOCTYPE html>
<html lang="${d}" dir="${yon}" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<title>${esc(konu)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<style>
@font-face{font-family:'Plus Jakarta Sans';font-style:normal;font-weight:400 800;font-display:swap;src:url('${L.site}/fonts/plus-jakarta-sans-latin.woff2') format('woff2')}
body{margin:0;padding:0;background:${R.bg}}
a{color:${R.red}}
@media (max-width:620px){.kb-w{width:100%!important}.kb-p{padding-left:20px!important;padding-right:20px!important}.kb-h1{font-size:22px!important}}
</style>
</head>
<body style="margin:0;padding:0;background:${R.bg};" dir="${yon}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${R.bg};font-size:1px;line-height:1px;">${esc(m.onizleme)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${R.bg}" style="background:${R.bg};" dir="${yon}">
<tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" class="kb-w" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;">
    <tr><td align="center" style="padding:4px 0 18px 0;">
      <a href="${L.site}" target="_blank" style="text-decoration:none;"><img src="${L.logo}" width="180" height="60" alt="Kap Beni" style="display:block;border:0;outline:none;width:180px;height:60px;"></a>
    </td></tr>
    <tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;border:1px solid ${R.line};border-radius:16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr><td height="6" bgcolor="${R.red}" style="height:6px;line-height:6px;font-size:0;background:${R.red};border-radius:16px 16px 0 0;">&nbsp;</td></tr>
        <tr><td class="kb-p" align="${sol}" dir="${yon}" style="padding:28px 36px 8px 36px;font-family:${FONT};text-align:${sol};">
          <p style="margin:0 0 6px 0;font-size:13px;line-height:18px;font-weight:700;color:${R.red};letter-spacing:.3px;">&#10003; kapbeni.com</p>
          <h1 class="kb-h1" style="margin:0 0 16px 0;font-size:26px;line-height:32px;font-weight:800;color:${R.ink};font-family:${FONT};">${esc(m.baslik)}</h1>
          <p style="margin:0 0 10px 0;font-size:15px;line-height:23px;color:${R.ink};">${esc(selam)}</p>
          <p style="margin:0 0 20px 0;font-size:15px;line-height:23px;color:${R.ink2};">${esc(metin)}</p>
        </td></tr>
        <tr><td class="kb-p" style="padding:0 36px 8px 36px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${R.line};border-radius:12px;">
            ${foto ? `<tr><td align="center" style="padding:0;"><a href="${L.ilan}" target="_blank" style="text-decoration:none;"><img src="${esc(foto)}" width="526" alt="${esc(baslik)}" style="display:block;border:0;outline:none;width:100%;max-width:526px;height:auto;border-radius:12px 12px 0 0;"></a></td></tr>` : ''}
            <tr><td align="${sol}" dir="${yon}" style="padding:14px 16px;font-family:${FONT};text-align:${sol};">
              <p style="margin:0;font-size:16px;line-height:22px;font-weight:700;color:${R.ink};" dir="auto">${esc(baslik)}</p>
            </td></tr>
          </table>
        </td></tr>
        ${superButon ? `<tr><td align="center" class="kb-p" style="padding:20px 36px 0 36px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr>
            <td align="center" bgcolor="${R.gold}" style="background:${R.gold};border-radius:12px;">
              <!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" href="${L.superIlan}" style="height:48px;v-text-anchor:middle;width:260px;" arcsize="25%" stroke="f" fillcolor="${R.gold}"><center style="color:${R.ink};font-family:Arial,sans-serif;font-size:16px;font-weight:bold;">&#9733; ${esc(m.superButon)}</center></v:roundrect><![endif]-->
              <!--[if !mso]><!--><a href="${L.superIlan}" target="_blank" style="display:inline-block;padding:14px 30px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:800;color:${R.ink};text-decoration:none;border-radius:12px;background:${R.gold};">&#9733; ${esc(m.superButon)}</a><!--<![endif]-->
            </td>
          </tr></table>
        </td></tr>` : ''}
        <tr><td align="center" class="kb-p" style="padding:${superButon ? '12px' : '20px'} 36px 6px 36px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr>
            <td align="center" bgcolor="${R.red}" style="background:${R.red};border-radius:12px;">
              <!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" href="${L.ilanlarim}" style="height:48px;v-text-anchor:middle;width:240px;" arcsize="25%" stroke="f" fillcolor="${R.red}"><center style="color:#ffffff;font-family:Arial,sans-serif;font-size:16px;font-weight:bold;">${esc(m.buton)}</center></v:roundrect><![endif]-->
              <!--[if !mso]><!--><a href="${L.ilanlarim}" target="_blank" style="display:inline-block;padding:14px 34px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px;background:${R.red};">${esc(m.buton)}</a><!--<![endif]-->
            </td>
          </tr></table>
        </td></tr>
        <tr><td align="center" style="padding:10px 36px 4px 36px;font-family:${FONT};">
          <a href="${L.ilan}" target="_blank" style="font-size:13px;line-height:18px;color:${R.ink2};text-decoration:underline;">${esc(m.ilanLink)}</a>
        </td></tr>
        <tr><td class="kb-p" align="${sol}" dir="${yon}" style="padding:18px 36px 28px 36px;font-family:${FONT};text-align:${sol};">
          <p style="margin:0;font-size:13px;line-height:20px;color:${R.ink2};">${esc(m.not)}</p>
        </td></tr>
      </table>
    </td></tr>
    <tr><td class="kb-p" align="center" dir="${yon}" style="padding:20px 24px 8px 24px;font-family:${FONT};">
      <p style="margin:0 0 6px 0;font-size:12px;line-height:18px;color:${R.mute};">${esc(m.altBilgi)}</p>
      <p style="margin:0 0 10px 0;font-size:12px;line-height:18px;color:${R.mute};"><a href="${L.ayarlar}" target="_blank" style="color:${R.mute};text-decoration:underline;">${esc(m.ayarlar)}</a></p>
      <p style="margin:0;font-size:11px;line-height:16px;color:${R.mute};" dir="ltr">&copy; ${yil} Kap Beni · Compendus Ltd. Şti. · <a href="${L.site}" target="_blank" style="color:${R.mute};text-decoration:none;">kapbeni.com</a></p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;

  // Text-Teil (multipart/alternative, Rückfall)
  const text = [
    m.baslik, '',
    selam, '',
    metin, '',
    ...(superButon ? [`★ ${m.superButon}: ${L.superIlan}`] : []),
    `${m.buton}: ${L.ilanlarim}`,
    `${m.ilanLink}: ${L.ilan}`, '',
    m.not, '',
    '—',
    m.altBilgi,
    `${m.ayarlar} ${L.ayarlar}`,
    `© ${yil} Kap Beni · Compendus Ltd. Şti. · kapbeni.com`,
  ].join('\n');

  return { konu, html, text, dil: d };
}

/** Admin-Schalter (leer/fehlt = an). */
async function acikMi() {
  const { rows } = await query("SELECT deger FROM site_ayarlari WHERE anahtar='ilan_yayinda_eposta'");
  return rows[0]?.deger !== '0';
}

/** Admin-Schalter Süper-Knopf (ticari ileti, İYS/onay nötig). Code-Standard AUS: nur '1' schaltet ein. */
async function superButonAcikMi() {
  const { rows } = await query("SELECT deger FROM site_ayarlari WHERE anahtar='ilan_yayinda_super_buton'");
  return rows[0]?.deger === '1';
}

/** Läuft für die Anzeige gerade ein Boost (Süper o. ä.), der noch nicht abgelaufen ist? */
function boostAktif(r, simdi = new Date()) {
  return !!(r && r.boost_type && r.boost_bitis && new Date(r.boost_bitis) > simdi);
}

/** Süper-Knopf zeigen? Schalter an UND Kunde hat Werbe-E-Mails erlaubt (users.bildirim_promosyon, P6/İYS)
 *  UND kein aktiver Boost (geprüft im Moment des Versands). Ohne Zustimmung bleibt die Mail reine Information. */
const superButonGoster = (r, schalter, simdi) => !!schalter && r?.bildirim_promosyon === true && !boostAktif(r, simdi);

/** Daten einer Anzeige samt Eigentümer und Sprache. */
async function ilanVerisi(ilanId) {
  const { rows } = await query(
    `SELECT i.id, i.uuid, i.baslik, i.ilan_durum, i.yayin_durum, i.boost_type, i.boost_bitis,
            (SELECT url FROM ilan_fotograflar f WHERE f.ilan_id=i.id ORDER BY f.ana_foto DESC, f.sira ASC LIMIT 1) AS foto_url,
            u.id AS user_id, u.email, u.ad, u.hesap_tipi, u.firma_adi, u.durum AS user_durum, u.silindi_at,
            u.test_verisi, u.bildirim_email, u.bildirim_promosyon, u.dil,
            (SELECT c.dil FROM push_cihazlari c WHERE c.user_id=u.id AND c.dil IS NOT NULL ORDER BY c.son_gorulme DESC NULLS LAST LIMIT 1) AS cihaz_dil
       FROM ilanlar i JOIN users u ON u.id=i.user_id WHERE i.id=$1`, [ilanId]);
  return rows[0] || null;
}

const anredeAd = (r) => (r.hesap_tipi === 'kurumsal' && r.firma_adi) ? r.firma_adi : (r.ad || '');

/** Grund, warum nicht versendet wird (null = senden). */
function atlamaSebebi(r, schalter) {
  if (!schalter) return 'atlandi:kapali';
  if (!r) return 'atlandi:yok';
  if (r.silindi_at || r.user_durum === 'silindi') return 'atlandi:silindi';
  if (r.user_durum && !['aktif', 'silme_bekliyor'].includes(r.user_durum)) return 'atlandi:hesap';
  if (r.test_verisi) return 'atlandi:test';
  if (r.bildirim_email === false) return 'atlandi:tercih';
  if (!r.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email) || /\.invalid$/i.test(r.email)) return 'atlandi:adres';
  return null;
}

/** Eine Anzeige abarbeiten (Spalte bereits beansprucht). Wirft nie. */
async function isle(ilanId, schalter) {
  let durum = 'hata';
  try {
    const r = await ilanVerisi(ilanId);
    const sebep = atlamaSebebi(r, schalter);
    if (sebep) durum = sebep;
    else {
      const { sendMail } = require('../utils/mailer');
      // Süper-Knopf: Schalter und Boost-Status erst jetzt (Versandzeitpunkt) prüfen
      const sb = superButonGoster(r, await superButonAcikMi().catch(() => false));
      // Sitzung 24: Login-Link (einmal, 30 min, nur İlanlarım + Kasse) für die Knöpfe der Mail
      let girisToken = null;
      try { girisToken = (await require('./girisBaglantisi').olustur(r.user_id, { kaynak: 'info_mail', ilanId: r.id })).token; }
      catch (e) { console.error('[ILAN-YAYINDA-MAIL] giris-baglantisi', e.message); }
      const mail = olustur({ ilan: r, ad: anredeAd(r), dil: r.dil || r.cihaz_dil, superButon: sb, girisToken });
      const s = await sendMail({ to: r.email, subject: mail.konu, html: mail.html, text: mail.text });
      durum = s.gonderildi ? 'gonderildi' : (s.kanal === 'log' ? 'log' : 'hata');
      console.log(`[ILAN-YAYINDA-MAIL] ilan ${ilanId} → ${durum} (${mail.dil}${sb ? ', süper-buton' : ''})${s.id ? ' id=' + s.id : ''}`);
    }
  } catch (e) {
    console.error('[ILAN-YAYINDA-MAIL] ilan', ilanId, e.message);
  }
  if (durum.startsWith('atlandi')) console.log(`[ILAN-YAYINDA-MAIL] ilan ${ilanId} → ${durum}`);
  await query('UPDATE ilanlar SET yayinda_mail_durum=$2 WHERE id=$1', [ilanId, durum]).catch(() => {});
  return durum;
}

/** Cron: wartende Anzeigen abarbeiten. Rückgabe Zähler je Ergebnis. */
async function bekleyenleriIsle() {
  const { rows } = await query(
    `SELECT i.id FROM ilanlar i
      WHERE i.yayinda_mail_at IS NULL AND i.ilan_durum='aktif' AND COALESCE(i.yayin_durum,'canli')='canli'
        AND i.created_at < now() - make_interval(mins => $1)
      ORDER BY i.id LIMIT $2`, [BEKLE_DAKIKA, PARTI]);
  const sayac = {};
  if (!rows.length) return sayac;
  const schalter = await acikMi().catch(() => true);
  for (const { id } of rows) {
    // atomar beanspruchen: nur ein Lauf gewinnt, je Anzeige genau einmal
    const c = await query('UPDATE ilanlar SET yayinda_mail_at=now() WHERE id=$1 AND yayinda_mail_at IS NULL RETURNING id', [id]);
    if (!c.rowCount) continue;
    const d = await isle(id, schalter);
    sayac[d] = (sayac[d] || 0) + 1;
  }
  return sayac;
}

/** Sprache aus dem Header der SPA/App speichern (X-Kb-Dil, sonst Accept-Language). Wirft nie. */
async function dilKaydet(req) {
  try {
    const d = dilKod(req.get('x-kb-dil')) || dilKod(req.get('accept-language'));
    if (!d || !req.user?.id) return;
    await query('UPDATE users SET dil=$1 WHERE id=$2 AND dil IS DISTINCT FROM $1', [d, req.user.id]);
  } catch { /* egal */ }
}

module.exports = { olustur, bekleyenleriIsle, isle, ilanVerisi, anredeAd, acikMi, superButonAcikMi, boostAktif, superButonGoster, dilKaydet, linkler, atlamaSebebi };
