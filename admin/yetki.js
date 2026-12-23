// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin: Rollen, Rechte und Protokoll (Stufe C1, 07, 02.12.2026)
//
//  - Rechte kommen aus der DB (admin_roller / admin_rol_yetki), nicht aus dem Token:
//    eine Rollenänderung wirkt nach spätestens 30 s, ohne Neuanmeldung.
//  - Süper Admin hat im Code immer alles (kann nicht per Matrix ausgesperrt werden).
//  - Jede /admin/api-Route wird über ROUTEN einem Modul zugeordnet; GET = oku,
//    DELETE = sil, sonst duzenle. Eine Route, die hier fehlt, darf nur der Süper
//    Admin (fail closed) — so bleibt keine vergessene Route für alle offen.
//  - adminLog schreibt admin_log (nur INSERT). Auffangnetz: jede schreibende
//    Anfrage ohne eigenen Eintrag bekommt einen automatischen Eintrag.
// ════════════════════════════════════════════════════════════════════════════
const { AsyncLocalStorage } = require('async_hooks');
const als = new AsyncLocalStorage();

const MODULLER = [
  ['dashboard', 'Dashboard'], ['raporlar', 'Raporlar'], ['ilanlar', 'İlanlar'], ['musteriler', 'Müşteriler'],
  ['musteri_detay', 'Müşteri dosyası: zaman, IP & cihaz, belgeler, notlar, dışa aktar'],   // P5: Muhasebe sieht das nicht
  ['kimlik', 'Kimlik (T.C.)'], ['sikayetler', 'Şikayetler'], ['degerlendirmeler', 'Değerlendirmeler'], ['mesajlar', 'Riskli mesajlar'],
  ['destek', 'Destek'], ['kategoriler', 'Kategoriler'], ['vitrin', 'Vitrin / Slider'], ['paketler', 'Muhasebe'], ['finans', 'Finans (Sipariş, Ödeme, Fatura, İade)'],
  ['icerik', 'İçerik'], ['uygulama', 'Uygulama (sürüm, hatalar, istatistik, push)'], ['ayarlar', 'Sistem ayarları'], ['yedekleme', 'Yedekleme'], ['personel', 'Personel & Roller'], ['log', 'İşlem günlüğü'],
];
const MODUL_SET = new Set(MODULLER.map((m) => m[0]));
const AKSIYONLAR = ['oku', 'duzenle', 'sil'];

// Nur Anmeldung nötig, kein Modulrecht (Sitzung, Zähler werden je Recht gefiltert)
const FREI = new Set(['/ben', '/cikis', '/kilitle', '/aktivite', '/kilit-ac', '/sidebar-sayac', '/yetki-modulleri']);
// Reihenfolge zählt: spezielle Muster vor allgemeinen. [Muster, Modul, feste Aktion?]
// Fail closed: nur Süper Admin, unabhängig von der Rechte-Matrix (Yedekleme Y0/Y6).
const NUR_SUPER = [
  /^\/yedekleme\/geri-yukle\/secici\/uygula$/,
  /^\/yedekleme\/dosyalar\/plan\/onayla$/,
];
const ROUTEN = [
  [/^\/dashboard\/(servisler|metrics|loglar)/, 'ayarlar'],
  [/^\/dashboard(\/|$)/, 'dashboard'],
  [/^\/raporlar(\/|$)/, 'raporlar'],
  [/^\/ilanlar\/[^/]+\/(gizle|goster|sorun-yok)$/, 'ilanlar', 'duzenle'],
  [/^\/(ilanlar|ilanlar-yayin|arsiv|riskli-ilanlar)(\/|$)/, 'ilanlar'],
  // P5: sensible Teile der Kundenakte eigenes Modul (Muhasebe hat nur Kopf, Özet, İlanlar, Teklifler)
  [/^\/musteriler\/[^/]+\/disa-aktar$/, 'musteri_detay', 'oku'],
  [/^\/musteriler\/[^/]+\/(zaman|ip|belgeler|notlar|uyarilar|favoriler|engeller|sikayetler)(\/|$)/, 'musteri_detay'],
  // E2E2: Chat-Inhalte und Betrugssignale nur mit „mesajlar“, Bewertungen mit „degerlendirmeler“
  [/^\/musteriler\/[^/]+\/mesajlar$/, 'mesajlar', 'oku'],
  [/^\/musteriler\/[^/]+\/finans$/, 'finans', 'oku'],   // Fix-Paket 2: Geld-Seite der Kundenakte
  [/^\/musteriler\/[^/]+\/degerlendirmeler$/, 'degerlendirmeler', 'oku'],
  [/^\/(riskli-hesaplar|ticari-inceleme)(\/|$)/, 'mesajlar'],
  [/^\/moderasyon(\/|$)/, 'mesajlar'],   // 07.12.2026: Küfür-/Sexartikel-Sperre (Verstöße enthalten Nachrichtentexte)
  [/^\/(musteriler|musteri-no|kurumsal-bekleyenler|kurumsal-onayla|kurumsal-kontrol|belge)(\/|$)/, 'musteriler'],   // belge/dosya: Kurumsal-Belge (v1.63)
  [/^\/(kyc|kimlik)(\/|$)/, 'kimlik'],
  [/^\/ilan-sikayet(\/|$)/, 'sikayetler'],
  [/^\/degerlendirme(\/|$)/, 'degerlendirmeler'],
  [/^\/mesajlar(\/|$)/, 'mesajlar'],
  [/^\/(support-tickets|oneriler|geri-bildirimler)(\/|$)/, 'destek'],
  [/^\/(kategoriler|ozellik|secenek)(\/|$)/, 'kategoriler'],
  [/^\/yz(\/|$)/, 'kategoriler'],   // Paket E: YZ Taksonomi / Öneriler
  [/^\/(vitrin|slider)(\/|$)/, 'vitrin'],
  [/^\/(siparisler|odemeler|iyzico-durum)(\/|$)/, 'finans'],   // Etappe 1 Zahlung (07.12.2026)
  [/^\/(finans|faturalar|iadeler|kolaybi-durum)(\/|$)/, 'finans'],   // Etappe 2 (08.12.2026): Rechnung, İade, KolayBi
  [/^\/pdf-motoru(\/|$)/, 'ayarlar'],   // Etappe 2: PDF-Engine (Sistem)
  [/^\/(paketler|paket-kuponlari|abonelikler|vitaminler|super)(\/|$)/, 'paketler'],   // super: Sitzung 21 Süper İlan
  [/^\/(entegrasyonlar|whatsapp-ayar|medya|site-ayarlari)(\/|$)/, 'ayarlar'],   // site-ayarlari: Sosyal Medya & Ödeme
  [/^\/(personel|roller)(\/|$)/, 'personel'],
  [/^\/yedekleme(\/|$)/, 'yedekleme'],
  [/^\/(log|audit)(\/|$)/, 'log'],
  [/^\/icerik(\/|$)/, 'icerik'],
  [/^\/uygulama(\/|$)/, 'uygulama'],   // Paket D1: Admin-Gruppe UYGULAMA
  [/^\/islemler/, 'dashboard', 'oku'],   // nur noch 410 Gone, für jeden Admin gleich
];
function routeYetki(method, yol) {
  const p = yol.replace(/^\/admin\/api/, '') || '/';
  if (FREI.has(p)) return { frei: true };
  if (NUR_SUPER.some((re) => re.test(p))) return { modul: null, aksiyon: null, nurSuper: true };
  for (const [re, modul, fest] of ROUTEN) {
    if (re.test(p)) return { modul, aksiyon: fest || (method === 'GET' || method === 'HEAD' ? 'oku' : method === 'DELETE' ? 'sil' : 'duzenle') };
  }
  return { modul: null, aksiyon: null };   // unbekannt → nur Süper Admin
}

module.exports = function yetkiKur({ db, clientIp }) {
  const _cache = new Map();   // rol_id -> { at, kod, set }
  async function rolYetkileri(rolId, fallbackRol) {
    if (!rolId) return { kod: fallbackRol === 'super_admin' ? 'super_admin' : (fallbackRol || null), set: new Set() };
    const c = _cache.get(rolId); if (c && Date.now() - c.at < 30000) return c;
    const r = (await db.query('SELECT kod FROM admin_roller WHERE id=$1', [rolId])).rows[0];
    const y = (await db.query('SELECT modul, aksiyon FROM admin_rol_yetki WHERE rol_id=$1', [rolId])).rows;
    const v = { at: Date.now(), kod: r?.kod || null, set: new Set(y.map((x) => x.modul + ':' + x.aksiyon)) };
    _cache.set(rolId, v); return v;
  }
  const cacheLeeren = () => _cache.clear();
  const istSuper = (req) => req.admin?.rolKod === 'super_admin';
  const darf = (req, modul, aksiyon) => istSuper(req) || !!req.yetki?.set.has(modul + ':' + aksiyon);
  // Explizite Prüfung für einzelne Routen (zusätzlich zur Tabelle)
  const yetki = (modul, aksiyon) => (req, res, next) => darf(req, modul, aksiyon)
    ? (req.logModul = modul, req.logAksiyon = aksiyon, next())
    : res.status(403).json({ hata: 'Bu işlem için yetkiniz yok', modul, aksiyon });
  const yetkiListe = (req) => istSuper(req)
    ? MODULLER.flatMap(([m]) => AKSIYONLAR.map((a) => m + ':' + a)) : [...(req.yetki?.set || [])];

  // Geheimnisse nie ins Protokoll
  const GEHEIM_RE = /pass|sifre|token|secret|api_key|key|tc_no|hash|credential/i;
  // Fix 11 (N11): Date-Objekte als ISO-Text speichern – vorher landeten sie als {} im Protokoll
  // (Object.entries(Date) ist leer). Ungültige Daten werden null.
  function sauber(o) {
    if (o instanceof Date) return Number.isNaN(o.getTime()) ? null : o.toISOString();
    if (!o || typeof o !== 'object') return o ?? null;
    if (Array.isArray(o)) return o.slice(0, 50).map(sauber);
    const r = {};
    for (const [k, v] of Object.entries(o)) r[k] = GEHEIM_RE.test(k) ? '[gizli]' : (v && typeof v === 'object' ? sauber(v) : (typeof v === 'string' ? v.slice(0, 500) : v));
    return r;
  }
  async function adminLog(req, { olay, modul, aksiyon, hedefTip, hedefId, hedefOzet, onceki, sonraki, sebep, durumKodu } = {}) {
    try {
      req = req || als.getStore();
      if (req) req._geloggt = true;
      await db.query(`INSERT INTO admin_log(admin_id,oturum_id,modul,aksiyon,olay,hedef_tip,hedef_id,hedef_ozet,onceki,sonraki,sebep,yontem,yol,durum_kodu,ip,user_agent)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [req?.admin?.id || null, req?.oturum?.id || null, modul || req?.logModul || null, aksiyon || req?.logAksiyon || null,
          String(olay || 'islem').slice(0, 100), hedefTip || null, hedefId != null ? String(hedefId).slice(0, 200) : null,
          hedefOzet ? String(hedefOzet).slice(0, 200) : null,
          onceki ? JSON.stringify(sauber(onceki)) : null, sonraki ? JSON.stringify(sauber(sonraki)) : null,
          sebep ? String(sebep).slice(0, 1000) : null, req?.method || null,
          req ? String(req.originalUrl || '').split('?')[0].slice(0, 200) : null, durumKodu || null,
          req ? String(clientIp(req)).slice(0, 45) : null, req ? String(req.headers?.['user-agent'] || '').slice(0, 400) : null]);
    } catch (e) { console.error('[admin_log]', e.message); }   // blockiert die Aktion nie
  }

  // Wird von adminAuth nach erfolgreicher Sitzungsprüfung aufgerufen.
  const AUFFANG_AUS = new Set(['/aktivite', '/kilitle', '/kilit-ac', '/cikis']);
  async function pruefen(req, res, next) {
    const a = (await db.query('SELECT rol, rol_id, aktif FROM admin_users WHERE id=$1', [req.admin.id])).rows[0] || {};
    req.yetki = await rolYetkileri(a.rol_id, a.rol);
    req.admin.rolKod = req.yetki.kod; req.admin.rolId = a.rol_id;
    const yol = req.originalUrl.split('?')[0].replace(/\/+$/, '');
    const ry = routeYetki(req.method, yol);
    if (!ry.frei) {
      if (!ry.modul && !istSuper(req)) {
        console.warn('[yetki] Route ohne Zuordnung:', req.method, yol);
        return res.status(403).json({ hata: 'Bu işlem için yetkiniz yok' });
      }
      if (ry.modul && !darf(req, ry.modul, ry.aksiyon)) {
        // Abgewiesene schreibende Versuche ins Protokoll (Lesen nicht, sonst flutet die Sidebar das Log)
        if (!['GET', 'HEAD'].includes(req.method)) adminLog(req, { olay: 'yetki.red', modul: ry.modul, aksiyon: ry.aksiyon, durumKodu: 403 });
        return res.status(403).json({ hata: 'Bu işlem için yetkiniz yok', modul: ry.modul, aksiyon: ry.aksiyon });
      }
      req.logModul = ry.modul; req.logAksiyon = ry.aksiyon;
    }
    // Auffangnetz: schreibende Anfrage ohne eigenen Protokolleintrag → Auto-Eintrag
    const kurz = yol.replace(/^\/admin\/api/, '');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !AUFFANG_AUS.has(kurz)) {
      res.on('finish', () => { if (!req._geloggt) adminLog(req, { olay: 'http', durumKodu: res.statusCode }); });
    }
    als.run(req, next);
  }

  return { pruefen, rolYetkileri, cacheLeeren, darf, yetki, yetkiListe, adminLog, istSuper, als, MODULLER, AKSIYONLAR, MODUL_SET };
};
module.exports.routeYetki = routeYetki;
module.exports.MODULLER = MODULLER;
