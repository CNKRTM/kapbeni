// Fix 35: EINE Stelle für „verkauft“ (Hesabım, Satıldı-Frage, „Aldım“-Bestätigung).
// Mehrere Stück: zieht nur die verkaufte Menge ab, das İlan bleibt aktiv. Letztes Stück → ilan_durum='satildi'.
/** adet=null → alles verkauft. → Zeile (mit kapandi: true, wenn ausverkauft) oder null (nicht aktiv / zu wenig Bestand). */
async function satisDus(query, { ilanId, aliciId = null, adet = null }) {
  const { rows: [r] } = await query(`UPDATE ilanlar SET
      satilan_adet = satilan_adet + COALESCE($2::int, stok_adet),
      stok_adet = stok_adet - COALESCE($2::int, stok_adet),
      ilan_durum = CASE WHEN COALESCE($2::int, stok_adet) >= stok_adet THEN 'satildi' ELSE ilan_durum END,
      satildi_at = CASE WHEN COALESCE($2::int, stok_adet) >= stok_adet THEN now() ELSE satildi_at END,
      alici_id = CASE WHEN COALESCE($2::int, stok_adet) >= stok_adet THEN $3::int ELSE alici_id END,
      updated_at = now()
    WHERE id=$1 AND ilan_durum='aktif' AND ($2::int IS NULL OR stok_adet >= $2::int)
    RETURNING id, uuid, user_id, baslik, fiyat, stok_adet, satilan_adet, ilan_durum`, [ilanId, adet, aliciId]);
  return r ? { ...r, kapandi: r.ilan_durum === 'satildi' } : null;
}
module.exports = { satisDus };
