// ════════════════════════════════════════════════════════════════════════════
//  iyzico-Client (Etappe 1 Zahlung, 07.12.2026) — Checkout Form initialisieren und abfragen.
//
//  Bewusst ohne npm „iyzipay“: kapbeni braucht nur zwei Aufrufe (später Cancel/Refund),
//  und die IYZWSv2-Signatur ist in lib/entegrasyon.js (Verbindungstest) schon erprobt.
//  Keine neue Abhängigkeit, kein Callback-Stil, volle Kontrolle über Zeitgrenzen.
//
//  Schlüssel und Modus kommen aus der Integration „iyzico“ (Admin › Entegrasyonlar,
//  Rückfall IYZICO_API_KEY/IYZICO_SECRET_KEY aus /etc/kapbeni.env). Solange
//  KAPBENI_ORTAM nicht „prod“ ist, geht jeder Aufruf an die Sandbox — auch wenn jemand
//  den Modus „live“ einträgt.
// ════════════════════════════════════════════════════════════════════════════
const entegrasyon = require('./entegrasyon');

const CALLBACK_URL = 'https://kapbeni.com/api/odeme/iyzico-callback';
const CIKIS_IP = '178.224.228.41';   // ausgehende IPv4 der VM (im iyzico-Panel eingetragen)

/** Nutzbare Einstellung oder null (disabled, Schlüssel fehlen). Nie Schlüssel nach außen geben. */
async function ayar() {
  const a = await entegrasyon.ayar('iyzico').catch(() => null);
  if (!a || a.mod === 'disabled') return null;
  const { apiKey, secretKey, baseUrl, sandboxUrl } = a.degerler;
  if (!apiKey || !secretKey) return null;
  const canli = a.mod === 'live' && entegrasyon.ORTAM === 'prod';
  const basis = String(canli ? baseUrl : sandboxUrl || 'https://sandbox-api.iyzipay.com').replace(/\/$/, '');
  return { mod: canli ? 'live' : 'test', sandbox: !canli, basis, apiKey, secretKey };
}

async function istek(cfg, uri, govde) {
  const body = JSON.stringify(govde);
  const r = await fetch(cfg.basis + uri, {
    method: 'POST', body, signal: AbortSignal.timeout(15000),
    headers: { ...entegrasyon.iyzicoAuth(cfg.apiKey, cfg.secretKey, uri, body), Accept: 'application/json' },
  });
  const d = await r.json().catch(() => ({}));
  return d;
}

const tutarStr = (n) => Number(n).toFixed(2);

/**
 * Sammelkasse (Sitzung 24): eine basketItem-Zeile je İlan mit ihrem Brutto. iyzico verlangt Σ price = price;
 * passt die Summe nicht (z. B. später mit Belegrabatt), bleibt es bei einer Sammelzeile (null → Rückfall).
 */
function sepetKalemleri(s, fiyat) {
  if (s.kalem_tipi !== 'super_sepet' || !Array.isArray(s.kalemler) || !s.kalemler.length) return null;
  const sum = s.kalemler.reduce((a, k) => a + Number(k.tutar_kurus || 0), 0);
  if ((sum / 100).toFixed(2) !== fiyat) return null;
  return s.kalemler.map((k) => ({ id: `SUPER-${k.ilan_id}-${k.gun}`, name: `${k.ad} (${k.aciklama || ''})`.slice(0, 100),
    category1: 'Süper İlan', itemType: 'VIRTUAL', price: (k.tutar_kurus / 100).toFixed(2) }));
}

/**
 * Checkout Form initialisieren.
 * @param s Bestellung (Zeile aus paket_siparisleri), @param kunde { id, ad, soyad, email, telefon, ip }
 * @returns { ok, token, paymentPageUrl, tokenExpireTime, hata, kod }
 */
async function checkoutFormBaslat(cfg, s, kunde, opt = {}) {
  const ip = kunde.ip && /^\d{1,3}(\.\d{1,3}){3}$/.test(kunde.ip) ? kunde.ip : CIKIS_IP;
  const kurumsal = s.tur === 'kurumsal';
  const vknOk = kurumsal && /^\d{10,11}$/.test(String(s.fatura_vkn || ''));
  const ad = (kunde.ad || '').trim() || (kurumsal ? 'Kurumsal' : 'Müşteri');
  const soyad = (kunde.soyad || '').trim() || (kurumsal ? 'Müşteri' : 'Kap Beni');
  const il = s.fatura_il || 'İstanbul';
  const adres = [s.fatura_adres, s.fatura_ilce, s.fatura_il].filter(Boolean).join(', ').slice(0, 250) || il;
  const kisi = (kurumsal ? s.fatura_unvan : s.fatura_ad_soyad) || `${ad} ${soyad}`;
  const fiyat = tutarStr(s.toplam);
  const govde = {
    locale: 'tr',
    conversationId: s.siparis_no,
    price: fiyat,
    paidPrice: fiyat,
    currency: 'TRY',
    basketId: s.siparis_no,
    paymentGroup: 'LISTING',
    callbackUrl: opt.testHost ? CALLBACK_URL + '?h=test' : CALLBACK_URL,   // Testhost: Rücksprung auf test.kapbeni.com
    enabledInstallments: [1],
    buyer: {
      id: String(kunde.id),
      name: ad.slice(0, 50),
      surname: soyad.slice(0, 50),
      email: kunde.email,
      // kapbeni speichert die T.C. nur als HMAC → nie Klartext. Kurumsal: VKN, sonst iyzico-Platzhalter.
      identityNumber: vknOk ? String(s.fatura_vkn) : '11111111111',
      registrationAddress: adres,
      city: il,
      country: 'Turkey',
      ip,
      ...(kunde.telefon && /^\+90\d{10}$/.test(kunde.telefon) ? { gsmNumber: kunde.telefon } : {}),
      ...(s.fatura_posta_kodu ? { zipCode: s.fatura_posta_kodu } : {}),
    },
    billingAddress: { contactName: String(kisi).slice(0, 100), city: il, country: 'Turkey', address: adres,
      ...(s.fatura_posta_kodu ? { zipCode: s.fatura_posta_kodu } : {}) },
    basketItems: sepetKalemleri(s, fiyat) || [{ id: s.kalem_tipi === 'kredi' ? `KREDI-${s.kredi_paket_id}` : String(s.kalem_tipi).startsWith('super') ? `SUPER-${s.super_fiyat_id}` : `PAKET-${s.paket_id}`,
      name: String(s.urun_adi).slice(0, 100), category1: s.kalem_tipi === 'kredi' ? 'Kredi' : String(s.kalem_tipi).startsWith('super') ? 'Süper İlan' : 'Paket',
      itemType: 'VIRTUAL', price: fiyat }],
  };
  const d = await istek(cfg, '/payment/iyzipos/checkoutform/initialize/auth/ecom', govde);
  if (d.status !== 'success' || !d.token) return { ok: false, kod: d.errorCode || null, hata: d.errorMessage || 'iyzico yanıtı başarısız' };
  return { ok: true, token: d.token, paymentPageUrl: d.paymentPageUrl || null, tokenExpireTime: d.tokenExpireTime || null };
}

/** Ergebnis zu einem Token abfragen (Server zu Server, maßgeblich für den Callback). */
async function checkoutFormSorgula(cfg, token, conversationId) {
  return istek(cfg, '/payment/iyzipos/checkoutform/auth/ecom/detail', { locale: 'tr', conversationId: conversationId || undefined, token });
}

// ── İade (Etappe 2, 08.12.2026) ─────────────────────────────────────────────
// Wie Cankartim: am Zahltag cancel (ganze Zahlung, paymentId), danach refund (paymentTransactionId, Betrag).
// Grund nur als Enum (double_payment | buyer_request | fraud | other). IP = Ausgangs-IP der VM.
const SEBEP = ['double_payment', 'buyer_request', 'fraud', 'other'];
async function odemeIptal(cfg, { paymentId, conversationId, reason, description }) {
  return istek(cfg, '/payment/cancel', { locale: 'tr', conversationId: conversationId || undefined, paymentId: String(paymentId), ip: CIKIS_IP,
    ...(SEBEP.includes(reason) ? { reason } : {}), ...(description ? { description: String(description).slice(0, 200) } : {}) });
}
async function odemeIade(cfg, { paymentTransactionId, price, conversationId, reason, description }) {
  if (!paymentTransactionId) return { status: 'failure', errorMessage: 'paymentTransactionId yok (iade için gerekli)' };
  return istek(cfg, '/payment/refund', { locale: 'tr', conversationId: conversationId || undefined, paymentTransactionId: String(paymentTransactionId),
    price: tutarStr(price), currency: 'TRY', ip: CIKIS_IP,
    ...(SEBEP.includes(reason) ? { reason } : {}), ...(description ? { description: String(description).slice(0, 200) } : {}) });
}

module.exports = { ayar, checkoutFormBaslat, sepetKalemleri, checkoutFormSorgula, odemeIptal, odemeIade, CALLBACK_URL, CIKIS_IP };
