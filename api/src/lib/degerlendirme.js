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
// ════════════════════════════════════════════════════════════════════════════
const { query } = require('../db/pool');

// Alle (İlan, Gegenseite)-Paare, die der Nutzer $1 bewerten darf. Priorität der Quelle:
// gewählter Käufer > angenommener Teklif > beidseitiger Mesaj-Verlauf.
const ADAY_SQL = `
  WITH roh AS (
    SELECT i.id AS ilan_id, i.alici_id AS karsi_id, 'alici' AS karsi_rol, 1 AS prio, 'secildi' AS kaynak
      FROM ilanlar i WHERE i.user_id=$1 AND i.alici_id IS NOT NULL
    UNION ALL
    SELECT t.ilan_id, t.alici_id, 'alici', 2, 'teklif' FROM teklifler t WHERE t.satici_id=$1 AND t.status='kabul'
    UNION ALL
    SELECT k.ilan_id, k.alici_id, 'alici', 3, 'mesaj' FROM konusmalar k
     WHERE k.satici_id=$1
       AND EXISTS (SELECT 1 FROM mesajlar m WHERE m.konusma_id=k.id AND m.gonderen_id=k.alici_id)
       AND EXISTS (SELECT 1 FROM mesajlar m WHERE m.konusma_id=k.id AND m.gonderen_id=k.satici_id)
    UNION ALL
    SELECT i.id, i.user_id, 'satici', 1, 'secildi' FROM ilanlar i WHERE i.alici_id=$1
    UNION ALL
    SELECT t.ilan_id, t.satici_id, 'satici', 2, 'teklif' FROM teklifler t WHERE t.alici_id=$1 AND t.status='kabul'
    UNION ALL
    SELECT k.ilan_id, k.satici_id, 'satici', 3, 'mesaj' FROM konusmalar k
     WHERE k.alici_id=$1
       AND EXISTS (SELECT 1 FROM mesajlar m WHERE m.konusma_id=k.id AND m.gonderen_id=k.alici_id)
       AND EXISTS (SELECT 1 FROM mesajlar m WHERE m.konusma_id=k.id AND m.gonderen_id=k.satici_id)
  )
  SELECT DISTINCT ON (r.ilan_id, r.karsi_id) r.ilan_id, r.karsi_id, r.karsi_rol, r.kaynak
    FROM roh r WHERE r.ilan_id IS NOT NULL AND r.karsi_id IS NOT NULL AND r.karsi_id<>$1
   ORDER BY r.ilan_id, r.karsi_id, r.prio`;

/** Kurzname für öffentliche Anzeige: Takma ad oder „Elif K.“ (nie der volle Nachname). */
function kisaAd(u) {
  if (!u) return 'Üye';
  if (u.takma_ad_aktif && u.takma_ad) return u.takma_ad;
  if (u.hesap_tipi === 'kurumsal' && u.firma_adi) return u.firma_adi;
  const ad = String(u.ad || '').trim();
  const soy = String(u.soyad || '').trim();
  if (!ad) return 'Üye';
  return soy ? `${ad} ${soy.charAt(0).toLocaleUpperCase('tr-TR')}.` : ad;
}

/** Noch offene Bewertungen des Nutzers (letzte 180 Tage, İlan existiert noch). */
async function bekleyenler(userId) {
  const { rows } = await query(`
    SELECT a.ilan_id, a.karsi_id, a.karsi_rol, a.kaynak, i.uuid AS ilan_uuid, i.baslik, i.fiyat, i.ilan_durum,
           (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id AND ana_foto=true LIMIT 1) AS foto,
           u.uuid AS karsi_uuid, u.ad, u.soyad, u.takma_ad, u.takma_ad_aktif, u.hesap_tipi, u.firma_adi
      FROM (${ADAY_SQL}) a
      JOIN ilanlar i ON i.id=a.ilan_id
      JOIN users u ON u.id=a.karsi_id AND u.silindi_at IS NULL
     WHERE NOT EXISTS (SELECT 1 FROM degerlendirmeler d WHERE d.ilan_id=a.ilan_id AND d.degerlendiren=$1 AND d.degerlendirilen=a.karsi_id)
       AND COALESCE(i.satildi_at, i.updated_at, i.created_at) > NOW() - INTERVAL '180 days'
     ORDER BY (a.kaynak='secildi') DESC, i.id DESC LIMIT 50`, [userId]);
  return rows.map((r) => ({
    ilan_id: r.ilan_id, ilan_uuid: r.ilan_uuid, baslik: r.baslik, fiyat: r.fiyat, foto: r.foto, ilan_durum: r.ilan_durum,
    karsi_id: r.karsi_uuid, karsi_ad: kisaAd(r), karsi_rol: r.karsi_rol, kaynak: r.kaynak,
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
   (SELECT sp.satici_puan_say FROM users sp WHERE sp.id=${a}.user_id) AS satici_puan_say`;

module.exports = { ADAY_SQL, kisaAd, bekleyenler, uygunMu, puanGuncelle, ozet, kartPuanSql };
