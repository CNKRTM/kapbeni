// Fix 35: EINE Stelle für „verkauft“ (Hesabım, Satıldı-Frage, „Aldım“-Bestätigung).
// Mehrere Stück: zieht nur die verkaufte Menge ab, das İlan bleibt aktiv. Letztes Stück → ilan_durum='satildi'.
/** adet=null → alles verkauft. → Zeile (mit kapandi: true, wenn ausverkauft) oder null (nicht aktiv / zu wenig Bestand). */
async function satisDus(query, { ilanId, aliciId = null, adet = null }) {
  const { rows: [r] } = await query(`UPDATE ilanlar i SET
      satilan_adet = i.satilan_adet + COALESCE($2::int, i.stok_adet),
      stok_adet = i.stok_adet - COALESCE($2::int, i.stok_adet),
      ilan_durum = CASE WHEN COALESCE($2::int, i.stok_adet) >= i.stok_adet THEN 'satildi' ELSE i.ilan_durum END,
      satildi_at = CASE WHEN COALESCE($2::int, i.stok_adet) >= i.stok_adet THEN now() ELSE i.satildi_at END,
      alici_id = CASE WHEN COALESCE($2::int, i.stok_adet) >= i.stok_adet THEN $3::int ELSE i.alici_id END,
      updated_at = now()
    FROM (SELECT id, stok_adet AS vorher FROM ilanlar WHERE id=$1 FOR UPDATE) v
    WHERE i.id=v.id AND i.ilan_durum='aktif' AND ($2::int IS NULL OR i.stok_adet >= $2::int)
    RETURNING i.id, i.uuid, i.user_id, i.baslik, i.fiyat, i.stok_adet, i.satilan_adet, i.ilan_durum, COALESCE($2::int, v.vorher) AS satis_adet`, [ilanId, adet, aliciId]);
  return r ? { ...r, kapandi: r.ilan_durum === 'satildi' } : null;
}

/** Käufer ist abgesprungen: Paar sperren (keine Bewertung), nie gesendete Portal-Einladungen verwerfen. c = Client/{query}. */
async function aliciIptal(c, { ilanId, saticiId, aliciId }) {
  const { rows: [k] } = await c.query(`INSERT INTO satis_kayitlari(ilan_id, ilan_baslik, satici_id, alici_id, kaynak, durum, iptal_at, test_verisi)
      VALUES($1,(SELECT baslik FROM ilanlar WHERE id=$1),$2,$3,'satildi','iptal',now(),
        COALESCE((SELECT test_verisi FROM users WHERE id=$2),false) AND COALESCE((SELECT test_verisi FROM users WHERE id=$3),false))
    ON CONFLICT (ilan_id, alici_id) DO UPDATE SET durum='iptal', iptal_at=now() RETURNING id`, [ilanId, saticiId, aliciId]);
  await c.query(`UPDATE portal_davetleri SET durum='atlandi', son_sonuc='satis iptal' WHERE satis_id=$1 AND durum='bekliyor' AND deneme=0`, [k.id]);
  await c.query(`UPDATE satildi_sorulari SET kapandi_at=now() WHERE ilan_id=$1 AND kapandi_at IS NULL AND (user_id=$2 OR (rol='satici' AND karsi_id=$2))`, [ilanId, aliciId]);
}

/** Verkäufe, die der Verkäufer zurücknehmen kann: gewählte Käufer + Stück ohne Käufer. */
async function geriAlinabilir(db, ilanId) {
  const { rows: [i] } = await db.query('SELECT satilan_adet, alici_id FROM ilanlar WHERE id=$1', [ilanId]);
  if (!i) return { alicilar: [], alicisiz: 0 };
  const { rows } = await db.query(`SELECT s.alici_id, s.adet, u.uuid, u.ad, u.soyad, u.takma_ad, u.takma_ad_aktif, u.hesap_tipi, u.firma_adi, u.ad_goster
      FROM satis_kayitlari s JOIN users u ON u.id=s.alici_id WHERE s.ilan_id=$1 AND s.durum='onaylandi' ORDER BY s.onay_at DESC NULLS LAST, s.id DESC`, [ilanId]);
  let rest = i.satilan_adet;
  const alicilar = [];
  for (const r of rows) { const n = Math.min(r.adet, rest); if (n < 1) break; alicilar.push({ ...r, adet: n }); rest -= n; }
  return { alicilar, alicisiz: rest };
}

/**
 * Rücknahme „Alıcı vazgeçti“ (Burak 23.12.2026): Stück zurück, İlan wieder online. Zählt nicht als neue Anzeige und
 * wird nicht an der Obergrenze gemessen. Schon abgegebene Bewertungen bleiben, sonst wäre das ein Mittel gegen schlechte.
 * aliciId = gewählter Käufer (Menge aus dem Satış kaydı) oder null (Verkauf ohne Käufer, adet Stück).
 */
async function satisGeri(pool, { ilanId, saticiId, aliciId = null, adet = 1 }) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { rows: [i] } = await c.query(`SELECT id FROM ilanlar WHERE id=$1 AND user_id=$2 AND ilan_durum IN ('aktif','satildi','pasif') FOR UPDATE`, [ilanId, saticiId]);
    const g = i ? await geriAlinabilir(c, ilanId) : null;
    const kisi = g && aliciId ? g.alicilar.find((a) => a.alici_id === aliciId) : null;
    const n = kisi ? kisi.adet : (!aliciId && g ? Math.min(Math.max(1, adet), g.alicisiz) : 0);
    if (!n) { await c.query('ROLLBACK'); return null; }
    if (kisi) await aliciIptal(c, { ilanId, saticiId, aliciId });
    const { rows: [r] } = await c.query(`UPDATE ilanlar SET stok_adet=stok_adet+$2, satilan_adet=satilan_adet-$2,
        alici_id=CASE WHEN ilan_durum='satildi' OR alici_id=$3::int THEN NULL ELSE alici_id END,
        satildi_at=CASE WHEN ilan_durum='satildi' THEN NULL ELSE satildi_at END,
        parked=CASE WHEN ilan_durum='satildi' THEN false ELSE parked END,
        yayin_durum=CASE WHEN ilan_durum='satildi' AND yayin_durum='sona_erdi' THEN 'canli' ELSE yayin_durum END,
        bitis_tarihi=CASE WHEN ilan_durum='satildi' AND bitis_tarihi IS NOT NULL THEN GREATEST(bitis_tarihi, now()+interval '7 days') ELSE bitis_tarihi END,
        ilan_bitis_tarihi=CASE WHEN ilan_durum='satildi' AND ilan_bitis_tarihi IS NOT NULL THEN GREATEST(ilan_bitis_tarihi, now()+interval '7 days') ELSE ilan_bitis_tarihi END,
        son_gecerlilik=CASE WHEN ilan_durum='satildi' AND son_gecerlilik IS NOT NULL THEN GREATEST(son_gecerlilik, now()+interval '7 days') ELSE son_gecerlilik END,
        ilan_durum=CASE WHEN ilan_durum='satildi' THEN 'aktif' ELSE ilan_durum END, updated_at=now()
      WHERE id=$1 RETURNING id, uuid, baslik, stok_adet, satilan_adet, ilan_durum`, [ilanId, n, aliciId]);
    await c.query('COMMIT');
    return { ...r, geri_adet: n };
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
}

/** Käufer sachlich informieren. Hat er den Artikel doch, meldet er es im Chat mit „Bu ürünü aldım“. */
async function aliciyaBildir({ ilanId, aliciId, baslik }) {
  const b = require('./bildirim');
  await b.gonder({ userId: aliciId, tip: 'satis', kaynakTip: 'ilan', kaynakId: ilanId, baslik: 'Satıcı satışı geri aldı',
    icerik: `"${b.kisalt(baslik, 60)}": Satıcı, bu alışverişin gerçekleşmediğini bildirdi. Ürünü aldıysan Mesajlar bölümünden bildirebilirsin.`, link: '/#/mesajlar' });
}
module.exports = { satisDus, satisGeri, geriAlinabilir, aliciIptal, aliciyaBildir };
