// ════════════════════════════════════════════════════════════════════════════
//  Benachrichtigungen im Konto (v1.35, Tabelle bildirimler).
//
//  gonder() wird von API und Admin aufgerufen (Nachricht, Angebot, Angebot
//  angenommen/abgelehnt, Inserat freigegeben/abgelehnt, Medienfehler).
//  - Beachtet die Einstellungen des Kunden (Ayarlar → Bildirimler):
//    bildirim_mesaj / bildirim_teklif / bildirim_ilan. Aus = keine Meldung.
//  - Chat: je Konversation hoechstens EINE ungelesene Meldung; eine weitere
//    Nachricht aktualisiert sie (Text, Zeit) statt die Liste zu fluten.
//  - Wirft nie: eine Meldung darf keine Nachricht und kein Angebot kosten.
//  - Geloeschte Konten (silindi_at) bekommen nichts.
// ════════════════════════════════════════════════════════════════════════════
const { query } = require('../db/pool');

const TERCIH = {
  mesaj: 'bildirim_mesaj',
  teklif_yeni: 'bildirim_teklif', teklif_kabul: 'bildirim_teklif', teklif_red: 'bildirim_teklif', teklif_karsi: 'bildirim_teklif',
  ilan_onay: 'bildirim_ilan', ilan_red: 'bildirim_ilan', medya: 'bildirim_ilan',
  super_yarin: 'bildirim_ilan', super_bitti: 'bildirim_ilan',   // Sitzung 21: Süper İlan läuft ab
  super_iptal: 'bildirim_ilan',   // Fix 3: Süper durch İade/Storno beendet oder gekürzt
  benzer_super: 'push_benzer_super',   // Fix 6: nur mit ausdrücklicher Zustimmung (Standard aus)
};

// Paket B (P6): diese Ereignisse gehen zusätzlich sofort als Push an die App (FCM, wenn live).
// Kanal: Angebote 'teklifler', alles andere 'mesajlar' (Android-Kanäle, Ton folgt in Paket D).
// 'mesaj' und 'kimlik' schicken ihre Push weiter selbst (eigener Text) → hier nicht automatisch.
const PUSH_OTOMATIK = new Set(['teklif_yeni', 'teklif_kabul', 'teklif_red', 'teklif_karsi', 'degerlendirme',
  'degerlendirme_hatirlatma', 'satis',
  'firma_oneri', 'ice_aktarim', 'satildi_soru', 'satildi_alici']);   // Fix 29: „Ürününü sattın mı? / Ürünü aldın mı?“ (lib/satildiSoru.js)
// Paket D1: Art der Push (Schalter unter Hesabım › Bildirimler + Android-Kanal, lib/push.js TURLER)
const pushTur = (tip) => {
  const t = String(tip);
  if (t.startsWith('teklif')) return 'teklifler';
  if (t.startsWith('degerlendirme')) return 'degerlendirme';
  if (t.startsWith('fiyat')) return 'fiyat';
  if (['kimlik', 'ilan_onay', 'ilan_red', 'admin_uyari', 'medya', 'odeme', 'iade'].includes(t) || t.startsWith('kimlik') || t.startsWith('firma') || t === 'ice_aktarim' || t.startsWith('super')) return 'hesap';
  return 'mesajlar';
};

const kisalt = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

// icerikMax (P8, 08.12.2026): Admin-Hinweise/-Nachrichten (bis 2000 Zeichen) vollständig zeigen; Standard 400 für Vorschauen.
async function gonder({ userId, tip, baslik, icerik = null, link = null, kaynakTip = null, kaynakId = null, push, icerikMax = 400 }) {
  // Sammelliste 4 (P7): Zähler des Empfängers live nachziehen (auch wenn die Meldung abgeschaltet ist –
  // eine neue Chat-Nachricht ändert den Mesajlar-Zähler trotzdem)
  try {
    if (!userId || !tip) return null;
    const kol = TERCIH[tip];
    const { rows: u } = await query(
      `SELECT ${kol ? kol : 'true'} AS an FROM users WHERE id=$1 AND silindi_at IS NULL`, [userId]);
    if (!u[0] || u[0].an === false) return null;
    const b = kisalt(baslik, 250), ic = icerik == null ? null : kisalt(icerik, Math.min(Math.max(Number(icerikMax) || 400, 50), 4000));
    if (tip === 'mesaj' && kaynakTip && kaynakId) {
      const { rows } = await query(
        `UPDATE bildirimler SET baslik=$1, icerik=$2, link=$3, olusturma_tarihi=now()
          WHERE user_id=$4 AND tip='mesaj' AND kaynak_tip=$5 AND kaynak_id=$6 AND okundu=false RETURNING id`,
        [b, ic, link, userId, kaynakTip, kaynakId]);
      if (rows[0]) { pushAt(userId, tip, b, ic, link, push, rows[0].id, kaynakTip, kaynakId); return rows[0].id; }
    }
    const { rows } = await query(
      `INSERT INTO bildirimler(user_id, tip, baslik, icerik, link, kaynak_tip, kaynak_id)
       VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [userId, tip, b, ic, link, kaynakTip, kaynakId]);
    pushAt(userId, tip, b, ic, link, push, rows[0].id, kaynakTip, kaynakId);
    canliOlay(userId, tip, b, ic, link, rows[0].id, kaynakTip, kaynakId);
    return rows[0].id;
  } catch (e) {
    console.warn('[bildirim] nicht gespeichert:', e.message);
    return null;
  } finally {
    try { require('./canli').bildir(userId); } catch { /* nie stören */ }
  }
}

/** Push nach gespeicherter Meldung (nur wenn der Nutzer die Meldungsart nicht abgeschaltet hat).
 *  push: undefined = automatisch nach PUSH_OTOMATIK, false = nie, true/Objekt = immer (Objekt überschreibt Texte).
 *  Wartet nicht – die Antwort an den Absender verzögert sich dadurch nicht. */
function pushAt(userId, tip, baslik, icerik, link, push, bildirimId, kaynakTip = null, kaynakId = null) {
  try {
    if (push === false || (push === undefined && !PUSH_OTOMATIK.has(tip))) return;
    const o = push && typeof push === 'object' ? push : {};
    // Fix 16: Quelle mitgeben → Web-Push zeigt das Produktbild (lib/webPush.ilanResmi)
    require('./push').gonder(userId, { baslik: o.baslik || baslik, icerik: o.icerik ?? icerik, link: o.link || link,
      tur: o.tur || o.kanal || pushTur(tip), metin: o.metin, olay: o.olay || (bildirimId ? `bildirim:${bildirimId}:${tip}` : undefined),
      kaynak: kaynakTip && kaynakId ? { tip: kaynakTip, id: kaynakId } : undefined })
      .catch(() => {});
  } catch (e) { console.warn('[bildirim] push:', e.message); }
}

// Fix 16 (E2E3): Live-Hinweis + Ton auf der offenen Website auch bei Teklif (bisher nur Chat-Nachrichten).
// Socket-Ereignis 'olay' (lib/canli.js) mit demselben Schlüssel wie die Push (bildirim:<id>:<tip>), damit die
// SPA ein Ereignis aus Socket und Push (App im Vordergrund) nur einmal zeigt. Chat ('mesaj') sendet seins selbst.
const CANLI_TIPLER = new Set(['firma_oneri', 'teklif_yeni', 'teklif_kabul', 'teklif_red', 'teklif_karsi', 'degerlendirme', 'satis', 'benzer_super',
  'satildi_soru', 'satildi_alici']);
async function canliOlay(userId, tip, baslik, icerik, link, bildirimId, kaynakTip, kaynakId) {
  try {
    if (!CANLI_TIPLER.has(tip)) return;
    const resim = kaynakTip && kaynakId ? await require('./webPush').ilanResmi({ kaynak: { tip: kaynakTip, id: kaynakId } }) : null;
    require('./canli').olay(userId, { tip: 'bildirim', bildirim_tip: tip, bildirim_id: bildirimId, tur: pushTur(tip),
      olay: `bildirim:${bildirimId}:${tip}`, baslik, icerik: kisalt(icerik || '', 300), link: link || '', resim, ts: Date.now() });
  } catch { /* nie stören */ }
}

/** Meldungen zu einer Quelle als gelesen markieren (z.B. Konversation geoeffnet). Wirft nie. */
async function okunduYap(userId, kaynakTip, kaynakId) {
  try {
    await query('UPDATE bildirimler SET okundu=true WHERE user_id=$1 AND kaynak_tip=$2 AND kaynak_id=$3 AND okundu=false',
      [userId, kaynakTip, kaynakId]);
    require('./canli').bildir(userId);
  } catch (e) { console.warn('[bildirim] okundu:', e.message); }
}

const fiyatTL = (n) => {
  const x = Number(n);
  return Number.isFinite(x) ? x.toLocaleString('tr-TR', { maximumFractionDigits: 0 }) + ' TL' : String(n ?? '');
};

module.exports = { gonder, okunduYap, kisalt, fiyatTL, TERCIH, pushTur, CANLI_TIPLER };
