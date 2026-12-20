// ════════════════════════════════════════════════════════════════════════════
//  Fix 31 (Punkt 1, Burak 20.12.2026): Schlüssel für das allgemeine Anfragelimit.
//
//  - Angemeldet (gültiges API-Token, kaynak 'api'): Zählung je Nutzer-Id ('u:<id>').
//    Geräte hinter demselben Anschluss (WLAN, Mobilfunk-CGNAT) teilen sich so kein Limit mehr.
//  - Sonst: echte Besucher-IP ('ip:<adresse>'), siehe lib/olay.js istemciIp (CF-Connecting-IP über
//    nginx real_ip bzw. X-Real-IP nur vom lokalen Proxy).
//  - Das Token wird nur geprüft (Signatur, ohne DB). Ein ungültiges oder abgelaufenes Token zählt wie
//    ein Besucher ohne Anmeldung (IP), damit man mit Fantasie-Tokens das IP-Limit nicht umgeht.
//  - Testinstanz (KAPBENI_TEST_INSTANZ=1): Nutzer-Id + IP, weil jede Testdatei eine eigene Test-IP hat
//    (tests/_hilfe.js) und dieselben Testkonten in mehreren Dateien nacheinander benutzt.
// ════════════════════════════════════════════════════════════════════════════
const jwt = require('jsonwebtoken');

function nutzerId(req) {
  const h = req.headers && req.headers.authorization;
  if (!h || typeof h !== 'string' || !/^Bearer\s+/i.test(h)) return null;
  const token = h.replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 4096) return null;
  try {
    const d = jwt.verify(token, process.env.JWT_SECRET);
    if (!d || d.kaynak !== 'api' || d.id == null) return null;
    return String(d.id);
  } catch { return null; }
}

/** Schlüssel für express-rate-limit. ipSchluessel = (req) => Besucher-IP. */
function sinirSchluessel(req, ipSchluessel) {
  const ip = ipSchluessel(req);
  const id = nutzerId(req);
  if (!id) return 'ip:' + ip;
  return process.env.KAPBENI_TEST_INSTANZ === '1' ? `u:${id}|${ip}` : 'u:' + id;
}

module.exports = { sinirSchluessel, nutzerId };
