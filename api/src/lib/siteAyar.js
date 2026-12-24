// ════════════════════════════════════════════════════════════════════════════
//  Sistem Ayarları (P8, 08.12.2026): Firmendaten, Footer-Text, SEO, Stundenbremse.
//  Gemeinsame Beschreibung der Schlüssel in site_ayarlari für
//   - admin/server.js  (GET/PATCH /admin/api/site-ayarlari/sistem, Prüfung)
//   - api/src/routes/site.js (öffentlich, nur freigegebene Schlüssel)
//   - api/src/lib/dolandiricilik.js (Stundenbremse für neue Konten)
//  Firmendaten werden NICHT erfunden: fehlt ein Wert, bleibt er leer und die Website
//  blendet die Zeile aus (Rückfall für fehlende Schlüssel: Kapbeni_Prod/src/src/data/sirket.ts).
// ════════════════════════════════════════════════════════════════════════════

const DILLER = ['tr', 'de', 'en', 'ar', 'ru', 'uk', 'az'];

// Prüfungen je Feldart; Rückgabe: Fehlertext oder null
const EPOSTA = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;
const KONTROL = {
  metin: () => null,
  eposta: (v) => (EPOSTA.test(v) ? null : 'Geçerli bir e-posta adresi girin.'),
  https: (v) => (/^https:\/\/[^\s<>"']+$/.test(v) ? null : 'Bağlantı https:// ile başlamalı.'),
  telefon: (v) => (/^\+?[0-9 ()-]{7,20}$/.test(v) ? null : 'Telefon yalnızca rakam, boşluk, +, ( ) ve - içerebilir.'),
  vkn: (v) => (/^\d{10}$/.test(v) ? null : 'VKN 10 haneli olmalı.'),
  mersis: (v) => (/^\d{16}$/.test(v) ? null : 'MERSİS numarası 16 haneli olmalı.'),
  nace: (v) => (/^\d{2}(\.?\d{1,2}){0,2}$/.test(v) ? null : 'NACE kodu rakamlardan oluşmalı (ör. 47.91.14 veya 479114).'),
  postaKodu: (v) => (/^\d{5}$/.test(v) ? null : 'Posta kodu 5 haneli olmalı.'),
  etbis: (v) => (/^[0-9a-fA-F-]{8,64}$/.test(v) ? null : 'ETBİS kayıt numarası (siteId) geçersiz.'),
};

// [alan, Admin-Bezeichnung, Art, max. Länge, Pflicht]
// DB-Schlüssel = 'sirket_' + alan. Reihenfolge = Reihenfolge im Admin.
const SIRKET_ALANLAR = [
  ['unvan', 'Ticaret unvanı', 'metin', 200, true],
  ['kisaUnvan', 'Kısa unvan', 'metin', 80, true],
  ['adres', 'Adres (sokak, bina, kat, daire)', 'metin', 250, true],
  ['ilce', 'İlçe', 'metin', 60, true],
  ['il', 'İl', 'metin', 60, true],
  ['postaKodu', 'Posta kodu', 'postaKodu', 5, false],
  ['telefon', 'Telefon', 'telefon', 30, true],
  ['eposta', 'Genel e-posta', 'eposta', 120, true],
  ['destekEposta', 'Destek e-postası', 'eposta', 120, true],
  ['web', 'Şirket web sitesi', 'https', 200, false],
  ['kep', 'KEP adresi', 'eposta', 120, false],
  ['vkn', 'Vergi kimlik no (VKN)', 'vkn', 10, false],
  ['vergiDairesi', 'Vergi dairesi', 'metin', 80, false],
  ['mersis', 'MERSİS no', 'mersis', 16, false],
  ['ticaretSicilNo', 'Ticaret sicil no', 'metin', 40, false],
  ['odaAdi', 'Bağlı olunan oda', 'metin', 120, false],
  ['naceKodu', 'Faaliyet (NACE) kodu', 'nace', 10, false],
  ['naceAciklama', 'Faaliyet açıklaması', 'metin', 160, false],
  ['etbisKayitNo', 'ETBİS kayıt no (siteId)', 'etbis', 64, false],
];
const SIRKET_ANAHTAR = SIRKET_ALANLAR.map(([a]) => 'sirket_' + a);

// Mehrsprachige Texte: JSON {tr,de,en,ar,ru,uk,az}; leere Sprache = Standardtext der Website
const COK_DILLI = [
  ['footer_slogan', 'Footer kısa metni (logo altı)', 200],
  ['seo_baslik', 'Sayfa başlığı (title)', 70],
  ['seo_aciklama', 'Meta açıklaması (description)', 170],
];

// Stundenbremse für neue Konten (lib/dolandiricilik.js); Standard = bisher fest im Code
const LIMIT_ALANLAR = [
  ['limit_yeni_gun', 'Yeni hesap sayılma süresi (gün)', 7, 1, 90],
  ['limit_ilan_saat', 'İlan / saat', 3, 1, 1000],
  ['limit_mesaj_saat', 'Mesaj / saat', 30, 1, 1000],
  ['limit_konusma_saat', 'Yeni konuşma / saat', 10, 1, 1000],
  ['limit_teklif_saat', 'Teklif / saat', 10, 1, 1000],
  // Fix 16: neue Kurumsal-Konten mit geprüfter Kimlik UND aktivem Süper-Kontingent (zahlende Geschäftskunden)
  ['limit_kurumsal_ilan_saat', 'İlan / saat (doğrulanmış kurumsal, aktif kontenjan)', 30, 1, 1000],
];

// Rechnung (Paket 26-G, K4): ab diesem Betrag (TL, brutto nach Kupon) ist die T.C./YKN Pflicht.
// Gleicher Wert wie beim Gateway (fatura.earsiv_tckn_grenze_tl). [anahtar, Bezeichnung, Standard, min, max]
const TCKN_GRENZE_STANDART = 10000;
const FATURA_ALANLAR = [
  ['fatura_earsiv_tckn_grenze_tl', 'T.C. kimlik no zorunlu (TL, kupon sonrası KDV dahil, bu tutar ve üzeri)', TCKN_GRENZE_STANDART, 1, 1000000],
];

// Fix-Paket 2 (Punkt 17): Stornierung durch den Kunden (Bestellseite). Standard: an, 30 % İşlem masrafı einbehalten
// (Zahlungsdienstleister usw.), keine Frist. Admin-İade bleibt davon unberührt (voll oder Teil frei wählbar).
const IPTAL_ALANLAR = [
  ['musteri_iptal_acik', 'Müşteri iptali açık (1 = açık, 0 = kapalı)', 1, 0, 1],
  ['musteri_iptal_kesinti_yuzde', 'Müşteri iptalinde işlem masrafı kesintisi (%)', 30, 0, 100],
  ['musteri_iptal_saat', 'Müşteri iptali süresi (satın almadan sonra saat, 0 = süresiz)', 0, 0, 8760],
];

// Fix 29 (Burak 20.12.2026): Örnek-Vitrin und Satıldı-Sichtbarkeit (lib/ornekVitrin.js liest dieselben Schlüssel, 15 s Cache)
const VITRIN_ALANLAR = [
  ['ornek_vitrin_degisim', 'Örnek ilan değişimi açık: her yeni gerçek ilan bir örnek ilanı yayından kaldırır (1 = açık, 0 = kapalı)', 1, 0, 1],
  ['satildi_ilanlari_goster', 'Satıldı ilanları listelerde göster (1 = açık, 0 = kapalı)', 1, 0, 1],
  ['satildi_gizle_esik', 'Satıldı ilanları gizleme eşiği (bu sayıda gerçek yayındaki ilandan itibaren listelerde görünmez)', 1000, 1, 1000000],
];

// Fix 35 (Burak 22.12.2026): dauerhafte Einstell-Grenzen, Stückzahl, automatische Pause (lib/ilanSinir.js)
const ILAN_SINIR_ALANLAR = [
  ['stok_max_bireysel', 'İlan başına en fazla adet (bireysel)', 3, 1, 99999],
  ['stok_max_kurumsal', 'İlan başına en fazla adet (kurumsal)', 9999, 1, 99999],
  ['sinir_ilan_saat_bireysel', 'İlan / saat (bireysel, tüm hesaplar)', 10, 1, 1000],
  ['sinir_ilan_saat_kurumsal', 'İlan / saat (kurumsal, tüm hesaplar)', 60, 1, 5000],
  ['sinir_ilan_gun_bireysel', 'İlan / gün (bireysel)', 25, 1, 5000],
  ['sinir_ilan_gun_kurumsal', 'İlan / gün (kurumsal)', 300, 1, 50000],
  ['sinir_aktif_bireysel', 'Aynı anda yayında en fazla ilan (bireysel)', 15, 1, 100000],
  ['sinir_aktif_kurumsal', 'Aynı anda yayında en fazla ilan (kurumsal, paketsiz, başlangıç dönemi)', 1000, 1, 100000],
  // Burak 24.12.2026: Firmenpakete (lib/firmaPaket.js); Anzeigen je Paket stehen in Süper İlan › Fiyatlar
  ['firma_paket_acik', 'Paketsiz kurumsal hesaplar için düşük ilan sınırı: 1 açık, 0 kapalı. Açınca tüm kurumsal hesaplara haber verilir, sınır haber verme süresi sonunda başlar', 0, 0, 1],
  ['firma_paket_bekleme_gun', 'Düşük sınırdan kaç gün önce haber verilsin (sözleşmede en az 30)', 30, 30, 365],
  ['sinir_ucretsiz_kurumsal', 'Düşük sınır başlayınca paketsiz aynı anda yayında en fazla ilan (kurumsal)', 50, 1, 100000],
  ['firma_paket_sure_gun', 'Sınır aşılınca veya paket bitince ilanlar duraklatılmadan önceki süre (gün, sözleşmede en az 14)', 14, 14, 365],
  // Burak 24.12.2026: Startaktion für Firmenkonten mit Banner auf der Startseite (3 Monate je Konto, lib/firmaPaket.js)
  ['firma_aktion_acik', 'Kurumsal hesaplar için 3 ay ücretsiz ilan kampanyası ve ana sayfa bannerı: 1 açık, 0 kapalı. Kapatınca başlamış dönemler sürer', 0, 0, 1],
  ['firma_aktion_ilan', 'Kampanyada 3 ay boyunca aynı anda yayında en fazla ilan (yeni başlayan dönemler için)', 5000, 1, 100000],
  // Burak 23.12.2026: Jahresgrenze und Händler-Erkennung für Privatkonten (lib/ticari.js), Geschenk beim Wechsel (routes/firma.js)
  ['sinir_yil_bireysel', 'Son 12 ayda en fazla yeni ilan (bireysel)', 60, 1, 100000],
  ['ticari_acik', 'Ticari satış kontrolü (bireysel hesaplar): 1 açık, 0 kapalı', 1, 0, 1],
  ['ticari_pencere_gun', 'Ticari satış kontrolü: incelenen süre (gün)', 90, 7, 365],
  ['ticari_esik_sifir', 'Ticari işaret: “Sıfır” durumunda ilan sayısı', 10, 1, 100000],
  ['ticari_esik_ayni', 'Ticari işaret: aynı ürün için ilan sayısı', 3, 2, 100000],
  ['ticari_esik_adet', 'Ticari işaret: ilanlardaki toplam adet', 30, 1, 1000000],
  ['ticari_esik_satis', 'Ticari işaret: satılan toplam adet', 20, 1, 1000000],
  ['ticari_esik_foto', 'Ticari işaret: başka hesaplarla aynı fotoğrafı kullanan ilan sayısı', 3, 1, 100000],
  ['ticari_esik_sikayet', 'Ticari işaret: “ticari satış” bildiren farklı kişi sayısı', 3, 1, 100000],
  ['ticari_uyari_isaret', 'Kaç işarette kurumsal hesap önerilsin', 1, 1, 6],
  ['ticari_engel_isaret', 'Kaç işarette yeni ilan verme durdurulsun (öneriden sonra)', 2, 1, 6],
  ['ticari_bekleme_gun', 'Öneri ile durdurma arasında en az süre (gün)', 7, 0, 365],
  ['ticari_serbest_gun', 'Yönetici “bireysel” kararı verirse kontrol dışı süre (gün)', 365, 1, 3650],
  ['kurumsal_hediye_acik', 'Kurumsal hesaba geçişte 1 ay “Kurumsal Başlangıç” hediyesi (vergi numarası başına bir kez): 1 açık, 0 kapalı', 1, 0, 1],
  ['sinir_tekrar_gun', 'Benzer ilanı “farklı ürün” diye onaylama / gün', 5, 1, 1000],
  ['hiz_dakika', 'Hız kontrolü: süre (dakika)', 5, 1, 60],
  ['hiz_ilan_bireysel', 'Hız kontrolü: bu sürede ilan sayısı (bireysel) → otomatik duraklatma', 6, 2, 1000],
  ['hiz_ilan_kurumsal', 'Hız kontrolü: bu sürede ilan sayısı (kurumsal) → otomatik duraklatma', 25, 2, 1000],
  ['hiz_durak_saat', 'Otomatik duraklatma süresi (saat)', 24, 1, 720],
  // Google Play Integrity (lib/appKanit.js): 2 erst, wenn die App im Play Store liegt
  ['app_kanit_mod', 'Google Play uygulama doğrulaması: 0 kapalı, 1 izle, 2 zorunlu (yalnızca Play Store yayınından sonra)', 0, 0, 2],
];

const TUM_ANAHTAR = [...SIRKET_ANAHTAR, ...COK_DILLI.map(([k]) => k), ...LIMIT_ALANLAR.map(([k]) => k), ...FATURA_ALANLAR.map(([k]) => k), ...IPTAL_ALANLAR.map(([k]) => k), ...VITRIN_ALANLAR.map(([k]) => k), ...ILAN_SINIR_ALANLAR.map(([k]) => k), 'firma_paket_baslangic', 'firma_aktion_baslangic'];

function jsonOku(s) {
  try { const o = JSON.parse(s || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; }
}

/**
 * Prüft einen PATCH-Body. Liefert { yeni: {anahtar: deger} } oder { hata, alan }.
 * Nur bekannte Schlüssel; Steuerzeichen und spitze Klammern werden abgelehnt (Ausgabe im HTML).
 */
function dogrula(body) {
  const b = body && typeof body === 'object' ? body : {};
  const yeni = {};
  for (const [alan, ad, tur, max, zorunlu] of SIRKET_ALANLAR) {
    const k = 'sirket_' + alan;
    if (!(k in b)) continue;
    const v = String(b[k] ?? '').replace(/\s+/g, ' ').trim();
    if (!v) { if (zorunlu) return { hata: `${ad} boş bırakılamaz.`, alan: k }; yeni[k] = ''; continue; }
    if (v.length > max) return { hata: `${ad} en fazla ${max} karakter olabilir.`, alan: k };
    if (/[<>]/.test(v)) return { hata: `${ad}: < ve > kullanılamaz.`, alan: k };
    const h = KONTROL[tur](v);
    if (h) return { hata: `${ad}: ${h}`, alan: k };
    yeni[k] = v;
  }
  for (const [k, ad, max] of COK_DILLI) {
    if (!(k in b)) continue;
    const g = b[k] && typeof b[k] === 'object' ? b[k] : jsonOku(b[k]);
    const o = {};
    for (const d of DILLER) {
      const v = String(g[d] ?? '').replace(/\s+/g, ' ').trim();
      if (!v) continue;
      if (v.length > max) return { hata: `${ad} (${d.toUpperCase()}) en fazla ${max} karakter olabilir.`, alan: k };
      if (/[<>]/.test(v)) return { hata: `${ad} (${d.toUpperCase()}): < ve > kullanılamaz.`, alan: k };
      o[d] = v;
    }
    yeni[k] = JSON.stringify(o);
  }
  for (const [k, ad, , min, mx] of [...LIMIT_ALANLAR, ...FATURA_ALANLAR, ...IPTAL_ALANLAR, ...VITRIN_ALANLAR, ...ILAN_SINIR_ALANLAR]) {
    if (!(k in b)) continue;
    const s = String(b[k] ?? '').trim();
    const n = Number(s);
    if (!/^\d+$/.test(s) || n < min || n > mx) return { hata: `${ad}: ${min}–${mx} arasında bir tam sayı girin.`, alan: k };
    yeni[k] = String(n);
  }
  return { yeni };
}

// ── Lesen mit kurzem Zwischenspeicher (30 s) ─────────────────────────────────
let _onbellek = null, _zaman = 0;
async function oku(query) {
  if (_onbellek && Date.now() - _zaman < 30000) return _onbellek;
  const { rows } = await query('SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1)', [TUM_ANAHTAR]);
  const o = {}; for (const r of rows) o[r.anahtar] = r.deger;
  _onbellek = o; _zaman = Date.now();
  return o;
}
function onbellekSil() { _onbellek = null; }

/** Öffentlicher Teil: nur vorhandene Firmendaten-Schlüssel (fehlend = Rückfall im Frontend), Footer, SEO. */
function genel(o) {
  const sirket = {};
  for (const [alan] of SIRKET_ALANLAR) if (('sirket_' + alan) in o) sirket[alan] = o['sirket_' + alan];
  const dilli = (k) => { const j = jsonOku(o[k]); const r = {}; for (const d of DILLER) if (typeof j[d] === 'string' && j[d]) r[d] = j[d]; return r; };
  return { sirket, footer: { slogan: dilli('footer_slogan') }, seo: { baslik: dilli('seo_baslik'), aciklama: dilli('seo_aciklama') } };
}

/** Stundenbremse: { yeniGun, ilan, mesaj, konusma, teklif } mit Standardwerten. */
async function limitler(query) {
  let o = {};
  try { o = await oku(query); } catch { /* Standard */ }
  const w = (k) => { const L = LIMIT_ALANLAR.find((x) => x[0] === k); const n = parseInt(o[k], 10); return Number.isFinite(n) && n >= L[3] && n <= L[4] ? n : L[2]; };
  return { yeniGun: w('limit_yeni_gun'), ilan: w('limit_ilan_saat'), mesaj: w('limit_mesaj_saat'), konusma: w('limit_konusma_saat'), teklif: w('limit_teklif_saat'), kurumsalIlan: w('limit_kurumsal_ilan_saat') };
}

/** Rechnungs-Einstellungen: { tcknGrenze } mit Standardwert. */
async function faturaAyar(query) {
  let o = {};
  try { o = await oku(query); } catch { /* Standard */ }
  const [, , std, min, mx] = FATURA_ALANLAR[0];
  const n = parseInt(o.fatura_earsiv_tckn_grenze_tl, 10);
  return { tcknGrenze: Number.isFinite(n) && n >= min && n <= mx ? n : std };
}

/** Müşteri iptali: { acik, kesintiYuzde, saat } mit Standardwerten (Punkt 17). */
async function iptalAyar(query) {
  let o = {};
  try { o = await oku(query); } catch { /* Standard */ }
  const w = (k) => { const L = IPTAL_ALANLAR.find((x) => x[0] === k); const n = parseInt(o[k], 10); return Number.isFinite(n) && n >= L[3] && n <= L[4] ? n : L[2]; };
  return { acik: w('musteri_iptal_acik') === 1, kesintiYuzde: w('musteri_iptal_kesinti_yuzde'), saat: w('musteri_iptal_saat') };
}

/** Fix 35: Einstell-Grenzen und Stückzahl mit Standardwerten. */
async function ilanSinirAyar(query) {
  let o = {};
  try { o = await oku(query); } catch { /* Standard */ }
  const w = (k) => { const L = ILAN_SINIR_ALANLAR.find((x) => x[0] === k); const n = parseInt(o[k], 10); return Number.isFinite(n) && n >= L[3] && n <= L[4] ? n : L[2]; };
  return { stokBireysel: w('stok_max_bireysel'), stokKurumsal: w('stok_max_kurumsal'), saatBireysel: w('sinir_ilan_saat_bireysel'), saatKurumsal: w('sinir_ilan_saat_kurumsal'),
    gunBireysel: w('sinir_ilan_gun_bireysel'), gunKurumsal: w('sinir_ilan_gun_kurumsal'), aktifBireysel: w('sinir_aktif_bireysel'), aktifKurumsal: w('sinir_aktif_kurumsal'),
    tekrarGun: w('sinir_tekrar_gun'), hizDakika: w('hiz_dakika'), hizBireysel: w('hiz_ilan_bireysel'), hizKurumsal: w('hiz_ilan_kurumsal'), durakSaat: w('hiz_durak_saat'), appKanitMod: w('app_kanit_mod'),
    yilBireysel: w('sinir_yil_bireysel'), ticariAcik: w('ticari_acik') === 1, ticariGun: w('ticari_pencere_gun'), ticariUyari: w('ticari_uyari_isaret'), ticariEngel: w('ticari_engel_isaret'),
    ticariBekleme: w('ticari_bekleme_gun'), ticariSerbest: w('ticari_serbest_gun'), hediyeAcik: w('kurumsal_hediye_acik') === 1,
    paketAcik: w('firma_paket_acik') === 1, paketBekleme: w('firma_paket_bekleme_gun'), ucretsizKurumsal: w('sinir_ucretsiz_kurumsal'), paketSure: w('firma_paket_sure_gun'), paketBaslangic: o.firma_paket_baslangic || null,
    aktionAcik: w('firma_aktion_acik') === 1, aktionIlan: w('firma_aktion_ilan'), aktionBaslangic: o.firma_aktion_baslangic || null,
    ticariEsik: Object.fromEntries(['sifir', 'ayni', 'adet', 'satis', 'foto', 'sikayet'].map((k) => [k, w('ticari_esik_' + k)])) };
}

module.exports = { ILAN_SINIR_ALANLAR, ilanSinirAyar, VITRIN_ALANLAR, IPTAL_ALANLAR, iptalAyar, FATURA_ALANLAR, TCKN_GRENZE_STANDART, faturaAyar, DILLER, SIRKET_ALANLAR, SIRKET_ANAHTAR, COK_DILLI, LIMIT_ALANLAR, TUM_ANAHTAR, dogrula, oku, onbellekSil, genel, limitler, jsonOku };
