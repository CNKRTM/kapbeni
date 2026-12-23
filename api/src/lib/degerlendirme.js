// ════════════════════════════════════════════════════════════════════════════
//  Değerlendirmeler Käufer <-> Verkäufer (Stufe G1, 09, 02.12.2026)
//
//  Regeln (Burak 02.12.2026):
//  - Bewerten darf nur, wer zu DIESEM İlan echt mit der Gegenseite zu tun hatte:
//      a) beim „Satıldı“ als Käufer gewählt (ilanlar.alici_id), oder
//      b) angenommener Teklif (teklifler.status='kabul'), oder
//      c) Mesaj-Verlauf, in dem BEIDE Seiten geschrieben haben.
//  - Je İlan und Paar genau eine Bewertung (UNIQUE in der DB), Antwort des Bewerteten einmal.
//  - rol = Rolle des Bewerteten: 'satici' (Käufer bewertet Verkäufer) | 'alici'.
//  - Keine Vorabprüfung: sofort 'yayinda'. Der Admin kann mit Grund ausblenden ('gizli').
//  - Schnitt/Anzahl je Rolle stehen denormalisiert in users.*_puan_ort/_say (Karten, Suche).
//
//  Paket B (Sammelliste 4, Punkt 4, 07.12.2026):
//  - Zusätzliche Quelle d) Satış kaydı (satis_kayitlari, Satıldı mit Käufer oder „Bu ürünü aldım“
//    + Bestätigung des Verkäufers). Bewertungsfenster für Kauf-Quellen (a, b, d): 30 Tage.
//  - Gegenseitig + blind: neue Bewertung steht auf 'bekliyor', bis die Gegenseite zum selben İlan
//    bewertet hat (dann beide 'yayinda') oder 14 Tage vorbei sind (stündlicher Job gorunurlukIsle).
//  - Name bei der Bewertung: adimla (voller Name) | kisaltilmis (B*** Ö***) | anonim („Kap Beni kullanıcısı“).
//  - Teilnoten: urun_puan („Ürün ilandaki gibiydi“), iletisim_puan, guvenilirlik_puan, teslimat_puan
//    (Kargo: „Gönderim hızı ve paketleme“, Elden: „Buluşmaya zamanında geldi“), teslim_sekli.
//  - Erinnerungen (stündlich, hatirlatmaIsle): Elden 2 Std., Kargo 3 Tage nach Kargo-Nummer bzw.
//    nach Abschluss, zweite 7 Tage nach der ersten, danach keine. Bildirim + Push (TR).
// ════════════════════════════════════════════════════════════════════════════
const { query } = require('../db/pool');

// Alle (İlan, Gegenseite)-Paare, die der Nutzer $1 bewerten darf. Priorität der Quelle:
// gewählter Käufer > angenommener Teklif > beidseitiger Mesaj-Verlauf.
const PENCERE = "INTERVAL '30 days'"; // Paket B: Bewertungsfenster für Kauf-Quellen
const ADAY_SQL = `
  WITH roh AS (
    SELECT s.ilan_id, s.alici_id AS karsi_id, 'alici' AS karsi_rol, 0 AS prio, 'satis' AS kaynak
      FROM satis_kayitlari s WHERE s.satici_id=$1 AND s.durum='onaylandi' AND s.onay_at > NOW() - ${PENCERE}
    UNION ALL
    SELECT i.id AS ilan_id, i.alici_id AS karsi_id, 'alici' AS karsi_rol, 1 AS prio, 'secildi' AS kaynak
      FROM ilanlar i WHERE i.user_id=$1 AND i.alici_id IS NOT NULL AND COALESCE(i.satildi_at, i.updated_at) > NOW() - ${PENCERE}
    UNION ALL
    SELECT t.ilan_id, t.alici_id, 'alici', 2, 'teklif' FROM teklifler t WHERE t.satici_id=$1 AND t.status='kabul' AND t.guncellendi_at > NOW() - ${PENCERE}
    UNION ALL
    SELECT k.ilan_id, k.alici_id, 'alici', 3, 'mesaj' FROM konusmalar k
     WHERE k.satici_id=$1
       AND EXISTS (SELECT 1 FROM mesajlar m WHERE m.konusma_id=k.id AND m.gonderen_id=k.alici_id)
       AND EXISTS (SELECT 1 FROM mesajlar m WHERE m.konusma_id=k.id AND m.gonderen_id=k.satici_id)
    UNION ALL
    SELECT s.ilan_id, s.satici_id, 'satici', 0, 'satis' FROM satis_kayitlari s WHERE s.alici_id=$1 AND s.durum='onaylandi' AND s.onay_at > NOW() - ${PENCERE}
    UNION ALL
    SELECT i.id, i.user_id, 'satici', 1, 'secildi' FROM ilanlar i WHERE i.alici_id=$1 AND COALESCE(i.satildi_at, i.updated_at) > NOW() - ${PENCERE}
    UNION ALL
    SELECT t.ilan_id, t.satici_id, 'satici', 2, 'teklif' FROM teklifler t WHERE t.alici_id=$1 AND t.status='kabul' AND t.guncellendi_at > NOW() - ${PENCERE}
    UNION ALL
    SELECT k.ilan_id, k.satici_id, 'satici', 3, 'mesaj' FROM konusmalar k
     WHERE k.alici_id=$1
       AND EXISTS (SELECT 1 FROM mesajlar m WHERE m.konusma_id=k.id AND m.gonderen_id=k.alici_id)
       AND EXISTS (SELECT 1 FROM mesajlar m WHERE m.konusma_id=k.id AND m.gonderen_id=k.satici_id)
  )
  SELECT DISTINCT ON (r.ilan_id, r.karsi_id) r.ilan_id, r.karsi_id, r.karsi_rol, r.kaynak
    FROM roh r WHERE r.ilan_id IS NOT NULL AND r.karsi_id IS NOT NULL AND r.karsi_id<>$1
     -- „Alıcı vazgeçti“ (23.12.2026): kein Kauf → keine Bewertung in beide Richtungen, auch nicht über Teklif/Mesaj
     AND NOT EXISTS (SELECT 1 FROM satis_kayitlari v WHERE v.ilan_id=r.ilan_id AND v.iptal_at IS NOT NULL
       AND ((v.alici_id=$1 AND v.satici_id=r.karsi_id) OR (v.satici_id=$1 AND v.alici_id=r.karsi_id)))
   ORDER BY r.ilan_id, r.karsi_id, r.prio`;

/** Name für öffentliche Anzeige – seit Paket A (P3) die zentrale Regel aus lib/gorunenAd.js
 *  (Firma › Takma ad › voller Name nur mit ad_goster › sonst „B*** Ö***“). */
function kisaAd(u) {
  return require('./gorunenAd').gorunenAd(u);
}

/** Name des Bewertenden je nach seiner Wahl (Paket B): adimla | kisaltilmis | anonim. */
function degerlendirenAd(u, mod) {
  const ga = require('./gorunenAd');
  if (!u) return 'Üye';
  if (u.silindi_at || u.durum === 'silindi') return 'Silinmiş Üye';
  if (mod === 'anonim') return 'Kap Beni kullanıcısı';
  const firma = String(u.firma_adi || '').trim();
  if (u.hesap_tipi === 'kurumsal' && firma) return firma;
  if (mod === 'adimla') return [u.ad, u.soyad].map((x) => String(x || '').trim()).filter(Boolean).join(' ') || 'Üye';
  return [ga.maske(u.ad), ga.maske(u.soyad)].filter(Boolean).join(' ') || 'Üye';
}

/** Noch offene Bewertungen des Nutzers (Kauf-Quellen 30 Tage, Mesaj 180 Tage, İlan existiert noch). */
async function bekleyenler(userId) {
  const { rows } = await query(`
    SELECT a.ilan_id, a.karsi_id, a.karsi_rol, a.kaynak, i.uuid AS ilan_uuid, i.baslik, i.fiyat, i.ilan_durum,
           (SELECT s.teslim_sekli FROM satis_kayitlari s WHERE s.ilan_id=a.ilan_id AND s.durum='onaylandi'
              AND (s.alici_id=a.karsi_id OR s.satici_id=a.karsi_id) LIMIT 1) AS teslim_sekli,
           (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id ORDER BY ana_foto DESC, sira, id LIMIT 1) AS foto,
           u.uuid AS karsi_uuid, u.ad, u.soyad, u.takma_ad, u.takma_ad_aktif, u.hesap_tipi, u.firma_adi, u.ad_goster
      FROM (${ADAY_SQL}) a
      JOIN ilanlar i ON i.id=a.ilan_id
      JOIN users u ON u.id=a.karsi_id AND u.silindi_at IS NULL
     WHERE NOT EXISTS (SELECT 1 FROM degerlendirmeler d WHERE d.ilan_id=a.ilan_id AND d.degerlendiren=$1 AND d.degerlendirilen=a.karsi_id)
       AND COALESCE(i.satildi_at, i.updated_at, i.created_at) > NOW() - INTERVAL '180 days'
     ORDER BY (a.kaynak='secildi') DESC, i.id DESC LIMIT 50`, [userId]);
  return rows.map((r) => ({
    ilan_id: r.ilan_id, ilan_uuid: r.ilan_uuid, baslik: r.baslik, fiyat: r.fiyat, foto: r.foto, ilan_durum: r.ilan_durum,
    karsi_id: r.karsi_uuid, karsi_ad: kisaAd(r), karsi_rol: r.karsi_rol, kaynak: r.kaynak, teslim_sekli: r.teslim_sekli || null,
  }));
}

/** Darf userId die Person karsiId zu ilanId bewerten? Liefert { karsi_rol } oder null. */
async function uygunMu(userId, ilanId, karsiId) {
  const { rows } = await query(`SELECT a.karsi_rol FROM (${ADAY_SQL}) a WHERE a.ilan_id=$2 AND a.karsi_id=$3`, [userId, ilanId, karsiId]);
  return rows[0] || null;
}

/** Schnitt + Anzahl je Rolle neu berechnen (nur 'yayinda'). Gibt die neuen Werte zurück. */
async function puanGuncelle(userId) {
  if (!userId) return null;
  const { rows } = await query(`
    UPDATE users u SET
      satici_puan_ort = s.so, satici_puan_say = s.sn, alici_puan_ort = s.ao, alici_puan_say = s.an
    FROM (SELECT
      ROUND(AVG(puan) FILTER (WHERE rol='satici')::numeric, 1) AS so, COUNT(*) FILTER (WHERE rol='satici')::int AS sn,
      ROUND(AVG(puan) FILTER (WHERE rol='alici')::numeric, 1) AS ao, COUNT(*) FILTER (WHERE rol='alici')::int AS an
      FROM degerlendirmeler WHERE degerlendirilen=$1 AND durum='yayinda') s
    WHERE u.id=$1 RETURNING u.satici_puan_ort, u.satici_puan_say, u.alici_puan_ort, u.alici_puan_say`, [userId]);
  // Karten in der Suche tragen den Verkäuferschnitt -> Index des Nutzers nachziehen (wirft nie)
  try { await require('./meiliSync').syncNutzer(userId); } catch (e) { console.warn('[degerlendirme] meili:', e.message); }
  return rows[0] || null;
}

/** Öffentliche Zusammenfassung aus den denormalisierten Spalten. */
function ozet(u) {
  return {
    satici: { ort: u && u.satici_puan_say > 0 ? Number(u.satici_puan_ort) : 0, say: Number(u && u.satici_puan_say) || 0 },
    alici: { ort: u && u.alici_puan_say > 0 ? Number(u.alici_puan_ort) : 0, say: Number(u && u.alici_puan_say) || 0 },
  };
}

/** SQL-Spalten für Karten: Verkäuferschnitt des İlan-Eigentümers (Alias der ilanlar-Tabelle). */
const kartPuanSql = (a = 'i') =>
  `(SELECT CASE WHEN sp.satici_puan_say>0 THEN sp.satici_puan_ort END FROM users sp WHERE sp.id=${a}.user_id) AS satici_puan_ort,
   (SELECT sp.satici_puan_say FROM users sp WHERE sp.id=${a}.user_id) AS satici_puan_say,
   (SELECT CASE WHEN sp.hesap_tipi='kurumsal' THEN 'kurumsal' ELSE 'bireysel' END FROM users sp WHERE sp.id=${a}.user_id) AS satici_tipi`;   // Fix 9 (G2): Kartenabzeichen

// ── Paket B: Blind-Sichtbarkeit ─────────────────────────────────────────────
const BLIND_GUN = 14;

/** Nach dem Speichern: hat die Gegenseite zum selben İlan schon bewertet, werden beide sichtbar.
 *  Gibt true zurück, wenn die neue Bewertung sofort sichtbar ist. */
async function karsilikliKontrol(ilanId, verenId, alanId) {
  const { rows } = await query(
    `SELECT id FROM degerlendirmeler WHERE ilan_id=$1 AND degerlendiren=$2 AND degerlendirilen=$3 AND durum IN ('bekliyor','yayinda')`,
    [ilanId, alanId, verenId]);
  if (!rows[0]) return false;
  await query(`UPDATE degerlendirmeler SET durum='yayinda', gorunur_at=NOW()
    WHERE ilan_id=$1 AND durum='bekliyor' AND ((degerlendiren=$2 AND degerlendirilen=$3) OR (degerlendiren=$3 AND degerlendirilen=$2))`,
  [ilanId, verenId, alanId]);
  await puanGuncelle(verenId); await puanGuncelle(alanId);
  return true;
}

/** Stündlich: blinde Bewertungen nach 14 Tagen veröffentlichen, Schnitt neu, Bewerteten informieren. */
async function gorunurlukIsle() {
  const { rows } = await query(`UPDATE degerlendirmeler SET durum='yayinda'
    WHERE durum='bekliyor' AND gorunur_at <= NOW() RETURNING id, degerlendirilen, ilan_id`);
  const bildirim = require('./bildirim');
  for (const uid of [...new Set(rows.map((r) => r.degerlendirilen))]) {
    await puanGuncelle(uid);
    await bildirim.gonder({ userId: uid, tip: 'degerlendirme', kaynakTip: 'degerlendirme', kaynakId: rows.find((r) => r.degerlendirilen === uid).id,
      baslik: 'Hakkındaki değerlendirme yayında', icerik: 'Değerlendirmeyi panelinde görebilir ve bir kez yanıtlayabilirsin.',
      link: '/#/panel/degerlendirmeler' });
  }
  return { yayinlanan: rows.length };
}

// ── Paket B: Satış kaydı + Erinnerungen ─────────────────────────────────────
/** Verkauf festhalten (idempotent je İlan + Käufer). durum 'onaylandi' setzt onay_at. Kargo-Zeit aus dem Chat übernehmen. */
async function satisKaydet({ ilanId, saticiId, aliciId, teslim, kaynak, durum = 'onaylandi', konusmaId = null, adet = 1 }) {
  const ts = teslim === 'kargo' ? 'kargo' : 'elden';
  const { rows: k } = await query(
    `SELECT k.id, (SELECT MAX(m.created_at) FROM mesajlar m WHERE m.konusma_id=k.id AND m.tip='kargo') AS kargo_at
       FROM konusmalar k WHERE k.ilan_id=$1 AND k.alici_id=$2 LIMIT 1`, [ilanId, aliciId]);
  const kid = konusmaId || (k[0] && k[0].id) || null;
  const kargoAt = (k[0] && k[0].kargo_at) || null;
  const { rows } = await query(
    `INSERT INTO satis_kayitlari(ilan_id, ilan_baslik, satici_id, alici_id, konusma_id, teslim_sekli, kaynak, durum, onay_at, kargo_at, adet, test_verisi)
     VALUES($1,(SELECT baslik FROM ilanlar WHERE id=$1),$2,$3,$4,$5,$6,$7::text, CASE WHEN $7::text='onaylandi' THEN NOW() END,$8,$9,
       COALESCE((SELECT test_verisi FROM users WHERE id=$2),false) AND COALESCE((SELECT test_verisi FROM users WHERE id=$3),false))
     ON CONFLICT (ilan_id, alici_id) DO UPDATE SET
       teslim_sekli=EXCLUDED.teslim_sekli, durum=EXCLUDED.durum,
       onay_at=CASE WHEN EXCLUDED.durum='onaylandi' THEN CASE WHEN satis_kayitlari.iptal_at IS NULL THEN COALESCE(satis_kayitlari.onay_at, NOW()) ELSE NOW() END ELSE satis_kayitlari.onay_at END,
       adet=CASE WHEN satis_kayitlari.durum='onaylandi' AND EXCLUDED.durum='onaylandi' THEN satis_kayitlari.adet+EXCLUDED.adet ELSE EXCLUDED.adet END,
       hatirlatma1_at=CASE WHEN satis_kayitlari.iptal_at IS NOT NULL AND EXCLUDED.durum='onaylandi' THEN NULL ELSE satis_kayitlari.hatirlatma1_at END,
       hatirlatma2_at=CASE WHEN satis_kayitlari.iptal_at IS NOT NULL AND EXCLUDED.durum='onaylandi' THEN NULL ELSE satis_kayitlari.hatirlatma2_at END,
       iptal_at=CASE WHEN EXCLUDED.durum='onaylandi' THEN NULL ELSE satis_kayitlari.iptal_at END,
       kargo_at=COALESCE(satis_kayitlari.kargo_at, EXCLUDED.kargo_at),
       konusma_id=COALESCE(satis_kayitlari.konusma_id, EXCLUDED.konusma_id)
     RETURNING *`, [ilanId, saticiId, aliciId, kid, ts, kaynak, durum, kargoAt, Math.max(1, Number(adet) || 1)]);
  return rows[0];
}

/** Stündlich: Bewertungs-Erinnerungen an beide Seiten, die noch nicht bewertet haben. */
async function hatirlatmaIsle() {
  const bildirim = require('./bildirim');
  const { rows } = await query(`
    SELECT s.*, (s.hatirlatma1_at IS NULL) AS ilk FROM satis_kayitlari s
     WHERE s.durum='onaylandi' AND s.onay_at > NOW() - ${PENCERE} AND s.hatirlatma2_at IS NULL AND s.ilan_id IS NOT NULL
       AND ( (s.hatirlatma1_at IS NULL AND
              CASE WHEN s.teslim_sekli='kargo' THEN COALESCE(s.kargo_at, s.onay_at) + INTERVAL '3 days'
                   ELSE s.onay_at + INTERVAL '2 hours' END <= NOW())
          OR (s.hatirlatma1_at IS NOT NULL AND s.hatirlatma1_at + INTERVAL '7 days' <= NOW()) )
     LIMIT 500`);
  let gesendet = 0;
  for (const s of rows) {
    const { rows: v } = await query(
      `SELECT degerlendiren FROM degerlendirmeler WHERE ilan_id=$1 AND degerlendiren IN ($2,$3)`, [s.ilan_id, s.satici_id, s.alici_id]);
    const verdi = new Set(v.map((x) => x.degerlendiren));
    const baslik = bildirim.kisalt(s.ilan_baslik || 'ilan', 60);
    for (const [uid, karsi] of [[s.alici_id, 'satıcıyı'], [s.satici_id, 'alıcıyı']]) {
      if (verdi.has(uid)) continue;
      await bildirim.gonder({ userId: uid, tip: 'degerlendirme_hatirlatma', kaynakTip: 'satis', kaynakId: s.id,
        baslik: s.ilk ? `"${baslik}" alışverişini değerlendir` : `Hatırlatma: "${baslik}" için değerlendirmen bekleniyor`,
        icerik: `Alışveriş nasıl geçti? ${karsi} 1–5 yıldızla değerlendirebilirsin. Değerlendirmeler iki taraf da değerlendirince veya 14 gün sonra görünür.`,
        link: '/#/panel/degerlendirmeler' });
      gesendet++;
    }
    await query(`UPDATE satis_kayitlari SET ${s.ilk ? 'hatirlatma1_at' : 'hatirlatma2_at'}=NOW()${verdi.size >= 2 ? ', hatirlatma2_at=NOW()' : ''} WHERE id=$1`, [s.id]);
  }
  return { kayit: rows.length, gonderilen: gesendet };
}

/** Öffentliche Detailansicht je Rolle: Verteilung 5→1 und Schnitt je Teilnote (nur 'yayinda'). */
async function detay(userId, rol) {
  const p = [userId]; let w = `degerlendirilen=$1 AND durum='yayinda'`;
  if (rol) { p.push(rol); w += ' AND rol=$2'; }
  const { rows: d } = await query(`SELECT puan, COUNT(*)::int AS c FROM degerlendirmeler WHERE ${w} GROUP BY puan`, p);
  const { rows: k } = await query(`SELECT
      ROUND(AVG(urun_puan)::numeric,1) AS urun, COUNT(urun_puan)::int AS urun_say,
      ROUND(AVG(iletisim_puan)::numeric,1) AS iletisim, COUNT(iletisim_puan)::int AS iletisim_say,
      ROUND(AVG(guvenilirlik_puan)::numeric,1) AS guvenilirlik, COUNT(guvenilirlik_puan)::int AS guvenilirlik_say,
      ROUND(AVG(teslimat_puan) FILTER (WHERE teslim_sekli='kargo')::numeric,1) AS gonderim, COUNT(teslimat_puan) FILTER (WHERE teslim_sekli='kargo')::int AS gonderim_say,
      ROUND(AVG(teslimat_puan) FILTER (WHERE teslim_sekli IS DISTINCT FROM 'kargo')::numeric,1) AS zamaninda, COUNT(teslimat_puan) FILTER (WHERE teslim_sekli IS DISTINCT FROM 'kargo')::int AS zamaninda_say
      FROM degerlendirmeler WHERE ${w}`, p);
  const dagilim = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  d.forEach((r) => { dagilim[r.puan] = r.c; });
  const kr = k[0] || {};
  const kriter = {};
  for (const key of ['urun', 'iletisim', 'guvenilirlik', 'gonderim', 'zamaninda']) {
    if (kr[key + '_say'] > 0) kriter[key] = { ort: Number(kr[key]), say: kr[key + '_say'] };
  }
  return { dagilim, kriter };
}

module.exports = { ADAY_SQL, kisaAd, degerlendirenAd, bekleyenler, uygunMu, puanGuncelle, ozet, kartPuanSql,
  BLIND_GUN, karsilikliKontrol, gorunurlukIsle, satisKaydet, hatirlatmaIsle, detay };
