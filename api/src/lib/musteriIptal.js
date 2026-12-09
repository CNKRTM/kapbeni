// ════════════════════════════════════════════════════════════════════════════
//  Stornierung durch den Kunden (Fix-Paket 2, Punkt 17, Burak 09.12.2026).
//  Der Kunde storniert eine bezahlte Bestellung (Süper İlan, Sammelkasse, Paket, Kredi) selbst auf der Bestellseite.
//  Ablauf = dieselbe İade-Logik wie im Admin (lib/iade.uygula): Gateway/iyzico-Erstattung mit eigener iade_ref je
//  Versuch, Rücknahme der Rechte (Süper sofort beenden, İlan bleibt normal veröffentlicht; Kontingent/Abo/Kredi zurück;
//  Kupon-Nutzung zurück), Bildirim + Mail (Testkonten ohne Mail).
//  Betrag: bezahlt (KDV inkl.) − İşlem masrafı (Standard 30 %, Admin › Ayarlar › Müşteri iptali), auf Kuruş gerundet.
//  Die Gebühr bleibt fakturiert; eine Teil-İade storniert die Rechnung nie (Beleg elle: iade faturası über den
//  erstatteten Teil, siehe lib/iade MSG_KISMI_BELGE). Rechtsgrundlage in den Rechtstexten (Mesafeli Sözleşme, Ön
//  Bilgilendirme, İptal/İade, Kullanım Koşulları); laut Burak vom Anwalt bestätigt.
//  Nur ein Vorgang je Bestellung: Unique-Index siparis_iadeleri(siparis_id) + Sperre (pg_try_advisory_lock in iade.uygula)
//  + Sperre im Prozess (Doppelklick). Admin-İade bleibt unverändert (voll oder Teil frei wählbar).
//  Fix 4: kapbeni-api läuft im cluster-Modus – die Prozess-Sperre allein reicht dort nicht. Deshalb hält iptalEt
//  zusätzlich eine eigene Advisory-Sperre (Namensraum KILIT_MUSTERI, über alle Worker) für den ganzen Vorgang und
//  prüft den Stand erst danach. Die zweite gleichzeitige Anfrage bekommt sofort 409, ohne Log-, Ereignis- oder
//  Zahlungsaufruf; eine spätere sieht den fertigen Vorgang und bekommt 409 „zaten iade edildi“.
// ════════════════════════════════════════════════════════════════════════════
const { pool } = require('../db/pool');

// Gründe (Schlüssel → türkischer Text für Admin/Log; Oberfläche übersetzt über i18n)
const GRUENDE = {
  yanlislikla: 'Yanlışlıkla satın aldım',
  ihtiyac_yok: 'Artık ihtiyacım yok',
  ilan_satildi: 'İlanım satıldı veya kaldırılacak',
  memnun_degil: 'Beklediğim gibi değil',
  diger: 'Diğer',
};

class IptalHata extends Error { constructor(m, status = 400, kod = null) { super(m); this.status = status; this.kod = kod; } }

const kurus = (n) => Math.round(Number(n) * 100) / 100;

async function ayar() {
  return require('./siteAyar').iptalAyar(pool.query.bind(pool));
}

/**
 * Ob und zu welchem Betrag der Kunde stornieren kann. s = paket_siparisleri-Zeile, iade = siparis_iadeleri-Zeile oder null.
 * → { mumkun, neden, odenen, kesinti_yuzde, kesinti, iade_tutari, son_tarih, iade_durum }
 */
function durumHesapla(s, iade, cfg) {
  const odenen = kurus(s.odenen_tutar || s.toplam);
  const yuzde = Number(cfg.kesintiYuzde) || 0;
  const iadeTutari = kurus(Math.floor(odenen * (100 - yuzde)) / 100);   // zu Gunsten der Plattform abgerundet, nie über bezahlt
  const kesinti = kurus(odenen - iadeTutari);
  const sonTarih = cfg.saat > 0 && s.odendi_at ? new Date(new Date(s.odendi_at).getTime() + cfg.saat * 3600e3) : null;
  const o = { mumkun: false, neden: null, odenen, kesinti_yuzde: yuzde, kesinti, iade_tutari: iadeTutari,
    son_tarih: sonTarih ? sonTarih.toISOString() : null, iade_durum: iade ? iade.durum : null };
  if (iade) return { ...o, neden: iade.durum === 'tamamlandi' || iade.durum === 'manuel' ? 'iade_edildi' : 'isleniyor' };
  if (s.durum !== 'odendi') return { ...o, neden: 'odenmedi' };
  if (!cfg.acik) return { ...o, neden: 'kapali' };
  if (sonTarih && sonTarih < new Date()) return { ...o, neden: 'sure_doldu' };
  if (!(iadeTutari > 0)) return { ...o, neden: 'tutar_yok' };
  if (s.saglayici === 'cankartim_gateway' ? !s.gateway_odeme_id : !s.iyzico_payment_id) return { ...o, neden: 'odeme_kaydi_yok' };
  return { ...o, mumkun: true };
}

/** Für die Bestellliste: iptal-Infos je Bestellung anhängen (eine Abfrage). */
async function listeyeEkle(rows) {
  if (!rows.length) return rows;
  const cfg = await ayar();
  const ids = rows.map((r) => r.id);
  const { rows: ia } = await pool.query('SELECT * FROM siparis_iadeleri WHERE siparis_id = ANY($1)', [ids]);
  const m = new Map(ia.map((x) => [x.siparis_id, x]));
  return rows.map((r) => ({ r, iptal: durumHesapla(r, m.get(r.id) || null, cfg), iade: m.get(r.id) || null }));
}

const _laufend = new Set();
const KILIT_MUSTERI = 727302;   // pg_advisory_lock-Namensraum „Kunden-Storno“ (zweiter Schlüssel = siparis_id)

/**
 * Stornierung ausführen. → { ok, siparis_no, iade: {durum, odeme_durum, tutar}, kesinti, odenen }
 * Wirft IptalHata (status 400/403/404/409/422/502).
 */
async function iptalEt({ siparisNo, userId, gerekce, not, onay, ip, userAgent }) {
  const no = String(siparisNo || '');
  if (!/^KB-\d{6,}$/.test(no) && !/^KB-\d{4}-\d{6,}$/.test(no)) throw new IptalHata('Sipariş bulunamadı', 404);
  if (onay !== true) throw new IptalHata('İptal için onay gerekli', 400, 'onay');
  if (!GRUENDE[gerekce]) throw new IptalHata('Lütfen bir iptal sebebi seçin', 400, 'sebep');
  const notTemiz = not ? String(not).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 300) : null;
  const { rows: [s] } = await pool.query('SELECT * FROM paket_siparisleri WHERE siparis_no=$1 AND user_id=$2', [no, userId]);
  if (!s) throw new IptalHata('Sipariş bulunamadı', 404);
  if (_laufend.has(s.id)) throw new IptalHata('İptal işlemi zaten sürüyor', 409, 'isleniyor');
  _laufend.add(s.id);
  // Sperre über alle Worker (cluster): eigene Verbindung, solange der Vorgang läuft
  let kc = null; let gesperrt = false;
  try {
    kc = await pool.connect();
    gesperrt = (await kc.query('SELECT pg_try_advisory_lock($1, $2) AS ok', [KILIT_MUSTERI, s.id])).rows[0].ok;
  } catch (e) { if (kc) kc.release(); _laufend.delete(s.id); throw e; }
  if (!gesperrt) { kc.release(); _laufend.delete(s.id); throw new IptalHata('İptal işlemi zaten sürüyor', 409, 'isleniyor'); }
  try {
    const cfg = await ayar();
    const { rows: [vorh] } = await pool.query('SELECT * FROM siparis_iadeleri WHERE siparis_id=$1', [s.id]);
    const d = durumHesapla(s, vorh || null, cfg);
    if (!d.mumkun) {
      const MSG = { iade_edildi: 'Bu sipariş zaten iade edildi', isleniyor: 'İptal işlemi zaten sürüyor', odenmedi: 'Yalnız ödenmiş siparişler iptal edilebilir',
        kapali: 'Sipariş iptali şu an kullanılamıyor', sure_doldu: 'İptal süresi doldu', tutar_yok: 'Bu sipariş için iade edilecek tutar yok',
        odeme_kaydi_yok: 'Bu sipariş hesaptan iptal edilemiyor, lütfen destek ile iletişime geçin' };
      throw new IptalHata(MSG[d.neden] || 'Sipariş iptal edilemiyor', d.neden === 'kapali' ? 403 : 409, d.neden);
    }
    const u = (await pool.query('SELECT musteri_no FROM users WHERE id=$1', [userId])).rows[0] || {};
    const PS = require('./paketSiparis');
    await PS.olay(pool, s.id, 'musteri_iptal_talebi', { sebep: gerekce, not: notTemiz, odenen: d.odenen, kesinti_yuzde: d.kesinti_yuzde,
      kesinti: d.kesinti, iade_tutari: d.iade_tutari, ip: ip || null });
    const IADE = require('./iade');
    let i; let hata = null;
    try {
      i = await IADE.uygula(no, { sebep: 'buyer_request', kaynak: 'musteri', musteri: true, tutar: d.iade_tutari,
        aciklama: `Müşteri iptali: ${GRUENDE[gerekce]}${notTemiz ? ' — ' + notTemiz : ''} · İşlem masrafı %${d.kesinti_yuzde} (${d.kesinti.toFixed(2)} TL) kesildi` });
    } catch (e) { hata = e; }
    const iadeKayit = i || (await pool.query('SELECT * FROM siparis_iadeleri WHERE siparis_id=$1', [s.id])).rows[0] || null;
    // Nachvollziehbarkeit: admin_log (İşlem günlüğü, Muhasebe & Finans) + Kundenakte-Zeitleiste
    await require('./sistemLog').yaz({ olay: 'musteri.iptal', modul: 'finans', aksiyon: 'duzenle', hedefTip: 'siparis', hedefId: no,
      hedefOzet: `${s.urun_adi || ''} · ${u.musteri_no || 'user ' + userId}`.slice(0, 200), sebep: GRUENDE[gerekce],
      sonraki: { user_id: userId, musteri_no: u.musteri_no || null, sebep: gerekce, not: notTemiz, ip: ip || null, odenen: d.odenen,
        kesinti_yuzde: d.kesinti_yuzde, kesinti: d.kesinti, iade_tutari: d.iade_tutari, iade_id: iadeKayit?.id || null,
        gateway_ref: iadeKayit ? (iadeKayit.iade_ref || `KB-IADE-${iadeKayit.id}`) : null, odeme_ref: iadeKayit?.odeme_ref || null,
        durum: iadeKayit?.durum || null, odeme_durum: iadeKayit?.odeme_durum || null, hata: hata ? String(hata.message).slice(0, 300) : null },
      yontem: 'MUSTERI', kaynak: 'musteri_iptal', ip, userAgent });
    await require('./olay').yaz({ userId, olay: 'siparis_iptal', hedefTip: 'siparis', hedefId: no, ip, userAgent,
      detay: { sebep: gerekce, iade_tutari: d.iade_tutari, kesinti: d.kesinti, durum: iadeKayit?.durum || null } });
    if (hata) {
      if (hata.status && hata.status < 500) throw new IptalHata(hata.status === 409 ? 'İptal işlemi zaten sürüyor' : hata.status === 422 ? 'Ödeme sistemi iade tutarını kabul etmedi, lütfen destek ile iletişime geçin' : 'İptal başlatılamadı', hata.status === 422 ? 422 : 409, 'iade');
      throw new IptalHata('İptal başlatılamadı, lütfen daha sonra tekrar deneyin', 502, 'iade');
    }
    return { ok: true, siparis_no: no, odenen: d.odenen, kesinti: d.kesinti, kesinti_yuzde: d.kesinti_yuzde,
      iade: { durum: i.durum, odeme_durum: i.odeme_durum, tutar: Number(i.tutar) } };
  } finally {
    _laufend.delete(s.id);
    await kc.query('SELECT pg_advisory_unlock($1, $2)', [KILIT_MUSTERI, s.id]).catch(() => {});
    kc.release();
  }
}

module.exports = { GRUENDE, IptalHata, durumHesapla, listeyeEkle, iptalEt, ayar, KILIT_MUSTERI };
