// ════════════════════════════════════════════════════════════════════════════
//  /api/kimlik/app — Kimlik-Kontrolle mit der Android-App (Vertrag Sitzung 17, 04.12.2026).
//
//  Ablauf: Website (angemeldet) → POST /kod (6 Ziffern, 10 Min, einmal) → App POST /baslat {kod}
//  → { oturum, nonce (8 Byte, für AA), ad (maskiert) } → App liest den Chip, macht Canlılık und
//  Gesichtsvergleich auf dem Gerät → POST /dogrula → Server prüft SOD/DG-Hashes/CSCA/AA und
//  gleicht Ad soyad aus DG1 mit dem Konto ab (seit 07.12.2026 kein T.C.-Vergleich mehr). GET /durum (angemeldet) für die Website.
//
//  Gespeichert wird nie Rohdaten: Code nur als HMAC, keine Chipdaten, kein Name/Geburtsdatum,
//  keine Gesichtswerte (nur Ergebnis, Zeit, Verfahren, Zertifikats-Fingerprints).
//  Biometrie verlässt das Handy nie. Kap Beni ist nur Plattform und am Verkauf nicht beteiligt.
// ════════════════════════════════════════════════════════════════════════════
const router = require('express').Router();
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { query, pool, auditLog } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const tcModul = require('../services/tcDogrulama');
const D = require('../lib/kimlikCip/dogrulayici');
const P = require('../lib/kimlikCip/pki');
const ulkeAyar = require('../lib/kimlikCip/ulkeAyar'); // Sitzung 27: Staaten im Admin abschaltbar
require('dotenv').config({ path: '/etc/kapbeni.env' });

const KOD_DK = 10;       // Code gültig (Minuten)
const OTURUM_DK = 15;    // Oturum gültig nach baslat (Minuten)
const MAX_HATA = 5;      // fehlgeschlagene Prüfungen je Oturum
// Sammelliste 2 (05.12.2026): Abzeichen nur, wenn ALLE Kontrollen bestehen (Chip + Canlılık + Yüz).
// Text: Kimliği Doğrulanmış Satıcı. 'nfc' (nur Chip) vergibt kein Abzeichen mehr.
const ROZET = { nfc_yuz: 'Kimliği Doğrulanmış Satıcı' };

const ipSchluessel = (req) => require('../lib/olay').istemciIp(req) || 'unbekannt';
const sinir = (dk, max, extra = {}) => rateLimit({
  windowMs: dk * 60 * 1000, limit: max, keyGenerator: ipSchluessel, standardHeaders: true, legacyHeaders: false,
  message: { hata: 'Çok fazla deneme. Lütfen birkaç dakika sonra tekrar deneyin.' }, ...extra,
});
// baslat: 10 Anfragen / 10 Min je IP, davon höchstens 5 Fehlversuche (falscher/abgelaufener Code)
const baslatSinir = sinir(10, 10);
const baslatHataSinir = sinir(10, 5, { skipSuccessfulRequests: true });
const dogrulaSinir = sinir(10, 10);
const kodSinir = sinir(10, 10);

// Code-HMAC mit eigenem, aus JWT_SECRET abgeleitetem Schlüssel (nie ausgegeben)
let _anahtar = null;
function kodHash(kod) {
  if (!_anahtar) {
    if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET fehlt');
    _anahtar = crypto.createHmac('sha256', process.env.JWT_SECRET).update('kapbeni:kimlik-app-kod:v1').digest();
  }
  return crypto.createHmac('sha256', _anahtar).update(String(kod)).digest('hex');
}

// ── Demo-Modus (Burak 04.12.2026, nur Staging) ────────────────────────────────
// Kimlik-Prüfung ohne Konto, nur zum Testen der App (10× aufs Logo tippen). Codes und Oturums
// liegen nur im Speicher (15 Min), es wird nichts in Konten oder Tabellen geschrieben.
// Auf Prod (KAPBENI_ORTAM=prod) ist der Demo-Weg abgeschaltet.
const DEMO_AKTIF = process.env.KAPBENI_ORTAM !== 'prod';
const demoKodlar = new Map();   // kodHash → son (ms)
const demoOturum = new Map();   // oturum → { nonce, son, hata }
function demoAufraeumen() {
  const t = Date.now();
  for (const [k, v] of demoKodlar) if (v < t) demoKodlar.delete(k);
  for (const [k, v] of demoOturum) if (v.son < t) demoOturum.delete(k);
}

// ── Texte für Nutzer (App-Vertrag 2, Punkt 9) ─────────────────────────────────
// Die Prüfer liefern technische Begründungen (DG1, SOD, DSC, CSCA, CRL, AA, Hash-Verfahren …).
// Nach außen (App-Antwort, GET /durum) geht nur ein kurzer, laienverständlicher Satz oder nichts.
// Die technische Begründung bleibt als `detay` in kimlik_app_sonuclari.kontroller (für den Admin)
// und steht bei Fehlschlägen im Log.
const SADE = {
  'Çip verisi değişmemiş': { true: 'Kimlikteki bilgiler değiştirilmemiş.', false: 'Kimlikteki bilgiler doğrulanamadı.' },
  'Çip imzası': { true: 'Kimlik çipi geçerli.', false: 'Kimlik çipi doğrulanamadı.' },
  // Sitzung 26: alle Staaten der CSCA-Masterliste, nicht mehr nur die Türkei
  'Ülke kök sertifikası': { true: 'Kimliği veren ülkenin imzası doğrulandı.', false: 'Kimliği veren ülkenin imzası doğrulanamadı.' },
  'Klon koruması': { true: 'Kart kopya değil.', false: 'Kartın kopya olmadığı doğrulanamadı.', null: '' },
};
// Diese Zustände liegen nicht am Ausweis, sondern an fehlender Server-Ausstattung → eigener Satz
const SUNUCU_EKSIK = /kök sertifikası yüklü değil/i;
// Staat nicht in der Masterliste → „nicht unterstützt“ (Sitzung 26)
const DESTEKLENMIYOR = /listede yok|yönetici tarafından kapatıldı/i; // Sitzung 27: auch im Admin abgeschaltete Staaten
const DESTEKLENMIYOR_METIN = 'Bu belge desteklenmiyor, çipli bir kimlik kartı veya pasaport kullanın.';
// Wörter, die nie nach außen gehen dürfen (Fachbegriffe); greift als letzte Sicherung bei Freitext
const FACH_RE = /\b(DG\d+|SHA-?\d+|SOD|DSC|CSCA|CRL|AA|CA|PACE|BAC|MRZ|LDS|OID|ECDSA|RSA|PSS)\b/i;
function sadeAciklama(k) {
  const tab = SADE[k.ad];
  if (tab) {
    if (k.ad === 'Ülke kök sertifikası' && k.ok === false && SUNUCU_EKSIK.test(k.detay || k.aciklama || ''))
      return 'Şu an kontrol edilemedi. Lütfen daha sonra tekrar deneyin.';
    if (k.ad === 'Ülke kök sertifikası' && k.ok === false && DESTEKLENMIYOR.test(k.detay || k.aciklama || ''))
      return DESTEKLENMIYOR_METIN;
    const t = tab[String(k.ok)];
    return t === undefined ? '' : t;
  }
  const a = String(k.aciklama || '');
  return FACH_RE.test(a) ? '' : a;
}
/** Kontrollliste für Nutzer: { ad, ok, aciklama } ohne technische Details. */
const sadeKontroller = (liste) => (Array.isArray(liste) ? liste : []).map((k) => ({ ad: k.ad, ok: k.ok, aciklama: sadeAciklama(k) }));

const UUID_RE =/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** „Burak Öz“ → „B*** Ö***“ */
function adMaske(u) {
  const ilk = (s) => { const t = String(s || '').trim(); return t ? t[0].toLocaleUpperCase('tr') + '***' : ''; };
  const m = [ilk(u.ad), ilk(u.soyad)].filter(Boolean).join(' ');
  return m || ilk(u.firma_adi) || '***';
}

/** Name für den Abgleich mit der MRZ: Großbuchstaben A–Z, türkische Zeichen umgeschrieben. */
function normal(s) {
  return String(s || '').toLocaleUpperCase('tr')
    .replace(/Ç/g, 'C').replace(/Ğ/g, 'G').replace(/[İÎ]/g, 'I').replace(/Ö/g, 'O').replace(/Ş/g, 'S')
    .replace(/[ÜÛ]/g, 'U').replace(/Â/g, 'A')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(Boolean);
}
/** Passen MRZ-Name und Kontoname zusammen? (MRZ kann lange Namen abschneiden → Präfix reicht ab 3 Zeichen) */
function adEslesir(mrz, adaylar) {
  const soyad = normal(mrz.soyad), adlar = normal(mrz.adlar);
  if (!soyad.length || !adlar.length) return false;
  const passt = (w, liste) => liste.some((x) => x === w || (w.length >= 3 && x.startsWith(w)) || (x.length >= 3 && w.startsWith(x)));
  // Sitzung 26: fremde MRZ schreiben Umlaute aus (ICAO 9303 Teil 3: Ä→AE, Ö→OE, Ü→UE, ß→SS, Å→AA, Ø→OE, Æ→AE)
  const varyantlar = (ad) => {
    const s = String(ad || '');
    const aus = s.replace(/[Ää]/g, 'AE').replace(/[Öö]/g, 'OE').replace(/[Üü]/g, 'UE').replace(/ß/g, 'SS')
      .replace(/[Åå]/g, 'AA').replace(/[Øø]/g, 'OE').replace(/[Ææ]/g, 'AE').replace(/[Þþ]/g, 'TH');
    return aus === s ? [s] : [s, aus];
  };
  return adaylar.flatMap(varyantlar).some((ad) => {
    const w = normal(ad);
    return w.length >= 2 && soyad.every((s) => passt(s, w)) && passt(adlar[0], w);
  });
}

/** YKN (Yabancı Kimlik Numarası): 11 Ziffern, beginnt mit 99, Prüfziffern wie die TCKN. */
const yknGecerli = (n) => /^99\d{9}$/.test(String(n || '')) && require('../lib/dogrula').tcknGecerli(String(n));

/** Geburtsjahr aus der MRZ (JJMMTT) gegen users.dogum_yili; null = nicht prüfbar (kein Jahr im Konto). */
function dogumYiliEslesir(mrzDogum, dogumYili) {
  const yy = /^\d{6}$/.test(String(mrzDogum || '')) ? Number(String(mrzDogum).slice(0, 2)) : null;
  if (yy === null || !dogumYili) return null;
  return Number(dogumYili) % 100 === yy;
}

// Dubletten fremder Dokumente: HMAC über Staat + Dokumentnummer (kein Klartext gespeichert)
let _belgeAnahtar = null;
function belgeHmac(ulke, belgeNo) {
  if (!ulke || !belgeNo) return null;
  if (!_belgeAnahtar) {
    if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET fehlt');
    _belgeAnahtar = crypto.createHmac('sha256', process.env.JWT_SECRET).update('kapbeni:kimlik-belge:v1').digest();
  }
  return crypto.createHmac('sha256', _belgeAnahtar).update(`${String(ulke).toUpperCase()}:${String(belgeNo).toUpperCase()}`).digest('hex');
}

/**
 * Paket 26-K: Dokumenttyp aus der MRZ. TD1 = Karte, TD3 = Pass; Kennnummer 99… = YKN (Yabancı Kimlik
 * Numarası, gleiche Prüfziffern wie die TCKN). Nur Typ/Staat werden gespeichert, keine Personendaten.
 */
function belgeBilgisi(mrz, tc) {
  const ykn = /^99/.test(String(tc || ''));
  const ulke = String(mrz.ulke || '').replace(/[^A-Z]/g, '').slice(0, 3) || null;
  let tur = 'kimlik_karti';
  if (mrz.tur === 'TD3') tur = 'pasaport';
  else if (ulke === 'TUR') tur = ykn ? 'yabanci_kimlik' : 'tc_kimlik';
  return { kimlik_belge_turu: tur, kimlik_belge_ulke: ulke, kimlik_no_turu: ykn ? 'ykn' : 'tckn' };
}

// ── POST /kod (Website, angemeldet) ───────────────────────────────────────────
router.post('/kod', kodSinir, authMiddleware, async (req, res) => {
  try {
    const uid = req.user.id;
    // NetGSM OTP Stufe 2 (08.12.2026): Vor der Kimlik-Prüfung muss die Handynummer per SMS-Code bestätigt
    // sein (routes/gsm.js). Das ist nur eine Bestätigung der Nummer, keine weitere Verkäuferprüfung –
    // die einzige Prüfung bleibt die T.C. kimlik no aus dem Chip.
    const tel = (await query('SELECT phone, telefon_dogrulanan, telefon_dogrulama_zamani FROM users WHERE id=$1', [uid])).rows[0];
    if (!require('./gsm').smsDogrulandi(tel)) {
      return res.status(409).json({ hata: 'Kimlik kontrolünden önce cep telefonu numaranı SMS koduyla doğrulaman gerekiyor.', kod: 'TELEFON_DOGRULAMA' });
    }
    // alte offene Codes/Oturums dieses Nutzers werden ungültig; Altlasten > 30 Tage weg
    await query(`UPDATE kimlik_app_kodlari SET durum='iptal' WHERE user_id=$1 AND durum IN ('acik','baslatildi')`, [uid]);
    await query(`DELETE FROM kimlik_app_kodlari WHERE created_at < NOW() - INTERVAL '30 days'`).catch(() => {});
    let kod, hash;
    for (let i = 0; i < 10; i++) {
      kod = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      hash = kodHash(kod);
      const { rows } = await query(`SELECT 1 FROM kimlik_app_kodlari WHERE kod_hash=$1 AND durum='acik' AND kod_son>NOW()`, [hash]);
      if (!rows[0]) break;
      kod = null;
    }
    if (!kod) return res.status(503).json({ hata: 'Kod oluşturulamadı. Lütfen tekrar deneyin.' });
    const { rows } = await query(
      `INSERT INTO kimlik_app_kodlari (id, user_id, kod_hash, kod_son) VALUES ($1,$2,$3,NOW() + ($4 || ' minutes')::interval)
       RETURNING kod_son`, [crypto.randomUUID(), uid, hash, String(KOD_DK)]);
    res.json({ kod, son: new Date(rows[0].kod_son).toISOString() });
  } catch (e) {
    console.error('[kimlik/app/kod]', e.message);
    res.status(500).json({ hata: 'Kod oluşturulamadı.' });
  }
});

// ── POST /demo/kod (App-Demo, ohne Anmeldung, nur Staging) ───────────────────
const demoSinir = sinir(10, 5);
router.post('/demo/kod', demoSinir, async (req, res) => {
  if (!DEMO_AKTIF) return res.status(404).json({ hata: 'Demo kapalı.' });
  demoAufraeumen();
  if (demoKodlar.size > 200) return res.status(503).json({ hata: 'Lütfen biraz sonra tekrar deneyin.' });
  const kod = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  demoKodlar.set(kodHash('demo:' + kod), Date.now() + KOD_DK * 60 * 1000);
  console.log('[kimlik/app/demo] Kod erzeugt');
  res.json({ kod, demo: true });
});

// ── POST /baslat (App, ohne Anmeldung) ────────────────────────────────────────
router.post('/baslat', baslatSinir, baslatHataSinir, async (req, res) => {
  try {
    const kod = String(req.body?.kod ?? '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(kod)) return res.status(400).json({ hata: '6 haneli kodu girin.' });
    const nonce = crypto.randomBytes(8);
    const oturum = crypto.randomUUID();
    if (DEMO_AKTIF) {
      demoAufraeumen();
      const dh = kodHash('demo:' + kod);
      if (demoKodlar.has(dh)) {
        demoKodlar.delete(dh);
        demoOturum.set(oturum, { nonce, son: Date.now() + OTURUM_DK * 60 * 1000, hata: 0 });
        return res.json({ oturum, nonce: nonce.toString('base64'), ad: 'DEMO' });
      }
    }
    // Code atomar verbrauchen: acik → baslatildi (neue Oturum-ID = Zeilen-ID bleibt; Oturum-Kennung separat)
    const { rows } = await query(
      `UPDATE kimlik_app_kodlari SET durum='baslatildi', oturum=$2, nonce=$3, baslat_at=NOW(),
              oturum_son=NOW() + ($4 || ' minutes')::interval
        WHERE id = (SELECT id FROM kimlik_app_kodlari WHERE kod_hash=$1 AND durum='acik' AND kod_son>NOW() LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING user_id`, [kodHash(kod), oturum, nonce, String(OTURUM_DK)]);
    if (!rows[0]) return res.status(404).json({ hata: 'Kod geçersiz veya süresi dolmuş. Web sitesinde yeni kod oluşturun.' });
    const u = (await query('SELECT ad, soyad, firma_adi FROM users WHERE id=$1', [rows[0].user_id])).rows[0] || {};
    res.json({ oturum, nonce: nonce.toString('base64'), ad: adMaske(u) });
  } catch (e) {
    console.error('[kimlik/app/baslat]', e.message);
    res.status(500).json({ hata: 'Oturum başlatılamadı.' });
  }
});

// ── POST /dogrula (App, Oturum) ───────────────────────────────────────────────
router.post('/dogrula', dogrulaSinir, async (req, res) => {
  const b = req.body || {};
  const oturum = String(b.oturum || '');
  if (!UUID_RE.test(oturum)) return res.status(400).json({ hata: 'Oturum bilgisi eksik.' });
  let girdi;
  try { girdi = D.girdiCoz(b); } catch (e) { return res.status(400).json({ hata: 'Çip verisi okunamadı (biçim hatası).' }); }
  if (!girdi.sod || !girdi.dg1) return res.status(400).json({ hata: 'Çip verisi eksik (SOD ve DG1 gerekli).' });
  const yuz = b.yuz && typeof b.yuz === 'object' ? b.yuz : null;
  const caSonuc = b.ca_sonuc === true ? true : b.ca_sonuc === false ? false : null;
  const uygulama = String(b.uygulama || '').slice(0, 20) || null;

  // Demo-Oturum: gleiche Chipprüfung, aber ohne Konto und ohne Speichern
  if (DEMO_AKTIF && demoOturum.has(oturum)) {
    const d = demoOturum.get(oturum);
    if (d.son < Date.now() || d.hata >= MAX_HATA) { demoOturum.delete(oturum); return res.status(404).json({ hata: 'Demo oturumu geçersiz. Yeniden başlatın.' }); }
    try {
      const c = D.cipPruefen(girdi, { nonce: d.nonce, ca_sonuc: caSonuc, kapali: await ulkeAyar.kapaliUlkeler(query) });
      const kk = c.kontroller;
      // Demo ohne Konto: kein Namens-/Dublettenabgleich, nur „Kimlik okundu“ (wie der echte Weg ohne T.C.-Vergleich)
      // Sitzung 26: auch fremde Dokumente ohne TCKN (Name aus der MRZ gelesen)
      const tc = c.mrz && (c.mrz.tc || c.mrz.soyad);
      const tcK = tc ? { ok: true, aciklama: 'Demo: kimlik bilgileri okundu (hesapla karşılaştırılmadı)' }
        : { ok: false, aciklama: 'Kimlikte bilgi okunamadı' };
      const canK = !yuz ? { ok: false, aciklama: 'Yüz kontrolü yapılmadı' }
        : { ok: yuz.canlilik === true, aciklama: yuz.canlilik === true ? 'Canlılık kontrolü cihazda yapıldı' : 'Canlılık kontrolü cihazda başarısız' };
      const yuzK = !yuz ? { ok: false, aciklama: 'Yüz kontrolü yapılmadı' }
        : { ok: yuz.eslesme === true, aciklama: yuz.eslesme === true ? 'Yüz, çipteki fotoğrafla cihazda eşleşti' : 'Yüz, çipteki fotoğrafla cihazda eşleşmedi' };
      const klonOk = kk.klon.ok === true || (kk.klon.ok === null && !c.klonZorunlu);
      const yuzOk = !!(yuz && yuz.canlilik === true && yuz.eslesme === true);
      const ok = kk.hash.ok && kk.sod.ok && kk.csca.ok && tcK.ok && klonOk && yuzOk;
      const yontem = ok ? 'nfc_yuz' : null;
      const tam = [
        { ad: 'Çip verisi değişmemiş', ...kk.hash }, { ad: 'Çip imzası', ...kk.sod },
        { ad: 'Ülke kök sertifikası', ...kk.csca }, { ad: 'Klon koruması', ...kk.klon },
        { ad: 'Kimlik okundu (demo)', ...tcK }, { ad: 'Canlılık', ...canK }, { ad: 'Yüz eşleşmesi', ...yuzK },
      ];
      const kontroller = tam.map((k) => ({ ad: k.ad, ok: k.ok, aciklama: sadeAciklama({ ...k, detay: k.aciklama }) }));
      if (ok) demoOturum.delete(oturum); else d.hata++;
      console.log('[kimlik/app/demo] dogrula', JSON.stringify({ durum: ok ? 'dogrulandi' : 'hatali', yontem, uygulama,
        fehler: ok ? [] : tam.filter((k) => k.ok === false).map((k) => `${k.ad}: ${k.aciklama}`) }));
      const out = { durum: ok ? 'dogrulandi' : 'hatali', rozet: ok ? ROZET[yontem] : null, kontroller, demo: true,
        belge: c.mrz ? { tur: c.mrz.tur, ulke: c.mrz.ulke } : null };
      if (!ok) out.hata = c.desteklenmiyor ? DESTEKLENMIYOR_METIN : 'Demo: kimlik kontrolü tamamlanamadı';
      if (c.desteklenmiyor) out.desteklenmiyor = true;
      return res.json(out);
    } catch (e) {
      console.error('[kimlik/app/demo/dogrula]', e.message);
      return res.status(500).json({ hata: 'Kimlik kontrolü yapılamadı.' });
    }
  }

  const istemci = await pool.connect();
  try {
    await istemci.query('BEGIN');
    const ot = (await istemci.query(
      `SELECT k.id, k.user_id, k.nonce, k.hata_sayisi, u.ad, u.soyad, u.yetkili_kisi, u.hesap_tipi, u.durum AS hesap_durum,
              u.tc_hmac, u.tc_no_hash, u.tc_dogrulama_durumu, u.dogum_yili
         FROM kimlik_app_kodlari k JOIN users u ON u.id=k.user_id
        WHERE k.oturum=$1 AND k.durum='baslatildi' AND k.oturum_son>NOW() AND k.hata_sayisi<$2
        FOR UPDATE OF k`, [oturum, MAX_HATA])).rows[0];
    if (!ot || ot.hesap_durum !== 'aktif') {
      await istemci.query('ROLLBACK');
      return res.status(404).json({ hata: 'Oturum geçersiz veya süresi dolmuş. Web sitesinde yeni kod oluşturun.' });
    }

    // Chip prüfen (CPU, ohne DB)
    const c = D.cipPruefen(girdi, { nonce: ot.nonce, ca_sonuc: caSonuc, kapali: await ulkeAyar.kapaliUlkeler(query) });
    const kk = c.kontroller;

    // Fix 07.12.2026 (Burak): Seit P14 gibt der Kunde keine T.C. mehr ein, die Karte reicht. Eine im
    // Konto stehende T.C. ist kein Prüfkriterium mehr (kein Vergleich Chip ↔ Konto). Geprüft wird:
    // Ad soyad aus dem Chip passt zum Konto, und (nur bireysel) die T.C. ist in keinem anderen Konto.
    // Bei Erfolg wird die T.C. aus dem Chip gespeichert und ersetzt eine evtl. abweichende alte.
    const kurumsal = (ot.hesap_tipi || 'bireysel') === 'kurumsal';
    const okunamadi = { ok: false, aciklama: 'Kimlikte bilgi okunamadı' };
    let adK = okunamadi;
    let dubK = kurumsal ? { ok: null, aciklama: '' } : okunamadi; // kurumsal: keine Dublettenprüfung (wie bisher)
    let tcYeni = null; // Spalten aus dem Chip (nur bei Erfolg geschrieben)
    // Sitzung 26: jedes eMRTD nach ICAO 9303. Türkische Dokumente liefern die TCKN/YKN aus der MRZ;
    // bei fremden Dokumenten kann die App zusätzlich die YKN senden (in der Türkei Lebende, Prüfziffer).
    const yabanci = !!(c.mrz && c.mrz.ulke && c.mrz.ulke !== 'TUR');
    const yknGirdi = String(b.ykn || '').replace(/\D/g, '');
    let yknK = null;
    if (yabanci && yknGirdi) {
      yknK = yknGecerli(yknGirdi)
        ? { ok: true, aciklama: 'Yabancı kimlik numarası kontrol haneleri geçerli' }
        : { ok: false, aciklama: 'Yabancı kimlik numarası geçersiz' };
    }
    const tc = (c.mrz && c.mrz.tc) || (yknK && yknK.ok ? yknGirdi : null);
    let dogK = null;
    if (c.mrz) {
      adK = adEslesir(c.mrz, [[ot.ad, ot.soyad].filter(Boolean).join(' '), ot.yetkili_kisi])
        ? { ok: true, aciklama: 'Hesaptaki ad soyad kimlikteki bilgilerle eşleşiyor' }
        : { ok: false, aciklama: 'Hesaptaki ad soyad kimlikteki bilgilerle eşleşmiyor' };
      const dy = dogumYiliEslesir(c.mrz.dogum, ot.dogum_yili);
      if (dy !== null) dogK = dy ? { ok: true, aciklama: 'Hesaptaki doğum yılı kimlikle eşleşiyor' } : { ok: false, aciklama: 'Hesaptaki doğum yılı kimlikle eşleşmiyor' };
      const bHmac = belgeHmac(c.mrz.ulke, c.mrz.belgeNo);
      if (!kurumsal) {
        let dub = false;
        if (tc) {
          const sonucTc = { kayit: { tc_hmac: tcModul.hmac(tc) }, eski_hash: tcModul.eskiHash(tc) };
          dub = await tcModul.dubletteVar((s, p) => istemci.query(s, p), sonucTc, { haricId: ot.user_id });
        }
        // Dokumentnummer nur ohne TCKN/YKN: mit Nummer zählt die Person (neue Karte = neue Belegnummer)
        if (!dub && !tc && bHmac) {
          dub = !!(await istemci.query('SELECT 1 FROM users WHERE kimlik_belge_hmac=$1 AND id<>$2 LIMIT 1', [bHmac, ot.user_id])).rows[0];
        }
        dubK = dub ? { ok: false, aciklama: 'Bu kimlik başka bir hesapta kayıtlı' } : { ok: true, aciklama: 'Kimlik başka bir hesapta kayıtlı değil' };
      }
      tcYeni = { kimlik_belge_hmac: bHmac, ...belgeBilgisi(c.mrz, tc) };
      if (tc) Object.assign(tcYeni, { tc_hmac: tcModul.hmac(tc), tc_maske: tcModul.maske(tc) });
      else tcYeni.kimlik_no_turu = null;
    }

    // Gesicht (nur Ergebnis der App, auf dem Gerät gerechnet)
    const canK = !yuz ? { ok: false, aciklama: 'Yüz kontrolü yapılmadı' }
      : { ok: yuz.canlilik === true, aciklama: yuz.canlilik === true ? 'Canlılık kontrolü cihazda yapıldı' : 'Canlılık kontrolü cihazda başarısız' };
    const yuzK = !yuz ? { ok: false, aciklama: 'Yüz kontrolü yapılmadı' }
      : { ok: yuz.eslesme === true, aciklama: yuz.eslesme === true ? 'Yüz, çipteki fotoğrafla cihazda eşleşti' : 'Yüz, çipteki fotoğrafla cihazda eşleşmedi' };

    // Ergebnis: Pflicht sind DG-Hash, SOD, CSCA, Ad soyad, Dublette (bireysel); Klonschutz darf nicht fehlschlagen und muss
    // vorliegen, wenn der Chip ihn unterstützt (sonst wären kopierte Chipdaten verwendbar).
    const klonOk = kk.klon.ok === true || (kk.klon.ok === null && !c.klonZorunlu);
    // Sammelliste 2, Punkt 6: zusätzlich Pflicht sind Canlılık und Yüz eşleşmesi
    const yuzOk = !!(yuz && yuz.canlilik === true && yuz.eslesme === true);
    // Sitzung 26: Geburtsjahr (wenn im Konto) und eine eingegebene YKN dürfen nicht fehlschlagen
    const dogrulandi = kk.hash.ok && kk.sod.ok && kk.csca.ok && adK.ok === true && dubK.ok !== false && klonOk && yuzOk
      && (!dogK || dogK.ok === true) && (!yknK || yknK.ok === true);
    const yontem = dogrulandi ? 'nfc_yuz' : null;
    // Technische Begründung als `detay` (nur DB/Admin/Log), nach außen der einfache Satz (Punkt 9)
    const tam = [
      { ad: 'Çip verisi değişmemiş', ...kk.hash },
      { ad: 'Çip imzası', ...kk.sod },
      { ad: 'Ülke kök sertifikası', ...kk.csca },
      { ad: 'Klon koruması', ...kk.klon },
      { ad: 'Ad soyad hesapla eşleşiyor', ...adK },
      { ad: 'Kimlik başka hesapta kayıtlı değil', ...dubK },
      ...(dogK ? [{ ad: 'Doğum yılı hesapla eşleşiyor', ...dogK }] : []),
      ...(yknK ? [{ ad: 'Yabancı kimlik numarası (YKN)', ...yknK }] : []),
      { ad: 'Canlılık', ...canK },
      { ad: 'Yüz eşleşmesi', ...yuzK },
    ].map((k) => ({ ad: k.ad, ok: k.ok, aciklama: sadeAciklama({ ...k, detay: k.aciklama }), detay: k.aciklama || '' }));
    const kontroller = tam.map(({ detay, ...k }) => k);

    const sonucId = (await istemci.query(
      `INSERT INTO kimlik_app_sonuclari (user_id, kod_id, durum, yontem, dsc_sha256, csca_sha256, aa_turu, uygulama, kontroller)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [ot.user_id, ot.id, dogrulandi ? 'dogrulandi' : 'hatali', yontem, c.dsc ? c.dsc.fingerprint : null,
        c.csca ? c.csca.fingerprint : null, c.aaTuru, uygulama, JSON.stringify(tam)])).rows[0].id;

    if (dogrulandi) {
      const sp = {
        tc_dogrulama_durumu: 'dogrulandi', tc_dogrulandi: true, tc_dogrulama_yontemi: yontem,
        tc_dogrulama_referans: `app:${sonucId}`, kimlik_kontrol_yontemi: yontem,
        ...tcYeni, // T.C./YKN aus dem Chip bzw. der App ersetzt eine alte (auch abweichende); ohne Nummer bleibt die alte
        ...(tcYeni && tcYeni.tc_hmac ? { tc_no_hash: null } : {}),
      };
      const keys = Object.keys(sp);
      await istemci.query(
        `UPDATE users SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(', ')}, tc_dogrulama_zamani=NOW(), kimlik_kontrol_zamani=NOW()
          WHERE id=$1`, [ot.user_id, ...keys.map((k) => sp[k])]);
      await istemci.query(`UPDATE kimlik_app_kodlari SET durum='tamamlandi', tamam_at=NOW() WHERE id=$1`, [ot.id]);
    } else {
      await istemci.query(
        `UPDATE kimlik_app_kodlari SET hata_sayisi=hata_sayisi+1,
                durum=CASE WHEN hata_sayisi+1 >= $2 THEN 'kilitli' ELSE durum END WHERE id=$1`, [ot.id, MAX_HATA]);
    }
    await istemci.query('COMMIT');
    await auditLog('kimlik.app_dogrula', 'api', { userId: ot.user_id, detay: { durum: dogrulandi ? 'dogrulandi' : 'hatali', yontem, aa: c.aaTuru, uygulama } }).catch(() => {});
    // P15 (Paket A): wartende İlanlar sofort veröffentlichen (Bildirim + Push „İlanın yayında“)
    if (dogrulandi) await require('../lib/kimlikBekleme').yayinla(ot.user_id, { kaynak: 'kimlik_app' }).catch(() => 0);

    const out = { durum: dogrulandi ? 'dogrulandi' : 'hatali', rozet: dogrulandi ? ROZET[yontem] : null, kontroller };
    if (!dogrulandi) {
      const fehl = kontroller.filter((k) => k.ok === false || (k.ad === 'Klon koruması' && !klonOk)).map((k) => k.ad);
      out.hata = `Kimlik kontrolü tamamlanamadı: ${fehl.join(', ') || 'bilinmeyen hata'}`;
      // Sitzung 26: Staat ohne CSCA in der Masterliste → klarer Hinweis statt Prüfliste
      if (c.desteklenmiyor) { out.desteklenmiyor = true; out.hata = DESTEKLENMIYOR_METIN; }
      // Technische Gründe nur ins Log (keine personenbezogenen Daten: nur Prüfname + Begründung)
      console.warn('[kimlik/app/dogrula] hatali', JSON.stringify({ sonuc: sonucId, uygulama,
        fehler: tam.filter((k) => k.ok === false || (k.ad === 'Klon koruması' && !klonOk)).map((k) => `${k.ad}: ${k.detay}`) }));
    }
    res.json(out);
  } catch (e) {
    await istemci.query('ROLLBACK').catch(() => {});
    console.error('[kimlik/app/dogrula]', e.message);
    res.status(500).json({ hata: 'Kimlik kontrolü yapılamadı.' });
  } finally {
    istemci.release();
  }
});

// ── POST /geri-al (angemeldet): Açık Rıza widerrufen (Sammelliste 2, Punkt 8) ─────
// Abzeichen sofort weg, gespeicherte Prüfergebnisse gelöscht, nur der Zeitpunkt des Widerrufs
// bleibt im Audit-Log. Die hinterlegte T.C. bleibt (Pflicht zum Inserieren, Status 'bekliyor').
// Wiederherstellen gibt es nicht: neue vollständige Prüfung nötig.
router.post('/geri-al', authMiddleware, async (req, res) => {
  const uid = req.user.id;
  const istemci = await pool.connect();
  try {
    await istemci.query('BEGIN');
    const u = (await istemci.query('SELECT tc_hmac, tc_no_hash FROM users WHERE id=$1 FOR UPDATE', [uid])).rows[0];
    if (!u) { await istemci.query('ROLLBACK'); return res.status(404).json({ hata: 'Hesap bulunamadı.' }); }
    const tcVar = !!(u.tc_hmac || u.tc_no_hash);
    await istemci.query(
      `UPDATE users SET tc_dogrulama_durumu=$2, tc_dogrulandi=false, tc_dogrulama_yontemi=$3, tc_dogrulama_referans=NULL,
              kimlik_kontrol_yontemi=NULL, kimlik_kontrol_zamani=NULL, tc_dogrulama_zamani=NULL WHERE id=$1`,
      [uid, tcVar ? 'bekliyor' : 'yok', tcVar ? 'algoritma' : null]);
    const sil = await istemci.query('DELETE FROM kimlik_app_sonuclari WHERE user_id=$1', [uid]);
    await istemci.query("UPDATE kimlik_app_kodlari SET durum='iptal' WHERE user_id=$1 AND durum IN ('acik','baslatildi')", [uid]);
    await istemci.query('COMMIT');
    await auditLog('kimlik.app_geri_al', 'api', { userId: uid, detay: { silinen_sonuc: sil.rowCount } }).catch(() => {});
    // Paket 26-K: ohne geprüfte Kimlik sind die İlanlar nicht mehr öffentlich → Suchindex nachziehen
    require('../lib/meiliSync').syncNutzer(uid).catch(() => {});
    res.json({ tamam: true });
  } catch (e) {
    await istemci.query('ROLLBACK').catch(() => {});
    console.error('[kimlik/app/geri-al]', e.message);
    res.status(500).json({ hata: 'Onay geri alınamadı.' });
  } finally {
    istemci.release();
  }
});

// ── GET /durum (Website, angemeldet) ──────────────────────────────────────────
router.get('/durum', authMiddleware, async (req, res) => {
  try {
    const uid = req.user.id;
    const u = (await query(
      `SELECT tc_no_hash, tc_hmac, tc_dogrulama_durumu, kimlik_kontrol_yontemi, kimlik_kontrol_zamani,
              phone, telefon_dogrulanan, telefon_dogrulama_zamani FROM users WHERE id=$1`, [uid])).rows[0] || {};
    const telOk = require('./gsm').smsDogrulandi(u);
    const kod = (await query(
      `SELECT durum, CASE WHEN durum='acik' THEN kod_son ELSE oturum_son END AS son, created_at FROM kimlik_app_kodlari
        WHERE user_id=$1 AND ((durum='acik' AND kod_son>NOW()) OR (durum='baslatildi' AND oturum_son>NOW()))
        ORDER BY created_at DESC LIMIT 1`, [uid])).rows[0] || null;
    const son = (await query(
      `SELECT durum, yontem, kontroller, created_at FROM kimlik_app_sonuclari WHERE user_id=$1 ORDER BY id DESC LIMIT 1`, [uid])).rows[0] || null;
    const y = u.kimlik_kontrol_yontemi;
    res.json({
      tc_dogrulama_durumu: tcModul.durumu(u),
      kimlik_kontrol: y && ROZET[y] && u.tc_dogrulama_durumu === 'dogrulandi'
        ? { yontem: y, zaman: u.kimlik_kontrol_zamani, rozet: ROZET[y] } : null,
      kod: kod ? { durum: kod.durum, son: kod.son, olusturma: kod.created_at } : null,
      son_deneme: son ? { durum: son.durum, rozet: son.yontem ? ROZET[son.yontem] : null, zaman: son.created_at, kontroller: sadeKontroller(son.kontroller) } : null,
      kok_sertifikasi_yuklu: P.depo().zertifikate.length > 0,
      // Stufe 2: Handynummer per SMS-Code bestätigt? (Pflicht vor POST /kod)
      telefon_dogrulandi: telOk,
      telefon_dogrulama_zamani: telOk ? u.telefon_dogrulama_zamani : null,
    });
  } catch (e) {
    console.error('[kimlik/app/durum]', e.message);
    res.status(500).json({ hata: 'Durum alınamadı.' });
  }
});

// CSCA-Speicher beim Start laden und protokollieren (nur Fingerprints, keine Inhalte)
try {
  const d = P.depo();
  console.log(`[kimlik/app] CSCA-Speicher ${d.dizin} + Masterliste ${d.mlDizin}: ${d.zertifikate.length} Zertifikat(e) (${d.mlAdet || 0} aus der Masterliste, ${(d.ulkeler || []).length} Länder), ${d.crls.length} CRL(s)`
    + (d.zertifikate.length ? ' · TR: ' + d.zertifikate.filter((z) => z.subject.land === 'TR').map((z) => z.fingerprint.slice(0, 16)).join(', ') : ''));
  if (d.hatalar.length) console.warn('[kimlik/app] CSCA-Dateien nicht lesbar:', d.hatalar.join(' | '));
} catch (e) { console.error('[kimlik/app] CSCA-Speicher:', e.message); }

module.exports = router;
module.exports._test = { adEslesir, adMaske, normal, sadeAciklama, sadeKontroller, FACH_RE, belgeBilgisi, yknGecerli, dogumYiliEslesir, belgeHmac };
