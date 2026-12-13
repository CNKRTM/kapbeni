// ════════════════════════════════════════════════════════════════════════════
//  Cayma hakkı und İade talebi für kostenpflichtige Pakete (Fix 24, 13.12.2026, GO Burak).
//  Grundlage: 6502 m.48, Mesafeli Sözleşmeler Yönetmeliği m.15 (Ausnahme für sofort im elektronischen
//  Umfeld erbrachte Dienste, nur mit vorheriger ausdrücklicher Zustimmung).
//
//  Regeln (Rechtstexte Mesafeli Satış 2.3 / Ön Bilgilendirme 2.3 / İade ve Cayma 2.3):
//   - Vor jedem kostenpflichtigen Kauf Pflicht-Haken ONAY_METNI; Nachweis in siparis_onaylari
//     (belge 'cayma_feragat': Zeit, Nutzer, Fassung + sha256 + Wortlaut, Sprache, IP, UA).
//   - Noch nicht gestartetes/genutztes Paket: binnen 14 Tagen nach Zahlung volle Erstattung auf Antrag.
//   - Gestartetes Paket: keine Erstattung (Ausnahme: Ausfall durch Kap Beni → anteilig, Admin-İade wie bisher).
//   - Antrag „İade talep et“ im Konto → siparis_iade_talepleri; der Admin vermerkt onaylandi/reddedildi.
//     KEIN automatisches Auszahlen: die Erstattung selbst läuft wie bisher über Paket Siparişleri › İade et.
//
//  „Gestartet“ je kalem_tipi:
//   super, super_sepet → mit der Zahlung (Süper-Sichtbarkeit beginnt sofort bzw. läuft nahtlos weiter)
//   super_kurumsal     → sobald eine Einheit des Kontingents eingelöst wurde
//   paket              → sobald ein İlan hakkı verbraucht wurde (ilan_hakki_kalan < ilan_hakki)
//   kredi              → sobald das Guthaben unter den gekauften Betrag gefallen ist
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const { pool } = require('../db/pool');

const ONAY_METNI = 'Hizmetin hemen başlamasını onaylıyorum; başladıktan sonra cayma hakkımın olmadığını biliyorum.';
const ONAY_SURUM = '1';
const ONAY_HASH = crypto.createHash('sha256').update(ONAY_METNI, 'utf8').digest('hex');
const IADE_GUN = 14;
const DILLER = ['tr', 'de', 'en', 'ar', 'ru', 'uk', 'az'];

class TalepHata extends Error { constructor(m, status = 400, kod = null) { super(m); this.status = status; this.kod = kod; } }

const kurus = (n) => Math.round(Number(n) * 100) / 100;
const dilTemiz = (d) => (DILLER.includes(String(d || '').slice(0, 2)) ? String(d).slice(0, 2) : null);

/** Nachweis der Zustimmung in derselben Transaktion wie die Bestellung (c = Client). */
async function onayKaydet(c, siparisId, userId, { dil, ip, userAgent } = {}) {
  await c.query(`INSERT INTO siparis_onaylari (siparis_id, user_id, belge, belge_surum, belge_hash, ip, user_agent, metin, dil)
     VALUES ($1,$2,'cayma_feragat',$3,$4,$5,$6,$7,$8)`,
  [siparisId, userId, ONAY_SURUM, ONAY_HASH, ip || null, String(userAgent || '').slice(0, 500) || null, ONAY_METNI, dilTemiz(dil)]);
}

/** Ist die Leistung der Bestellung schon gestartet bzw. genutzt? → { basladi, neden } */
async function baslamaDurumu(db, s) {
  const t = s.kalem_tipi;
  if (t === 'super' || t === 'super_sepet') return { basladi: true, neden: 'super_aktif' };
  if (t === 'super_kurumsal') {
    const k = (await db.query('SELECT birim_toplam, birim_kalan FROM super_kontingent WHERE siparis_id=$1', [s.id])).rows[0];
    return { basladi: !!k && Number(k.birim_kalan) < Number(k.birim_toplam), neden: 'hak_kullanildi' };
  }
  if (t === 'paket') {
    const a = s.abonelik_id ? (await db.query('SELECT ilan_hakki, ilan_hakki_kalan FROM abonelikler WHERE id=$1', [s.abonelik_id])).rows[0] : null;
    return { basladi: !!a && Number(a.ilan_hakki_kalan) < Number(a.ilan_hakki), neden: 'hak_kullanildi' };
  }
  if (t === 'kredi') {
    const kt = Number(s.urun_snapshot?.kredi_tutari || 0);
    const u = (await db.query('SELECT kredi_bakiye FROM users WHERE id=$1', [s.user_id])).rows[0];
    return { basladi: !u || Number(u.kredi_bakiye || 0) + 0.0001 < kt, neden: 'kredi_kullanildi' };
  }
  return { basladi: true, neden: 'bilinmiyor' };
}

/**
 * Antrag möglich? (reine Rechnung) s = paket_siparisleri, talep = siparis_iade_talepleri|null, iade = siparis_iadeleri|null.
 * → { mumkun, neden, son_tarih, tutar, talep }
 */
function durumHesapla(s, talep, iade, basla, simdi = new Date()) {
  const odenen = kurus(s.odenen_tutar || s.toplam);
  const ab = s.odendi_at ? new Date(s.odendi_at) : null;
  const sonTarih = ab ? new Date(ab.getTime() + IADE_GUN * 86400e3) : null;
  const o = { mumkun: false, neden: null, son_tarih: sonTarih ? sonTarih.toISOString() : null, tutar: odenen,
    talep: talep ? { durum: talep.durum, created_at: talep.created_at, karar_at: talep.karar_at || null, admin_notu: talep.durum === 'reddedildi' ? talep.admin_notu || null : null } : null };
  if (talep) return { ...o, neden: 'talep_var' };
  if (iade) return { ...o, neden: 'iade_var' };
  if (s.durum !== 'odendi') return { ...o, neden: 'odenmedi' };
  if (s.kampanya || !(odenen > 0)) return { ...o, neden: 'tutar_yok' };
  if (!sonTarih || sonTarih < simdi) return { ...o, neden: 'sure_doldu' };
  if (basla?.basladi) return { ...o, neden: 'basladi' };
  return { ...o, mumkun: true };
}

/** Für die Bestellliste: Map siparis_id → Antragsstand. */
async function listeyeEkle(rows) {
  const m = new Map();
  if (!rows.length) return m;
  const ids = rows.map((r) => r.id);
  const { rows: ta } = await pool.query('SELECT * FROM siparis_iade_talepleri WHERE siparis_id = ANY($1)', [ids]);
  const { rows: ia } = await pool.query('SELECT siparis_id FROM siparis_iadeleri WHERE siparis_id = ANY($1)', [ids]);
  const tm = new Map(ta.map((x) => [x.siparis_id, x])); const im = new Set(ia.map((x) => x.siparis_id));
  for (const r of rows) {
    // Start nur prüfen, wenn es darauf ankommt (bezahlt, ohne Antrag/İade)
    const basla = r.durum === 'odendi' && !tm.has(r.id) && !im.has(r.id) ? await baslamaDurumu(pool, r).catch(() => ({ basladi: true })) : null;
    m.set(r.id, durumHesapla(r, tm.get(r.id) || null, im.has(r.id) ? {} : null, basla));
  }
  return m;
}

const MSG = {
  talep_var: 'Bu sipariş için zaten bir iade talebin var.',
  iade_var: 'Bu sipariş zaten iade edildi veya iade işlemi sürüyor.',
  odenmedi: 'Yalnız ödenmiş siparişler için iade talep edilebilir.',
  tutar_yok: 'Bu sipariş için iade edilecek tutar yok.',
  sure_doldu: 'İade talebi süresi (14 gün) doldu.',
  basladi: 'Hizmet başladığı için bu sipariş iade edilemez.',
};

/** Antrag des Kunden anlegen. Wirft TalepHata (400/404/409). → { ok, siparis_no, durum, tutar } */
async function talepOlustur({ siparisNo, userId, not, onay, ip, userAgent }) {
  const no = String(siparisNo || '');
  if (!/^KB-\d{6,}$/.test(no) && !/^KB-\d{4}-\d{6,}$/.test(no)) throw new TalepHata('Sipariş bulunamadı', 404);
  if (onay !== true) throw new TalepHata('İade talebi için onay gerekli', 400, 'onay');
  const notTemiz = not ? String(not).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 300) || null : null;
  const { rows: [s] } = await pool.query('SELECT * FROM paket_siparisleri WHERE siparis_no=$1 AND user_id=$2', [no, userId]);
  if (!s) throw new TalepHata('Sipariş bulunamadı', 404);
  const talep = (await pool.query('SELECT * FROM siparis_iade_talepleri WHERE siparis_id=$1', [s.id])).rows[0] || null;
  const iade = (await pool.query('SELECT id FROM siparis_iadeleri WHERE siparis_id=$1', [s.id])).rows[0] || null;
  const d = durumHesapla(s, talep, iade, await baslamaDurumu(pool, s));
  if (!d.mumkun) throw new TalepHata(MSG[d.neden] || 'İade talep edilemiyor', d.neden === 'odenmedi' || d.neden === 'tutar_yok' ? 400 : 409, d.neden);
  // Unique (siparis_id) verhindert Doppelanträge auch bei gleichzeitigen Klicks
  const { rows: [t] } = await pool.query(`INSERT INTO siparis_iade_talepleri (siparis_id, user_id, tutar, musteri_notu, ip, user_agent, test_verisi)
     VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (siparis_id) DO NOTHING RETURNING *`,
  [s.id, userId, d.tutar, notTemiz, ip || null, String(userAgent || '').slice(0, 500) || null, !!s.test_verisi]);
  if (!t) throw new TalepHata(MSG.talep_var, 409, 'talep_var');
  await require('./paketSiparis').olay(pool, s.id, 'iade_talebi', { tutar: d.tutar, not: notTemiz, ip: ip || null });
  await require('./sistemLog').yaz({ olay: 'musteri.iade_talebi', modul: 'finans', aksiyon: 'duzenle', hedefTip: 'siparis', hedefId: no,
    hedefOzet: `${s.urun_adi || ''}`.slice(0, 200), sebep: 'Kullanılmamış paket, 14 gün içinde',
    sonraki: { talep_id: t.id, user_id: userId, tutar: d.tutar, not: notTemiz }, yontem: 'MUSTERI', kaynak: 'iade_talebi', ip, userAgent }).catch(() => {});
  await require('./olay').yaz({ userId, olay: 'iade_talebi', hedefTip: 'siparis', hedefId: no, ip, userAgent, detay: { tutar: d.tutar } }).catch(() => {});
  return { ok: true, siparis_no: no, durum: t.durum, tutar: Number(t.tutar) };
}

/** Admin: Liste der Anträge (neueste zuerst) inkl. Bestellung und aktuellem Start-Stand. */
async function adminListe(db) {
  const { rows } = await db.query(`SELECT t.*, s.siparis_no, s.urun_adi, s.kalem_tipi, s.musteri_no, s.tur, s.toplam, s.odenen_tutar, s.odendi_at,
      s.durum AS siparis_durum, s.abonelik_id, s.user_id AS s_user_id, s.urun_snapshot, s.id AS sid, a.ad_soyad AS admin_ad,
      COALESCE(NULLIF(s.fatura_unvan,''), s.fatura_ad_soyad) AS musteri,
      (SELECT i.durum FROM siparis_iadeleri i WHERE i.siparis_id=s.id) AS iade_durum
    FROM siparis_iade_talepleri t JOIN paket_siparisleri s ON s.id=t.siparis_id LEFT JOIN admin_users a ON a.id=t.admin_id
    ORDER BY (t.durum='bekliyor') DESC, t.id DESC LIMIT 200`);
  for (const r of rows) {
    if (r.durum === 'bekliyor') {
      const b = await baslamaDurumu(db, { id: r.sid, kalem_tipi: r.kalem_tipi, abonelik_id: r.abonelik_id, user_id: r.s_user_id, urun_snapshot: r.urun_snapshot }).catch(() => ({ basladi: null }));
      r.simdi_basladi = b.basladi;
    }
    delete r.urun_snapshot; delete r.s_user_id; delete r.sid;
  }
  return rows;
}

/** Admin-Vermerk: onaylandi | reddedildi (+ Notiz; bei Ablehnung Pflicht). Zahlt nichts aus. */
async function adminKarar(db, id, { durum, not, adminId }) {
  if (!['onaylandi', 'reddedildi'].includes(durum)) throw new TalepHata('Geçersiz karar', 400);
  const notTemiz = String(not || '').replace(/\s+/g, ' ').trim().slice(0, 500) || null;
  if (durum === 'reddedildi' && !notTemiz) throw new TalepHata('Ret için gerekçe yazın', 400);
  const { rows: [t] } = await db.query(`UPDATE siparis_iade_talepleri SET durum=$2, admin_notu=$3, admin_id=$4, karar_at=now(), updated_at=now()
     WHERE id=$1 AND durum='bekliyor' RETURNING *`, [Number(id) || 0, durum, notTemiz, adminId || null]);
  if (!t) {
    const var_ = (await db.query('SELECT id FROM siparis_iade_talepleri WHERE id=$1', [Number(id) || 0])).rows[0];
    throw new TalepHata(var_ ? 'Bu talep zaten karara bağlandı' : 'Talep bulunamadı', var_ ? 409 : 404);
  }
  await require('./paketSiparis').olay(db, t.siparis_id, `iade_talebi_${durum}`, { talep_id: t.id, admin_id: adminId || null, not: notTemiz });
  return t;
}

module.exports = { ONAY_METNI, ONAY_SURUM, ONAY_HASH, IADE_GUN, TalepHata, onayKaydet, baslamaDurumu, durumHesapla, listeyeEkle, talepOlustur, adminListe, adminKarar, MSG };
