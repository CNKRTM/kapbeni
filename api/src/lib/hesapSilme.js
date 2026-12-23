// ════════════════════════════════════════════════════════════════════════════
//  Kontoloeschung — EIN Weg fuer alle (Auftragssammlung H).
//
//    aktif ──(Antrag)──> silme_bekliyor ──(30 Tage, Cron)──> silindi
//                          │
//                          └─(Anmeldung)──> aktif   (Widerruf mit Hinweis)
//
//  - Antrag: users.durum='silme_bekliyor', silinme_istegi=NOW(). Laufende
//    Inserate gehen auf 'pasif', der vorherige Zustand wird in
//    ilanlar.silme_oncesi_durum gemerkt, damit ein Widerruf ihn zurueckholt.
//  - Bestehende Token werden sofort ungueltig (authMiddleware verlangt 'aktif').
//  - Nach 30 Tagen: Name, E-Mail, Telefon, TCKN (+ weitere Personendaten)
//    anonymisieren, Inserate beenden, Kundennummer BLEIBT. Zahlungs- und
//    Rechnungsbelege werden nicht angefasst (VUK/TTK-Aufbewahrung).
//  - Jeder Schritt steht in audit_log (hesap.silme_talebi / silme_iptal /
//    anonimlestirildi), damit der Admin die Zeitleiste zeigen kann.
// ════════════════════════════════════════════════════════════════════════════
const { pool, auditLog } = require('../db/pool');
const { sendMail } = require('../utils/mailer');

const FRIST_TAGE = 30;
const AKTIVE_ILAN_DURUM = ['aktif', 'moderasyonda'];

async function mitTransaktion(fn) {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
}

function mailVersenden(u, betreff, text) {
  // Nie an Testkonten (Testdomain) oder bereits anonymisierte Adressen.
  if (!u || u.test_verisi || !u.email || /@silindi\.kapbeni\.invalid$/.test(u.email)) return;
  if (require('./bilgiMail').TEST_ADRES.test(String(u.email))) return;   // Fix-Paket 2: auch Testadressen nie
  sendMail({ to: u.email, subject: betreff, text }).catch(() => {});
}

/** Antrag stellen. Liefert { silinecek_tarih }. hemen=true (v1.64): ohne 30-Tage-Frist sofort
 *  anonymisieren und alle Bilder ohne Belegzweck löschen (lokal + R2). */
async function silmeTalebi(userId, { ip, kaynak = 'api', hemen = false } = {}) {
  const sonuc = await mitTransaktion(async (c) => {
    const { rows } = await c.query('SELECT id, email, ad, durum, test_verisi FROM users WHERE id=$1 FOR UPDATE', [userId]);
    const u = rows[0];
    if (!u) throw Object.assign(new Error('Kullanıcı bulunamadı'), { status: 404 });
    if (u.durum === 'silindi') throw Object.assign(new Error('Hesap zaten silinmiş.'), { status: 409 });
    const { rows: z } = await c.query(
      `UPDATE users SET durum='silme_bekliyor', silinme_istegi=COALESCE(CASE WHEN durum='silme_bekliyor' THEN silinme_istegi END, NOW())
        WHERE id=$1 RETURNING silinme_istegi`, [userId]);
    const { rows: ilan } = await c.query(
      `UPDATE ilanlar SET silme_oncesi_durum=ilan_durum, ilan_durum='pasif'
        WHERE user_id=$1 AND ilan_durum = ANY($2::text[]) RETURNING uuid`, [userId, AKTIVE_ILAN_DURUM]);
    return { u, istek: z[0].silinme_istegi, ilanlar: ilan.map(r => r.uuid) };
  });
  // Aus dem Suchindex nehmen — sonst bleiben die Inserate ueber /api/arama sichtbar.
  try { const { deleteListing } = require('./meiliSync'); for (const uuid of sonuc.ilanlar) await deleteListing(uuid); } catch {}
  const silinecek = new Date(new Date(sonuc.istek).getTime() + FRIST_TAGE * 864e5);
  await auditLog('hesap.silme_talebi', kaynak, { userId, ip, hedefTip: 'user', hedefId: userId,
    detay: { silinecek_tarih: silinecek.toISOString(), pasif_ilanlar: sonuc.ilanlar.length } });
  if (hemen) {
    await anonimlestir(userId, { kaynak, hemen: true });
    mailVersenden(sonuc.u, 'Hesabınız silindi — KapBeni',
      `Merhaba ${sonuc.u.ad || ''},\n\nHesabınız talebiniz üzerine hemen silindi. Kişisel bilgileriniz anonimleştirildi, ilan görselleriniz ve profil fotoğrafınız silindi.\n` +
      `Yasal saklama süresi olan kayıtlar (ödeme, fatura, işlem kayıtları) süre sonuna kadar saklanır ve ardından imha edilir.\n\nKapBeni Ekibi`);
    return { silindi: true };
  }
  mailVersenden(sonuc.u, 'Hesap silme talebiniz alındı — KapBeni',
    `Merhaba ${sonuc.u.ad || ''},\n\nHesap silme talebiniz alındı. Hesabınız ${silinecek.toLocaleDateString('tr-TR')} tarihinde kalıcı olarak anonimleştirilecek.\n` +
    `Bu tarihe kadar giriş yaparsanız talebiniz otomatik olarak iptal edilir.\n\nKapBeni Ekibi`);
  return { silinecek_tarih: silinecek.toISOString() };
}

/** Widerruf (bei Anmeldung). Liefert true, wenn ein Antrag aufgehoben wurde. */
async function silmeIptal(userId, { ip, kaynak = 'api' } = {}) {
  const sonuc = await mitTransaktion(async (c) => {
    const { rows } = await c.query(
      `UPDATE users SET durum='aktif', silinme_istegi=NULL WHERE id=$1 AND durum='silme_bekliyor' RETURNING id, email, ad, test_verisi`, [userId]);
    if (!rows[0]) return null;
    const { rows: ilan } = await c.query(
      `UPDATE ilanlar SET ilan_durum=silme_oncesi_durum, silme_oncesi_durum=NULL
        WHERE user_id=$1 AND silme_oncesi_durum IS NOT NULL AND ilan_durum='pasif' RETURNING uuid, ilan_durum`, [userId]);
    return { u: rows[0], ilanlar: ilan };
  });
  if (!sonuc) return false;
  try { const { syncListing } = require('./meiliSync'); for (const i of sonuc.ilanlar) if (i.ilan_durum === 'aktif') await syncListing(i.uuid); } catch {}
  await auditLog('hesap.silme_iptal', kaynak, { userId, ip, hedefTip: 'user', hedefId: userId,
    detay: { geri_alinan_ilanlar: sonuc.ilanlar.length } });
  return true;
}

/** Ein Konto anonymisieren (vom Cron nach Fristablauf). */
async function anonimlestir(userId, { kaynak = 'cron', hemen = false } = {}) {
  const sonuc = await mitTransaktion(async (c) => {
    const { rows } = await c.query("SELECT id, durum, avatar_url FROM users WHERE id=$1 FOR UPDATE", [userId]);
    if (!rows[0] || rows[0].durum !== 'silme_bekliyor') return null;
    await c.query(
      `UPDATE users SET
         ad='Silinmiş', soyad='Üye', email='silindi+' || id || '@silindi.kapbeni.invalid',
         phone='silindi-' || id, phone_verified=false, telefon_dogrulandi=false, email_dogrulandi=false,
         tc_no_hash=NULL, tc_hmac=NULL, tc_maske=NULL, tc_dogrulama_durumu='yok', tc_dogrulandi=false, tc_dogrulama_referans=NULL, kimlik_kontrol_yontemi=NULL, kimlik_kontrol_zamani=NULL,
         tc_dogrulama_yontemi=NULL, tc_dogrulama_zamani=NULL, kimlik_belge_hmac=NULL, kimlik_belge_turu=NULL, kimlik_belge_ulke=NULL, kimlik_no_turu=NULL,
         dogum_yili=NULL, cinsiyet=NULL, telefon_dogrulanan=NULL, telefon_dogrulama_zamani=NULL, apple_id=NULL, vkn=CASE WHEN length(coalesce(vkn,''))=11 OR hesap_tipi<>'kurumsal' THEN NULL ELSE vkn END,
         yetkili_kisi=NULL, ticari_adres=NULL, isletme_telefon=NULL, isletme_eposta=NULL, kep_adresi=NULL, kayitli_satici=false, kayitli_satici_at=NULL, iban=NULL, avatar_url=NULL, hakkinda=NULL, hakkimda=NULL,
         takma_ad=NULL, takma_ad_aktif=false, ilce=NULL, google_id=NULL,
         password_hash='!', reset_token=NULL, reset_token_exp=NULL, email_dogrulama_token=NULL,
         telefon_otp=NULL, otp_expires_at=NULL, token_version=COALESCE(token_version,0)+1,
         durum='silindi', silindi_at=NOW()
       WHERE id=$1`, [userId]);
    // Inserate endgueltig beenden; die Zeilen bleiben fuer Belege/Beschwerden erhalten.
    const { rows: ilan } = await c.query(
      `UPDATE ilanlar SET ilan_durum='pasif', silme_oncesi_durum=NULL, yayin_durum='kaldirildi' WHERE user_id=$1 RETURNING uuid`, [userId]);
    await c.query('DELETE FROM adresler WHERE kullanici_id=$1', [userId]);
    await c.query('DELETE FROM ticari_inceleme WHERE user_id=$1', [userId]);
    await c.query('DELETE FROM ilan_verme_kaydi WHERE user_id=$1', [userId]);   // Fix 35: Einstell-Zähler
    const portal = await require('./portalDavet').hesapSilindi(c, userId);   // Portalbewertung: löschen bzw. Widerruf vormerken
    await c.query('DELETE FROM arama_gecmisi WHERE user_id=$1', [userId]);   // Fix 8b: Suchverlauf (K9.3)
    // Bildirim anahtarları: ein geschlossenes Konto bekommt keine Meldungen mehr
    await c.query('DELETE FROM push_cihazlari WHERE user_id=$1', [userId]);
    await c.query('DELETE FROM web_push_abonelik WHERE user_id=$1', [userId]);
    await c.query('DELETE FROM banka_bilgileri WHERE user_id=$1', [userId]); // Paket B (P5): Bankdaten weg
    // Kimlik-Kontrolle (App): Codes und Ergebnisliste gehören zum Konto
    await c.query('DELETE FROM kimlik_app_kodlari WHERE user_id=$1', [userId]);
    await c.query('DELETE FROM kimlik_app_sonuclari WHERE user_id=$1', [userId]);
    return { ilanlar: ilan.map(r => r.uuid), avatar: rows[0].avatar_url, portal };
  });
  if (!sonuc) return false;
  if (sonuc.portal) require('./portalDavet').isle().catch((e) => console.error('[portal-davet]', e.message));
  // v1.64: Profilbild-Datei lag vorher nach der Anonymisierung weiter herum → lokal + R2 löschen
  try { await require('./medyaDepo').sil(sonuc.avatar); } catch (e) { console.error('[hesapSilme] Avatar:', e.message); }
  try { const { deleteListing } = require('./meiliSync'); for (const uuid of sonuc.ilanlar) await deleteListing(uuid); } catch {}
  // Auftragssammlung G: Bilder der beendeten Inserate ins Archiv (Snapshot je Inserat).
  let arsiv = 0;
  try { arsiv = await require('./ilanArsiv').kontoArsivle(userId, hemen ? { sadeceDelil: true, kaynak } : {}); } catch (e) { console.error('[hesapSilme] Archiv:', e.message); }
  await auditLog('hesap.anonimlestirildi', kaynak, { userId, hedefTip: 'user', hedefId: userId,
    detay: { beendete_ilanlar: sonuc.ilanlar.length, arsivlenen: arsiv, hemen } });
  return true;
}

/** Taeglicher Lauf: alle Antraege mit abgelaufener Frist anonymisieren.
 *  `nurIds` begrenzt den Lauf (Tests: nur das eigene Konto; Stufe B 02.12.2026 — der Test
 *  hatte sonst auch ein überfälliges Seed-Konto anonymisiert). */
async function fristAbgelaufenLauf({ nurIds = null } = {}) {
  const { rows } = await pool.query(
    `SELECT id FROM users WHERE durum='silme_bekliyor' AND silinme_istegi < NOW() - ($1 || ' days')::interval
       AND ($2::int[] IS NULL OR id = ANY($2::int[])) ORDER BY silinme_istegi`,
    [String(FRIST_TAGE), nurIds]);
  let n = 0;
  for (const { id } of rows) {
    try { if (await anonimlestir(id)) n++; }
    catch (e) { console.error(`[CRON] Anonymisierung user#${id} fehlgeschlagen:`, e.message); }
  }
  return { gefunden: rows.length, anonimlestirildi: n };
}

const INAKTIF_GUN = 90;
/** v1.64 (Burak 03.12.2026): Konten ohne Anmeldung seit über 3 Monaten → Fotos/Videos ihrer
 *  BEENDETEN İlanlar löschen (lokal + R2). Laufende İlanlar, Profilbild und Belegfälle bleiben. */
async function inaktifMedyaSil({ nurIds = null } = {}) {
  const { rows } = await pool.query(
    `SELECT i.id, i.uuid, i.video_url, i.video_poster_url FROM ilanlar i JOIN users u ON u.id=i.user_id
      WHERE u.durum='aktif' AND COALESCE(u.son_giris_at, u.created_at) < NOW() - ($1 || ' days')::interval
        AND i.ilan_durum NOT IN ('aktif','moderasyonda')
        AND (EXISTS(SELECT 1 FROM ilan_fotograflar f WHERE f.ilan_id=i.id) OR i.video_url IS NOT NULL)
        AND ($2::int[] IS NULL OR u.id = ANY($2::int[]))`, [String(INAKTIF_GUN), nurIds]);
  const { delilVar } = require('./ilanArsiv'); const bild = require('./bild'); const path = require('path');
  let ilanlar = 0, dosyalar = 0;
  for (const i of rows) {
    if (await delilVar(i.id)) continue;
    const { rows: f } = await pool.query('DELETE FROM ilan_fotograflar WHERE ilan_id=$1 RETURNING url, orijinal_url, arka_plan_bekleyen_url', [i.id]);
    await pool.query('UPDATE ilanlar SET video_url=NULL, has_video=false, video_poster_url=NULL, video_durum=NULL, video_is_id=NULL WHERE id=$1', [i.id]);
    const urls = [];
    for (const u of [...f.flatMap((x) => [x.url, x.orijinal_url, x.arka_plan_bekleyen_url]), i.video_url, i.video_poster_url]) {
      if (!u || !path.basename(u).startsWith(`${i.uuid}_`)) continue;   // nur eigene Dateien
      urls.push(u); const k = bild.kleinUrl(u); if (k && k !== u) urls.push(k);
    }
    dosyalar += await require('./medyaDepo').sil(urls);
    ilanlar++;
  }
  if (ilanlar) await auditLog('medya.inaktif_silindi', 'cron', { detay: { ilanlar, dosyalar, gun: INAKTIF_GUN } });
  return { ilanlar, dosyalar };
}

module.exports = { FRIST_TAGE, INAKTIF_GUN, silmeTalebi, silmeIptal, anonimlestir, fristAbgelaufenLauf, inaktifMedyaSil };
