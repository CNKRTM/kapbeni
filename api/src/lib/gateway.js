// ════════════════════════════════════════════════════════════════════════════
//  Paket 26-G (08.12.2026): Anbindung an das CNKRT-Zahlungs-Gateway (Cankartim-Server v4.8.x).
//  Schnittstelle: docs/KAPBENI_GATEWAY.md auf dem Cankartim-Server, Zusammenfassung in
//  uebergabe/27-gateway-bau-cnkrt.md. Basis https://test.cankartim.com/api/odeme-gateway/kapbeni/v1.
//
//  Kap Beni ist nur Plattform: über das Gateway laufen ausschließlich Kap-Beni-eigene Leistungen
//  (İlan-Pakete, Kredi, Süper İlan). Kein Kauf zwischen Nutzern, kein Geldfluss zwischen Nutzern über Kap Beni.
//
//  Ablauf:
//   1. routes/odeme.js odemeBaslat → odemeBaslat() hier: POST /odeme (signiert) → odeme_url
//   2. Käufer zahlt auf der iyzico-Seite; iyzico ruft den Callback des GATEWAYS, das Gateway leitet
//      auf donus_url (= https://kapbeni.com/api/odeme/donus?siparis=…) zurück.
//   3. Das Gateway schickt signierte Webhooks an POST /api/odeme/gateway-webhook (routes/gatewayWebhook.js)
//      → olayIsle(): odeme.basarili → paketSiparis.odendiIsaretle (genau einmal), fatura.hazir →
//      PDF holen (GET /odeme/:id/fatura.pdf) und selbst per Mail schicken (kein receiver_email, K5).
//   4. İade aus dem Admin: lib/iade.js → iadeBaslat() hier (POST /odeme/:id/iade), Rest per Webhook.
//   Rückfall ohne Webhook: esitle() fragt GET /odeme/:id (Cron gateway_esitle, Abruf der Bestellung).
//
//  Signatur (beide Richtungen): X-KB-Key-Id, X-KB-Timestamp (±300 s), X-KB-Nonce (UUID v4),
//  X-KB-Signature = hex(HMAC-SHA256(secret, ts\nnonce\nMETHOD\npath\nsha256hex(body))), path mit /api-Präfix.
//  v1.102.1 (Antworten Gateway-Betreiber, uebergabe/37-gateway-antworten.md): Webhook-Pfad = pathname+search der
//  konfigurierten Webhook-URL, Prüfung über die rohen Body-Bytes, Ereignis-Id nur als olay_id im Body; nur 2xx gilt
//  als zugestellt (6 Versuche über ~14,6 h, dann kein weiterer Versuch) → schnell antworten, PDF/Mail im Hintergrund,
//  Rückfall-Abgleich per GET /odeme/:id auch für Erstattungen. durum: beklemede|basarili|basarisiz|tutar_hatali|
//  iade_kismi|iade. odeme.basarisiz mit kod tutar_uyusmuyor = bezahlt, aber falscher Betrag → nichts freischalten,
//  manuelle Erstattung. Beträge: kalem.tutar = round(netto×adet×1,2) vor Kupon, odenen_tutar =
//  round((Σ netto×adet − indirim_netto)×1,2). Zeilen-ad/kod/aciklama werden vor dem Senden an die Regeln angepasst.
//  Schlüssel nur aus Admin › Entegrasyonlar „cankartim_gateway“ bzw. ENV (KAPBENI_GATEWAY_*).
//  Nie Schlüssel loggen oder ausgeben.
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const fs = require('fs');
const { pool } = require('../db/pool');
const entegrasyon = require('./entegrasyon');

const SAGLAYICI = 'cankartim_gateway';
const WEBHOOK_YOL = '/api/odeme/gateway-webhook';
const ZAMAN_PENCERE_S = 300;
const ZAMAN_ASIMI_MS = 15000;

const sha256 = (b) => crypto.createHash('sha256').update(b || '').digest('hex');
const iki = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);
const kisalt = (v, n) => (v == null ? null : String(v).slice(0, n));
const KDV = require('./kdv');

// Austauschbar für Tests (Mail-Attrappe)
const B = { mail: (...a) => require('../utils/mailer').sendMail(...a) };

/** Signatur wie docs/KAPBENI_GATEWAY.md. */
function imza(secret, ts, nonce, method, yol, govde) {
  return crypto.createHmac('sha256', secret).update(`${ts}\n${nonce}\n${String(method).toUpperCase()}\n${yol}\n${sha256(govde)}`).digest('hex');
}

/** Konfiguration aus einem entegrasyon.ayar()-Objekt (auch für den Verbindungstest). null = nicht nutzbar. */
function cfgAus(a) {
  if (!a || a.mod === 'disabled') return null;
  const d = a.degerler || {};
  if (!d.baseUrl || !d.keyId || !d.secret || !d.webhookSecret) return null;
  let u; try { u = new URL(d.baseUrl); } catch { return null; }
  // https Pflicht; http nur für die lokale Test-Attrappe (Loopback)
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname))) return null;
  // Staging schickt nie „live“ (Gateway antwortet sonst 409 mod_uyusmuyor)
  const mod = a.mod === 'live' && entegrasyon.ORTAM === 'prod' ? 'live' : 'test';
  return { mod, basis: d.baseUrl.replace(/\/+$/, ''), keyId: d.keyId, secret: d.secret, webhookSecret: d.webhookSecret,
    webhookUrl: d.webhookUrl || 'https://kapbeni.com' + WEBHOOK_YOL, returnOrigin: (d.returnOrigin || 'https://kapbeni.com').replace(/\/+$/, '') };
}

/** Nutzbare Einstellung oder null (disabled oder unvollständig). */
async function ayar() {
  return cfgAus(await entegrasyon.ayar(SAGLAYICI).catch(() => null));
}

async function cagriKaydet(method, yol, status, ms, hata) {
  try {
    await pool.query('INSERT INTO gateway_cagrilari (method, yol, status, sure_ms, hata) VALUES ($1,$2,$3,$4,$5)',
      [method, kisalt(yol, 200), status || null, ms, kisalt(hata, 300)]);
  } catch { /* Protokoll darf nie stören */ }
}

/**
 * Signierter Aufruf. alt = Pfad unterhalb der Basis (z. B. '/odeme/ping').
 * Rückgabe { ok, status, json, buf, hata, kod } – wirft nur bei Programmierfehlern.
 */
async function istek(cfg, method, alt, govde, { pdf = false } = {}) {
  const url = cfg.basis + alt;
  const yol = new URL(url).pathname;
  const body = govde === undefined ? '' : JSON.stringify(govde);
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomUUID();
  const headers = {
    'X-KB-Key-Id': cfg.keyId, 'X-KB-Timestamp': ts, 'X-KB-Nonce': nonce,
    'X-KB-Signature': imza(cfg.secret, ts, nonce, method, yol, body),
    Accept: pdf ? 'application/pdf' : 'application/json',
    ...(body ? { 'Content-Type': 'application/json' } : {}),
  };
  const t0 = Date.now();
  try {
    const r = await fetch(url, { method, headers, body: body || undefined, signal: AbortSignal.timeout(ZAMAN_ASIMI_MS), redirect: 'manual' });
    const ct = r.headers.get('content-type') || '';
    let json = null; let buf = null;
    if (pdf && r.ok && ct.includes('pdf')) buf = Buffer.from(await r.arrayBuffer());
    else { const txt = await r.text(); try { json = JSON.parse(txt); } catch { json = null; } }
    const kod = json && typeof json.hata === 'string' ? json.hata : null;
    const hatalar = hatalarAus(json);
    const ozet = hatalar.length ? `${kod || r.status}: ${hatalar.map((x) => `${x.hata}@${x.alan || '-'}`).join(', ')}` : kod;
    await cagriKaydet(method, yol, r.status, Date.now() - t0, r.ok ? null : ozet || `HTTP ${r.status}`);
    return { ok: r.ok, status: r.status, json, buf, kod, hatalar, hata: r.ok ? null : (json?.mesaj?.tr || kod || `HTTP ${r.status}`) };
  } catch (e) {
    const m = e.name === 'TimeoutError' ? 'zaman aşımı' : e.message;
    await cagriKaydet(method, yol, null, Date.now() - t0, m);
    return { ok: false, status: 0, json: null, buf: null, kod: 'ag_hatasi', hata: m };
  }
}

/** 422-Fehlerliste des Gateways ({hatalar:[{hata, alan, mesaj}]}) → [{hata, alan}] ohne Texte. */
function hatalarAus(json) {
  const l = Array.isArray(json?.hatalar) ? json.hatalar : (json && typeof json.hata === 'string' && json.alan ? [json] : []);
  return l.slice(0, 20).map((x) => ({ hata: kisalt(x?.hata, 40), alan: kisalt(x?.alan, 60) }));
}

/** Verbindungstest: signierter Ping. Wirft bei Fehler (entegrasyon.test schreibt das Ergebnis). */
async function ping(cfg) {
  const r = await istek(cfg, 'GET', '/odeme/ping');
  if (!r.ok || !r.json?.ok) throw new Error(`Ping başarısız (${r.status || 'ağ'}): ${r.hata || 'yanıt ok değil'}`);
  const uyari = r.json.mod && r.json.mod !== cfg.mod ? ` · UYARI: gateway modu ${r.json.mod}, Kap Beni ${cfg.mod}` : '';
  return `Ping başarılı · gateway modu ${r.json.mod || '?'} · aktif ${r.json.aktif === false ? 'hayır' : 'evet'}${uyari}`;
}

// ── POST /odeme ──────────────────────────────────────────────────────────────

/** Telefon als +90… (Gateway-Beispiel); sonst null. */
function telefonE164(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (!d) return null;
  if (d.length === 10 && d.startsWith('5')) d = '90' + d;
  else if (d.length === 11 && d.startsWith('0')) d = '9' + d;
  return d.length >= 11 && d.length <= 15 ? '+' + d : null;
}

/** Produktcode je Bestellart (Großbuchstaben, wie das Gateway verlangt). */
function kalemKod(s) {
  const gun = Number(s.urun_snapshot?.gun || 0);
  if (s.kalem_tipi === 'paket') return `PAKET_${s.paket_id}`;
  if (s.kalem_tipi === 'kredi') return `KREDI_${s.kredi_paket_id}`;
  if (s.kalem_tipi === 'super') return { 1: 'SUPER_ILAN_1GUN', 7: 'SUPER_ILAN_7GUN', 30: 'SUPER_ILAN_1AY' }[gun] || `SUPER_ILAN_${gun}GUN`;
  if (s.kalem_tipi === 'super_kurumsal') return `SUPER_KURUMSAL_${s.super_fiyat_id}`;
  return 'KAPBENI';
}

// ── Zeilenregeln des Gateways (PL:196-232, TY:18-21) ────────────────────────
const AD_MIN = 2, AD_MAX = 120, ACIKLAMA_MAX = 200;
const VARIABEL_RE = /(\d{1,4}[./-]\d{1,2}[./-]\d{1,4})|(\d{5,})|(#\s*\d+)/;
const KOD_RE = /^[A-Z0-9_-]{2,40}$/;
const bosluk = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
/** Auf n Unicode-Codepoints kürzen (das Gateway zählt mit Array.from). */
const cpKes = (v, n) => { const a = Array.from(v); return a.length > n ? a.slice(0, n).join('').trim() : v; };

/**
 * Zeilenname so anpassen, dass ihn das Gateway annimmt (sonst 422 ad_uzunluk/ad_degisken):
 * Leerraum glätten; Datumsmuster „7-14-30“, „24/7/365“ → „7 14 30“; „#12“ → „No 12“; ≥ 5 Ziffern am Stück
 * wandern in aciklama; 2–120 Zeichen. → { ad, ek } (ek = in aciklama verschobener Text oder null)
 */
function kalemAd(ad, yedek = 'Kap Beni hizmeti') {
  let s = bosluk(ad);
  const ek = [];
  for (let i = 0; i < 5 && /\d{1,4}[./-]\d{1,2}[./-]\d{1,4}/.test(s); i++) s = s.replace(/(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})/g, '$1 $2 $3');
  s = s.replace(/#\s*(\d+)/g, 'No $1');
  s = s.replace(/\d{5,}/g, (m) => { ek.push(m); return ' '; });
  s = bosluk(s);
  if (VARIABEL_RE.test(s)) s = bosluk(s.replace(/[0-9#]/g, ' '));   // letzte Sicherung, sollte nie greifen
  s = cpKes(s, AD_MAX);
  if (Array.from(s).length < AD_MIN) s = yedek;
  return { ad: s, ek: ek.length ? ek.join(', ') : null };
}
/** Produktcode nach ^[A-Z0-9_-]{2,40}$ (Türkische Buchstaben → ASCII, alles andere → _). */
function kalemKodTemiz(v) {
  const tr = { ç: 'C', Ç: 'C', ğ: 'G', Ğ: 'G', ı: 'I', İ: 'I', i: 'I', ö: 'O', Ö: 'O', ş: 'S', Ş: 'S', ü: 'U', Ü: 'U' };
  let k = String(v ?? '').trim().replace(/[çÇğĞıİiöÖşŞüÜ]/g, (c) => tr[c]).toUpperCase().replace(/[^A-Z0-9_-]+/g, '_').replace(/_+/g, '_').slice(0, 40);
  if (!KOD_RE.test(k)) k = 'KAPBENI';
  return k;
}
/** aciklama ≤ 200 Zeichen (ek = aus dem Namen verschobene Nummer). */
function kalemAciklama(v, ek) {
  const s = bosluk([v, ek ? `Ref: ${ek}` : null].filter(Boolean).join(' · '));
  return s ? cpKes(s, ACIKLAMA_MAX) : null;
}
/** Brutto 20 % wie das Gateway: floor((netto_kurus × 12 + 5) / 10) (geld.ts:329-332). */
const brutto20 = (nettoKurus) => Math.floor((Math.round(nettoKurus) * 12 + 5) / 10);
/** odenen_tutar nach der Gateway-Regel 1 (BE:402-406): round((Σ netto×adet − indirim_netto) × 1,2), in Kuruş. */
function odenenKurus(kalem, indirimNettoKurus) {
  const netto = kalem.reduce((a, k) => a + KDV.kurus(k.netto) * (k.adet || 1), 0);
  return brutto20(netto - Math.round(indirimNettoKurus || 0));
}

/**
 * Fix 14 (10.12.2026, Burak): Text der Sammelzeile nennt lesbar den Inhalt des Warenkorbs – gleiche Bezeichnung
 * wie die Rechnungszeilen (siparis_kalemleri.ad), gruppiert mit Anzahl: „KapBeni Süper İlan 1 Gün × 2, 7 Gün × 1“.
 * aciklama: Anzahl und İlan-Nummern („3 ilan: İlan No 101, 102, 103“). Zu lang → Name gekürzt auf
 * „KapBeni Süper İlan × N“, die Aufstellung steht dann vollständig in aciklama.
 */
function sepetText(kalemler) {
  const gruppen = new Map();
  for (const k of kalemler) {
    const ad = bosluk(k.ad) || 'KapBeni Süper İlan';
    const g = gruppen.get(ad) || { ad, gun: Number(k.gun) || 0, adet: 0 };
    g.adet += Number(k.adet) || 1;
    gruppen.set(ad, g);
  }
  const liste = [...gruppen.values()].sort((a, b) => a.gun - b.gun);
  const PRAEFIX = 'KapBeni Süper İlan ';
  const teile = liste.map((g) => `${g.ad.startsWith(PRAEFIX) ? g.ad.slice(PRAEFIX.length) : g.ad} × ${g.adet}`);
  const gesamt = liste.reduce((a, g) => a + g.adet, 0);
  const lang = liste.every((g) => g.ad.startsWith(PRAEFIX)) ? `${PRAEFIX}${teile.join(', ')}` : liste.map((g) => `${g.ad} × ${g.adet}`).join(', ');
  const nummern = kalemler.map((k) => bosluk(k.aciklama).replace(/^İlan No\s*/i, '')).filter(Boolean);
  const aufstellung = liste.map((g) => `${g.ad} × ${g.adet}`).join(', ');
  if (Array.from(lang).length <= AD_MAX) {
    return { ad: lang, aciklama: `${gesamt} ilan${nummern.length ? ': İlan No ' + nummern.join(', ') : ''}` };
  }
  return { ad: `${PRAEFIX}× ${gesamt}`, aciklama: `${aufstellung}${nummern.length ? ' · İlan No ' + nummern.join(', ') : ''}` };
}

/**
 * Rumpf für POST /odeme aus der frisch angelegten Bestellung (Beträge nur aus der DB-Rechnung).
 * Zeilen: netto vor Kupon, tutar = round(netto × 1,2) vor Kupon; Kupon als indirim_netto; odenen_tutar = toplam nach Kupon.
 */
function odemePayload(cfg, s, h, user, { ip, tckn, testHost = false }) {
  // PS.olustur liefert die INSERT-Zeile (netto_toplam/indirim_netto werden erst danach gesetzt) → Werte aus der Rechnung h
  const netto = h?.netto_toplam ?? s.netto_toplam ?? s.ara_toplam;
  const indirimNetto = Number(h?.indirim_netto ?? s.indirim_netto ?? 0);
  const zeile = (kod, ad, nettoKurus, kdv, aciklama) => {
    const a = kalemAd(ad);
    // tutar immer aus dem Netto (Gateway prüft je Zeile round(adet × netto × 1,2), PL:238)
    return { kod: kalemKodTemiz(kod), ad: a.ad, adet: 1, netto: KDV.tlStr(nettoKurus), tutar: KDV.tlStr(brutto20(nettoKurus)),
      kdv: Number(kdv), aciklama: kalemAciklama(aciklama, a.ek) };
  };
  let kalem;
  if (Array.isArray(h?.kalemler) && h.kalemler.length) {
    kalem = h.kalemler.map((k) => zeile(k.kod || 'KAPBENI', k.ad, k.netto_kurus, k.kdv_orani, k.aciklama));
    // Fix 12 (Bruttopreise 29/99/349 …): mehrere Zeilen ohne Kupon können in Summe um 1–2 Kuruş von der Gateway-Regel 1
    // abweichen (Σ round(netto×1,2) ≠ round(Σ netto×1,2), z. B. 2 × 29 TL). Der Kunde zahlt exakt die Summe der
    // Bruttopreise (toplam); ans Gateway geht dann EINE Sammelzeile mit dem Netto, das genau toplam ergibt.
    // Fix 15: Die Rechnungszeilen sind seit hesaplaSepet/KDV.belgeAusgleich auf die Beleg-KDV angeglichen
    // (Σ Zeilen-netto = Netto zur Brutto-Summe). Eine angeglichene Zeile ist einzeln nicht darstellbar
    // (round(24,16 × 1,2) = 28,99 ≠ 29,00) → auch dann Sammelzeile.
    const tk = KDV.kurus(s.toplam);
    const oran = Number(s.kdv_orani) || 20;
    const einzelnNichtDarstellbar = h.kalemler.some((k) => k.tutar_kurus != null && brutto20(k.netto_kurus) !== Number(k.tutar_kurus));
    if (!(indirimNetto > 0) && kalem.length > 1 && (odenenKurus(kalem, 0) !== tk || einzelnNichtDarstellbar) && KDV.bruttoPasst(s.toplam, oran)) {
      // Fix 14: Text = lesbarer Inhalt (wie die Rechnungszeilen), Betrag = Rechnungs-Brutto-Summe (toplam) auf den Kuruş
      // Fix 15: Netto = Σ Rechnungs-Netto (→ KDV = Σ Rechnungs-KDV); Rückfall für ältere, nicht angeglichene Bestellungen: Netto aus toplam
      const st = sepetText(h.kalemler);
      const summe = h.kalemler.reduce((a, k) => a + Math.round(Number(k.netto_kurus)), 0);
      const netto = brutto20(summe) === tk ? summe : KDV.nettoAusBrutto(tk, oran);
      kalem = [zeile('SUPER_SEPET', st.ad, netto, s.kdv_orani, st.aciklama)];
    }
  } else {
    kalem = [zeile(kalemKod(s), s.urun_adi, KDV.kurus(netto), s.kdv_orani, null)];
  }
  const kurumsal = s.tur === 'kurumsal';
  const alici = {
    tur: kurumsal ? 'kurumsal' : 'bireysel',
    ad_soyad: s.fatura_ad_soyad || null,
    ...(kurumsal ? { unvan: s.fatura_unvan, vkn: s.fatura_vkn, vergi_dairesi: s.fatura_vergi_dairesi,
      efatura_mukellef: user?.efatura_mukellef === true ? true : user?.efatura_mukellef === false ? false : null } : { tckn: tckn || null }),
    eposta: s.fatura_eposta, telefon: telefonE164(s.fatura_telefon), adres: s.fatura_adres, il: s.fatura_il,
    ilce: s.fatura_ilce || null, posta_kodu: s.fatura_posta_kodu || null,
  };
  return {
    siparis_no: s.siparis_no, mod: cfg.mod, kalem,
    kupon: s.kupon_kodu && indirimNetto > 0 ? { kod: String(s.kupon_kodu).trim().slice(0, 40), indirim_netto: iki(indirimNetto) } : null,
    odenen_tutar: iki(s.toplam), para_birimi: 'TRY', alici,
    musteri_ref: `u_${s.user_id}`, ip: ip || null,
    // Origin bleibt returnOrigin (Gateway-Whitelist); &h=test schickt den Käufer danach auf test.kapbeni.com (routes/odeme.js)
    donus_url: `${cfg.returnOrigin}/api/odeme/donus?siparis=${encodeURIComponent(s.siparis_no)}${testHost ? '&h=test' : ''}`,
  };
}

/** Zahlung beim Gateway anlegen. → { ok, odeme_id, odeme_url, status, kod, hata, alan, hatalar } */
async function odemeBaslat(cfg, s, h, user, opt) {
  const g = odemePayload(cfg, s, h, user, opt);
  // Vorab: Betrag nach der Gateway-Regel muss exakt der Bestellung entsprechen, sonst käme 422 tutar_uyusmuyor.
  // Nie still umrechnen – die Bestellung wird dann nicht gestartet (Admin sieht den Grund im Sipariş-Verlauf).
  const soll = odenenKurus(g.kalem, KDV.kurus(g.kupon?.indirim_netto || 0));
  if (soll !== KDV.kurus(g.odenen_tutar)) {
    // Laut Gateway (Nachtrag 37) genau richtig: Regel 1 und Zeilenweg müssen beide aufgehen, sonst 422 tutar_uyusmuyor.
    // Typischer Fall: mehrere Zeilen ohne Kupon mit krummen Kuruş (Σ round(netto×1,2) je Zeile ≠ round(Σ netto×1,2)).
    // Preise werden nie still angepasst; der Admin sieht die Erklärung im Sipariş-Verlauf.
    const zeilen = g.kalem.reduce((a, k) => a + KDV.kurus(k.tutar) * (k.adet || 1), 0);
    const fark = KDV.kurus(g.odenen_tutar) - soll;
    const aciklama = `Yerel tutar kontrolü — ödeme başlatılmadı, gateway çağrılmadı. Sipariş toplamı ${g.odenen_tutar} TL; gateway kuralı `
      + `round((Σ net − indirim_net) × 1,2) = ${KDV.tlStr(soll)} TL; satır toplamı ${KDV.tlStr(zeilen)} TL; fark ${fark} kuruş. `
      + 'Fiyatlar değiştirilmedi. Öneri: net fiyatlar 0,05 TL adımlarında olsun.';
    console.error(`[gateway] tutar_kurali ${s.siparis_no}: odenen_tutar ${g.odenen_tutar} ≠ Regel ${KDV.tlStr(soll)} (Zeilensumme ${KDV.tlStr(zeilen)}, `
      + `Differenz ${fark} Kuruş, ${g.kalem.length} Zeile(n)) – Gateway nicht aufgerufen, Bestellung nicht gestartet`);
    await cagriKaydet('POST', '/odeme (yerel kontrol)', null, 0,
      `tutar_kurali (gönderilmedi): sipariş ${g.odenen_tutar} ≠ kural ${KDV.tlStr(soll)} · satırlar ${KDV.tlStr(zeilen)} · fark ${fark} kr`);
    return { ok: false, status: 0, kod: 'tutar_kurali', hata: 'Tutar gateway kuralına uymuyor', aciklama, alan: 'odenen_tutar', hatalar: [{ hata: 'tutar_kurali', alan: 'odenen_tutar' }] };
  }
  const r = await istek(cfg, 'POST', '/odeme', g);
  if (r.ok && r.json?.odeme_id && r.json?.odeme_url) return { ok: true, odeme_id: String(r.json.odeme_id), odeme_url: r.json.odeme_url, token_bitis: r.json.token_bitis || null, tekrar: !!r.json.tekrar };
  return { ok: false, status: r.status, kod: r.kod, hata: r.hata, alan: r.json?.alan || null, hatalar: r.hatalar || [] };
}

// ── Webhook ──────────────────────────────────────────────────────────────────

/**
 * Eingehenden Webhook prüfen (Rohkörper als Buffer/String). → { ok, status, hata }
 * Nonce wird erst nach gültiger Signatur verbraucht (gateway_nonce, Wiederholung → 409).
 */
/**
 * Pfade, über die das Gateway signiert haben kann: pathname+search der konfigurierten Webhook-URL (WH:31-32,
 * nicht normalisiert) und – falls ein Proxy etwas anderes ankommen lässt – der Pfad, wie er hier ankam (HM:80-81).
 */
function webhookYollari(cfg, gelenYol) {
  const l = new Set();
  try { const u = new URL(cfg.webhookUrl || ('https://kapbeni.com' + WEBHOOK_YOL)); l.add(u.pathname + u.search); } catch { l.add(WEBHOOK_YOL); }
  if (gelenYol && String(gelenYol).startsWith('/')) l.add(String(gelenYol));
  return [...l];
}

async function webhookPruefen(cfg, headers, roh, gelenYol) {
  const h = (k) => String(headers[k.toLowerCase()] || '');
  const ts = h('x-kb-timestamp'), nonce = h('x-kb-nonce'), sig = h('x-kb-signature'), kid = h('x-kb-key-id');
  // Reihenfolge wie beim Gateway (HM:154-168): Header → Key-Id → Zeitfenster → Nonce → Signaturformat → Signatur → Nonce merken
  if (!ts || !nonce || !sig || !kid) return { ok: false, status: 401, hata: 'imza_eksik' };
  if (kid !== cfg.keyId) return { ok: false, status: 401, hata: 'anahtar_bilinmiyor' };
  if (!/^\d{9,11}$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > ZAMAN_PENCERE_S) return { ok: false, status: 401, hata: 'zaman_asimi' };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(nonce)) return { ok: false, status: 401, hata: 'nonce_gecersiz' };
  if (!/^[0-9a-f]{64}$/i.test(sig)) return { ok: false, status: 401, hata: 'imza_gecersiz' };
  const b = Buffer.from(sig, 'hex');
  // Signatur über die rohen Body-Bytes (Buffer), nie über neu serialisiertes JSON
  const passt = webhookYollari(cfg, gelenYol).some((yol) => crypto.timingSafeEqual(Buffer.from(imza(cfg.webhookSecret, ts, nonce, 'POST', yol, roh), 'hex'), b));
  if (!passt) return { ok: false, status: 401, hata: 'imza_gecersiz' };
  const { rowCount } = await pool.query('INSERT INTO gateway_nonce (nonce) VALUES ($1) ON CONFLICT DO NOTHING', [nonce.toLowerCase()]);
  if (!rowCount) return { ok: false, status: 409, hata: 'nonce_tekrar' };
  return { ok: true };
}

/** Felder eines Ereignisses tolerant lesen (Feldnamen laut Gateway-Doku, mit Rückfall). */
function olayAlanlari(g) {
  const veri = g && typeof g.veri === 'object' && g.veri ? g.veri : g && typeof g.data === 'object' && g.data ? g.data : (g || {});
  return {
    olayId: kisalt(g?.olay_id ?? g?.id ?? null, 100),
    tip: String(g?.olay || g?.tip || g?.event || g?.type || '').slice(0, 60),
    odemeId: kisalt(g?.odeme_id ?? veri.odeme_id ?? null, 64),
    siparisNo: kisalt(g?.siparis_no ?? veri.siparis_no ?? null, 40),
    veri,
  };
}

async function siparisBul(odemeId, siparisNo) {
  if (odemeId) {
    const r = (await pool.query('SELECT * FROM paket_siparisleri WHERE gateway_odeme_id=$1', [odemeId])).rows[0];
    if (r) return r;
  }
  if (siparisNo) return (await pool.query('SELECT * FROM paket_siparisleri WHERE siparis_no=$1 AND saglayici=$2', [siparisNo, SAGLAYICI])).rows[0] || null;
  return null;
}

// durum von GET /odeme/:id, genau 6 Werte (TY:84): beklemede | basarili | basarisiz | tutar_hatali | iade_kismi | iade.
// Einen Zustand „abgelaufen“ gibt es nicht (bleibt beklemede) → die lokale Frist PS.suresiDolanlar (30 min) entscheidet.
const DURUMLAR = new Set(['beklemede', 'basarili', 'basarisiz', 'tutar_hatali', 'iade_kismi', 'iade']);
const tipNorm = (v) => {
  const s = String(v || '').toLowerCase();
  return s.includes('fatura') || s === 'temelfatura' || s === 'e_fatura' ? 'e_fatura' : s ? 'e_arsiv' : null;
};
const tipAus = (v) => {
  const s = String(v || '').toLowerCase();
  if (!s) return null;
  return s.includes('arsiv') || s.includes('arşiv') || s === 'earsivfatura' ? 'e_arsiv' : tipNorm(s);
};

async function siparisOlay(id, ad, detay) { return require('./paketSiparis').olay(pool, id, ad, detay); }

/** Zahlung verbuchen (Webhook oder Abgleich). Prüft den Betrag gegen die Bestellung. */
async function odemeBasarili(s, v, kaynak) {
  const PS = require('./paketSiparis');
  const tutar = v.odenen_tutar ?? v.tutar ?? null;
  if (tutar != null && Math.abs(Number(tutar) - Number(s.toplam)) > 0.009) {
    await siparisOlay(s.id, 'uyusmazlik', { kaynak, fehler: ['tutar'], gateway_tutar: Number(tutar), toplam: Number(s.toplam), not: 'Gateway başarılı diyor ama tutar eşleşmiyor — manuel kontrol' });
    return { sonuc: 'hata', mesaj: 'tutar_uyusmuyor' };
  }
  const v2 = await PS.odendiIsaretle(s.id, { paymentId: String(v.iyzico_payment_id || v.payment_id || s.gateway_odeme_id || ''), paymentTxId: v.iyzico_payment_tx_id ? String(v.iyzico_payment_tx_id) : null,
    paidPrice: tutar != null ? Number(tutar) : Number(s.toplam), taksit: v.taksit || null, paymentStatus: 'SUCCESS' });
  if (v2.art === 'verbucht') console.log(`[gateway] ${s.siparis_no} bezahlt (${kaynak})`);
  return { sonuc: 'islendi', mesaj: v2.art };
}

/**
 * Bezahlt, aber kassierter Betrag weicht ab (odeme.basarisiz mit kod tutar_uyusmuyor bzw. durum tutar_hatali, DI:130-140):
 * nichts freischalten, keine Rechnung, Admin-Hinweis „manuelle Erstattung“. Idempotent.
 */
async function tutarHatali(s, v, kaynak) {
  const PS = require('./paketSiparis');
  if (s.durum === 'odendi' || s.durum === 'iade') {
    await siparisOlay(s.id, 'manuel_kontrol', { kaynak, kod: 'tutar_uyusmuyor', not: 'Gateway tutar uyuşmazlığı bildiriyor ama sipariş yerelde ödendi — elle kontrol' });
    return { sonuc: 'hata', mesaj: 'tutar_uyusmuyor_odendi' };
  }
  if (s.durum === 'beklemede') await PS.basarisizIsaretle(s.id, 'gateway_tutar_uyusmuyor', { kaynak });
  const { rowCount } = await pool.query(`UPDATE paket_siparisleri SET durum='basarisiz', durum_sebebi='gateway_tutar_uyusmuyor', basarisiz_at=COALESCE(basarisiz_at, now()),
      iyzico_payment_id=COALESCE($2, iyzico_payment_id), updated_at=now() WHERE id=$1 AND durum='basarisiz' AND durum_sebebi IS DISTINCT FROM 'gateway_tutar_uyusmuyor'`,
  [s.id, kisalt(v.iyzico_payment_id || null, 64)]);
  if (s.iyzico_payment_id == null && v.iyzico_payment_id) await pool.query('UPDATE paket_siparisleri SET iyzico_payment_id=COALESCE(iyzico_payment_id, $2) WHERE id=$1', [s.id, kisalt(v.iyzico_payment_id, 64)]);
  if (rowCount || s.durum === 'beklemede') {
    await siparisOlay(s.id, 'manuel_iade_gerekli', { kaynak, iyzico_payment_id: v.iyzico_payment_id || null,
      not: 'Ödeme alındı ama tutar uyuşmuyor — hiçbir hak verilmedi, fatura yok. Manuel iade gerekli.' });
    console.error(`[gateway] ALARM ${s.siparis_no}: tutar_uyusmuyor (${kaynak}) – manuelle Erstattung nötig`);
  }
  return { sonuc: 'islendi', mesaj: 'manuel_iade' };
}

/** İade-Zeile zur Bestellung (eine je Bestellung), bevorzugt über iade_ref KB-IADE-<id>[-n] bzw. gateway_iade_id. */
async function iadeBul(s, v = {}) {
  const ref = /^KB-IADE-(\d+)(?:-\d+)?$/.exec(String(v.iade_ref || ''));
  const { rows } = await pool.query('SELECT * FROM siparis_iadeleri WHERE siparis_id=$1 ORDER BY id', [s.id]);
  return rows.find((i) => ref && String(i.id) === ref[1]) || rows.find((i) => v.iade_id && i.gateway_iade_id === String(v.iade_id)) || rows[0] || null;
}

/** Gehört eine iade_ref zu diesem Vorgang (KB-IADE-<id> oder ein neuer Versuch KB-IADE-<id>-<n>)? */
function refGehoert(i, ref) {
  const m = /^KB-IADE-(\d+)(?:-\d+)?$/.exec(String(ref || ''));
  return !!m && String(i.id) === m[1];
}
/** Versuchsprotokoll (siparis_iade_denemeleri) nach Webhook/Abgleich nachziehen. „tamam“ ist maßgeblich und
 *  überschreibt auch „hata“; „hata“ nur offene Einträge. Wirft nie. */
async function denemeGuncelle(i, ref, sonuc, iadeId) {
  if (!ref) return;
  const erlaubt = sonuc === 'tamam' ? ['gonderiliyor', 'belirsiz', 'hata'] : ['gonderiliyor', 'belirsiz'];
  await pool.query(`UPDATE siparis_iade_denemeleri SET sonuc=$3, gateway_iade_id=COALESCE(gateway_iade_id, $4), bitis_at=COALESCE(bitis_at, now())
      WHERE iade_id=$1 AND iade_ref=$2 AND sonuc = ANY($5)`, [i.id, String(ref).slice(0, 64), sonuc, kisalt(iadeId || null, 64), erlaubt]).catch(() => {});
}

/** iade.tamam (Webhook oder Abgleich): Zahlung erstattet → Rechte zurücknehmen (lib/iade.uygula). */
async function iadeTamam(s, v, kaynak) {
  const i = await iadeBul(s, v);
  if (!i) {
    await siparisOlay(s.id, 'manuel_kontrol', { kaynak, not: 'Gateway iade bildirdi ama Kap Beni’de iade kaydı yok — elle kontrol', tutar: v.tutar ?? null });
    return { sonuc: 'hata', mesaj: 'iade kaydı yok' };
  }
  await denemeGuncelle(i, v.iade_ref, 'tamam', v.iade_id);
  // v1.102.3: „tamam“ für eine andere Referenz als die schon erfolgreiche → zwei Erstattungen möglich, Admin prüft
  if (i.odeme_durum === 'basarili' && v.iade_ref && refGehoert(i, v.iade_ref) && v.iade_ref !== iadeRef(i)) {
    await olayEinmal(s.id, 'manuel_kontrol', `iade_cift_tamam_${v.iade_ref}`, { kaynak, iade_ref: v.iade_ref, guncel_ref: iadeRef(i), tutar: v.tutar ?? null,
      not: 'İki ayrı iade numarası için “tamam” bildirildi — çift iade olabilir, iyzico panelinde kontrol edin' });
  }
  // Idempotent: hat die POST-Antwort (200 tamam) die Erstattung schon verbucht, kommt kein zweites Ereignis
  if (i.odeme_durum !== 'basarili') {
    await pool.query(`UPDATE siparis_iadeleri SET odeme_durum='basarili', odeme_hata=NULL, odeme_ref=COALESCE($2, odeme_ref), gateway_iade_id=COALESCE(gateway_iade_id, $2),
        gateway_belge=COALESCE($3, gateway_belge), odeme_aksiyon=COALESCE($4, odeme_aksiyon), updated_at=now() WHERE id=$1`,
      [i.id, kisalt(v.iade_id || null, 64), kisalt(v.belge || null, 20), ['cancel', 'refund'].includes(v.aksiyon) ? v.aksiyon : null]);
    const kismi = v.tutar != null && Number(v.tutar) + 0.009 < Number(i.tutar);
    await siparisOlay(s.id, 'iade_odeme_basarili', { kaynak, tutar: v.tutar ?? null, aksiyon: v.aksiyon || null, belge: v.belge || null, iade_ref: iadeRef(i), ...(kismi ? { not: 'Kısmi iade tutarı — elle kontrol' } : {}) });
  }
  await require('./iade').uygula(s.siparis_no, {});
  return { sonuc: 'islendi' };
}

/** iade.hata (Webhook) bzw. iadeler[].durum "hata" (Abgleich): nichts als erstattet markieren. Idempotent. */
async function iadeHata(s, v, kaynak) {
  const i = await iadeBul(s, v);
  if (!i) return { sonuc: 'islendi' };
  await denemeGuncelle(i, v.iade_ref, 'hata', v.iade_id);
  // v1.102.3: „hata“ zu einem früheren Versuch (alte Referenz) ändert den laufenden Versuch nicht
  if (v.iade_ref && refGehoert(i, v.iade_ref) && v.iade_ref !== iadeRef(i)) return { sonuc: 'islendi', mesaj: 'eski deneme' };
  const mesaj = v.mesaj?.tr || (typeof v.mesaj === 'string' ? v.mesaj : '') || 'İade ödeme sisteminde başarısız oldu.';
  const { rowCount } = await pool.query(`UPDATE siparis_iadeleri SET odeme_durum='hata', odeme_hata=$2, durum='hata', gateway_iade_id=COALESCE(gateway_iade_id, $3), updated_at=now()
      WHERE id=$1 AND odeme_durum='bekliyor'`,
  [i.id, `Gateway: ${v.kod || 'iade_hata'} — ${mesaj} Hiçbir tutar iade edilmiş sayılmadı.`.slice(0, 500), kisalt(v.iade_id || null, 64)]);
  // Schon durch die 502-Antwort als „hata“ gespeichert → kein zweites Ereignis
  if (rowCount) await siparisOlay(s.id, 'iade_odeme_hata', { kaynak, kod: v.kod || null, iade_id: v.iade_id || null, iade_ref: iadeRef(i) });
  return { sonuc: 'islendi' };
}

/** Ereignis nur einmal je Bestellung und Schlüssel (Abgleich läuft wiederholt). */
async function olayEinmal(sid, ad, anahtar, detay) {
  const { rows } = await pool.query(`SELECT 1 FROM siparis_olaylari WHERE siparis_id=$1 AND olay=$2 AND detay->>'anahtar'=$3 LIMIT 1`, [sid, ad, anahtar]);
  if (!rows.length) await siparisOlay(sid, ad, { ...detay, anahtar });
}

/** fatura.iptal: Beleg storniert. Weiter mit der İade nur, wenn die Zahlung schon erstattet ist (sonst kommt iade.tamam). */
async function faturaIptal(s, kaynak) {
  await pool.query(`UPDATE paket_siparisleri SET fatura_durum='iptal', fatura_hata=NULL, fatura_sonraki_deneme=NULL, updated_at=now() WHERE id=$1`, [s.id]);
  await siparisOlay(s.id, 'fatura_iptal', { kaynak });
  // Fix-Paket 2: auch im İşlem günlüğü (Systemeintrag, verknüpft mit der auslösenden İade des Admins)
  if (s.fatura_durum !== 'iptal') {
    await require('./sistemLog').yaz({ olay: 'fatura.iptal', hedefTip: 'siparis', hedefId: s.siparis_no, hedefOzet: s.fatura_no || null,
      onceki: { fatura_durum: s.fatura_durum }, sonraki: { fatura_durum: 'iptal', fatura_no: s.fatura_no || null },
      yontem: kaynak === 'webhook' ? 'WEBHOOK' : 'SISTEM', kaynak: 'gateway_' + kaynak, bagli: { olaylar: ['iade.uygula', 'iade.tekrar'] } });
  }
  const i = await iadeBul(s);
  if (i && i.odeme_durum === 'basarili' && i.durum !== 'tamamlandi') await require('./iade').uygula(s.siparis_no, {});
  return { sonuc: 'islendi' };
}

/** PDF holen und Mail schicken, ohne die Webhook-Antwort aufzuhalten (Gateway wartet höchstens 10 s). */
function faturaArkaPlan(siparisId) {
  setImmediate(() => { faturaPdfVeMail(siparisId).catch((e) => console.error('[gateway] fatura arka plan', e.message)); });
}

/** Rechnungsdaten aus fatura.hazir bzw. GET /odeme/:id übernehmen. */
async function faturaYaz(s, f) {
  const PS = require('./paketSiparis');
  const tip = tipAus(f.tip);
  await pool.query(`UPDATE paket_siparisleri SET fatura_no=COALESCE($2, fatura_no), fatura_uuid=COALESCE($3, fatura_uuid), fatura_tipi=COALESCE($4, fatura_tipi),
      fatura_senaryo=COALESCE($5, fatura_senaryo), fatura_tarihi=COALESCE($6::timestamptz, fatura_tarihi, now()),
      fatura_durum=CASE WHEN fatura_durum IN ('gonderildi','iptal') THEN fatura_durum ELSE 'olusturuldu' END,
      fatura_hata=NULL, fatura_url=$7, updated_at=now() WHERE id=$1`,
  [s.id, kisalt(f.no, 32), kisalt(f.ettn, 64), tip, tip === 'e_fatura' ? 'TEMELFATURA' : tip === 'e_arsiv' ? 'EARSIVFATURA' : null,
    f.tarih && !Number.isNaN(Date.parse(f.tarih)) ? f.tarih : null, `/api/odeme/siparis/${s.siparis_no}/fatura`]);
  await PS.olay(pool, s.id, 'fatura_olusturuldu', { kaynak: 'gateway', no: f.no || null, ettn: f.ettn || null, tip, simulasyon: f.simulasyon ?? null,
    matrah: f.matrah ?? null, kdv: f.kdv ?? null, toplam: f.toplam ?? null });
}

/**
 * PDF vom Gateway holen, ablegen und dem Käufer schicken (7 Sprachen, Anhang). Wirft nie.
 * Mail nur an echte Adressen (keine Testkonten/Testadressen, wie lib/bilgiMail.js).
 */
async function faturaPdfVeMail(siparisId) {
  const F = require('./fatura');
  const PS = require('./paketSiparis');
  let s = (await pool.query('SELECT * FROM paket_siparisleri WHERE id=$1', [siparisId])).rows[0];
  if (!s || s.saglayici !== SAGLAYICI || !s.gateway_odeme_id) return { sonuc: 'atlandi', mesaj: 'gateway siparişi değil' };
  if (!['olusturuldu', 'gonderildi'].includes(s.fatura_durum)) return { sonuc: 'atlandi', mesaj: 'fatura durumu ' + s.fatura_durum };
  const cfg = await ayar();
  if (!s.fatura_pdf_yol || !fs.existsSync(s.fatura_pdf_yol)) {
    if (!cfg) return { sonuc: 'bekliyor', mesaj: 'Gateway bağlı değil' };
    const r = await istek(cfg, 'GET', `/odeme/${encodeURIComponent(s.gateway_odeme_id)}/fatura.pdf`, undefined, { pdf: true });
    if (!r.ok || !r.buf || r.buf.subarray(0, 4).toString() !== '%PDF') {
      await pool.query(`UPDATE paket_siparisleri SET fatura_hata=$2, fatura_sonraki_deneme=now() + interval '10 minutes', updated_at=now() WHERE id=$1`,
        [s.id, ('PDF alınamadı: ' + (r.hata || 'PDF değil')).slice(0, 1000)]);
      await PS.olay(pool, s.id, 'fatura_pdf_hata', { kaynak: 'gateway', status: r.status, kod: r.kod });
      return { sonuc: 'hata', mesaj: 'PDF alınamadı' };
    }
    const yol = F.pdfKaydet(s, r.buf);
    await pool.query('UPDATE paket_siparisleri SET fatura_pdf_yol=$2, fatura_hata=NULL, fatura_sonraki_deneme=NULL, updated_at=now() WHERE id=$1', [s.id, yol]);
    await PS.olay(pool, s.id, 'fatura_pdf_alindi', { kaynak: 'gateway', bayt: r.buf.length });
    s = (await pool.query('SELECT * FROM paket_siparisleri WHERE id=$1', [siparisId])).rows[0];
  }
  if (s.fatura_mail_at) return { sonuc: 'gonderildi', mesaj: 'zaten gönderildi' };
  const BM = require('./bilgiMail');
  const u = await BM.alici(s.user_id);
  const to = s.fatura_eposta || u?.email;
  if (!BM.mailErlaubt(to, u ? u.test_verisi : s.test_verisi)) {
    // Fix-Paket 2 (E2E2 Befund 9): nur einmal protokollieren und als erledigt vermerken – kein täglicher
    // Wiederholversuch (fatura_sonraki_deneme) und kein „Yeniden dene“ für eine fertige Test-Rechnung
    if (!s.fatura_mail_atlandi_at) {
      await pool.query('UPDATE paket_siparisleri SET fatura_mail_atlandi_at=now(), fatura_sonraki_deneme=NULL, fatura_hata=NULL, updated_at=now() WHERE id=$1', [s.id]);
      await PS.olay(pool, s.id, 'fatura_mail_atlandi', { sebep: 'test_hesabi_veya_adres_yok' });
    }
    return { sonuc: 'olusturuldu', mesaj: 'Test hesabı: e-posta gönderilmedi' };
  }
  const m = faturaMail(s, u?.dil || 'tr', u?.ad || null);
  const r = await B.mail({ to, subject: m.konu, html: m.html, text: m.text,
    attachments: [{ filename: `fatura-${s.siparis_no}.pdf`, content: fs.readFileSync(s.fatura_pdf_yol).toString('base64') }] })
    .catch((e) => ({ gonderildi: false, hata: e.message }));
  if (r && r.gonderildi) {
    await pool.query(`UPDATE paket_siparisleri SET fatura_mail_at=now(), fatura_durum=CASE WHEN fatura_durum='iptal' THEN fatura_durum ELSE 'gonderildi' END,
        fatura_hata=NULL, fatura_sonraki_deneme=NULL, updated_at=now() WHERE id=$1`, [s.id]);
    await PS.olay(pool, s.id, 'fatura_gonderildi', { kanal: r.kanal, dil: m.dil });
    return { sonuc: 'gonderildi', mesaj: 'Fatura e-postası gönderildi' };
  }
  await pool.query(`UPDATE paket_siparisleri SET fatura_hata=$2, fatura_sonraki_deneme=now() + interval '60 minutes', updated_at=now() WHERE id=$1`,
    [s.id, ('E-posta gönderilemedi (' + (r?.kanal || '?') + (r?.hata ? ': ' + r.hata : '') + ')').slice(0, 1000)]);
  await PS.olay(pool, s.id, 'fatura_mail_hata', { kanal: r?.kanal || null, hata: r?.hata || null });
  return { sonuc: 'olusturuldu', mesaj: 'E-posta gönderilemedi' };
}

/** Rechnungsmail in der Sprache des Käufers (Vorlage fatura_hazir in lib/bilgiMail.js). */
function faturaMail(s, dil, ad) {
  const BM = require('./bilgiMail');
  const tip = s.fatura_tipi === 'e_fatura' ? 'e-Fatura' : 'e-Arşiv';
  return BM.olustur('fatura_hazir', dil, { ad, p: { no: s.siparis_no, urun: s.urun_adi, fatura_no: s.fatura_no || '—', tip }, link: '/#/panel' });
}

/**
 * Ein geprüftes Ereignis verarbeiten. → { status, govde } für die HTTP-Antwort.
 * Idempotent über olay_id (gateway_olaylari, eindeutig). Fehler beim Verarbeiten → 500, Gateway wiederholt.
 */
async function olayIsle(g) {
  const { olayId, tip, odemeId, siparisNo, veri } = olayAlanlari(g);
  if (!tip) return { status: 400, govde: { hata: 'olay_eksik' } };
  let kayit;
  if (olayId) {
    kayit = (await pool.query(`INSERT INTO gateway_olaylari (olay_id, tip, odeme_id, siparis_no, govde) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (olay_id) WHERE olay_id IS NOT NULL DO NOTHING RETURNING *`, [olayId, tip, odemeId, siparisNo, g])).rows[0];
    if (!kayit) {
      const alt = (await pool.query('SELECT * FROM gateway_olaylari WHERE olay_id=$1', [olayId])).rows[0];
      if (alt && ['islendi', 'yok_sayildi'].includes(alt.durum)) return { status: 200, govde: { ok: true, tekrar: true } };
      kayit = alt;   // früher fehlgeschlagen → noch einmal verarbeiten
    }
  } else {
    kayit = (await pool.query('INSERT INTO gateway_olaylari (tip, odeme_id, siparis_no, govde) VALUES ($1,$2,$3,$4) RETURNING *', [tip, odemeId, siparisNo, g])).rows[0];
  }
  const bitir = async (durum, hata, siparisId) => {
    await pool.query('UPDATE gateway_olaylari SET durum=$2, hata=$3, siparis_id=COALESCE($4, siparis_id), islendi_at=now() WHERE id=$1',
      [kayit.id, durum, kisalt(hata, 500), siparisId || null]);
  };
  try {
    const s = await siparisBul(odemeId, siparisNo);
    if (!s) {
      await bitir('hata', 'sipariş bulunamadı', null);
      console.warn('[gateway] Webhook ohne Bestellung:', tip, siparisNo || odemeId);
      return { status: 200, govde: { ok: true, uyari: 'siparis_bulunamadi' } };
    }
    await siparisOlay(s.id, 'gateway_' + tip.replace(/[^a-z_.]/gi, '').slice(0, 40), { olay_id: olayId });
    let r = { sonuc: 'islendi' };
    switch (tip) {
      case 'odeme.basarili': r = await odemeBasarili(s, veri, 'webhook'); break;
      case 'odeme.basarisiz': {
        // kod tutar_uyusmuyor: bei iyzico bezahlt, Betrag falsch (DI:138) → nichts freischalten, manuelle Erstattung
        const kod = String(veri.kod || veri.sebep || 'odeme_basarisiz').replace(/[^a-z0-9_]/gi, '').slice(0, 40) || 'odeme_basarisiz';
        if (kod === 'tutar_uyusmuyor') r = await tutarHatali(s, veri, 'webhook');
        else if (s.durum === 'beklemede') await require('./paketSiparis').basarisizIsaretle(s.id, 'gateway_' + kod, { kaynak: 'gateway', iyzico_mesaj: kisalt(veri.iyzico_mesaj, 200) });
        break;
      }
      case 'fatura.hazir': {
        await faturaYaz(s, veri);
        faturaArkaPlan(s.id);   // PDF/Mail im Hintergrund; Fehler holt der Cron nach
        break;
      }
      case 'fatura.hata': {
        const m = `${veri.kod || 'fatura_hata'}: ${veri.mesaj?.tr || veri.mesaj || ''}`.slice(0, 1000);
        await pool.query(`UPDATE paket_siparisleri SET fatura_durum=CASE WHEN fatura_durum IN ('gonderildi','iptal') THEN fatura_durum ELSE 'hata' END,
            fatura_hata=$2, updated_at=now() WHERE id=$1`, [s.id, 'Gateway: ' + m]);
        await siparisOlay(s.id, 'fatura_hata', { kaynak: 'gateway', kod: veri.kod || null, tekrar_denenecek: veri.tekrar_denenecek ?? null });
        break;
      }
      case 'fatura.iptal': r = await faturaIptal(s, 'webhook'); break;
      case 'iade.tamam': r = await iadeTamam(s, veri, 'webhook'); break;
      case 'iade.hata': r = await iadeHata(s, veri, 'webhook'); break;
      default:
        await bitir('yok_sayildi', 'bilinmeyen olay', s.id);
        return { status: 200, govde: { ok: true, yok_sayildi: true } };
    }
    await bitir(r.sonuc === 'hata' ? 'hata' : 'islendi', r.sonuc === 'hata' ? r.mesaj : null, s.id);
    return { status: 200, govde: { ok: true } };
  } catch (e) {
    console.error('[gateway] olay', tip, e.message);
    await bitir('hata', e.message, null).catch(() => {});
    return { status: 500, govde: { hata: 'islenemedi' } };
  }
}

// ── Abgleich ohne Webhook ────────────────────────────────────────────────────

/** Stand einer Gateway-Bestellung abfragen und übernehmen. Wirft nie. */
async function esitle(s, cfg) {
  try {
    cfg = cfg || await ayar();
    if (!cfg || !s?.gateway_odeme_id) return { sonuc: 'atlandi' };
    const r = await istek(cfg, 'GET', `/odeme/${encodeURIComponent(s.gateway_odeme_id)}`);
    if (!r.ok || !r.json) return { sonuc: 'hata', mesaj: r.hata };
    const d = r.json; const durum = String(d.durum || '').toLowerCase();
    if (!DURUMLAR.has(durum)) console.warn('[gateway] esitle: unbekannter durum', s.siparis_no, durum.slice(0, 30));
    const acik = s.durum === 'beklemede' || (s.durum === 'basarisiz' && s.durum_sebebi === 'sure_doldu');
    if (acik) {
      if (durum === 'basarili') await odemeBasarili(s, { odenen_tutar: d.odenen_tutar, iyzico_payment_id: d.iyzico_payment_id }, 'esitle');
      else if (durum === 'tutar_hatali') await tutarHatali(s, { iyzico_payment_id: d.iyzico_payment_id }, 'esitle');
      else if (durum === 'basarisiz' && s.durum === 'beklemede') await require('./paketSiparis').basarisizIsaretle(s.id, 'gateway_basarisiz', { kaynak: 'esitle' });
      else if (durum === 'iade' || durum === 'iade_kismi') {
        await olayEinmal(s.id, 'manuel_kontrol', `esitle_${durum}_odenmedi`, { kaynak: 'esitle', durum, not: 'Gateway iade gösteriyor ama sipariş yerelde ödenmedi — hak verilmedi, elle kontrol' });
      }
      // beklemede: kein eigener Zustand „abgelaufen“ beim Gateway → lokale Frist (PS.suresiDolanlar) entscheidet
    }
    const f = d.fatura || {};
    const fd = String(f.durum || '').toLowerCase();
    let yeni = (await pool.query('SELECT * FROM paket_siparisleri WHERE id=$1', [s.id])).rows[0];
    if (yeni.durum === 'odendi' && !yeni.fatura_uuid && !yeni.fatura_no && (f.ettn || f.no) && fd === 'hazir') {
      await faturaYaz(yeni, f);
      await faturaPdfVeMail(yeni.id);
    }
    // Erstattungen ohne Webhook (iade.tamam/iade.hata/fatura.iptal verloren, Gateway-Status „alarm“)
    const i = await iadeBul(yeni);
    if (i && i.durum !== 'tamamlandi') {
      // iadeler[].durum ist tamam|hata (Nachtrag 37). „tamam“ zählt für jede Referenz dieses Vorgangs (auch einen
      // früheren Versuch – dann ist erstattet); „hata“ nur für die aktuelle Referenz (v1.102.3: KB-IADE-<id>-<n>).
      const alle = (Array.isArray(d.iadeler) ? d.iadeler : []).filter((x) => refGehoert(i, x.iade_ref) || (i.gateway_iade_id && String(x.iade_id) === i.gateway_iade_id));
      const tamam = alle.find((x) => String(x.durum).toLowerCase() === 'tamam');
      const aktuell = alle.filter((x) => x.iade_ref === iadeRef(i));
      const g = tamam || aktuell[aktuell.length - 1];
      if (g && String(g.durum).toLowerCase() === 'tamam' && i.odeme_durum !== 'basarili') await iadeTamam(yeni, g, 'esitle');
      else if (g && String(g.durum).toLowerCase() === 'hata' && i.odeme_durum === 'bekliyor') await iadeHata(yeni, g, 'esitle');
      yeni = (await pool.query('SELECT * FROM paket_siparisleri WHERE id=$1', [s.id])).rows[0];
      if (fd === 'iptal' && yeni.fatura_durum !== 'iptal') await faturaIptal(yeni, 'esitle');
    }
    // Zahlungs-durum iade (voll) / iade_kismi (teilweise) bei einer hier bezahlten Bestellung
    if (!acik && (durum === 'iade' || durum === 'iade_kismi')) {
      const j = await iadeBul(yeni);
      if (!j) {
        // Erstattung ohne Kap-Beni-Vorgang (z. B. direkt im Gateway): nichts automatisch zurücknehmen, Admin prüft
        await olayEinmal(s.id, 'manuel_kontrol', `esitle_${durum}_kayit_yok`, { kaynak: 'esitle', durum, iade_tutar: d.iade_tutar ?? null,
          not: 'Gateway ödemeyi iade edilmiş gösteriyor ama Kap Beni’de iade kaydı yok — paket/kredi geri alınmadı, elle kontrol' });
      } else if (durum === 'iade_kismi' && j.odeme_durum === 'basarili'
        // Fix-Paket 2: geplante Teil-İade (Kunden-Storno mit İşlem masrafı) – nur melden, wenn der Gateway-Betrag abweicht
        && !(Number(j.tutar) + 0.0001 < Number(yeni.odenen_tutar || yeni.toplam) && d.iade_tutar != null && Math.abs(Number(d.iade_tutar) - Number(j.tutar)) < 0.01)) {
        // Volle İade erwartet (oder anderer Teilbetrag); iade_kismi heißt: beim Gateway ist weniger angekommen
        await olayEinmal(s.id, 'manuel_kontrol', 'esitle_iade_kismi', { kaynak: 'esitle', durum, iade_tutar: d.iade_tutar ?? null, tutar: Number(j.tutar),
          not: 'Gateway kısmi iade gösteriyor (iade_kismi), Kap Beni tam iade bekliyordu — tutarı elle kontrol edin' });
      }
    }
    return { sonuc: 'ok', durum };
  } catch (e) { console.error('[gateway] esitle', e.message); return { sonuc: 'hata', mesaj: e.message }; }
}

/** Admin „Yeniden dene“ bzw. lib/fatura.isle für Gateway-Bestellungen. */
async function faturaTakip(siparisId) {
  const s = (await pool.query('SELECT * FROM paket_siparisleri WHERE id=$1', [siparisId])).rows[0];
  if (!s) return { sonuc: 'atlandi', mesaj: 'sipariş yok' };
  if (!s.fatura_uuid && !s.fatura_no) { await esitle(s); return { sonuc: 'bekliyor', mesaj: 'Fatura gateway tarafında bekleniyor (fatura.hazir)' }; }
  return faturaPdfVeMail(s.id);
}

/** Cron: verwaiste Zahlungen abgleichen, PDF/Mail nachholen, alte Nonces löschen. */
async function cronLauf() {
  const cfg = await ayar();
  const o = { esitlenen: 0, pdf: 0 };
  await pool.query("DELETE FROM gateway_nonce WHERE created_at < now() - interval '1 day'").catch(() => {});
  if (!cfg) return o;
  const { rows } = await pool.query(`SELECT * FROM paket_siparisleri WHERE saglayici=$1 AND gateway_odeme_id IS NOT NULL
      AND ((durum='beklemede' AND created_at < now() - interval '3 minutes')
        -- Webhooks kommen bis ~14,6 h verspätet (6 Versuche) → verfallene Bestellungen 24 h lang nachfragen
        OR (durum='basarisiz' AND durum_sebebi='sure_doldu' AND basarisiz_at > now() - interval '24 hours')
        OR (durum='odendi' AND fatura_uuid IS NULL AND fatura_no IS NULL AND odendi_at < now() - interval '10 minutes' AND odendi_at > now() - interval '7 days')
        OR EXISTS (SELECT 1 FROM siparis_iadeleri i WHERE i.siparis_id=paket_siparisleri.id AND i.durum NOT IN ('tamamlandi','manuel')
                   AND (i.odeme_durum='bekliyor' OR i.belge_durum='bekliyor') AND i.updated_at < now() - interval '10 minutes'
                   AND i.created_at > now() - interval '7 days'))
      AND created_at > now() - interval '30 days' ORDER BY id LIMIT 50`, [SAGLAYICI]);
  for (const s of rows) { await esitle(s, cfg); o.esitlenen++; }
  const { rows: f } = await pool.query(`SELECT id FROM paket_siparisleri WHERE saglayici=$1 AND fatura_durum='olusturuldu'
      AND (fatura_pdf_yol IS NULL OR (fatura_mail_at IS NULL AND fatura_mail_atlandi_at IS NULL)) AND (fatura_sonraki_deneme IS NULL OR fatura_sonraki_deneme <= now())
      AND updated_at > now() - interval '7 days' ORDER BY id LIMIT 20`, [SAGLAYICI]);
  for (const r of f) {
    const x = await faturaPdfVeMail(r.id);
    if (x.sonuc === 'olusturuldu') await pool.query(`UPDATE paket_siparisleri SET fatura_sonraki_deneme=now() + interval '1 day' WHERE id=$1 AND fatura_sonraki_deneme IS NULL`, [r.id]);
    o.pdf++;
  }
  return o;
}

// ── İade ─────────────────────────────────────────────────────────────────────

/** iade_ref je Vorgang: KB-IADE-<id>; nach bestätigtem neuem Versuch (v1.102.3) KB-IADE-<id>-<n> (Spalte iade_ref).
 *  Eine Wiederholung ohne neuen Versuch schickt dieselbe Referenz. */
const iadeRef = (i) => i.iade_ref || `KB-IADE-${i.id}`;

/**
 * POST /odeme/:id/iade (iade_ref idempotent). Antworten nach Nachtrag 37 (dienst.ts 222–284):
 *   200 {iade_id, durum:"tamam", aksiyon, belge}            → sonuc 'tamam'
 *   200 {…, tekrar:true}  (gleiche iade_ref, gespeicherter durum) → 'tamam' bzw. 'hata' je nach durum, tekrar=true
 *   502 iade_hata mit iade_id (Eintrag dort durum "hata")    → sonuc 'hata'
 *   409 iade_durum (nicht erstattbar / parallel belegt)      → sonuc 'reddedildi' (nichts ändern)
 *   422 iade_tutar (tutar > bezahlt − erfolgreiche İade)     → sonuc 'tutar' (nichts ändern)
 * Kein Ergebnis (Netz/Zeitüberschreitung, 500/504) oder unbekannter durum → 'belirsiz': nicht als erstattet und nicht
 * als gescheitert werten, sondern per GET /odeme/:id (iadeler[]) abgleichen.
 * → { sonuc, ok, status, kod, hata, iade_id, durum, aksiyon, belge, tekrar }
 */
async function iadeBaslat(cfg, s, i) {
  const r = await istek(cfg, 'POST', `/odeme/${encodeURIComponent(s.gateway_odeme_id)}/iade`,
    { tutar: iki(i.tutar), sebep: i.sebep, aciklama: i.aciklama || null, iade_ref: iadeRef(i) });
  const j = r.json || {};
  const temel = { status: r.status, iade_id: j.iade_id ? kisalt(j.iade_id, 64) : null, durum: String(j.durum || '').toLowerCase(),
    aksiyon: ['cancel', 'refund'].includes(j.aksiyon) ? j.aksiyon : null, belge: j.belge ? kisalt(j.belge, 20) : null, tekrar: j.tekrar === true };
  if (r.ok && r.json) {
    const sonuc = temel.durum === 'tamam' ? 'tamam' : temel.durum === 'hata' ? 'hata' : 'belirsiz';
    return { ...temel, sonuc, ok: sonuc === 'tamam', kod: sonuc === 'hata' ? 'iade_hata' : null,
      hata: sonuc === 'hata' ? 'İade ödeme sisteminde başarısız oldu.' : sonuc === 'belirsiz' ? `beklenmeyen durum: ${temel.durum || '—'}` : null };
  }
  const kod = r.kod || (r.status ? `http_${r.status}` : 'ag_hatasi');
  if (r.status === 409 && kod === 'iade_durum') return { ...temel, sonuc: 'reddedildi', ok: false, kod, hata: r.hata };
  if (r.status === 422 && kod === 'iade_tutar') return { ...temel, sonuc: 'tutar', ok: false, kod, hata: r.hata };
  if (r.status === 502 && kod === 'iade_hata') return { ...temel, sonuc: 'hata', ok: false, kod, hata: r.hata };
  // Ohne verwertbare Antwort weiß Kap Beni nicht, ob iyzico erstattet hat → abgleichen statt raten
  if (r.status === 0 || r.status === 500 || r.status === 504) return { ...temel, sonuc: 'belirsiz', ok: false, kod, hata: r.hata };
  // Übrige Fehler (401/404/422/503 …): das Gateway hat nichts ausgeführt
  return { ...temel, sonuc: 'hata', ok: false, kod, hata: r.hata };
}

// ── Admin ────────────────────────────────────────────────────────────────────

/** Für die Admin-Kachel: letzte Webhooks, letzte Aufrufe, Bestellungen (ohne Geheimnisse). */
async function adminDurum(db = pool) {
  const q = (sql, p) => db.query(sql, p).then((r) => r.rows).catch(() => []);
  const cfg = await ayar().catch(() => null);
  const [olaylar, cagrilar, ozet, manuel, iadeHatalari] = await Promise.all([
    q(`SELECT id, olay_id, tip, odeme_id, siparis_no, durum, hata, created_at, islendi_at FROM gateway_olaylari ORDER BY id DESC LIMIT 15`),
    q(`SELECT method, yol, status, sure_ms, hata, created_at FROM gateway_cagrilari ORDER BY id DESC LIMIT 10`),
    q(`SELECT durum, count(*)::int n, max(created_at) son FROM paket_siparisleri WHERE saglayici=$1 GROUP BY durum`, [SAGLAYICI]),
    // Bezahlt, aber Betrag falsch (tutar_uyusmuyor/tutar_hatali): nichts freigeschaltet, manuelle Erstattung nötig
    q(`SELECT siparis_no, user_id, toplam, iyzico_payment_id, basarisiz_at FROM paket_siparisleri
        WHERE saglayici=$1 AND durum_sebebi='gateway_tutar_uyusmuyor' ORDER BY id DESC LIMIT 20`, [SAGLAYICI]),
    // Gescheiterte Erstattungen (502 iade_hata / iade.hata): nichts erstattet, „Tekrar dene“ unter İadeler
    q(`SELECT s.siparis_no, i.id, COALESCE(i.iade_ref, 'KB-IADE-' || i.id) AS iade_ref, i.tutar, i.odeme_hata, i.gateway_iade_id, i.updated_at
        FROM siparis_iadeleri i JOIN paket_siparisleri s ON s.id=i.siparis_id
        WHERE s.saglayici=$1 AND i.odeme_durum='hata' ORDER BY i.id DESC LIMIT 20`, [SAGLAYICI]),
  ]);
  return { webhook_url: cfg?.webhookUrl || 'https://kapbeni.com' + WEBHOOK_YOL, olaylar, cagrilar, siparisler: ozet, manuel_iade: manuel, iade_hata: iadeHatalari };
}

module.exports = { SAGLAYICI, WEBHOOK_YOL, B, imza, cfgAus, ayar, istek, ping, odemePayload, sepetText, odemeBaslat, telefonE164, kalemKod,
  kalemAd, kalemKodTemiz, kalemAciklama, odenenKurus, brutto20, webhookYollari, tutarHatali,
  webhookPruefen, olayAlanlari, olayIsle, esitle, faturaTakip, faturaPdfVeMail, faturaMail, cronLauf, iadeBaslat, iadeRef, adminDurum };
