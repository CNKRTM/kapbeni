// ════════════════════════════════════════════════════════════════════════════
//  Süper İlan (Sitzung 21, 07.12.2026, GO Burak).
//
//  Bezahlte Hervorhebung einer Anzeige: Sie erscheint im Süper-Bereich der Startseite, in Keşfet
//  und in ihrer Kategorie (rotierend). Kap Beni verspricht nur Sichtbarkeit – keine Verkäufe,
//  keine Klicks, keine Prüfung des İlan.
//
//  EINZIGE Wahrheit: ilanlar.boost_type='super' UND ilanlar.boost_bitis > now().
//  vitamin_tier / one_cikarildi werden nicht mehr gelesen; boost_kalan_gun ist nur abgeleitet.
//
//  - Preise aus super_fiyatlar (Admin pflegt), Kategorie-Faktor aus super_kategori_faktor
//    (je Hauptkategorie). Preis wird IMMER hier berechnet, nie vom Client übernommen.
//  - Bestellung läuft über den vorhandenen Weg lib/paketSiparis.js (kalem_tipi 'super' bzw.
//    'super_kurumsal') → routes/odeme.js → iyzico → odendiIsaretle() → superUzat()/kontingentAc().
//  - Kurumsal: Kontingent „Süper-Wochen“ (1 Einheit = 1 İlan 7 Tage), verfällt nach 30 Tagen.
// ════════════════════════════════════════════════════════════════════════════
const { pool } = require('../db/pool');
const { oeffentlichSql } = require('./oeffentlich');
const { SiparisHata, tutarlar } = require('./paketSiparis');

const r2 = (n) => Math.round(Number(n) * 100) / 100;

/** SQL-Bedingung „ist gerade Süper“ für den Alias a (Standard i). */
const superSql = (a = 'i') => `(${a}.boost_type='super' AND ${a}.boost_bitis IS NOT NULL AND ${a}.boost_bitis > now())`;

// Unterklasse von SiparisHata → routes/odeme.js antwortet mit status + hata wie beim Paketkauf
class SuperHata extends SiparisHata {}

/** Öffentliche Preisliste (nur aktive Zeilen) + Faktor je Hauptkategorie (slug → Zahl). */
async function fiyatListesi(db = pool) {
  const { rows } = await db.query('SELECT * FROM super_fiyatlar WHERE aktif ORDER BY sira, id');
  const { rows: f } = await db.query(`SELECT k.slug, f.faktor FROM super_kategori_faktor f JOIN kategoriler k ON k.id=f.kategori_id
     WHERE k.ust_id IS NULL ORDER BY k.sira, k.id`);
  return {
    bireysel: rows.filter((r) => r.tur === 'bireysel').map((r) => ({ kod: r.kod, gun: r.gun, fiyat: Number(r.fiyat), ad: r.ad })),
    kurumsal: rows.filter((r) => r.tur === 'kurumsal').map((r) => ({ kod: r.kod, birim: r.birim, birim_gun: r.birim_gun, gun: r.gun, fiyat: Number(r.fiyat), ad: r.ad })),
    kategori_faktor: Object.fromEntries(f.map((x) => [x.slug, Number(x.faktor)])),
  };
}

/** Hauptkategorie (oberste Ebene) samt Faktor für eine Kategorie-ID. */
async function anaKategori(db, kategoriId) {
  if (!kategoriId) return { id: null, slug: null, faktor: 1 };
  const { rows: [k] } = await db.query(`WITH RECURSIVE up AS (
      SELECT id, ust_id, slug, 0 AS t FROM kategoriler WHERE id=$1
      UNION ALL SELECT k.id, k.ust_id, k.slug, up.t+1 FROM kategoriler k JOIN up ON k.id=up.ust_id WHERE up.t < 6)
    SELECT u.id, u.slug, COALESCE(f.faktor, 1) AS faktor FROM up u LEFT JOIN super_kategori_faktor f ON f.kategori_id=u.id
     WHERE u.ust_id IS NULL LIMIT 1`, [kategoriId]);
  return k ? { id: k.id, slug: k.slug, faktor: Number(k.faktor) || 1 } : { id: null, slug: null, faktor: 1 };
}

/**
 * Eigenes, öffentlich sichtbares İlan laden (id oder uuid). Wirft SuperHata.
 * forUpdate: Zeile sperren (innerhalb einer Transaktion).
 */
async function ilanKontrol(db, user, ilanId, { forUpdate = false } = {}) {
  const s = String(ilanId ?? '').trim();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
  if (!uuid && !/^\d{1,10}$/.test(s)) throw new SuperHata('İlan bulunamadı.', 404);
  const { rows: [i] } = await db.query(`SELECT i.id, i.uuid, i.baslik, i.user_id, i.kategori_id, i.ilan_numarasi, i.boost_type, i.boost_bitis,
      ${oeffentlichSql('i')} AS yayinda, ${superSql('i')} AS super_aktif
    FROM ilanlar i WHERE ${uuid ? 'i.uuid=$1' : 'i.id=$1::int'} ${forUpdate ? 'FOR UPDATE OF i' : ''}`, [s]);
  if (!i) throw new SuperHata('İlan bulunamadı.', 404);
  if (i.user_id !== user.id) throw new SuperHata('Bu ilan size ait değil.', 403);
  if (!i.yayinda) throw new SuperHata('Süper İlan yalnız yayındaki ilanlar için alınabilir.', 409);
  return i;
}

const tur = (user) => (user.hesap_tipi === 'kurumsal' ? 'kurumsal' : 'bireysel');

/**
 * Preis für Süper auf ein eigenes İlan (bireysel-Stufe; auch kurumsal Konten dürfen einzeln kaufen).
 * Ergebnis passt zu paketSiparis.olustur(): { tur, kalem_tipi, super, ilan, kupon, urun_adi, snapshot, ...tutarlar }
 */
async function hesaplaSuper(db, user, { ilan_id, kod }) {
  const f = (await db.query(`SELECT * FROM super_fiyatlar WHERE kod=$1 AND aktif AND tur='bireysel'`, [String(kod || '').slice(0, 40)])).rows[0];
  if (!f) throw new SuperHata('Süper İlan seçeneği bulunamadı.', 404);
  const ilan = await ilanKontrol(db, user, ilan_id);
  const ana = await anaKategori(db, ilan.kategori_id);
  const brutto = r2(Number(f.fiyat) * ana.faktor);
  const no = ilan.ilan_numarasi || ilan.id;
  return { tur: tur(user), kalem_tipi: 'super', super: f, ilan, kupon: null,
    urun_adi: `Kap Beni Süper İlan ${f.gun} gün (İlan No ${no})`,
    snapshot: { kod: f.kod, ad: f.ad, gun: f.gun, fiyat: Number(f.fiyat), faktor: ana.faktor, ana_kategori: ana.slug,
      ilan_id: ilan.id, ilan_uuid: String(ilan.uuid), ilan_no: no, baslik: ilan.baslik, uzatma: !!ilan.super_aktif },
    ...tutarlar(brutto, 0, f.kdv_orani) };
}

/** Preis für ein Kurumsal-Kontingent. Nur kurumsal Konten (users.hesap_tipi, wie beim Paketkauf). */
async function hesaplaKurumsal(db, user, { kod }) {
  if (tur(user) !== 'kurumsal') throw new SuperHata('Kurumsal paketler yalnız kurumsal hesaplar içindir.', 403);
  const f = (await db.query(`SELECT * FROM super_fiyatlar WHERE kod=$1 AND aktif AND tur='kurumsal'`, [String(kod || '').slice(0, 40)])).rows[0];
  if (!f) throw new SuperHata('Kurumsal Süper paketi bulunamadı.', 404);
  return { tur: 'kurumsal', kalem_tipi: 'super_kurumsal', super: f, ilan: null, kupon: null,
    urun_adi: `Kap Beni ${f.ad} (${f.birim} × ${f.birim_gun} gün Süper İlan, ${f.gun} gün geçerli)`,
    snapshot: { kod: f.kod, ad: f.ad, birim: f.birim, birim_gun: f.birim_gun, gun: f.gun, fiyat: Number(f.fiyat) },
    ...tutarlar(Number(f.fiyat), 0, f.kdv_orani) };
}

/**
 * Süper setzen bzw. verlängern (läuft schon → bitis + gun, sonst now() + gun). In einer offenen Transaktion c.
 * Ergebnis { uuid, onceki, yeni } oder null (İlan gibt es nicht mehr). Meili-Sync macht der Aufrufer NACH dem COMMIT.
 */
async function superUzat(c, ilanId, gun, kaynak, { siparisId = null, kontingentId = null, userId = null } = {}) {
  const { rows: [i] } = await c.query('SELECT id, uuid, boost_type, boost_bitis FROM ilanlar WHERE id=$1 FOR UPDATE', [ilanId]);
  if (!i) return null;
  const { rows: [n] } = await c.query(`UPDATE ilanlar SET boost_type='super',
        boost_bitis = (CASE WHEN boost_type='super' AND boost_bitis > now() THEN boost_bitis ELSE now() END) + make_interval(days => $2),
        super_uyari_at = NULL, updated_at = now()
      WHERE id=$1 RETURNING boost_bitis`, [ilanId, Number(gun)]);
  await c.query(`UPDATE ilanlar SET boost_kalan_gun = GREATEST(0, CEIL(EXTRACT(EPOCH FROM (boost_bitis - now())) / 86400))::int WHERE id=$1`, [ilanId]);
  const onceki = i.boost_type === 'super' && i.boost_bitis && new Date(i.boost_bitis) > new Date() ? i.boost_bitis : null;
  await c.query(`INSERT INTO super_hareketleri (ilan_id, user_id, kaynak, siparis_id, kontingent_id, gun, onceki_bitis, yeni_bitis)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [ilanId, userId, kaynak, siparisId, kontingentId, Number(gun), onceki, n.boost_bitis]);
  return { uuid: String(i.uuid), onceki, yeni: n.boost_bitis };
}

/** Kontingent nach Zahlung anlegen (in Transaktion c). */
async function kontingentAc(c, s) {
  const sn = s.urun_snapshot || {};
  const f = (await c.query('SELECT * FROM super_fiyatlar WHERE id=$1', [s.super_fiyat_id])).rows[0] || {};
  const birim = Number(sn.birim ?? f.birim ?? 0); const gun = Number(sn.gun ?? f.gun ?? 30); const bg = Number(sn.birim_gun ?? f.birim_gun ?? 7);
  const { rows: [k] } = await c.query(`INSERT INTO super_kontingent (user_id, siparis_id, super_fiyat_id, birim_toplam, birim_kalan, birim_gun, bitis, test_verisi)
     VALUES ($1,$2,$3,$4,$4,$5, now() + make_interval(days => $6), $7)
     ON CONFLICT (siparis_id) DO UPDATE SET siparis_id=EXCLUDED.siparis_id RETURNING *`,
  [s.user_id, s.id, s.super_fiyat_id, birim, bg, gun, !!s.test_verisi]);
  return k;
}

/** Aktive Kontingente eines Nutzers zusammengefasst → { birim_kalan, bitis, liste } | null */
async function kontingentOzet(db, userId) {
  const { rows } = await db.query(`SELECT id, birim_toplam, birim_kalan, birim_gun, baslangic, bitis FROM super_kontingent
     WHERE user_id=$1 AND iptal_at IS NULL AND bitis > now() AND birim_kalan > 0 ORDER BY bitis`, [userId]);
  if (!rows.length) return null;
  return { birim_kalan: rows.reduce((a, r) => a + r.birim_kalan, 0), bitis: rows[0].bitis,
    liste: rows.map((r) => ({ birim_toplam: r.birim_toplam, birim_kalan: r.birim_kalan, birim_gun: r.birim_gun, baslangic: r.baslangic, bitis: r.bitis })) };
}

/** Eine Kontingent-Einheit auf ein eigenes İlan einlösen. → { ilan_id, boost_bitis, birim_kalan } */
async function kontingentKullan(user, ilanId) {
  const c = await pool.connect();
  let sonuc; let uuid;
  try {
    await c.query('BEGIN');
    const ilan = await ilanKontrol(c, user, ilanId, { forUpdate: true });
    const { rows: [k] } = await c.query(`SELECT * FROM super_kontingent WHERE user_id=$1 AND iptal_at IS NULL AND bitis > now() AND birim_kalan > 0
       ORDER BY bitis, id LIMIT 1 FOR UPDATE`, [user.id]);
    if (!k) throw new SuperHata('Kullanılabilir Süper İlan hakkınız yok.', 409);
    await c.query('UPDATE super_kontingent SET birim_kalan = birim_kalan - 1 WHERE id=$1', [k.id]);
    const u = await superUzat(c, ilan.id, k.birim_gun, 'kontingent', { kontingentId: k.id, userId: user.id });
    await c.query('COMMIT');
    uuid = u.uuid;
    const oz = await kontingentOzet(pool, user.id);
    sonuc = { ilan_id: ilan.id, boost_bitis: u.yeni, gun: k.birim_gun, birim_kalan: oz ? oz.birim_kalan : 0 };
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  try { await require('./meiliSync').syncListing(uuid); } catch { /* nie stören */ }
  return sonuc;
}

/** Eigene İlanlar mit Süper-Status (für die Auswahl beim Kauf). */
async function benim(userId) {
  const { rows } = await pool.query(`SELECT i.id AS ilan_id, i.uuid, i.baslik, i.fiyat, i.ilan_numarasi, i.sehir, i.ilce,
      (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id AND ana_foto=true LIMIT 1) AS resim,
      CASE WHEN ${superSql('i')} THEN i.boost_bitis END AS boost_bitis, ${oeffentlichSql('i')} AS yayinda
    FROM ilanlar i WHERE i.user_id=$1 AND (${oeffentlichSql('i')} OR ${superSql('i')})
    ORDER BY (${superSql('i')}) DESC, i.created_at DESC LIMIT 200`, [userId]);
  return { ilanlar: rows.map((r) => ({ ...r, uuid: String(r.uuid), fiyat: Number(r.fiyat) })), kontingent: await kontingentOzet(pool, userId) };
}

// ── Cron: Erinnerung 1 Tag vorher, Ablauf, Resttage ─────────────────────────
async function cronLauf() {
  const bildirim = require('./bildirim');
  const { syncListing } = require('./meiliSync');
  const o = { uyari: 0, biten: 0 };
  // 1) Läuft in ≤ 24 h ab und wurde nicht erst innerhalb des letzten Tages gekauft/verlängert (sonst sofortige Meldung bei 1-Tages-Süper)
  const { rows: yarin } = await pool.query(`UPDATE ilanlar i SET super_uyari_at = now()
     WHERE i.boost_type='super' AND i.boost_bitis > now() AND i.boost_bitis <= now() + interval '24 hours' AND i.super_uyari_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM super_hareketleri h WHERE h.ilan_id=i.id AND h.created_at > i.boost_bitis - interval '25 hours')
     RETURNING i.id, i.uuid, i.baslik, i.user_id, i.boost_bitis`);
  for (const r of yarin) {
    const ilan = bildirim.kisalt(r.baslik, 60);
    await bildirim.gonder({ userId: r.user_id, tip: 'super_yarin', baslik: 'Süper İlan süren yarın bitiyor',
      icerik: `„${ilan}“ ilanının Süper İlan süresi yarın sona eriyor. İstersen uzatabilirsin.`, link: '/#/paketler?tab=bireysel',
      kaynakTip: 'ilan', kaynakId: r.id,
      push: { tur: 'hesap', metin: { anahtar: 'super_yarin', p: { ilan } }, olay: `super_yarin:${r.id}:${new Date(r.boost_bitis).getTime()}` } });
    o.uyari++;
  }
  // 2) Abgelaufen → zurücksetzen (boost_bitis bleibt als Verlauf stehen)
  const { rows: biten } = await pool.query(`UPDATE ilanlar SET boost_type=NULL, boost_kalan_gun=0, super_uyari_at=NULL
     WHERE boost_type='super' AND boost_bitis IS NOT NULL AND boost_bitis <= now()
     RETURNING id, uuid, baslik, user_id, boost_bitis`);
  for (const r of biten) {
    const ilan = bildirim.kisalt(r.baslik, 60);
    await bildirim.gonder({ userId: r.user_id, tip: 'super_bitti', baslik: 'Süper İlan süren bitti',
      icerik: `„${ilan}“ ilanının Süper İlan süresi sona erdi. İlanın normal şekilde yayında kalmaya devam ediyor.`, link: '/#/paketler?tab=bireysel',
      kaynakTip: 'ilan', kaynakId: r.id,
      push: { tur: 'hesap', metin: { anahtar: 'super_bitti', p: { ilan } }, olay: `super_bitti:${r.id}:${new Date(r.boost_bitis).getTime()}` } });
    await syncListing(String(r.uuid));
    o.biten++;
  }
  // 3) Resttage für Altleser (Kompatibilität)
  await pool.query(`UPDATE ilanlar SET boost_kalan_gun = GREATEST(0, CEIL(EXTRACT(EPOCH FROM (boost_bitis - now())) / 86400))::int
     WHERE ${superSql('ilanlar')}`);
  return o;
}

module.exports = { superSql, SuperHata, fiyatListesi, anaKategori, ilanKontrol, hesaplaSuper, hesaplaKurumsal,
  superUzat, kontingentAc, kontingentOzet, kontingentKullan, benim, cronLauf };
