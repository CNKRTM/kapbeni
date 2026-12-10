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
//  - Seit 07.12.2026 (Sitzung 24): super_fiyatlar.fiyat ist NETTO, brutto = lib/kdv.js je Zeile.
//    Die öffentliche Liste liefert fiyat = brutto (Anzeige groß) und netto (Anzeige „+ %20 KDV“).
//  - Sammelkasse: hesaplaSepet() → kalem_tipi 'super_sepet' mit Zeilen in siparis_kalemleri.
// ════════════════════════════════════════════════════════════════════════════
const { pool } = require('../db/pool');
const { oeffentlichSql } = require('./oeffentlich');
const { SiparisHata } = require('./paketSiparis');
const KDV = require('./kdv');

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
    bireysel: rows.filter((r) => r.tur === 'bireysel').map((r) => ({ kod: r.kod, gun: r.gun, netto: Number(r.fiyat), fiyat: KDV.bruttoTl(r.fiyat, r.kdv_orani), kdv_orani: Number(r.kdv_orani), ad: r.ad })),
    kurumsal: rows.filter((r) => r.tur === 'kurumsal').map((r) => ({ kod: r.kod, birim: r.birim, birim_gun: r.birim_gun, gun: r.gun, netto: Number(r.fiyat), fiyat: KDV.bruttoTl(r.fiyat, r.kdv_orani), kdv_orani: Number(r.kdv_orani), ad: r.ad })),
    kdv_dahil: false,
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
  const { rows: [i] } = await db.query(`SELECT i.id, i.uuid, i.baslik, i.user_id, i.kategori_id, i.ilan_no, i.ilan_numarasi, i.boost_type, i.boost_bitis,
      ${oeffentlichSql('i')} AS yayinda, ${superSql('i')} AS super_aktif
    FROM ilanlar i WHERE ${uuid ? 'i.uuid=$1' : 'i.id=$1::int'} ${forUpdate ? 'FOR UPDATE OF i' : ''}`, [s]);
  if (!i) throw new SuperHata('İlan bulunamadı.', 404);
  if (i.user_id !== user.id) throw new SuperHata('Bu ilan size ait değil.', 403);
  if (!i.yayinda) throw new SuperHata('Süper İlan yalnız yayındaki ilanlar için alınabilir.', 409);
  return i;
}

const tur = (user) => (user.hesap_tipi === 'kurumsal' ? 'kurumsal' : 'bireysel');

/**
 * Kupon anwenden (lib/kupon.js). Ohne Code: kein Rabatt. opt.req gesetzt = Vorschau aus der Oberfläche
 * (Rate-Limit + Fehlversuche zählen); ohne req = Bestellung (Server prüft erneut, ungültig → Abbruch).
 */
async function kuponUygula(db, user, kod, kapsam, satirlar, opt = {}) {
  const K = require('./kupon');
  if (!K.kodTemiz(kod)) return { kupon: null, indirimNettoKurus: 0, gorunum: null };
  const args = { kod, user, tur: kapsam, satirlar };
  const r = opt.req ? await K.onizlemeKontrol(db, opt.req, args) : await K.hesapla(db, args);
  return { ...r, gorunum: K.gorunum(r.kupon, r.indirimNettoKurus) };
}

/**
 * Preis für Süper auf ein eigenes İlan (bireysel-Stufe; auch kurumsal Konten dürfen einzeln kaufen).
 * Ergebnis passt zu paketSiparis.olustur(): { tur, kalem_tipi, super, ilan, kupon, urun_adi, snapshot, ...tutarlar }
 */
async function hesaplaSuper(db, user, { ilan_id, kod, kupon_kodu }, opt = {}) {
  const f = (await db.query(`SELECT * FROM super_fiyatlar WHERE kod=$1 AND aktif AND tur='bireysel'`, [String(kod || '').slice(0, 40)])).rows[0];
  if (!f) throw new SuperHata('Süper İlan seçeneği bulunamadı.', 404);
  const ilan = await ilanKontrol(db, user, ilan_id);
  const ana = await anaKategori(db, ilan.kategori_id);
  const netto = r2(Number(f.fiyat) * ana.faktor);   // Netto auf 2 Stellen (Faktor), brutto je Zeile in lib/kdv.js
  // E2 (Fix 8a): einheitliche İlan-Nummer = ilan_no (wie auf der Detailseite); ilan_numarasi nur Rückfall für Altbestand
  const no = ilan.ilan_no || ilan.ilan_numarasi || ilan.id;
  const k = await kuponUygula(db, user, kupon_kodu, 'super', [{ netto_kurus: KDV.kurus(netto), urun_kodu: f.kod }], opt);
  return { tur: tur(user), kalem_tipi: 'super', super: f, ilan, kupon: k.kupon, kupon_gorunum: k.gorunum,
    urun_adi: `Kap Beni Süper İlan ${f.gun} gün (İlan No ${no})`,
    snapshot: { kod: f.kod, ad: f.ad, gun: f.gun, fiyat: Number(f.fiyat), netto, faktor: ana.faktor, ana_kategori: ana.slug,
      ilan_id: ilan.id, ilan_uuid: String(ilan.uuid), ilan_no: no, baslik: ilan.baslik, uzatma: !!ilan.super_aktif },
    ...KDV.tutarlarNetto(netto, f.kdv_orani, k.indirimNettoKurus) };
}

/** Preis für ein Kurumsal-Kontingent. Nur kurumsal Konten (users.hesap_tipi, wie beim Paketkauf). */
async function hesaplaKurumsal(db, user, { kod, kupon_kodu }, opt = {}) {
  if (tur(user) !== 'kurumsal') throw new SuperHata('Kurumsal paketler yalnız kurumsal hesaplar içindir.', 403);
  if (!require('./kurumsal').vknDurumu(user).ok) throw new SuperHata(require('./kurumsal').VKN_MESAJ, 403);   // Paket 26-K
  const f = (await db.query(`SELECT * FROM super_fiyatlar WHERE kod=$1 AND aktif AND tur='kurumsal'`, [String(kod || '').slice(0, 40)])).rows[0];
  if (!f) throw new SuperHata('Kurumsal Süper paketi bulunamadı.', 404);
  const k = await kuponUygula(db, user, kupon_kodu, 'super_kurumsal', [{ netto_kurus: KDV.kurus(f.fiyat), urun_kodu: f.kod }], opt);
  return { tur: 'kurumsal', kalem_tipi: 'super_kurumsal', super: f, ilan: null, kupon: k.kupon, kupon_gorunum: k.gorunum,
    urun_adi: `Kap Beni ${f.ad} (${f.birim} × ${f.birim_gun} gün Süper İlan, ${f.gun} gün geçerli)`,
    snapshot: { kod: f.kod, ad: f.ad, birim: f.birim, birim_gun: f.birim_gun, gun: f.gun, fiyat: Number(f.fiyat), netto: Number(f.fiyat) },
    ...KDV.tutarlarNetto(Number(f.fiyat), f.kdv_orani, k.indirimNettoKurus) };
}

// Fester Rechnungstext je Laufzeit (D-1: gleicher Text = gleicher KolayBi-Artikel; ohne Datum/Nummer)
const GATEWAY_KOD = { 1: 'SUPER_ILAN_1GUN', 7: 'SUPER_ILAN_7GUN', 30: 'SUPER_ILAN_1AY' };
const kalemAd = (gun) => (gun === 30 ? 'KapBeni Süper İlan 1 Ay' : `KapBeni Süper İlan ${gun} Gün`);
const SEPET_MAX = 20;

/**
 * Sammelkasse: mehrere eigene İlanlar in EINER Bestellung (kalem_tipi 'super_sepet').
 * b.kalemler = [{ ilan_id, kod }] (1–20, je İlan einmal, nur yayında und ohne aktives Süper).
 * Positionen zum vollen Listenpreis (netto), brutto je Zeile; Kopf mit Belegrabatt-Stelle (Kupon später, heute 0).
 */
async function hesaplaSepet(db, user, b = {}, opt = {}) {
  const liste = Array.isArray(b.kalemler) ? b.kalemler : [];
  if (!liste.length) throw new SuperHata('En az bir ilan seçin.', 400);
  if (liste.length > SEPET_MAX) throw new SuperHata(`En fazla ${SEPET_MAX} ilan seçebilirsiniz.`, 400);
  const { rows: fl } = await db.query(`SELECT * FROM super_fiyatlar WHERE aktif AND tur='bireysel'`);
  const fiyatlar = new Map(fl.map((f) => [f.kod, f]));
  const gesehen = new Set();
  const kalemler = [];
  for (const [k, x] of liste.entries()) {
    const f = fiyatlar.get(String(x?.kod || '').slice(0, 40));
    if (!f) throw new SuperHata('Süper İlan seçeneği bulunamadı.', 404);
    const ilan = await ilanKontrol(db, user, x?.ilan_id);
    if (gesehen.has(ilan.id)) throw new SuperHata('Bir ilan yalnız bir kez seçilebilir.', 400);
    gesehen.add(ilan.id);
    if (ilan.super_aktif) throw new SuperHata('Bu ilan zaten Süper.', 409, { ilan_id: ilan.id });
    const ana = await anaKategori(db, ilan.kategori_id);
    const netto = r2(Number(f.fiyat) * ana.faktor);
    const s = KDV.satir(netto, 1, f.kdv_orani);
    const no = ilan.ilan_no || ilan.ilan_numarasi || ilan.id;   // E2: einheitlich ilan_no
    kalemler.push({ sira: k + 1, kalem_tipi: 'super', ilan_id: ilan.id, super_fiyat_id: f.id,
      kod: GATEWAY_KOD[f.gun] || `SUPER_ILAN_${f.gun}GUN`, ad: kalemAd(f.gun), aciklama: `İlan No ${no}`, adet: 1, gun: f.gun,
      faktor: ana.faktor, ...s,
      snapshot: { fiyat_kod: f.kod, liste_netto: Number(f.fiyat), netto, ilan_uuid: String(ilan.uuid), ilan_no: no, baslik: ilan.baslik, ana_kategori: ana.slug } });
  }
  // Kupon (08.12.2026): Belegrabatt netto auf den Kopf, Positionen bleiben beim vollen Listenpreis
  const k = await kuponUygula(db, user, b.kupon_kodu, 'super', kalemler.map((s) => ({ netto_kurus: s.netto_kurus, urun_kodu: s.snapshot.fiyat_kod })), opt);
  return { tur: tur(user), kalem_tipi: 'super_sepet', super: null, ilan: null, kupon: k.kupon, kupon_gorunum: k.gorunum, kalemler,
    urun_adi: `Kap Beni Süper İlan (${kalemler.length} ilan)`,
    snapshot: { adet: kalemler.length, kalemler: kalemler.map((s) => ({ ilan_id: s.ilan_id, ilan_uuid: s.snapshot.ilan_uuid, gun: s.gun, kod: s.kod })) },
    ...KDV.kopfAusZeilen(kalemler, k.indirimNettoKurus) };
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
  const { rows } = await pool.query(`SELECT i.id AS ilan_id, i.uuid, i.baslik, i.fiyat, i.ilan_no, i.ilan_numarasi, i.sehir, i.ilce, i.kategori_id,
      (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id AND ana_foto=true LIMIT 1) AS resim,
      CASE WHEN ${superSql('i')} THEN i.boost_bitis END AS boost_bitis, ${oeffentlichSql('i')} AS yayinda
    FROM ilanlar i WHERE i.user_id=$1 AND (${oeffentlichSql('i')} OR ${superSql('i')})
    ORDER BY (${superSql('i')}) DESC, i.created_at DESC LIMIT 200`, [userId]);
  // Süper-Preise je İlan (Kategorie-Faktor), netto + brutto – für die Auswahl in İlanlarım (Sammelkasse)
  const { rows: fl } = await pool.query(`SELECT kod, gun, fiyat, kdv_orani FROM super_fiyatlar WHERE aktif AND tur='bireysel' ORDER BY sira, id`);
  const faktorCache = new Map();
  const ilanlar = [];
  for (const r of rows) {
    if (!faktorCache.has(r.kategori_id)) faktorCache.set(r.kategori_id, (await anaKategori(pool, r.kategori_id)).faktor);
    const faktor = faktorCache.get(r.kategori_id);
    const sf = fl.map((f) => { const netto = r2(Number(f.fiyat) * faktor); return { kod: f.kod, gun: f.gun, netto, brutto: KDV.bruttoTl(netto, f.kdv_orani) }; });
    const { kategori_id, ...rest } = r;
    ilanlar.push({ ...rest, uuid: String(r.uuid), fiyat: Number(r.fiyat), faktor, super_fiyatlar: sf });
  }
  return { ilanlar, kontingent: await kontingentOzet(pool, userId) };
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
      icerik: `"${ilan}" ilanının Süper İlan süresi yarın sona eriyor. İstersen uzatabilirsin.`, link: '/#/paketler?tip=bireysel',
      kaynakTip: 'ilan', kaynakId: r.id,
      push: { tur: 'hesap', metin: { anahtar: 'super_yarin', p: { ilan } }, olay: `super_yarin:${r.id}:${new Date(r.boost_bitis).getTime()}` } });
    o.uyari++;
  }
  // 2) Abgelaufen → zurücksetzen (boost_bitis bleibt als Verlauf stehen)
  const { rows: biten } = await pool.query(`UPDATE ilanlar SET boost_type=NULL, boost_kalan_gun=0, super_uyari_at=NULL
     WHERE boost_type='super' AND boost_bitis IS NOT NULL AND boost_bitis <= now()
     RETURNING id, uuid, baslik, user_id, boost_bitis`);
  for (const r of biten) {
    // Fix 3 (Punkt 12): Ablauf durch İade/Storno verursacht (letzte Bewegung = iade, Ende = Zeitpunkt der İade) →
    // keine Ablauf-Meldung, die eigene Meldung „Süper İlan iptal edildi“ kam schon aus lib/iade.js
    const { rows: [son] } = await pool.query('SELECT kaynak, yeni_bitis FROM super_hareketleri WHERE ilan_id=$1 ORDER BY id DESC LIMIT 1', [r.id]);
    const durchIade = son && son.kaynak === 'iade' && Math.abs(new Date(son.yeni_bitis).getTime() - new Date(r.boost_bitis).getTime()) < 60000;
    if (durchIade) { await syncListing(String(r.uuid)); o.biten++; continue; }
    const ilan = bildirim.kisalt(r.baslik, 60);
    await bildirim.gonder({ userId: r.user_id, tip: 'super_bitti', baslik: 'Süper İlan süren bitti',
      icerik: `"${ilan}" ilanının Süper İlan süresi sona erdi. İlanın normal şekilde yayında kalmaya devam ediyor.`, link: '/#/paketler?tip=bireysel',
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

module.exports = { superSql, SuperHata, fiyatListesi, anaKategori, ilanKontrol, hesaplaSuper, hesaplaKurumsal, hesaplaSepet, SEPET_MAX,
  superUzat, kontingentAc, kontingentOzet, kontingentKullan, benim, cronLauf };
