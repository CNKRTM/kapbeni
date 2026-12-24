// ════════════════════════════════════════════════════════════════════════════
//  Kimlik-Pflicht für Käufer und Verkäufer (Paket 26-K, Burak 08.12.2026).
//
//  Ohne geprüfte Kimlik (users.tc_dogrulama_durumu='dogrulandi') sind nur erlaubt:
//  Konto mit GSM-OTP, stöbern, suchen, İlan ansehen, Rechtstexte, Destek und der
//  Kimlik-Ablauf selbst. Alles, was etwas veröffentlicht, hochlädt, Kontakt aufnimmt
//  oder bezahlt, wird HIER zentral serverseitig gesperrt (403, kod KIMLIK_GEREKLI).
//
//  Eine Stelle statt Prüfungen in jeder Route: die Schranke hängt in index.js vor allen
//  Routern unter /api und greift nur bei den Regeln unten (Methode + Pfad). Löschen,
//  Abmelden, Ausblenden, Favori entfernen usw. bleiben erlaubt (Aufräumen, KVKK).
//  Notschalter: TC_DOGRULAMA_MODU=kapali (services/tcDogrulama.zorunlu) schaltet die Pflicht ab.
//  Admins (rol='admin') sind ausgenommen. Ohne Token entscheidet die Route selbst (401).
// ════════════════════════════════════════════════════════════════════════════
const KOD = 'KIMLIK_GEREKLI';

// [Methode, Pfad-Regex relativ zu /api]
const KURALLAR = [
  // İlan anlegen, bearbeiten, wieder veröffentlichen, verlängern, Preis ändern, KI-Hilfen
  ['POST', /^\/ilanlar\/?$/],
  ['PUT', /^\/ilanlar\/[^/]+\/?$/],
  ['PUT', /^\/ilanlar\/[^/]+\/(satildi|yeniden|alici-vazgecti)\/?$/],
  ['POST', /^\/ilanlar\/[^/]+\/uzat\/?$/],
  ['PATCH', /^\/ilanlar\/[^/]+\/(fiyat|stok)\/?$/],
  ['POST', /^\/ilanlar\/ai\//],
  ['POST', /^\/ilanlar\/[^/]+\/takip\/?$/],
  // Uploads: KI-Erkennung (Foto), HEIC-Umwandlung, Profilbild, Belge
  ['POST', /^\/yz\/(tani|donustur|ogren|onay)\/?$/],
  ['POST', /^\/users\/avatar\/?$/],
  ['POST', /^\/isletme\/belge\//],
  ['POST', /^\/firma\/(gecis|itiraz)\/?$/],
  ['POST', /^\/magaza\/(aktarim|anahtar)(\/|$)/],
  // Mesaj, Teklif
  ['POST', /^\/mesajlar\//],
  ['POST', /^\/teklifler(\/|$)/],
  ['PUT', /^\/teklifler\//],
  // Favori, Takip, Arama kaydet
  ['POST', /^\/favoriler\/[^/]+\/?$/],
  ['POST', /^\/agim\/takip\//],
  ['POST', /^\/kayitli-aramalar\/?$/],
  // Süper, Paketler, Kupon, Zahlungen, Kredi, Abonelik, Vitamin, Kazanç
  ['POST', /^\/super\/(siparis|kurumsal-siparis|sepet-onizleme|sepet-siparis|baglanti-iste|kontingent-kullan)\/?$/],
  ['POST', /^\/sepet\/?$/],
  ['POST', /^\/odeme\/paket\/baslat\/?$/],
  ['POST', /^\/krediler\/satin-al\/?$/],
  ['POST', /^\/kuponlar\/?$/],
  ['POST', /^\/vitaminler\/satin-al\/?$/],
  ['POST', /^\/abonelik\/satin-al\/?$/],
  ['POST', /^\/odul-avcisi\/ac\/?$/],
  ['PUT', /^\/kazanim\/iban\/?$/],
  ['POST', /^\/kazanim\/cek\/?$/],
  // Değerlendirme, Şikayet (Melden ohne Kimlik: offen, Burak – vorerst mit Kimlik)
  ['POST', /^\/degerlendirme(\/|$)/],
  ['POST', /^\/sikayet\/?$/],
];

// Hinweis in 7 Sprachen (sachlich, ohne Sicherheits-/Garantieversprechen). TR ist zugleich Schlüssel der SPA (t()).
const MESAJ = {
  tr: "Kap Beni'de işlem yapmak için kimlik doğrulaması gereklidir. Kimliğini doğruladıktan sonra devam edebilirsin.",
  de: 'Für Aktionen bei Kap Beni ist eine Identitätsprüfung erforderlich. Nach der Prüfung kannst du fortfahren.',
  en: 'Identity verification is required to take actions on Kap Beni. Once your identity is verified, you can continue.',
  ar: 'يلزم التحقق من الهوية لإجراء العمليات على Kap Beni. بعد التحقق من هويتك يمكنك المتابعة.',
  ru: 'Для действий на Kap Beni требуется подтверждение личности. После подтверждения вы сможете продолжить.',
  uk: 'Для дій на Kap Beni потрібне підтвердження особи. Після підтвердження ви зможете продовжити.',
  az: "Kap Beni-də əməliyyat etmək üçün şəxsiyyətin təsdiqlənməsi tələb olunur. Şəxsiyyətini təsdiqlədikdən sonra davam edə bilərsən.",
};
const DILLER = Object.keys(MESAJ);

/** Sprache aus X-Kb-Dil (SPA/App), sonst Accept-Language, Rückfall TR. */
function dilSec(req) {
  const roh = [req.get && req.get('x-kb-dil'), req.get && req.get('accept-language')];
  for (const r of roh) {
    const d = String(r || '').trim().toLowerCase().slice(0, 2);
    if (DILLER.includes(d)) return d;
  }
  return 'tr';
}

function kuralVar(method, yol) {
  return KURALLAR.some(([m, re]) => m === method && re.test(yol));
}

/** 403-Antwort (auch von Routen nutzbar). */
function engelle(req, res) {
  const dil = dilSec(req);
  return res.status(403).json({ hata: MESAJ.tr, mesaj: MESAJ[dil], dil, kod: KOD, kimlik_gerekli: true });
}

/** Express-Middleware, gemountet auf /api (req.path ist relativ zu /api). */
function kapi(req, res, next) {
  try {
    if (!kuralVar(req.method, req.path)) return next();
    if (!require('../services/tcDogrulama').zorunlu()) return next();
    if (!req.headers.authorization) return next(); // Route antwortet selbst mit 401
    const { authMiddleware } = require('../middleware/auth');
    // authMiddleware setzt req.user oder antwortet selbst (401/403) – dann ist hier Schluss
    return authMiddleware(req, res, () => {
      const u = req.user;
      if (u && u.rol === 'admin') return next();
      if (u && u.tc_dogrulama_durumu === 'dogrulandi') return next();
      return engelle(req, res);
    });
  } catch (e) { return next(e); }
}

const BELGE_ETIKET = { tc_kimlik: 'T.C. kimlik kartı', yabanci_kimlik: 'Yabancı kimlik kartı', pasaport: 'Pasaport', kimlik_karti: 'Kimlik kartı (yabancı ülke)' };
const YONTEM_ETIKET = { nfc_yuz: 'NFC çip + canlılık + yüz eşleşmesi (uygulama)', test: 'Test hesabı (admin)', algoritma: 'Yalnız numara girildi (doğrulama yok)', kapali: 'Zorunluluk kapalı' };

/**
 * Drei Häkchen für die Admin-Kundenakte: Kimlik, GSM, VKN (nur Kurumsal) – mit Dokumenttyp und Prüfweg.
 * u = vollständige users-Zeile. Keine Hashes/Nummern im Ergebnis.
 */
function dogrulamaOzeti(u) {
  const kimlikOk = u.tc_dogrulama_durumu === 'dogrulandi';
  // Altbestand vor 26-K ohne Dokumenttyp: über den App-Weg geprüft = türkische Karte (bis dahin nur TR-CSCA)
  const belge = u.kimlik_belge_turu || (kimlikOk && u.tc_dogrulama_yontemi === 'nfc_yuz' ? 'tc_kimlik' : null);
  const gsmOk = require('../routes/gsm').smsDogrulandi(u);
  const vkn = require('./kurumsal').vknDurumu(u);
  return {
    kimlik: { ok: kimlikOk, durum: u.tc_dogrulama_durumu || 'yok', belge_turu: belge, belge_etiket: belge ? BELGE_ETIKET[belge] : null,
      belge_ulke: u.kimlik_belge_ulke || (belge === 'tc_kimlik' ? 'TUR' : null), no_turu: u.kimlik_no_turu || (belge === 'tc_kimlik' ? 'tckn' : null),
      yontem: u.tc_dogrulama_yontemi || null, yontem_etiket: YONTEM_ETIKET[u.tc_dogrulama_yontemi] || u.tc_dogrulama_yontemi || null,
      zaman: kimlikOk ? (u.kimlik_kontrol_zamani || u.tc_dogrulama_zamani || null) : null },
    gsm: { ok: gsmOk, zaman: gsmOk ? u.telefon_dogrulama_zamani : null },
    vkn: { gerekli: vkn.gerekli, ok: vkn.ok, durum: vkn.durum, yontem: vkn.yontem },
  };
}

module.exports = { kapi, engelle, kuralVar, dilSec, dogrulamaOzeti, MESAJ, KOD, KURALLAR, BELGE_ETIKET };
