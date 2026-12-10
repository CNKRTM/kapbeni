// ════════════════════════════════════════════════════════════════════════════
//  Push mit Produktvorschau: „Favorilerime benzer Süper İlanlar“ (Fix-Paket 6, 09.12.2026).
//  GO Burak, Freigabe Anwalt unter der Bedingung: eigener Schalter in Hesabım, Standard AUS.
//
//  Wer unter Hesabım › Bildirimler ausdrücklich zugestimmt hat (users.push_benzer_super=true) und
//  Anzeigen favorisiert hat, bekommt ähnliche Süper İlanlar aus derselben Kategorie:
//   - bevorzugt gleiche Stadt (Stadt der favorisierten Anzeige oder des Nutzers), dann ähnlicher Preis
//     (Preisband 0,25×–4× der favorisierten Anzeige, näher = besser), dann die neueste Favorisierung
//   - Ausschlüsse: eigene Anzeigen, nicht öffentliche (oeffentlichSql: verkauft, gesperrt, geparkt,
//     Verkäufer ohne geprüfte Kimlik …), schon favorisierte, schon gesendete (benzer_super_gonderim),
//     gegenseitig blockierte Konten; Muster-/Test-İlanlar (test_verisi) nur an Testkonten
//   - höchstens site_ayarlari.benzer_super_gunluk_max je Empfänger und Tag (TSİ, 0–2, 0 = aus),
//     je Lauf höchstens eine Sendung je Empfänger
//   - Ruhezeiten benzer_super_sessiz_bas … _bit (TSİ, Standard 22–09): kein Lauf
//  Ausgabe: Eintrag in der Glocke (bildirimler, tip 'benzer_super') und FCM-Push mit Produktbild
//  (Android: kleines Bild rechts, aufgeklappt groß; iOS braucht dafür eine Notification Service
//  Extension – kommt mit dem iPhone-Bau). Ein Tipp öffnet die Anzeige (/#/ilan/<uuid>).
//  Job: lib/cron.js „benzer_super“ stündlich. Wirft nie nach außen (Fehler je Empfänger werden gezählt).
//
//  Fix-Paket 8b (K9.3, 10.12.2026): zusätzlicher Auslöser „son aramalarım“ (Suchverlauf).
//   - Gespeichert wird eine Suche (gefalteter Begriff + Kategorie/Stadt/Preisspanne) NUR, wenn der Nutzer
//     angemeldet ist UND denselben Schalter eingeschaltet hat (aramaKaydet, Tabelle arama_gecmisi mit
//     user_id; arama_log bleibt ohne Personenbezug). Je Begriff eine Zeile, höchstens 20 je Nutzer.
//   - Speicherdauer 30 Tage (aramaTemizle, Cron „arama_gecmisi“), Widerruf → sofort alles gelöscht.
//   - Kandidaten aus Suchen: alle Wörter des Begriffs im Titel, Kategorie (inkl. Unterkategorien) und
//     Preisspanne der Suche; gleiche Ausschlüsse, Tageshöchstzahl, Ruhezeit und keine Wiederholung wie
//     bei Favoriten (eine gemeinsame Auswahl). Anlass steht in benzer_super_gonderim.kaynak.
// ════════════════════════════════════════════════════════════════════════════
const { query } = require('../db/pool');
const { oeffentlichSql } = require('./oeffentlich');

const IZIN = 'benzer_super';
const METIN_SURUM = 'v2-2026-12-10';   // Fassung des Schaltertextes in Hesabım (Nachweis); v2 = mit „son aramalarım“ (Fix 8b)
const BILDIRIM_TIP = 'benzer_super';
const BASLIK_TR = 'Favorine benzer Süper İlan';
const BASLIK_ARAMA_TR = 'Aramana benzer Süper İlan';   // Fix 8b: Anlass Suchverlauf
const ARAMA_GUN = 30;          // Speicherdauer arama_gecmisi (Tage)
const ARAMA_MAX = 20;          // höchstens so viele Suchen je Nutzer
const TZ = 'Europe/Istanbul';
const AYAR_STANDARD = { gunluk_max: 1, sessiz_bas: 22, sessiz_bit: 9 };
const SITE = () => (process.env.APP_PUBLIC_URL || 'https://kapbeni.com').replace(/\/+$/, '');

const ganz = (v, min, max, std) => { const n = parseInt(v, 10); return Number.isInteger(n) && n >= min && n <= max ? n : std; };

/** Admin-Ayarlar lesen (mit Grenzen). */
async function ayarlar(db = { query }) {
  const { rows } = await db.query(`SELECT anahtar, deger FROM site_ayarlari
    WHERE anahtar IN ('benzer_super_gunluk_max','benzer_super_sessiz_bas','benzer_super_sessiz_bit')`);
  const m = Object.fromEntries(rows.map((r) => [r.anahtar, r.deger]));
  return {
    gunluk_max: ganz(m.benzer_super_gunluk_max, 0, 2, AYAR_STANDARD.gunluk_max),
    sessiz_bas: ganz(m.benzer_super_sessiz_bas, 0, 23, AYAR_STANDARD.sessiz_bas),
    sessiz_bit: ganz(m.benzer_super_sessiz_bit, 0, 23, AYAR_STANDARD.sessiz_bit),
  };
}

/** Stunde (0–23) in Istanbul. */
function tsiSaat(simdi = new Date()) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(simdi)) % 24;
}

/** Liegt die Stunde in der Ruhezeit? bas > bit = über Mitternacht (22–09), bas == bit = keine Ruhezeit. */
function sessizMi(saat, bas, bit) {
  if (bas === bit) return false;
  return bas > bit ? (saat >= bas || saat < bit) : (saat >= bas && saat < bit);
}

/** Absolute Bildadresse für FCM (nur eigene Uploads oder https). Gerät lädt das Bild selbst → öffentliche Domain. */
function bildUrl(url) {
  if (!url) return null;
  if (/^https:\/\/[^\s"'<>]+$/.test(url)) return url;
  if (/^\/uploads\/[^\s"'<>]+$/.test(url)) return SITE() + url;
  return null;
}

// Beginn des heutigen Tages in Istanbul (für die Tageshöchstzahl)
const HEUTE_SQL = `(date_trunc('day', now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}')`;

// Türkische Faltung in SQL (wie routes/arama.js FOLD und lib/aramaMetin falten, ohne Satzzeichen-Ersatz)
const FOLD = (x) => `translate(lower(translate(COALESCE(${x},''),'İI','ii')),'çğıöşüâîû','cgiosuaiu')`;

/** Bestes Angebot für einen Nutzer (oder null) – aus Favoriten UND letzten Suchen (Fix 8b). Exportiert für Tests. */
async function adayBul(userId, db = { query }) {
  const { rows } = await db.query(`
    WITH u AS (SELECT id, COALESCE(test_verisi,false) AS test, lower(COALESCE(sehir,'')) AS sehir FROM users WHERE id=$1),
    fav AS (
      SELECT f.ilan_id, f.created_at AS fav_zaman, fi.kategori_id, fi.fiyat, lower(COALESCE(fi.sehir,'')) AS sehir
        FROM favoriler f JOIN ilanlar fi ON fi.id=f.ilan_id
       WHERE f.user_id=$1 AND fi.kategori_id IS NOT NULL),
    ara AS (
      SELECT a.id, a.begriff, a.kategori_id, lower(COALESCE(a.sehir,'')) AS sehir, a.min_fiyat, a.max_fiyat, a.created_at
        FROM arama_gecmisi a
       WHERE a.user_id=$1 AND a.created_at > now() - make_interval(days => ${ARAMA_GUN})),
    s0 AS (
      SELECT s.id, s.kategori_id, s.fiyat, lower(COALESCE(s.sehir,'')) AS sehir, ${FOLD('s.baslik')} AS baslik_n
        FROM ilanlar s CROSS JOIN u
       WHERE s.boost_type='super' AND s.boost_bitis IS NOT NULL AND s.boost_bitis > now()
         AND ${oeffentlichSql('s')}
         AND s.user_id <> $1
         AND (u.test OR COALESCE(s.test_verisi,false)=false)
         AND NOT EXISTS (SELECT 1 FROM favoriler f2 WHERE f2.user_id=$1 AND f2.ilan_id=s.id)
         AND NOT EXISTS (SELECT 1 FROM benzer_super_gonderim g WHERE g.user_id=$1 AND g.ilan_id=s.id)
         AND NOT EXISTS (SELECT 1 FROM kullanici_engeller e
                          WHERE (e.engelleyen=$1 AND e.engellenen=s.user_id) OR (e.engelleyen=s.user_id AND e.engellenen=$1))),
    k AS (
      SELECT s0.id, 'favori'::text AS kaynak, fav.ilan_id AS kaynak_ilan_id,
             (s0.sehir <> '' AND s0.sehir IN (fav.sehir, u.sehir)) AS yakin,
             CASE WHEN fav.fiyat > 0 AND s0.fiyat > 0 THEN abs(ln(s0.fiyat::numeric / fav.fiyat::numeric)) ELSE 9 END AS fark,
             fav.fav_zaman AS zaman
        FROM s0 JOIN fav ON s0.kategori_id=fav.kategori_id CROSS JOIN u
       WHERE (fav.fiyat IS NULL OR fav.fiyat <= 0 OR s0.fiyat IS NULL OR s0.fiyat <= 0
              OR s0.fiyat BETWEEN fav.fiyat * 0.25 AND fav.fiyat * 4)
      UNION ALL
      SELECT s0.id, 'arama'::text, NULL::int,
             (s0.sehir <> '' AND s0.sehir IN (ara.sehir, u.sehir)),
             9, ara.created_at
        FROM s0 JOIN ara ON true CROSS JOIN u
       WHERE (ara.kategori_id IS NULL OR s0.kategori_id IN (
                SELECT kk.id FROM kategoriler kk WHERE kk.id=ara.kategori_id OR kk.ust_id=ara.kategori_id
                   OR kk.ust_id IN (SELECT k2.id FROM kategoriler k2 WHERE k2.ust_id=ara.kategori_id)))
         AND NOT EXISTS (SELECT 1 FROM unnest(string_to_array(ara.begriff, ' ')) w
                          WHERE length(w) >= 2 AND position(w IN s0.baslik_n) = 0)
         AND EXISTS (SELECT 1 FROM unnest(string_to_array(ara.begriff, ' ')) w WHERE length(w) >= 2)
         AND (ara.min_fiyat IS NULL OR (s0.fiyat IS NOT NULL AND s0.fiyat >= ara.min_fiyat))
         AND (ara.max_fiyat IS NULL OR (s0.fiyat IS NOT NULL AND s0.fiyat <= ara.max_fiyat)))
    SELECT s.id, s.uuid, s.baslik, s.fiyat, s.sehir, k.kaynak, k.kaynak_ilan_id,
           (SELECT url FROM ilan_fotograflar WHERE ilan_id=s.id ORDER BY ana_foto DESC, sira, id LIMIT 1) AS foto
      FROM k JOIN ilanlar s ON s.id=k.id
     -- letzter Schlüssel: bei gleichwertigen Anlässen (z. B. zwei Favoriten gleicher Zeit) eindeutig die kleinste Quelle
     ORDER BY k.yakin DESC, k.fark ASC, k.zaman DESC, s.boost_bitis DESC, s.id DESC, k.kaynak_ilan_id ASC NULLS LAST
     LIMIT 1`, [userId]);
  return rows[0] || null;
}

/** Empfänger mit Zustimmung und freiem Tageskontingent (ohne gelöschte/gesperrte Konten). */
async function alicilar(gunlukMax, nurIds = null, db = { query }) {
  const { rows } = await db.query(`
    SELECT u.id FROM users u
     WHERE u.push_benzer_super = true AND u.silindi_at IS NULL
       AND COALESCE(u.durum,'aktif') IN ('aktif')
       AND (EXISTS (SELECT 1 FROM favoriler f WHERE f.user_id=u.id)
            OR EXISTS (SELECT 1 FROM arama_gecmisi a WHERE a.user_id=u.id AND a.created_at > now() - make_interval(days => ${ARAMA_GUN})))
       AND ($2::int[] IS NULL OR u.id = ANY($2::int[]))
       AND (SELECT count(*) FROM benzer_super_gonderim g WHERE g.user_id=u.id AND g.created_at >= ${HEUTE_SQL}) < $1
     ORDER BY u.id`, [gunlukMax, nurIds]);
  return rows.map((r) => r.id);
}

const fiyatTL = (n) => require('./bildirim').fiyatTL(n);

/** Texte (TR, gespeichert in der Glocke) und Vorlage für die Push in Gerätesprache. */
function metinler(aday) {
  const fiyatVar = Number(aday.fiyat) > 0;
  const sehir = String(aday.sehir || '').trim();
  const ilan = require('./bildirim').kisalt(aday.baslik, 80);
  const p = { ilan };
  if (fiyatVar) p.fiyat = fiyatTL(aday.fiyat);
  if (sehir) p.sehir = sehir;
  const arama = aday.kaynak === 'arama';   // Fix 8b: eigener Titel „Aramana benzer Süper İlan“
  const anahtar = 'benzer_super' + (arama ? '_a' : '') + (fiyatVar ? '_f' : '') + (sehir ? '_s' : '');
  const icerik = `"${ilan}"` + (fiyatVar ? ` · ${p.fiyat}` : '') + (sehir ? ` · ${sehir}` : '');
  return { baslik: arama ? BASLIK_ARAMA_TR : BASLIK_TR, icerik, metin: { anahtar, p } };
}

/** Eine Sendung an einen Empfänger. o = { db, push, bildirim } (Tests reichen Transaktion und Attrappen herein).
 *  Rückgabe: { durum, ilanId?, push? } */
async function birGonder(userId, o = {}) {
  const db = o.db || { query };
  const push = o.push || require('./push');
  const bildirim = o.bildirim || require('./bildirim');
  const aday = await adayBul(userId, db);
  if (!aday) return { durum: 'aday_yok' };
  // Platz reservieren (eindeutig je Empfänger und İlan → keine Wiederholung, auch bei parallelen Läufen)
  const r = await db.query(`INSERT INTO benzer_super_gonderim(user_id, ilan_id, kaynak_ilan_id, kaynak) VALUES($1,$2,$3,$4)
    ON CONFLICT (user_id, ilan_id) DO NOTHING RETURNING id`, [userId, aday.id, aday.kaynak_ilan_id || null, aday.kaynak === 'arama' ? 'arama' : 'favori']);
  if (!r.rows[0]) return { durum: 'zaten' };
  const kayitId = r.rows[0].id;
  const m = metinler(aday);
  const link = `/#/ilan/${encodeURIComponent(aday.uuid)}`;
  const bildirimId = await bildirim.gonder({ userId, tip: BILDIRIM_TIP, baslik: m.baslik, icerik: m.icerik, link,
    kaynakTip: 'ilan', kaynakId: aday.id, push: false });
  const s = await push.gonderDetay(userId, { tur: 'oneri', baslik: m.baslik, icerik: m.icerik, link, metin: m.metin,
    resim: bildUrl(aday.foto), olay: `benzer_super:${aday.id}` });
  await db.query('UPDATE benzer_super_gonderim SET bildirim_id=$2, push_durum=$3, push_cihaz=$4 WHERE id=$1',
    [kayitId, bildirimId, String(s.durum).slice(0, 20), Math.min(s.gonderildi || 0, 32767)]);
  return { durum: 'gonderildi', ilanId: aday.id, push: s.durum, kaynak: aday.kaynak };
}

/** Ein Lauf (Cron). o = { simdi, nurIds, zorlaSaat, db, push, bildirim } – alles außer simdi nur für Tests. */
async function lauf(o = {}) {
  const ozet = { alici: 0, gonderilen: 0, aday_yok: 0, hata: 0, atlandi: null };
  const db = o.db || { query };
  const a = await ayarlar(db);
  if (a.gunluk_max <= 0) { ozet.atlandi = 'kapali'; return ozet; }
  if (!o.zorlaSaat && sessizMi(tsiSaat(o.simdi || new Date()), a.sessiz_bas, a.sessiz_bit)) { ozet.atlandi = 'sessiz_saat'; return ozet; }
  const ids = await alicilar(a.gunluk_max, o.nurIds || null, db);
  ozet.alici = ids.length;
  for (const id of ids) {
    try {
      const s = await birGonder(id, o);
      if (s.durum === 'gonderildi') ozet.gonderilen++; else if (s.durum === 'aday_yok') ozet.aday_yok++;
    } catch (e) { ozet.hata++; console.warn('[benzerSuper]', id, e.message); }
  }
  return ozet;
}

/** Zustimmung lesen. */
async function izinOku(userId) {
  const { rows } = await query('SELECT push_benzer_super AS acik, push_benzer_super_at AS zaman FROM users WHERE id=$1', [userId]);
  return { acik: rows[0]?.acik === true, zaman: rows[0]?.zaman || null };
}

/** Zustimmung/Widerruf speichern – nur bei echter Änderung, mit Nachweis in bildirim_izin_log. */
async function izinYaz(userId, deger, { kaynak = null, dil = null } = {}) {
  if (typeof deger !== 'boolean') throw new Error('deger boolean olmalı');
  const { rows } = await query(`UPDATE users SET push_benzer_super=$2, push_benzer_super_at=now()
    WHERE id=$1 AND push_benzer_super IS DISTINCT FROM $2 RETURNING id`, [userId, deger]);
  // Fix 8b: Widerruf löscht sofort alle gespeicherten Suchen (auch wenn der Schalter schon aus war)
  if (deger === false) await aramaSil(userId);
  if (rows[0]) {
    await query(`INSERT INTO bildirim_izin_log(user_id, izin, deger, kaynak, dil, metin_surum) VALUES($1,$2,$3,$4,$5,$6)`,
      [userId, IZIN, deger, ['web', 'app'].includes(kaynak) ? kaynak : null, dil ? String(dil).slice(0, 5) : null, METIN_SURUM]);
  }
  return izinOku(userId);
}

// ── Suchverlauf (Fix 8b, K9.3) ──────────────────────────────────────────────
/** Suche speichern – nur mit Zustimmung (push_benzer_super). spec = { begriff (gefaltet), kategoriId, sehir, min, max, tv }
 *  (tv = token_version aus dem Token: abgemeldete Sitzungen speichern nichts).
 *  Wirft nie; Rückgabe true = gespeichert. */
async function aramaKaydet(userId, spec = {}, db = { query }) {
  try {
    const begriff = String(spec.begriff || '').trim().slice(0, 100);
    if (!Number.isInteger(userId) || begriff.length < 2) return false;
    const zahl = (v) => (v == null || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Number(v));
    const kat = Number.isInteger(spec.kategoriId) ? spec.kategoriId : null;
    const sehir = spec.sehir ? String(spec.sehir).trim().slice(0, 60) || null : null;
    const r = await db.query(`INSERT INTO arama_gecmisi(user_id, anahtar, begriff, kategori_id, sehir, min_fiyat, max_fiyat)
      SELECT u.id, $2, $2, $3, $4, $5, $6 FROM users u WHERE u.id=$1 AND u.push_benzer_super = true AND u.silindi_at IS NULL
        AND COALESCE(u.durum,'aktif')='aktif' AND ($7::int IS NULL OR COALESCE(u.token_version,0) = $7::int)
      ON CONFLICT (user_id, anahtar) DO UPDATE SET created_at=now(), kategori_id=EXCLUDED.kategori_id, sehir=EXCLUDED.sehir,
        min_fiyat=EXCLUDED.min_fiyat, max_fiyat=EXCLUDED.max_fiyat
      RETURNING id`, [userId, begriff, kat, sehir, zahl(spec.min), zahl(spec.max), Number.isInteger(spec.tv) ? spec.tv : null]);
    if (!r.rows[0]) return false;
    // Nur die neuesten ARAMA_MAX behalten
    await db.query(`DELETE FROM arama_gecmisi WHERE user_id=$1 AND id NOT IN (
      SELECT id FROM arama_gecmisi WHERE user_id=$1 ORDER BY created_at DESC, id DESC LIMIT ${ARAMA_MAX})`, [userId]);
    return true;
  } catch (e) { console.warn('[benzerSuper] aramaKaydet', e.message); return false; }
}

/** Alle gespeicherten Suchen eines Nutzers löschen (Widerruf, Kontolöschung). */
async function aramaSil(userId, db = { query }) {
  const r = await db.query('DELETE FROM arama_gecmisi WHERE user_id=$1', [userId]);
  return r.rowCount;
}

/** Cron: Suchen älter als ARAMA_GUN Tage löschen, dazu Reste von Konten ohne Zustimmung. */
async function aramaTemizle(db = { query }) {
  const a = await db.query(`DELETE FROM arama_gecmisi WHERE created_at < now() - make_interval(days => ${ARAMA_GUN})`);
  const b = await db.query(`DELETE FROM arama_gecmisi g USING users u WHERE u.id=g.user_id
    AND (u.push_benzer_super IS DISTINCT FROM true OR u.silindi_at IS NOT NULL)`);
  return { eski: a.rowCount, izinsiz: b.rowCount };
}

module.exports = { lauf, birGonder, adayBul, alicilar, ayarlar, sessizMi, tsiSaat, bildUrl, metinler, izinOku, izinYaz,
  aramaKaydet, aramaSil, aramaTemizle,
  IZIN, METIN_SURUM, BILDIRIM_TIP, BASLIK_TR, BASLIK_ARAMA_TR, ARAMA_GUN, ARAMA_MAX, AYAR_STANDARD };
