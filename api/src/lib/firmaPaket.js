// ════════════════════════════════════════════════════════════════════════════
//  Firmenpakete: Anzeigen gleichzeitig (Burak 24.12.2026).
//  Grenze = höherer Wert aus Freimenge und laufendem Paket (super_kontingent.ilan_siniri, auch wenn die Süper-Wochen
//  verbraucht sind). Freimenge: sinir_aktif_kurumsal (Startphase), nach dem Schalter firma_paket_acik + Ankündigungs-
//  frist sinir_ucretsiz_kurumsal. Über der Grenze: firma_paket_sure_gun Tage Zeit, dann pausieren die ältesten
//  Anzeigen (Süper zuletzt). Gelöscht wird nie; ein größeres Paket holt sie sofort zurück.
//  Startaktion (firma_aktion_acik): je Firmenkonto AKTION_AY Monate lang firma_aktion_ilan Anzeigen gleichzeitig kostenlos.
//  Der Zeitraum wird je Konto in firma_aktion festgeschrieben und gilt weiter, wenn die Aktion ausgeschaltet wird.
//  Aufrufe: sinir() überall, wo die Grenze zählt; lauf() stündlich (lib/cron.js); hemen(uid) nach Kauf/Geschenk.
// ════════════════════════════════════════════════════════════════════════════
const { pool, query } = require('../db/pool');
const siteAyar = require('./siteAyar');
const START_KEY = 'firma_paket_baslangic';
const AKTION_KEY = 'firma_aktion_baslangic';
const AKTION_AY = 3;   // steht so auch in den Bannertexten
const AKTIF = `('aktif','kimlik_bekliyor','moderasyonda')`;
const KONT = `k.iptal_at IS NULL AND k.bitis > now() AND k.ilan_siniri > 0`;
const GUN = 864e5;
const tarih = (d) => new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(d));

const basladi = (a, simdi = Date.now()) => !!(a.paketAcik && a.paketBaslangic && new Date(a.paketBaslangic).getTime() <= simdi);
/** Anzeigen ohne Paket */
const taban = (a, simdi) => (basladi(a, simdi) ? Math.min(a.ucretsizKurumsal, a.aktifKurumsal) : a.aktifKurumsal);

/** Aktionszeitraum festschreiben: Beginn = Eröffnung des Firmenkontos, frühestens Start der Aktion. ids=null: alle Firmen */
const aktionVer = (q, a, ids) => q(`INSERT INTO firma_aktion(user_id, ilan, baslangic, bitis)
    SELECT id, $2, s, s + make_interval(months => $4) FROM (SELECT id, GREATEST(COALESCE(kurumsal_gecis_at, created_at)::timestamptz, COALESCE($3::timestamptz, now())) AS s
      FROM users WHERE hesap_tipi='kurumsal' AND silindi_at IS NULL AND ($1::int[] IS NULL OR id = ANY($1))) x ON CONFLICT (user_id) DO NOTHING`, [ids, a.aktionIlan, a.aktionBaslangic, AKTION_AY]);
/** Laufender Aktionszeitraum → { ilan, bitis, uyari_at } oder null */
async function aktion(q, userId, a) {
  const lies = async () => (await q('SELECT ilan, bitis, uyari_at FROM firma_aktion WHERE user_id=$1', [userId])).rows[0];
  let r = await lies();
  if (!r && a.aktionAcik) { await aktionVer(q, a, [userId]); r = await lies(); }
  return r && new Date(r.bitis).getTime() > Date.now() ? r : null;
}

/** Grenze eines Firmenkontos → { max, taban, paket: { ad, ilan, bitis } | null, aktion: { ilan, bitis } | null } */
async function sinir(q, userId, a) {
  a = a || await siteAyar.ilanSinirAyar(q);
  const { rows: [k] } = await q(`SELECT k.ilan_siniri AS ilan, k.bitis, f.ad FROM super_kontingent k LEFT JOIN super_fiyatlar f ON f.id=k.super_fiyat_id
     WHERE k.user_id=$1 AND ${KONT} ORDER BY k.ilan_siniri DESC, k.bitis DESC LIMIT 1`, [userId]);
  const t = taban(a); const ak = await aktion(q, userId, a);
  return { max: Math.max(t, k ? k.ilan : 0, ak ? ak.ilan : 0), taban: t, paket: k || null, aktion: ak };
}

/** Alles für die Mağazam-Übersicht */
async function ozet(q, userId) {
  const a = await siteAyar.ilanSinirAyar(q); const s = await sinir(q, userId, a);
  const { rows: [z] } = await q(`SELECT (SELECT count(*)::int FROM ilanlar WHERE user_id=$1 AND ilan_durum IN ${AKTIF}) AS dolu,
      (SELECT count(*)::int FROM ilanlar WHERE user_id=$1 AND ilan_durum='pasif' AND paket_durak_at IS NOT NULL) AS duraklatilan,
      (SELECT bitis_at FROM firma_sinir_durum WHERE user_id=$1) AS bitis_at`, [userId]);
  return { ...s, dolu: z.dolu, duraklatilan: z.duraklatilan, asim: z.dolu > s.max ? { adet: z.dolu - s.max, bitis: z.bitis_at } : null,
    degisim: a.paketAcik && a.paketBaslangic && !basladi(a) ? { tarih: a.paketBaslangic, sinir: Math.min(a.ucretsizKurumsal, a.aktifKurumsal) } : null };
}

const LINK = '/#/paketler';
async function bildir(userId, anahtar, p, olay) {
  const m = require('./pushMetin').metin(anahtar, p, 'tr');
  return require('./bildirim').gonder({ userId, tip: 'firma_paket', baslik: m.baslik, icerik: m.icerik, link: anahtar === 'firma_paket_geri' ? '/#/panel/ilanlarim' : LINK,
    kaynakTip: 'user', kaynakId: userId, push: { tur: 'hesap', metin: { anahtar, p }, olay: `${anahtar}:${userId}:${olay}` } });
}

/** Schalter: beim Einschalten Starttag festlegen, beim Ausschalten vergessen. */
async function schalter(a) {
  if (a.aktionAcik && !a.aktionBaslangic) {
    await query('INSERT INTO site_ayarlari(anahtar,deger,guncelleme) VALUES($1,$2,now()) ON CONFLICT (anahtar) DO NOTHING', [AKTION_KEY, new Date().toISOString()]);
    siteAyar.onbellekSil(); a = await siteAyar.ilanSinirAyar(query);
  } else if (!a.aktionAcik && a.aktionBaslangic) {
    await aktionVer(query, a, null);   // wer sein Firmenkonto während der Aktion eröffnet hat, behält die Zusage
    await query('DELETE FROM site_ayarlari WHERE anahtar=$1', [AKTION_KEY]);
    siteAyar.onbellekSil(); a = await siteAyar.ilanSinirAyar(query);
  }
  if (!a.paketAcik && a.paketBaslangic) await query('DELETE FROM site_ayarlari WHERE anahtar=$1', [START_KEY]);
  else if (a.paketAcik && !a.paketBaslangic) await query(`INSERT INTO site_ayarlari(anahtar,deger,guncelleme) VALUES($1,$2,now()) ON CONFLICT (anahtar) DO NOTHING`, [START_KEY, new Date(Date.now() + a.paketBekleme * GUN).toISOString()]);
  else return a;
  siteAyar.onbellekSil(); return siteAyar.ilanSinirAyar(query);
}

/** Ein Konto prüfen (unter derselben Sperre wie das Einstellen, lib/ilanSinir.js) */
async function konto(userId, a, o) {
  const c = await pool.connect(); const uuids = []; const melden = [];
  try {
    await c.query('BEGIN'); await c.query('SELECT pg_advisory_xact_lock(35, $1)', [userId]);
    const q = (s, p) => c.query(s, p);
    const { rows: [u] } = await q(`SELECT * FROM users WHERE id=$1 AND hesap_tipi='kurumsal' AND durum='aktif' AND silindi_at IS NULL`, [userId]);
    if (!u) { await c.query('COMMIT'); return; }
    const s = await sinir(q, userId, a);
    const { rows: [z] } = await q(`SELECT (SELECT count(*)::int FROM ilanlar WHERE user_id=$1 AND ilan_durum IN ${AKTIF}) AS dolu,
        (SELECT count(*)::int FROM ilanlar WHERE user_id=$1 AND ilan_durum='pasif' AND paket_durak_at IS NOT NULL) AS durak`, [userId]);
    await q('INSERT INTO firma_sinir_durum(user_id) VALUES($1) ON CONFLICT DO NOTHING', [userId]);
    const { rows: [d] } = await q('SELECT * FROM firma_sinir_durum WHERE user_id=$1 FOR UPDATE', [userId]);
    let dolu = z.dolu;

    // 1) Ankündigung: Freimenge ändert sich (einmal je Einschalten, vor dem Starttag)
    if (a.paketAcik && a.paketBaslangic && !basladi(a)) {
      const ankuendigung = new Date(a.paketBaslangic).getTime() - a.paketBekleme * GUN - 60000;
      if (!d.duyuru_at || new Date(d.duyuru_at).getTime() < ankuendigung) {
        await q('UPDATE firma_sinir_durum SET duyuru_at=now() WHERE user_id=$1', [userId]);
        melden.push(['firma_paket_duyuru', { tarih: tarih(a.paketBaslangic), n: Math.min(a.ucretsizKurumsal, a.aktifKurumsal) }, a.paketBaslangic]); o.duyuru++;
      }
    }
    // 2) Paket endet in höchstens 3 Tagen und danach wäre das Konto über der Freimenge
    const paketEnde = s.paket ? new Date(s.paket.bitis).getTime() : 0, aktionEnde = s.aktion ? new Date(s.aktion.bitis).getTime() : 0;
    const nachPaket = Math.max(s.taban, aktionEnde > paketEnde ? s.aktion.ilan : 0);
    if (s.paket && dolu > nachPaket && paketEnde - Date.now() < 3 * GUN) {
      const { rowCount } = await q(`UPDATE super_kontingent k SET bitis_uyari_at=now() WHERE k.user_id=$1 AND ${KONT} AND k.ilan_siniri=$2 AND k.bitis_uyari_at IS NULL`, [userId, s.paket.ilan]);
      if (rowCount) { melden.push(['firma_paket_bitiyor', { tarih: tarih(s.paket.bitis), n: dolu, max: nachPaket, gun: a.paketSure }, paketEnde]); o.bitiyor++; }
    }
    // 2b) Aktionszeitraum endet in höchstens 14 Tagen und danach wäre das Konto über der Grenze
    const nachAktion = Math.max(s.taban, paketEnde > aktionEnde ? s.paket.ilan : 0);
    if (s.aktion && !s.aktion.uyari_at && dolu > nachAktion && aktionEnde - Date.now() < 14 * GUN) {
      await q('UPDATE firma_aktion SET uyari_at=now() WHERE user_id=$1', [userId]);
      melden.push(['firma_aktion_bitiyor', { tarih: tarih(s.aktion.bitis), n: dolu, max: nachAktion, gun: a.paketSure }, aktionEnde]); o.bitiyor++;
    }

    if (dolu > s.max) {
      const fark = dolu - s.max;
      if (!d.asim_at) {
        const { rows: [y] } = await q(`UPDATE firma_sinir_durum SET asim_at=now(), bitis_at=now()+$2*interval '1 day', hatirlatma_at=NULL WHERE user_id=$1 RETURNING bitis_at`, [userId, a.paketSure]);
        melden.push(['firma_paket_asim', { n: dolu, max: s.max, tarih: tarih(y.bitis_at), fark }, 'a' + new Date(y.bitis_at).getTime()]); o.asim++;
      } else if (new Date(d.bitis_at).getTime() <= Date.now()) {
        const { rows } = await q(`UPDATE ilanlar SET ilan_durum='pasif', paket_durak_at=now(), updated_at=now() WHERE id IN (
            SELECT id FROM ilanlar WHERE user_id=$1 AND ilan_durum='aktif' ORDER BY (boost_type='super' AND boost_bitis>now()) IS TRUE, created_at, id LIMIT $2) RETURNING uuid`, [userId, fark]);
        uuids.push(...rows.map((r) => String(r.uuid)));
        await q('UPDATE firma_sinir_durum SET asim_at=NULL, bitis_at=NULL, hatirlatma_at=NULL, durak_sinir=$2 WHERE user_id=$1', [userId, s.max]);
        if (rows.length) melden.push(['firma_paket_durak', { n: rows.length, max: s.max }, Date.now()]); o.durak += rows.length;
      } else if (!d.hatirlatma_at && new Date(d.bitis_at).getTime() - Date.now() < 3 * GUN && Date.now() - new Date(d.asim_at).getTime() > GUN) {
        await q('UPDATE firma_sinir_durum SET hatirlatma_at=now() WHERE user_id=$1', [userId]);
        melden.push(['firma_paket_asim', { n: dolu, max: s.max, tarih: tarih(d.bitis_at), fark }, 'h' + new Date(d.bitis_at).getTime()]); o.hatirlatma++;
      }
    } else {
      if (d.asim_at) await q('UPDATE firma_sinir_durum SET asim_at=NULL, bitis_at=NULL, hatirlatma_at=NULL WHERE user_id=$1', [userId]);
      // 3) größere Grenze als beim Pausieren → neueste zuerst zurück
      if (z.durak > 0 && s.max > (d.durak_sinir ?? 0) && dolu < s.max && require('./kimlikBekleme').dogrulandiMi(u)) {
        const { rows } = await q(`UPDATE ilanlar SET ilan_durum='aktif', paket_durak_at=NULL, stok_adet=GREATEST(stok_adet,1), bitis_tarihi=GREATEST(bitis_tarihi, now()+interval '30 days'), updated_at=now() WHERE id IN (
            SELECT id FROM ilanlar WHERE user_id=$1 AND ilan_durum='pasif' AND paket_durak_at IS NOT NULL ORDER BY created_at DESC, id DESC LIMIT $2) RETURNING uuid`, [userId, s.max - dolu]);
        uuids.push(...rows.map((r) => String(r.uuid))); dolu += rows.length; o.geri += rows.length;
        await q('UPDATE firma_sinir_durum SET durak_sinir=$2 WHERE user_id=$1', [userId, s.max]);
        if (rows.length) melden.push(['firma_paket_geri', { n: rows.length }, Date.now()]);
      }
      // 4) wegen der Grenze angehaltene Sammel-Uploads laufen von selbst weiter
      if (dolu < s.max) { const { rowCount } = await q(`UPDATE ice_aktarim SET durum='isleniyor', mesaj=NULL, tekrar_at=NULL WHERE user_id=$1 AND durum='duraklatildi' AND mesaj='ILAN_AKTIF_SINIRI'`, [userId]); o.aktarim += rowCount; }
    }
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  for (const [k, p, olay] of melden) await bildir(userId, k, p, olay);
  for (const u of uuids) await require('./meiliSync').syncListing(u);
}

/** Alle Firmenkonten (oder nur ids). ayar: nur für Tests. */
async function lauf({ ids = null, ayar = null } = {}) {
  const o = { duyuru: 0, bitiyor: 0, asim: 0, hatirlatma: 0, durak: 0, geri: 0, aktarim: 0 };
  let a = ayar; if (!a) { siteAyar.onbellekSil(); a = await siteAyar.ilanSinirAyar(query); if (!ids) a = await schalter(a); }
  const { rows } = await query(`SELECT id FROM users WHERE hesap_tipi='kurumsal' AND durum='aktif' AND silindi_at IS NULL AND ($1::int[] IS NULL OR id=ANY($1)) ORDER BY id`, [ids]);
  for (const r of rows) { try { await konto(r.id, a, o); } catch (e) { console.error('[firmaPaket]', r.id, e.message); } }
  if (o.aktarim) await require('./iceAktarim/motor').tik();
  return o;
}
/** Nach Kauf, Geschenk oder Admin-Kontingent: sofort prüfen, wirft nie */
const hemen = (userId) => lauf({ ids: [Number(userId)] }).catch((e) => console.error('[firmaPaket] hemen', e.message));
module.exports = { sinir, ozet, aktionVer, AKTION_AY, AKTION_KEY, lauf, hemen, taban, basladi, START_KEY };
