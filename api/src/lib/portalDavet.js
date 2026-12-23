// ════════════════════════════════════════════════════════════════════════════
//  Portalbewertung bei Compendus Security (Burak 23.12.2026: „Ja, mit Zustimmung“)
//  - Bewertet wird Kap Beni als Plattform. Die Verkäufernote bleibt bei uns und zählt dort nicht.
//  - Nach einem bestätigten Verkauf (satis_kayitlari 'onaylandi') fragt das Bewertungsfenster beide Seiten, unabhängig von
//    der Sternzahl. Nur bei ausdrücklichem Ja gehen Nummer, E-Mail, Vorname und Sprache raus. Artikel senden wir nicht.
//  - Je Person höchstens eine Frage in 180 Tagen, auch nach einem Nein.
//  - Schlüssel COMPENDUS_REVIEWS_KEY nur in /etc/kapbeni.env. Fehlt er: keine Frage, kein Versand.
//  - Kontolöschung: War etwas unterwegs, bleibt nur die Verkaufsnummer als 'geri_al' stehen, bis Compendus Security die Löschung
//    bestätigt hat. Dieser Widerruf wird nie aufgegeben (täglich erneut), danach verschwindet auch die Zeile.
//  - Schnittstelle: security-compendus/docs/portalbewertung-schnittstelle.md
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const { query } = require('../db/pool');

const TEST = process.env.KAPBENI_TEST_INSTANZ === '1';
const SHOP = 'CS-E6FECABF';                      // nicht geheim
const METIN_SURUM = '2026-12-23';                // bei Änderung des Zustimmungstextes hochsetzen
const ARA_GUN = 180;
const BEKLEME_DK = [10, 60, 360, 1440, 2880];    // Pausen zwischen Versuchen, danach 'hata'
const key = () => (process.env.COMPENDUS_REVIEWS_KEY || '').trim();
// Die Testinstanz erreicht nie den echten Dienst, nur eine Attrappe auf diesem Rechner
const kok = () => {
  if (!TEST) return 'https://security.compendus.com';
  const u = process.env.COMPENDUS_REVIEWS_TEST_URL || '';
  return /^http:\/\/127\.0\.0\.1:\d+$/.test(u) ? u : '';
};
const aktif = () => !!(key() && kok());

async function gonder(pfad, veri) {
  const body = JSON.stringify(veri), ts = String(Math.floor(Date.now() / 1000));
  const r = await fetch(kok() + pfad, { method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(8000), headers: {
    'Content-Type': 'application/json', 'X-CS-Shop': SHOP, 'X-CS-Timestamp': ts,
    'X-CS-Signature': crypto.createHmac('sha256', key()).update(`${ts}.${body}`).digest('hex') } });
  return { status: r.status, veri: await r.json().catch(() => ({})) };
}

/** Bestätigter Verkauf zwischen Nutzer und Gegenseite, für den noch gefragt werden darf. Sonst null. */
async function uygunSatis(userId, ilanId, karsiId) {
  if (!aktif()) return null;
  const { rows } = await query(`
    SELECT s.id, CASE WHEN s.alici_id=$1 THEN 'A' ELSE 'S' END AS taraf
      FROM satis_kayitlari s JOIN users u ON u.id=$1
     WHERE s.ilan_id=$2 AND s.durum='onaylandi'
       AND ((s.satici_id=$1 AND s.alici_id=$3) OR (s.satici_id=$3 AND s.alici_id=$1))
       AND u.silindi_at IS NULL AND COALESCE(u.email,'') LIKE '%_@_%' AND ($4 OR NOT COALESCE(u.test_verisi,false))
       AND NOT EXISTS (SELECT 1 FROM portal_davetleri p WHERE p.user_id=$1 AND p.olusturma > NOW() - INTERVAL '${ARA_GUN} days')
       AND NOT EXISTS (SELECT 1 FROM portal_davetleri p WHERE p.user_id=$1 AND p.satis_id=s.id)
     LIMIT 1`, [userId, ilanId, karsiId, TEST]);
  return rows[0] || null;
}

/** Antwort speichern. Bei Ja Versand anstoßen, ohne darauf zu warten. */
async function cevapla({ userId, ilanId, karsiId, kabul, dil }) {
  const s = await uygunSatis(userId, ilanId, karsiId);
  if (!s) return false;
  const d = ['tr', 'de', 'en'].includes(dil) ? dil : (['ar', 'ru', 'uk'].includes(dil) ? 'en' : 'tr');
  const { rows } = await query(`INSERT INTO portal_davetleri(user_id, satis_id, taraf, kabul, metin_surum, dil, durum)
    VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (satis_id, taraf) DO NOTHING RETURNING id`,
  [userId, s.id, s.taraf, kabul, METIN_SURUM, d, kabul ? 'bekliyor' : 'red']);
  if (rows[0] && kabul) isle(rows[0].id).catch((e) => console.error('[portal-davet]', e.message));
  return !!rows[0];
}

/** In der Transaktion der Anonymisierung: nie gesendete Einträge löschen, gesendete für den Widerruf vormerken. */
async function hesapSilindi(c, userId) {
  await c.query('DELETE FROM portal_davetleri WHERE user_id=$1 AND NOT (kabul AND deneme>0)', [userId]);
  const r = await c.query(`UPDATE portal_davetleri SET durum='geri_al', deneme=0, sonraki_at=NOW(), son_sonuc=NULL WHERE user_id=$1`, [userId]);
  return r.rowCount;
}

async function geriAl(p) {
  let r;
  try { r = await gonder('/api/public/reviews/withdraw', { order_number: `KB-${p.satis_id}-${p.taraf}` }); }
  catch (e) { r = { status: 0, netz: e.name }; }
  if (r.status === 200) { await query("DELETE FROM portal_davetleri WHERE id=$1 AND durum='geri_al'", [p.id]); return true; }
  const dk = BEKLEME_DK[Math.min(p.deneme - 1, 3)];
  await query('UPDATE portal_davetleri SET sonraki_at=NOW()+make_interval(mins=>$3), son_sonuc=$2 WHERE id=$1', [p.id, `geri_al ${r.status}${r.netz ? ' ' + r.netz : ''}`, dk]);
  console.error('[portal-davet] Widerruf noch offen:', p.id, r.status);
  return false;
}

/** Offene Einladungen und Widerrufe senden (sofort und alle 10 Minuten). */
async function isle(id = null) {
  const o = { gonderilen: 0, atlanan: 0, hata: 0, tekrar: 0, geri_alinan: 0 };
  if (!aktif()) return o;
  // Zeilen für 5 Minuten reservieren, damit Sofortversand und Cron nicht dieselbe Einladung senden
  const { rows } = await query(`UPDATE portal_davetleri p SET sonraki_at=NOW()+INTERVAL '5 minutes', deneme=p.deneme+1
     WHERE p.id IN (SELECT id FROM portal_davetleri WHERE durum IN ('bekliyor','geri_al') AND kabul AND sonraki_at<=NOW() AND ($1::bigint IS NULL OR id=$1)
                     ORDER BY sonraki_at LIMIT 50 FOR UPDATE SKIP LOCKED)
     RETURNING p.*`, [id]);
  for (const p of rows) {
    if (p.durum === 'geri_al') { if (await geriAl(p)) o.geri_alinan++; else o.tekrar++; continue; }
    const u = (await query('SELECT email, ad, silindi_at FROM users WHERE id=$1', [p.user_id])).rows[0];
    if (!u || u.silindi_at || !u.email) { await query("UPDATE portal_davetleri SET durum='atlandi', son_sonuc='hesap yok' WHERE id=$1 AND durum='bekliyor'", [p.id]); o.atlanan++; continue; }
    let r = null;
    try {
      r = await gonder('/api/public/reviews/events', { order_number: `KB-${p.satis_id}-${p.taraf}`, email: u.email,
        first_name: String(u.ad || '').trim().split(/\s+/)[0] || undefined, lang: p.dil, consent: true });
    } catch (e) { r = { status: 0, veri: {}, netz: e.name }; }
    const sonuc = `${r.status}${r.veri.skipped ? ' ' + String(r.veri.skipped).slice(0, 30) : ''}${r.netz ? ' ' + r.netz : ''}`;
    if (r.status === 201 || r.status === 409) { await query("UPDATE portal_davetleri SET durum='gonderildi', gonderildi_at=NOW(), son_sonuc=$2 WHERE id=$1 AND durum='bekliyor'", [p.id, sonuc]); o.gonderilen++; }
    else if (r.status === 200 || r.status === 202) { await query("UPDATE portal_davetleri SET durum='atlandi', son_sonuc=$2 WHERE id=$1 AND durum='bekliyor'", [p.id, sonuc]); o.atlanan++; }
    else if ((r.status === 0 || r.status === 429 || r.status >= 500) && p.deneme <= BEKLEME_DK.length) {
      await query(`UPDATE portal_davetleri SET sonraki_at=NOW()+make_interval(mins=>$3), son_sonuc=$2 WHERE id=$1 AND durum='bekliyor'`, [p.id, sonuc, BEKLEME_DK[p.deneme - 1]]); o.tekrar++;
    } else { await query("UPDATE portal_davetleri SET durum='hata', son_sonuc=$2 WHERE id=$1 AND durum='bekliyor'", [p.id, sonuc]); o.hata++; console.error('[portal-davet] endgültig abgelehnt:', p.id, sonuc); }
  }
  return o;
}

/** Einmal am Tag: Schnitt und Anzahl aller sichtbaren Verkäuferbewertungen, ohne Testdaten und ohne Personenbezug. */
async function saticiPuaniBildir() {
  if (!aktif()) return null;
  const { rows: [z] } = await query(`SELECT ROUND(AVG(puan)::numeric,1)::float AS avg, COUNT(*)::int AS count
    FROM degerlendirmeler WHERE durum='yayinda' AND rol='satici' AND NOT COALESCE(test_verisi,false)`);
  const veri = z.count ? { avg: z.avg, count: z.count } : { avg: 0, count: 0 };
  const r = await gonder('/api/public/reviews/marketplace', veri);
  if (r.status !== 200 && r.status !== 201) throw new Error('HTTP ' + r.status);
  return veri;
}

module.exports = { aktif, uygunSatis, cevapla, isle, saticiPuaniBildir, hesapSilindi };
