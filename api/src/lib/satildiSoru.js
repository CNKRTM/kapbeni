// ════════════════════════════════════════════════════════════════════════════
//  Fix 29 (Burak 20.12.2026, Punkte 10–15): Rückfrage „Ürününü sattın mı? / Ürünü aldın mı?“
//
//  Anlässe (nur Ereignisse nach site_ayarlari.satildi_soru_baslangic, damit beim Start niemand geflutet wird):
//   - teklif   : 3 Tage nach einem angenommenen Teklif → Verkäufer UND Käufer
//   - konusma  : Konversation mit Nachrichten beider Seiten, seit 3 Tagen still → Verkäufer UND Käufer
//   - sure     : Ablauf (sona_erdi/parked) oder Verlängerung („uzat“) → Verkäufer
//  Je İlan, Person und Anlass genau eine Frage (UNIQUE ilan_id,user_id,anlass_ref), höchstens zwei Erinnerungen
//  im Abstand von 3 Tagen, dann Ruhe. Hat die Person für das İlan schon eine offene Frage, kommt keine neue.
//  Antworten (ein Tipp, Push + Bildirim, Link öffnet die Anzeige mit der Frage):
//   - Verkäufer „Evet, sattım“     → sofort Satıldı (bei Anlass teklif mit dem Käufer des Teklifs), alle Fragen zu
//   - Verkäufer „Hâlâ satışta“     → Anlass beendet (auch eine offene Käufer-Meldung)
//   - Verkäufer „Alıcı vazgeçti“   → Anzeige bleibt online, dieser Käufer kann nicht bewerten
//   - Käufer „Evet, aldım“         → Verkäufer wird gefragt. Ohne Antwort bleibt die Anzeige online: Weder Kap Beni
//                                    noch der Käufer allein setzt „Satıldı“ (Burak 23.12.2026, vorher 48-Std.-Regel)
//   - Käufer „Hayır“               → nur die eigene Frage zu
//  Keine Inhaltsanalyse von Nachrichten (KVKK): gezählt werden nur Zeitpunkte und Absender.
//  Testkonten: Der automatische Lauf überspringt İlanlar von Testkonten (users.test_verisi); Tests rufen
//  lauf({ nurIlanIds }) mit eigenen İlanlar auf.
// ════════════════════════════════════════════════════════════════════════════
const { query, auditLog } = require('../db/pool');

const ABSTAND = "interval '3 days'";
const MAX_SAYI = 3;   // 1 Frage + 2 Erinnerungen

const kisaltI = (s) => require('./bildirim').kisalt(s, 60);
const LINK = (uuid) => `/#/ilan/${uuid}?satildi=sor`;

// Texte (TR; Glocke + Push werden über lib/bildirimMetin.ts / i18n/<dil>/bildirim.ts übersetzt)
const METIN = {
  satici: { baslik: 'Ürününü sattın mı?', icerik: (i) => `"${kisaltI(i)}" hâlâ satışta mı? Sattıysan ilanını tek dokunuşla Satıldı olarak işaretleyebilirsin.` },
  alici: { baslik: 'Ürünü aldın mı?', icerik: (i) => `"${kisaltI(i)}" ürününü satıcıdan aldıysan tek dokunuşla bildirebilirsin.` },
  satici_hatirlatma: { baslik: 'Hatırlatma: Ürününü sattın mı?' },
  alici_hatirlatma: { baslik: 'Hatırlatma: Ürünü aldın mı?' },
  alici_evet: { baslik: 'Alıcı ürünü aldığını bildirdi', icerik: (i) => `"${kisaltI(i)}" için cevabını bekliyoruz: Sattın mı, hâlâ satışta mı, yoksa alıcı vazgeçti mi? Sen cevap verene kadar ilanın yayında kalır.` },
};

let _baslangic = null;
async function baslangic() {
  if (_baslangic) return _baslangic;
  const { rows: [r] } = await query(`SELECT deger FROM site_ayarlari WHERE anahtar='satildi_soru_baslangic'`);
  const d = r && Date.parse(r.deger);
  _baslangic = Number.isFinite(d) ? new Date(d) : new Date();   // ohne Eintrag: ab jetzt
  return _baslangic;
}

/** Testkonten-Ausschluss bzw. Test-Scope als SQL-Teil (Alias i, Parameter-Index n). */
function scope(opts, params) {
  if (Array.isArray(opts.nurIlanIds)) { params.push(opts.nurIlanIds.map(Number)); return ` AND i.id = ANY($${params.length}::int[])`; }
  return ` AND NOT EXISTS (SELECT 1 FROM users tu WHERE tu.id=i.user_id AND COALESCE(tu.test_verisi,false))`;
}

/** Eine Frage stellen (idempotent). Liefert die neue Zeile oder null. */
async function sor({ ilanId, userId, rol, anlass, ref, karsiId = null }) {
  const { rows: [il] } = await query(`SELECT id, uuid, baslik, ilan_durum, COALESCE(ornek_vitrin,false) ov FROM ilanlar WHERE id=$1`, [ilanId]);
  if (!il || il.ilan_durum !== 'aktif' || il.ov) return null;
  // schon eine offene Frage für dieses İlan → keine neue
  const { rows: offen } = await query(`SELECT 1 FROM satildi_sorulari WHERE ilan_id=$1 AND user_id=$2 AND kapandi_at IS NULL LIMIT 1`, [ilanId, userId]);
  if (offen[0]) return null;
  const { rows: [neu] } = await query(`INSERT INTO satildi_sorulari (ilan_id, user_id, rol, anlass, anlass_ref, karsi_id)
      VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (ilan_id, user_id, anlass_ref) DO NOTHING RETURNING *`,
    [ilanId, userId, rol, anlass, ref, karsiId]);
  if (!neu) return null;
  await bildirimGonder(neu, il, false);
  return neu;
}

async function bildirimGonder(z, il, hatirlatma) {
  const m = METIN[z.rol];
  const baslik = hatirlatma ? METIN[z.rol + '_hatirlatma'].baslik : m.baslik;
  await require('./bildirim').gonder({ userId: z.user_id, tip: 'satildi_soru', kaynakTip: 'ilan', kaynakId: il.id,
    baslik, icerik: m.icerik(il.baslik), link: LINK(il.uuid) });
}

/** İlan als verkauft markieren (nur nach Antwort des Verkäufers). Liefert true, wenn umgestellt. */
async function satildiIsaretle({ ilanId, aliciId = null, kaynak = 'satildi', grund }) {
  // Fix 35: bei mehreren Stück zählt eine Antwort als EIN verkauftes Stück
  const r = await require('./satis').satisDus(query, { ilanId, aliciId, adet: 1 });
  if (!r) return false;
  await auditLog('ilan.satildi', 'api', { userId: r.user_id, hedefTip: 'ilan', hedefId: r.id, detay: { kaynak: 'satildi_soru', grund, alici_id: aliciId || undefined } }).catch(() => {});
  if (aliciId) {
    await require('./degerlendirme').satisKaydet({ ilanId: r.id, saticiId: r.user_id, aliciId, teslim: 'elden', kaynak, durum: 'onaylandi' })
      .catch((e) => console.warn('[satildiSoru] satis_kaydi:', e.message));
    const b = require('./bildirim');
    await b.gonder({ userId: aliciId, tip: 'satis', kaynakTip: 'ilan', kaynakId: r.id, baslik: 'Satıcıyı değerlendirebilirsin',
      icerik: `"${b.kisalt(r.baslik, 60)}" satıldı olarak işaretlendi ve alıcı olarak seçildin.`, link: '/#/panel/degerlendirmeler' });
  }
  await require('./meiliSync').syncListing(String(r.uuid));
  await ilanKapat(r.id);
  return r;
}

/** Alle offenen Fragen eines İlan schließen (z. B. nach Satıldı über Hesabım). */
async function ilanKapat(ilanId) {
  await query(`UPDATE satildi_sorulari SET kapandi_at=now() WHERE ilan_id=$1 AND kapandi_at IS NULL`, [ilanId]);
}

/** Hat der Käufer dieser Verkäufer-Frage selbst „Evet, aldım“ gemeldet? */
async function aliciBildirdi(z) {
  if (!z.karsi_id) return false;
  const { rows } = await query(`SELECT 1 FROM satildi_sorulari WHERE ilan_id=$1 AND rol='alici' AND user_id=$2 AND cevap='evet' AND kapandi_at IS NULL LIMIT 1`, [z.ilan_id, z.karsi_id]);
  return !!rows[0];
}

/** Antwort eines Nutzers. Liefert { ok, durum } oder { hata, status }. */
async function cevapla(id, userId, cevap) {
  if (!['evet', 'hayir', 'satista', 'vazgecti'].includes(cevap)) return { status: 400, hata: 'Geçersiz cevap.' };
  const { rows: [z] } = await query(`SELECT s.*, i.ilan_durum, i.uuid, i.baslik, i.user_id AS satici_id
      FROM satildi_sorulari s JOIN ilanlar i ON i.id=s.ilan_id WHERE s.id=$1 AND s.user_id=$2`, [id, userId]);
  if (!z) return { status: 404, hata: 'Soru bulunamadı.' };
  if (z.kapandi_at || (z.cevap && !(z.rol === 'satici'))) return { status: 409, hata: 'Bu soru zaten yanıtlandı.' };
  if (z.ilan_durum !== 'aktif') {
    await ilanKapat(z.ilan_id);
    return { ok: true, durum: z.ilan_durum === 'satildi' ? 'zaten_satildi' : 'kapandi' };
  }
  if (z.rol === 'satici') {
    if (cevap === 'evet') {
      await query(`UPDATE satildi_sorulari SET cevap='evet', cevap_at=now() WHERE id=$1`, [z.id]);
      // Käufer bei „angenommenes Teklif“ oder wenn er selbst „aldım“ gemeldet hat – sonst wählt der Verkäufer ihn in Hesabım
      const bildirdi = await aliciBildirdi(z);
      const s = await satildiIsaretle({ ilanId: z.ilan_id, aliciId: z.anlass === 'teklif' || bildirdi ? z.karsi_id : null, kaynak: bildirdi ? 'aldim' : 'satildi', grund: 'satici_evet' });
      return { ok: true, durum: s && !s.kapandi ? 'stok_dustu' : 'satildi', stok_adet: s ? s.stok_adet : 0 };
    }
    if (cevap === 'vazgecti') {
      if (!z.karsi_id || !(z.anlass === 'teklif' || await aliciBildirdi(z))) return { status: 400, hata: 'Geçersiz cevap.' };
      await query(`UPDATE satildi_sorulari SET cevap='vazgecti', cevap_at=now(), kapandi_at=now() WHERE id=$1`, [z.id]);
      const satis = require('./satis');
      await satis.aliciIptal({ query }, { ilanId: z.ilan_id, saticiId: z.satici_id, aliciId: z.karsi_id });
      await satis.aliciyaBildir({ ilanId: z.ilan_id, aliciId: z.karsi_id, baslik: z.baslik });
      await auditLog('ilan.alici_vazgecti', 'api', { userId, hedefTip: 'ilan', hedefId: z.ilan_id, detay: { kaynak: 'satildi_soru', alici_id: z.karsi_id } }).catch(() => {});
      return { ok: true, durum: 'vazgecti' };
    }
    // „Hâlâ satışta“ (auch „hayir“): dieser Anlass ist beendet, ebenso offene Käufer-Meldungen zum İlan
    await query(`UPDATE satildi_sorulari SET cevap='satista', cevap_at=now(), kapandi_at=now() WHERE id=$1`, [z.id]);
    await query(`UPDATE satildi_sorulari SET kapandi_at=now() WHERE ilan_id=$1 AND kapandi_at IS NULL
        AND (anlass_ref=$2 OR (rol='alici' AND cevap='evet'))`, [z.ilan_id, z.anlass_ref]);
    return { ok: true, durum: 'satista' };
  }
  // Käufer
  if (cevap === 'evet') {
    await query(`UPDATE satildi_sorulari SET cevap='evet', cevap_at=now() WHERE id=$1`, [z.id]);
    // Verkäufer bekommt die Frage mit „Hâlâ satışta“ (ggf. wieder geöffnet) und eine Meldung
    await query(`INSERT INTO satildi_sorulari (ilan_id, user_id, rol, anlass, anlass_ref, karsi_id, sayi)
        VALUES ($1,$2,'satici',$3,$4,$5,1)
        ON CONFLICT (ilan_id, user_id, anlass_ref) DO UPDATE SET kapandi_at=NULL, karsi_id=EXCLUDED.karsi_id, son_soru_at=now(), sayi=1
        WHERE satildi_sorulari.cevap IS NULL`, [z.ilan_id, z.satici_id, z.anlass, z.anlass_ref, userId]);
    await require('./bildirim').gonder({ userId: z.satici_id, tip: 'satildi_alici', kaynakTip: 'ilan', kaynakId: z.ilan_id,
      baslik: METIN.alici_evet.baslik, icerik: METIN.alici_evet.icerik(z.baslik), link: LINK(z.uuid) });
    return { ok: true, durum: 'alici_bildirdi' };
  }
  await query(`UPDATE satildi_sorulari SET cevap='hayir', cevap_at=now(), kapandi_at=now() WHERE id=$1`, [z.id]);
  return { ok: true, durum: 'hayir' };
}

/** Offene Fragen des Nutzers zu einem İlan (für die Detailseite). */
async function acikSorular(ilanUuid, userId) {
  const { rows } = await query(`SELECT s.id, s.rol, s.anlass, s.cevap, s.cevap_at, s.karsi_id,
        (s.rol='satici' AND EXISTS (SELECT 1 FROM satildi_sorulari a WHERE a.ilan_id=s.ilan_id AND a.rol='alici'
           AND a.user_id=s.karsi_id AND a.cevap='evet' AND a.kapandi_at IS NULL)) AS alici_bildirdi
      FROM satildi_sorulari s JOIN ilanlar i ON i.id=s.ilan_id
     WHERE i.uuid::text=$1 AND s.user_id=$2 AND s.kapandi_at IS NULL AND i.ilan_durum='aktif'
       AND (s.cevap IS NULL OR (s.rol='alici' AND s.cevap='evet'))
     ORDER BY 7 DESC, s.id`, [String(ilanUuid), userId]);
  return rows.map((r) => ({ id: r.id, rol: r.rol, anlass: r.anlass, cevap: r.cevap, alici_bildirdi: !!r.alici_bildirdi, vazgecti_olur: r.rol === 'satici' && !!r.karsi_id && (r.anlass === 'teklif' || !!r.alici_bildirdi) }));
}

/** Ablauf/Verlängerung: Verkäufer fragen (Hook aus cron ilan_sure/ilan_park und POST /ilanlar/:id/uzat). */
async function sureSor(ilanId, grund = 'sure') {
  try {
    const { rows: [il] } = await query(`SELECT i.id, i.user_id FROM ilanlar i WHERE i.id=$1
        AND NOT EXISTS (SELECT 1 FROM users tu WHERE tu.id=i.user_id AND COALESCE(tu.test_verisi,false))`, [ilanId]);
    if (!il) return null;
    const tag = new Date().toISOString().slice(0, 10);
    return await sor({ ilanId: il.id, userId: il.user_id, rol: 'satici', anlass: 'sure', ref: `sure:${tag}` });
  } catch (e) { console.warn('[satildiSoru] sureSor:', e.message); return null; }
}

/**
 * Stündlicher Lauf: neue Anlässe finden, Erinnerungen senden, Erledigtes schließen.
 * opts.nurIlanIds (Tests): nur diese İlanlar (auch von Testkonten).
 */
async function lauf(opts = {}) {
  const o = { teklif: 0, konusma: 0, hatirlatma: 0, kapandi: 0 };
  const bas = await baslangic();

  // 1) angenommene Teklifs, seit 3 Tagen
  {
    const p = [bas];
    const sc = scope(opts, p);
    const { rows } = await query(`SELECT t.id, t.ilan_id, t.alici_id, i.user_id AS satici_id FROM teklifler t JOIN ilanlar i ON i.id=t.ilan_id
        WHERE t.status='kabul' AND t.guncellendi_at <= now() - ${ABSTAND} AND t.guncellendi_at >= $1::timestamptz
          AND i.ilan_durum='aktif' AND t.alici_id IS NOT NULL${sc}
          AND NOT EXISTS (SELECT 1 FROM satildi_sorulari s WHERE s.ilan_id=t.ilan_id AND s.anlass_ref='teklif:'||t.id)
          AND NOT EXISTS (SELECT 1 FROM satis_kayitlari v WHERE v.ilan_id=t.ilan_id AND v.alici_id=t.alici_id AND v.iptal_at IS NOT NULL)
        ORDER BY t.id LIMIT 500`, p);
    for (const t of rows) {
      if (await sor({ ilanId: t.ilan_id, userId: t.satici_id, rol: 'satici', anlass: 'teklif', ref: `teklif:${t.id}`, karsiId: t.alici_id })) o.teklif++;
      if (await sor({ ilanId: t.ilan_id, userId: t.alici_id, rol: 'alici', anlass: 'teklif', ref: `teklif:${t.id}`, karsiId: t.satici_id })) o.teklif++;
    }
  }
  // 2) Konversationen mit Nachrichten beider Seiten, seit 3 Tagen still (nur Zeitpunkte/Absender, kein Inhalt)
  {
    const p = [bas];
    const sc = scope(opts, p);
    const { rows } = await query(`SELECT k.id, k.ilan_id, k.alici_id, k.satici_id FROM konusmalar k JOIN ilanlar i ON i.id=k.ilan_id
        WHERE i.ilan_durum='aktif' AND k.alici_id IS NOT NULL AND k.satici_id IS NOT NULL${sc}
          AND EXISTS (SELECT 1 FROM mesajlar m WHERE m.konusma_id=k.id AND m.gonderen_id=k.alici_id)
          AND EXISTS (SELECT 1 FROM mesajlar m WHERE m.konusma_id=k.id AND m.gonderen_id=k.satici_id)
          AND (SELECT max(m.created_at) FROM mesajlar m WHERE m.konusma_id=k.id) <= now() - ${ABSTAND}
          AND (SELECT max(m.created_at) FROM mesajlar m WHERE m.konusma_id=k.id) >= $1::timestamptz
          AND NOT EXISTS (SELECT 1 FROM satildi_sorulari s WHERE s.ilan_id=k.ilan_id AND s.anlass_ref='konusma:'||k.id)
          AND NOT EXISTS (SELECT 1 FROM satis_kayitlari v WHERE v.ilan_id=k.ilan_id AND v.alici_id=k.alici_id AND v.iptal_at IS NOT NULL)
        ORDER BY k.id LIMIT 500`, p);
    for (const k of rows) {
      if (await sor({ ilanId: k.ilan_id, userId: k.satici_id, rol: 'satici', anlass: 'konusma', ref: `konusma:${k.id}`, karsiId: k.alici_id })) o.konusma++;
      if (await sor({ ilanId: k.ilan_id, userId: k.alici_id, rol: 'alici', anlass: 'konusma', ref: `konusma:${k.id}`, karsiId: k.satici_id })) o.konusma++;
    }
  }
  // Scope für die übrigen Schritte (Fragen-Tabelle)
  const p2 = [];
  const sc2 = Array.isArray(opts.nurIlanIds) ? (p2.push(opts.nurIlanIds.map(Number)), ` AND s.ilan_id = ANY($1::int[])`) : '';

  // 3) İlan nicht mehr aktiv → Fragen zu
  {
    const { rowCount } = await query(`UPDATE satildi_sorulari s SET kapandi_at=now() FROM ilanlar i
        WHERE i.id=s.ilan_id AND s.kapandi_at IS NULL AND i.ilan_durum <> 'aktif'${sc2}`, p2);
    o.kapandi += rowCount;
  }
  // 4) Erinnerungen (höchstens 2, Abstand 3 Tage), danach Ruhe
  {
    const { rows } = await query(`SELECT s.*, i.uuid, i.baslik FROM satildi_sorulari s JOIN ilanlar i ON i.id=s.ilan_id
        WHERE s.cevap IS NULL AND s.kapandi_at IS NULL AND s.son_soru_at <= now() - ${ABSTAND}${sc2}
        ORDER BY s.id LIMIT 1000`, p2);
    for (const s of rows) {
      if (s.sayi >= MAX_SAYI) {   // Ruhe; bleibt der Verkäufer stumm, endet auch die Käufer-Meldung – die Anzeige bleibt online
        await query(`UPDATE satildi_sorulari SET kapandi_at=now() WHERE id=$1 OR ($2='satici' AND ilan_id=$3 AND rol='alici' AND anlass_ref=$4 AND cevap='evet' AND kapandi_at IS NULL)`,
          [s.id, s.rol, s.ilan_id, s.anlass_ref]);
        o.kapandi++; continue;
      }
      const { rows: [u] } = await query(`UPDATE satildi_sorulari SET sayi=sayi+1, son_soru_at=now() WHERE id=$1 AND cevap IS NULL AND kapandi_at IS NULL RETURNING *`, [s.id]);
      if (u) { await bildirimGonder(u, { id: s.ilan_id, uuid: s.uuid, baslik: s.baslik }, true); o.hatirlatma++; }
    }
  }
  return o;
}

module.exports = { METIN, sor, sureSor, cevapla, acikSorular, lauf, ilanKapat, satildiIsaretle, _baslangicSifirla: () => { _baslangic = null; }, _baslangicSetze: (d) => { _baslangic = d; } };
