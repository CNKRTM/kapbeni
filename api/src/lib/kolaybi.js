// ════════════════════════════════════════════════════════════════════════════
//  KolayBi-Client (Etappe 2, 08.12.2026) — e-Fatura / e-Arşiv für Paket-Bestellungen.
//
//  Portiert aus Cankartim 05-muhasebe-finans (lib/kolaybi.ts, kolaybi/muhasebe.ts,
//  kolaybi/senden.ts, kolaybi/product-sync.ts). Gleiche Firma (Compendus), gleicher
//  KolayBi-Zugang, gleiche Endpunkte:
//    POST {basis}/kolaybi/v1/token                 Header Channel, Body api_key  → access_token
//    POST /kolaybi/v1/associates                   Cari anlegen (identity_no, tax_office …)
//    GET  /kolaybi/v1/associates?identity_no=…     Cari suchen („Kayıt zaten mevcut“)
//    POST /kolaybi/v1/address/create               Rechnungsadresse
//    GET  /kolaybi/v1/products?code=…  / POST /kolaybi/v1/products   Artikel je Paket (SKU)
//    POST /kolaybi/v1/invoices                     Rechnung (sale_invoice, SATIS)
//    POST /kolaybi/v1/invoices/e-document/create   e-Beleg an GİB (uuid, no)
//    GET  /kolaybi/v1/invoices/e-document/view?uuid=…&format=pdf   amtliches PDF
//    POST /kolaybi/v1/invoices/e-document/cancel   nur e-Arşiv (e-Fatura nicht per API)
//  Basis: live https://ofis-api.kolaybi.com, test https://ofis-sandbox-api.kolaybi.com.
//
//  Regeln aus Cankartim, hier übernommen:
//  - EIN Ausgang (senden): jeder schreibende Aufruf geht hier durch und hinterlässt genau eine
//    Zeile in kolaybi_cikis_log (nur benannte Felder, nie Schlüssel/Token). Kein Retry mit
//    anderem Körper; Wiederholungen macht nur die Warteschlange (lib/fatura.js) mit demselben Beleg.
//  - KolayBi antwortet auch mit HTTP 200 und success:false → immer success prüfen.
//  - VKN-Cari (10 Ziffern): Firmenname komplett in name, surname='Kurum', tax_office Pflicht.
//  - Privatperson ohne Klartext-T.C.: Platzhalter 11111111111 (kapbeni speichert die T.C. nur als HMAC).
//    Mit Platzhalter wird ein bestehender Cari NUR über die exakt gleiche E-Mail übernommen.
//  - Keine erfundene Adresse: ohne Adresse/İl kein Beleg.
//  Schlüssel: Admin › Entegrasyonlar › KolayBi (Rückfall KOLAYBI_API_KEY / KOLAYBI_CHANNEL).
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const entegrasyon = require('./entegrasyon');

const PLATZHALTER_TC = '11111111111';
const SANDBOX_VARSAYILAN = 'https://ofis-sandbox-api.kolaybi.com';
const CANLI_VARSAYILAN = 'https://ofis-api.kolaybi.com';

let _pool = null;
const db = () => (_pool ||= require('../db/pool').pool);

class KolaybiHata extends Error {
  constructor(msg, { kod = null, icerik = false } = {}) { super(msg); this.kod = kod; this.icerik = icerik; }
}

/**
 * Zustand der Anbindung, ohne Geheimnisse nach außen.
 * { durum: 'kapali'|'eksik'|'hazir', mod, basis, eksik:[…], otomatik, cfg? (nur intern) }
 */
async function ayar() {
  const a = await entegrasyon.ayar('kolaybi').catch(() => null);
  if (!a || a.mod === 'disabled') return { durum: 'kapali', mod: a?.mod || 'disabled', eksik: [], otomatik: false };
  const d = a.degerler;
  const eksik = [];
  if (!d.apiKey) eksik.push('API Key');
  if (!d.channel) eksik.push('Channel');
  const basis = String(a.mod === 'live' ? (d.baseUrl || CANLI_VARSAYILAN) : (d.sandboxUrl || SANDBOX_VARSAYILAN)).replace(/\/$/, '');
  const otomatik = (d.otomatik || 'evet') !== 'hayir';
  if (eksik.length) return { durum: 'eksik', mod: a.mod, basis, eksik, otomatik };
  return { durum: 'hazir', mod: a.mod, basis, eksik: [], otomatik, cfg: { mod: a.mod, basis, apiKey: d.apiKey, channel: d.channel } };
}

// ── Token (Cache je Schlüssel/Basis, 5 min Puffer wie Cankartim) ───────────
const _token = new Map();
async function token(cfg) {
  const k = crypto.createHash('sha256').update(cfg.basis + '|' + cfg.apiKey + '|' + cfg.channel).digest('hex');
  const c = _token.get(k);
  if (c && c.bis > Date.now() + 300000) return c.token;
  const r = await fetch(cfg.basis + '/kolaybi/v1/token', {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Channel: cfg.channel },
    body: 'api_key=' + encodeURIComponent(cfg.apiKey),
  });
  const j = await r.json().catch(() => ({}));
  const t = j?.data?.access_token || (typeof j?.data === 'string' ? j.data : null) || j?.access_token || null;
  if (!j.success && !t) throw new KolaybiHata('KolayBi kimlik doğrulama başarısız: ' + (j.message || ('HTTP ' + r.status)), { kod: r.status });
  if (!t) throw new KolaybiHata('KolayBi token yanıtı okunamadı');
  const sn = Number(j?.data?.expires_in) || 3600;
  _token.set(k, { token: t, bis: Date.now() + sn * 1000 });
  return t;
}

/** Nur benannte, unkritische Felder aus einer Antwort fürs Protokoll. */
function ozetle(j) {
  const d = j?.data || {};
  const v = (x) => (x === undefined || x === null || x === '' ? null : String(x).slice(0, 80));
  return { id: v(d.id), document_id: v(d.document_id), no: v(d.no ?? d.invoice_no ?? d.serial_no), uuid: v(d.uuid), status: v(d.status), mesaj: v(j?.message) };
}

async function protokoll(z) {
  try {
    await db().query(`INSERT INTO kolaybi_cikis_log (pfad, uc_nokta, yontem, siparis_id, mod, http_kodu, basari, ozet, hata)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [z.pfad, z.uc_nokta.slice(0, 200), z.yontem, z.siparisId || null, z.mod || null, z.http || null, z.basari ?? null, z.ozet || {}, z.hata ? String(z.hata).slice(0, 500) : null]);
  } catch (e) { console.error('[kolaybi] Protokollzeile nicht geschrieben:', e.message); }   // blockiert nie
}

/** DIE EINZIGE TÜR NACH DRAUSSEN für schreibende Aufrufe. Liefert das JSON (oder wirft bei Netzfehler). */
async function senden(cfg, { pfad, yol, govde, yontem = 'POST', siparisId = null }) {
  const tk = await token(cfg);
  let r; let j = null;
  try {
    r = await fetch(cfg.basis + yol, {
      method: yontem, signal: AbortSignal.timeout(20000),
      headers: { Authorization: 'Bearer ' + tk, Channel: cfg.channel, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: govde ? govde.toString() : undefined,
    });
    j = await r.json().catch(() => null);
  } catch (e) {
    await protokoll({ pfad, uc_nokta: yol, yontem, siparisId, mod: cfg.mod, hata: 'ağ: ' + e.message });
    throw new KolaybiHata('KolayBi’ye ulaşılamadı: ' + e.message);
  }
  await protokoll({ pfad, uc_nokta: yol, yontem, siparisId, mod: cfg.mod, http: r.status,
    basari: typeof j?.success === 'boolean' ? j.success : null, ozet: ozetle(j), hata: j?.success === false ? (j.message || JSON.stringify(j.errors || {})).slice(0, 500) : null });
  return j || { success: false, message: 'HTTP ' + r.status + ' (JSON değil)' };
}

async function getir(cfg, yol) {
  const tk = await token(cfg);
  const r = await fetch(cfg.basis + yol, { headers: { Authorization: 'Bearer ' + tk, Channel: cfg.channel, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  return r.json().catch(() => ({}));
}

const hataMetni = (j) => j?.message || j?.description || (j?.errors ? JSON.stringify(j.errors).slice(0, 300) : 'bilinmeyen yanıt');
const istVkn = (n) => /^\d{10}$/.test(String(n || '').trim());

/**
 * Cari anlegen oder finden. alici = { kurumsal, unvan, ad_soyad, vkn, vergi_dairesi, email, telefon }
 * Rückgabe: Cari-ID (String).
 */
async function cariHazirla(cfg, alici, { siparisId } = {}) {
  let name; let surname; let identity;
  if (alici.kurumsal) {
    const vkn = String(alici.vkn || '').replace(/\D/g, '');
    if (!/^\d{10,11}$/.test(vkn)) throw new KolaybiHata('Kurumsal faturada geçerli VKN yok — belge oluşturulmadı', { icerik: true });
    if (!alici.vergi_dairesi) throw new KolaybiHata('Kurumsal faturada vergi dairesi yok — belge oluşturulmadı', { icerik: true });
    identity = vkn;
    if (istVkn(vkn)) { name = String(alici.unvan || '').trim() || 'Kurum'; surname = 'Kurum'; }
    else { const p = String(alici.unvan || alici.ad_soyad || '').trim().split(/\s+/).filter(Boolean); surname = p.pop() || 'Müşteri'; name = p.join(' ') || surname; }
  } else {
    const p = String(alici.ad_soyad || '').trim().split(/\s+/).filter(Boolean);
    surname = p.pop() || ''; name = p.join(' ') || surname;
    if (!name) { name = 'Müşteri'; surname = 'Müşteri'; }
    identity = PLATZHALTER_TC;
  }
  const govde = new URLSearchParams();
  govde.append('name', name.slice(0, 150)); govde.append('surname', surname.slice(0, 100));
  if (alici.email) govde.append('email', alici.email);
  if (alici.telefon) govde.append('phone', alici.telefon);
  govde.append('identity_no', identity);
  if (alici.vergi_dairesi) govde.append('tax_office', alici.vergi_dairesi);
  govde.append('associate_type', 'customer');
  const j = await senden(cfg, { pfad: 'cari', yol: '/kolaybi/v1/associates', govde, siparisId });
  if (j.success && j.data?.id) return String(j.data.id);
  const mevcut = /mevcut/i.test(String(j.message || '') + String(j.description || '')) || j.code === 409;
  if (!mevcut) throw new KolaybiHata('KolayBi cari oluşturulamadı: ' + hataMetni(j), { icerik: true });
  // „Kayıt zaten mevcut“ → mit DERSELBEN Kennnummer suchen (kein zweiter POST mit anderem Körper)
  const s = await getir(cfg, '/kolaybi/v1/associates?identity_no=' + encodeURIComponent(identity));
  const liste = Array.isArray(s?.data) ? s.data : [];
  const mail = liste.find((c) => alici.email && String(c.email || '').toLowerCase() === String(alici.email).toLowerCase());
  if (identity === PLATZHALTER_TC) {
    if (!mail) throw new KolaybiHata('KolayBi’de bu yer tutucu kimlik numarasıyla farklı e-postalı bir cari var — yanlış alıcıya fatura riski, belge oluşturulmadı', { icerik: true });
    return String(mail.id);
  }
  const bulunan = mail || liste[0];
  if (!bulunan?.id) throw new KolaybiHata('KolayBi cari mevcut ama bulunamadı', { icerik: true });
  return String(bulunan.id);
}

/** Rechnungsadresse am Cari. Ohne Adresse/İl: Fehler (keine erfundene Adresse). */
async function adresHazirla(cfg, cariId, adres, { siparisId } = {}) {
  if (!adres.adres || String(adres.adres).trim().length < 5 || !adres.il) throw new KolaybiHata('Fatura adresi eksik — adres uydurulmaz, belge oluşturulmadı', { icerik: true });
  const govde = new URLSearchParams();
  govde.append('associate_id', String(cariId)); govde.append('address', String(adres.adres).slice(0, 500));
  govde.append('city', adres.il); govde.append('district', adres.ilce || adres.il);
  govde.append('country', 'Türkiye'); govde.append('address_type', 'invoice');
  const j = await senden(cfg, { pfad: 'adres', yol: '/kolaybi/v1/address/create', govde, siparisId });
  if (j.success && j.data?.id) return String(j.data.id);
  // Rückfall: vorhandene Adresse aus dem Cari-Datensatz
  const c = await getir(cfg, '/kolaybi/v1/associates/' + encodeURIComponent(cariId));
  const a = Array.isArray(c?.data?.address) ? c.data.address[0] : null;
  return a?.id ? String(a.id) : null;
}

/** Artikel-ID je Paket: gespeichert → per SKU suchen → anlegen (Name eindeutig, KolayBi dedupliziert nach Name). */
async function urunHazirla(cfg, { kod, ad, kdv, netFiyat }, { siparisId } = {}) {
  const s = await getir(cfg, '/kolaybi/v1/products?code=' + encodeURIComponent(kod));
  const raw = s?.data ?? null; const liste = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const m = liste.find((p) => String(p?.code ?? '') === kod);
  if (m && (m.id || m.product_id)) return String(m.id || m.product_id);
  const govde = new URLSearchParams({ name: `${ad} (${kod})`.slice(0, 200), code: kod, barcode: kod, product_type: 'service',
    vat_rate: String(kdv), price: Number(netFiyat).toFixed(2), price_currency: 'try', quantity: '0' });
  const j = await senden(cfg, { pfad: 'urun', yol: '/kolaybi/v1/products', govde, siparisId });
  if (j.success && j.data?.id) return String(j.data.id);
  throw new KolaybiHata('KolayBi ürün oluşturulamadı (' + kod + '): ' + hataMetni(j), { icerik: true });
}

/** Rechnung (Entwurf) anlegen → document_id. */
async function faturaOlustur(cfg, f, { siparisId } = {}) {
  const g = new URLSearchParams();
  g.append('contact_id', String(f.cariId));
  if (f.adresId) g.append('address_id', String(f.adresId));
  g.append('order_date', f.tarih); g.append('currency', 'TRY'); g.append('type', 'sale_invoice');
  g.append('document_scenario', f.senaryo); g.append('document_type', 'SATIS');
  if (f.aciklama) g.append('description', f.aciklama);
  if (f.email) g.append('receiver_email', f.email);
  f.kalemler.forEach((k, i) => {
    g.append(`items[${i}][product_id]`, String(k.urunId));
    g.append(`items[${i}][name]`, k.ad);
    g.append(`items[${i}][quantity]`, '1.00');
    g.append(`items[${i}][unit_price]`, Number(k.netFiyat).toFixed(2));
    g.append(`items[${i}][vat_rate]`, String(Number(k.kdv)));
  });
  // Kupon (08.12.2026): Belegrabatt NETTO als „Toplam İskonto“ (wie Cankartim-Shop, GİB-konform ausgewiesen).
  // Stückpreise bleiben der volle Netto-Listenpreis; 0 wird nie gesendet (würde einen Rabatt behaupten).
  if (Number(f.indirimNetto) > 0) g.append('subtotal_discount_amount', Number(f.indirimNetto).toFixed(2));
  g.append('internet_sale[website_url]', 'https://kapbeni.com');
  if (f.odemeTarihi) g.append('internet_sale[payment_date]', f.odemeTarihi);
  const j = await senden(cfg, { pfad: 'fatura', yol: '/kolaybi/v1/invoices', govde: g, siparisId });
  const id = j?.data?.document_id ?? j?.data?.id;
  if (j.success && id) return { belgeId: String(id), no: j.data.serial_no || null };
  throw new KolaybiHata('KolayBi fatura oluşturulamadı: ' + hataMetni(j), { icerik: true });
}

/** e-Beleg an GİB (gleiche document_id bei Wiederholung = byte-gleicher Körper). */
async function eBelgeOlustur(cfg, belgeId, { siparisId } = {}) {
  const j = await senden(cfg, { pfad: 'ebelge', yol: '/kolaybi/v1/invoices/e-document/create', govde: new URLSearchParams({ document_id: String(belgeId) }), siparisId });
  if (j.success && j.data?.uuid) return { uuid: String(j.data.uuid), no: j.data.no ? String(j.data.no) : null, status: j.data.status || null, senaryo: j.data.scenario || null };
  throw new KolaybiHata('e-Belge oluşturulamadı: ' + hataMetni(j));
}

/** Amtliches PDF als Buffer. */
async function pdfAl(cfg, uuid) {
  const tk = await token(cfg);
  const r = await fetch(`${cfg.basis}/kolaybi/v1/invoices/e-document/view?uuid=${encodeURIComponent(uuid)}&format=pdf`,
    { headers: { Authorization: 'Bearer ' + tk, Channel: cfg.channel }, signal: AbortSignal.timeout(30000) });
  const b = Buffer.from(await r.arrayBuffer());
  if (!r.ok || b.subarray(0, 4).toString() !== '%PDF') {
    // Manche Konten liefern JSON mit base64-Inhalt
    try { const j = JSON.parse(b.toString('utf8')); const raw = j?.data?.content || j?.data?.pdf || (typeof j?.data === 'string' ? j.data : null);
      if (raw) { const p = Buffer.from(raw, 'base64'); if (p.subarray(0, 4).toString() === '%PDF') return p; } } catch { /* */ }
    throw new KolaybiHata('KolayBi PDF alınamadı (HTTP ' + r.status + ')');
  }
  return b;
}

/** e-Arşiv stornieren. e-Fatura (TEMELFATURA/TICARIFATURA) geht nicht per API. */
async function eArsivIptal(cfg, belgeId, senaryo, { siparisId } = {}) {
  if (senaryo && senaryo !== 'EARSIVFATURA') throw new KolaybiHata('e-Fatura iptali KolayBi API ile desteklenmiyor — iade faturası/ret süreci manuel', { icerik: true });
  const j = await senden(cfg, { pfad: 'iptal', yol: '/kolaybi/v1/invoices/e-document/cancel', govde: new URLSearchParams({ document_id: String(belgeId) }), siparisId });
  if (j.success) return true;
  throw new KolaybiHata('e-Arşiv iptal edilemedi: ' + hataMetni(j));
}

/** Verbindungstest (nur Token, nichts wird angelegt). */
async function baglantiTesti(degerler, mod) {
  const basis = String(mod === 'live' ? (degerler.baseUrl || CANLI_VARSAYILAN) : (degerler.sandboxUrl || SANDBOX_VARSAYILAN)).replace(/\/$/, '');
  _token.clear();
  await token({ basis, apiKey: degerler.apiKey, channel: degerler.channel, mod });
  return `Token alındı (${mod === 'live' ? 'canlı' : 'test/sandbox'}: ${basis.replace(/^https?:\/\//, '')})`;
}

module.exports = { ayar, token, senden, getir, cariHazirla, adresHazirla, urunHazirla, faturaOlustur, eBelgeOlustur, pdfAl, eArsivIptal,
  baglantiTesti, KolaybiHata, PLATZHALTER_TC, istVkn, SANDBOX_VARSAYILAN, CANLI_VARSAYILAN };
