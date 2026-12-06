// ════════════════════════════════════════════════════════════════════════════
//  Kargo-Firmen für den Austausch der Takip-Nummer im Chat (Sammelliste 3, Punkt 2,
//  Burak 06.12.2026). Kap Beni bietet KEINE Sendungsverfolgung: keine Statusabfrage,
//  keine Anbindung an Kargo-APIs. Gespeichert werden nur Firma + Nummer; der Link führt
//  auf die offizielle Takip-Seite der Firma.
//  `takip` = offizielle Seite; `derin` = Adresse mit {no}, nur wenn belegt ist, dass die
//  Seite die Nummer aus der Adresse übernimmt (sonst kopiert der Käufer die Nummer).
//  Quellen geprüft am 06.12.2026 (Recherche Sitzung 18). Logos bewusst nicht (Markenregeln).
// ════════════════════════════════════════════════════════════════════════════

const FIRMALAR = require('./kargoFirmalari.json');

const KODLAR = new Map(FIRMALAR.map((f) => [f.kod, f]));

/** Liste für die Oberfläche (ohne interne Felder). */
function liste() {
  return FIRMALAR.map(({ kod, ad, takip, derin }) => ({ kod, ad, takip, derin: derin || null }));
}

function bul(kod) {
  return KODLAR.get(String(kod || '').trim()) || null;
}

/** Leerzeichen raus; erlaubt Buchstaben, Ziffern, Bindestrich, 6–40 Zeichen. */
function noTemizle(no) {
  const s = String(no || '').replace(/\s+/g, '').toUpperCase();
  return /^[A-Z0-9-]{6,40}$/.test(s) ? s : null;
}

/** Lesbarer Text der Nachricht (Liste/Benachrichtigung, Rückfall ohne Kartenansicht). */
function metin(satici, firma, no) {
  return `Satıcı: ${satici}, kargonuzu ${firma.ad} ile gönderdi. Gönderinizi bu takip numarasıyla izleyebilirsiniz: ${no}. ` +
    'Kap Beni gönderi takibi yapmaz; gönderinin durumu kargo firmasının sayfasında görüntülenir.';
}

module.exports = { liste, bul, noTemizle, metin, FIRMALAR };
