// ════════════════════════════════════════════════════════════════════════════
//  Betrugsschutz ohne güvence/Zahlung (Stufe G3, 09, 02.12.2026).
//  - tara(metin): feste Muster in Chat-Nachrichten (IBAN, Link, Telefon, Kapora,
//    Kargo-/SMS-Kodu, Fremdzahlung, WhatsApp/Telegram). Ergebnis nur als Warnung
//    beim Empfänger – nichts wird blockiert oder gelöscht.
//  - limit(): Bremsen für neue Konten (< 7 Tage) je Stunde, aus DB-Zählern.
//  - engelliMi(): Blockade in eine der beiden Richtungen.
//  - fotoIzi()/fotoTekrarKontrol(): SHA-256 + dHash je Foto, gleiche Fotos auf
//    fremden Konten → risk_bayraklari (Admin „Riskli Hesaplar“).
//  Kap Beni ist nur Plattform: Texte sagen „olabilir“, nie „dolandırıcı“.
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');

/** türkisch falten: klein, ohne Akzente (İ/ı/ş/ğ/ü/ö/ç) */
function falten(s) {
  return String(s || '').replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase()
    .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/[âàá]/g, 'a').replace(/[îí]/g, 'i').replace(/[ûú]/g, 'u');
}

const DESENLER = [
  // [isaret, tur, test(roh, gefaltet, nurZiffernUndBuchstaben)]
  ['iban', 'pesin_odeme', (r, f, k) => /tr\d{24}/.test(k) || /\biban\b/.test(f)],
  ['kapora', 'pesin_odeme', (r, f) => /\b(kapora|kaparo|kapara|on ?odeme|pesin ?(para|odeme)|once (para|odeme|ucret)|parayi (once|onceden) (gonder|yatir|at))/.test(f)],
  ['harici_odeme', 'pesin_odeme', (r, f) => /\b(papara|ininal|western ?union|moneygram|hediye ?kart|gift ?card|usdt|kripto|bitcoin|havale|eft)\b/.test(f)],
  ['kargo_kodu', 'sahte_odeme', (r, f) => /\b(kargo (kodu|kodunu|onay kodu|takip kodunu gonder)|onay kodu|sms (kodu|kodunu)|dogrulama kodu|gelen kodu)\b/.test(f)],
  ['link', 'iletisim_yonlendirme', (r, f) => {
    const t = f.replace(/kapbeni\.com\S*/g, '');
    return /(https?:\/\/|www\.)\S+/.test(t) || /\b[a-z0-9-]{2,}\.(com|net|org|xyz|link|site|online|shop|info|me|ly|tk|top|click|store)(\.tr)?\b/.test(t);
  }],
  ['telefon', 'iletisim_yonlendirme', (r) => {
    const d = String(r).replace(/[\s().\-\/]/g, '');
    return /(\+?90|0)?5\d{9}/.test(d) || /(\+?90|0)[2-4]\d{9}/.test(d);
  }],
  ['whatsapp', 'iletisim_yonlendirme', (r, f) => /\b(whats ?app|watsap|wp ?den|wp den|wpden|telegram|tg den)\b/.test(f)],
];

const TUR_ONCELIK = ['pesin_odeme', 'sahte_odeme', 'iletisim_yonlendirme'];

/** { tehlikeli, tur, isaretler[] } – nur Muster, keine KI. */
function tara(metin) {
  const roh = String(metin || '');
  const f = falten(roh);
  const k = f.replace(/[^a-z0-9]/g, '');
  const treffer = DESENLER.filter(([, , t]) => { try { return t(roh, f, k); } catch { return false; } });
  if (!treffer.length) return { tehlikeli: false, tur: 'temiz', isaretler: [] };
  const turen = treffer.map(([, tur]) => tur);
  return { tehlikeli: true, tur: TUR_ONCELIK.find((t) => turen.includes(t)), isaretler: treffer.map(([i]) => i) };
}

// ── Bremsen für neue Konten ─────────────────────────────────────────────────
// P8 (08.12.2026): Werte pflegt der Admin unter Sistem Ayarları (site_ayarlari limit_*, lib/siteAyar.js);
// die Zahlen hier sind nur der Standard, falls nichts eingetragen ist.
const YENI_GUN = 7;
const LIMITLER = {
  ilan:    { saat: 3,  sql: `SELECT count(*)::int c FROM ilanlar WHERE user_id=$1 AND created_at > NOW() - INTERVAL '1 hour'`, metin: (n) => `Yeni hesaplar saatte en fazla ${n} ilan verebilir. Lütfen biraz sonra tekrar deneyin.` },
  mesaj:   { saat: 30, sql: `SELECT count(*)::int c FROM mesajlar WHERE gonderen_id=$1 AND created_at > NOW() - INTERVAL '1 hour'`, metin: (n) => `Yeni hesaplar saatte en fazla ${n} mesaj gönderebilir. Lütfen biraz sonra tekrar deneyin.` },
  konusma: { saat: 10, sql: `SELECT count(*)::int c FROM konusmalar WHERE alici_id=$1 AND created_at > NOW() - INTERVAL '1 hour'`, metin: (n) => `Yeni hesaplar saatte en fazla ${n} yeni konuşma başlatabilir. Lütfen biraz sonra tekrar deneyin.` },
  teklif:  { saat: 10, sql: `SELECT count(*)::int c FROM teklifler WHERE alici_id=$1 AND created_at > NOW() - INTERVAL '1 hour'`, metin: (n) => `Yeni hesaplar saatte en fazla ${n} teklif verebilir. Lütfen biraz sonra tekrar deneyin.` },
};

/** Aktuelle Grenzen aus Sistem Ayarları (30 s zwischengespeichert), sonst Standard. */
async function grenzen(db) {
  try { return await require('./siteAyar').limitler((sql, p) => db.query(sql, p)); }
  catch { return { yeniGun: YENI_GUN, ilan: LIMITLER.ilan.saat, mesaj: LIMITLER.mesaj.saat, konusma: LIMITLER.konusma.saat, teklif: LIMITLER.teklif.saat }; }
}

/**
 * Prüft die Stundenbremse für neue Konten (Standard jünger als 7 Tage). Liefert null (ok) oder { status:429, hata }.
 * Testkonten (test_verisi) sind nicht ausgenommen – Tests setzen created_at zurück.
 */
async function limit(db, userId, art) {
  const L = LIMITLER[art]; if (!L) return null;
  const g = await grenzen(db);
  const saat = g[art] || L.saat;
  const { rows: [u] } = await db.query('SELECT created_at FROM users WHERE id=$1', [userId]);
  if (!u || !u.created_at || Date.now() - new Date(u.created_at).getTime() > g.yeniGun * 86400000) return null;
  let grenze = saat;
  // Fix 16 (E2E3 #11): zahlende Geschäftskunden liefen in den ersten 7 Tagen in die Bremse 3 İlanlar/Stunde.
  // Ausnahme nur für İlanlar und nur, wenn alles zusammen gilt: Kurumsal-Konto, aktiv, Kimlik geprüft UND
  // ein laufendes Süper-Kontingent (nicht storniert, nicht abgelaufen). Dann gilt limit_kurumsal_ilan_saat
  // (Standard 30) – weiter eine Grenze, damit ein übernommenes Konto nicht unbegrenzt einstellt.
  if (art === 'ilan') grenze = await kurumsalIlanGrenze(db, userId, g, saat);
  const { rows: [z] } = await db.query(L.sql, [userId]).catch(() => ({ rows: [{ c: 0 }] }));
  if ((z?.c || 0) < grenze) return null;
  if (grenze !== saat) {
    await db.query(`INSERT INTO risk_bayraklari(kullanici_id, tip, aciklama, kaynak)
      SELECT $1::int, 'limit', $2::text, 'ilan' WHERE NOT EXISTS (SELECT 1 FROM risk_bayraklari WHERE kullanici_id=$1::int AND tip='limit' AND kaynak='ilan' AND olusturma_tarihi > NOW() - INTERVAL '1 hour')`,
      [userId, `Doğrulanmış kurumsal hesap saatlik ilan sınırına ulaştı (${grenze}/saat)`]).catch((e) => console.error('[dolandiricilik] limit-Markierung', e.message));
    return { status: 429, hata: L.metin(grenze), limit: art, saat: grenze };
  }
  await db.query(`INSERT INTO risk_bayraklari(kullanici_id, tip, aciklama, kaynak)
    SELECT $1::int, 'limit', $2::text, $3::text WHERE NOT EXISTS (SELECT 1 FROM risk_bayraklari WHERE kullanici_id=$1::int AND tip='limit' AND kaynak=$3::text AND olusturma_tarihi > NOW() - INTERVAL '1 hour')`,
    [userId, `Yeni hesap saatlik ${art} sınırına ulaştı (${saat}/saat)`, art]).catch((e) => console.error('[dolandiricilik] limit-Markierung', e.message));
  return { status: 429, hata: L.metin(saat), limit: art, saat };
}

/** Fix 16: Grenze İlanlar/Stunde für neue Konten – erhöht für geprüfte Kurumsal-Konten mit aktivem Kontingent. */
async function kurumsalIlanGrenze(db, userId, g, saat) {
  try {
    const { rows: [k] } = await db.query(`SELECT 1 AS ok FROM users u
       WHERE u.id=$1 AND u.hesap_tipi='kurumsal' AND u.tc_dogrulandi=true AND COALESCE(u.durum,'aktif')='aktif' AND u.silindi_at IS NULL
         AND EXISTS (SELECT 1 FROM super_kontingent sk WHERE sk.user_id=u.id AND sk.iptal_at IS NULL AND sk.bitis > now())`, [userId]);
    if (!k) return saat;
    const n = Number(g.kurumsalIlan) || 30;
    return Math.max(saat, n);
  } catch { return saat; }
}

/** true, wenn a b blockiert hat oder umgekehrt. */
async function engelliMi(db, a, b) {
  if (!a || !b) return false;
  const { rows } = await db.query('SELECT 1 FROM kullanici_engeller WHERE (engelleyen=$1 AND engellenen=$2) OR (engelleyen=$2 AND engellenen=$1) LIMIT 1', [a, b]);
  return !!rows[0];
}
const ENGEL_HATA = 'Bu kullanıcıya mesaj gönderemez veya teklif veremezsin.'; // Paket B (P6): ohne Grund

// ── Doppelte Fotos ──────────────────────────────────────────────────────────
/** SHA-256 des Originals und 64-Bit-dHash (9×8 Graustufen) → { sha256, dhash } */
async function fotoIzi(buffer) {
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  let dhash = null;
  try {
    const sharp = require('sharp');
    const px = await sharp(buffer, { failOn: 'none' }).rotate().greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
    let bits = '';
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += px[y * 9 + x] > px[y * 9 + x + 1] ? '1' : '0';
    dhash = BigInt('0b' + bits).toString(16).padStart(16, '0');
  } catch { /* ohne dHash weiter */ }
  return { sha256, dhash };
}

/**
 * Nach dem Speichern: gleiche Fotos (SHA-256 oder dHash gleich) bei İlanlar anderer Konten?
 * → je Fund eine Zeile risk_bayraklari (tip 'foto_tekrar') für den neuen Anbieter. Wirft nie.
 */
async function fotoTekrarKontrol(db, ilanId, userId) {
  try {
    const { rows } = await db.query(
      `SELECT DISTINCT o.ilan_id, i.user_id, i.uuid
         FROM ilan_fotograflar f
         JOIN ilan_fotograflar o ON o.ilan_id <> f.ilan_id AND ((f.sha256 IS NOT NULL AND o.sha256 = f.sha256) OR (f.dhash IS NOT NULL AND f.dhash <> '0000000000000000' AND f.dhash <> 'ffffffffffffffff' AND o.dhash = f.dhash))
         JOIN ilanlar i ON i.id = o.ilan_id
        WHERE f.ilan_id = $1 AND i.user_id <> $2 LIMIT 10`, [ilanId, userId]);
    for (const r of rows) {
      await db.query(`INSERT INTO risk_bayraklari(kullanici_id, tip, aciklama, ilan_id, kaynak)
        SELECT $1, 'foto_tekrar', $2, $3, 'foto' WHERE NOT EXISTS (SELECT 1 FROM risk_bayraklari WHERE kullanici_id=$1 AND tip='foto_tekrar' AND ilan_id=$3)`,
        [userId, `İlan fotoğrafı başka bir hesabın ilanındaki fotoğrafla aynı veya neredeyse aynı (ilan ${r.uuid}, kullanıcı ${r.user_id})`, ilanId]);
    }
    return rows.length;
  } catch (e) { console.error('[dolandiricilik] fotoTekrar:', e.message); return 0; }
}

module.exports = { tara, falten, limit, grenzen, kurumsalIlanGrenze, LIMITLER, YENI_GUN, engelliMi, ENGEL_HATA, fotoIzi, fotoTekrarKontrol };
