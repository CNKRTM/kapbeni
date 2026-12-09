// ════════════════════════════════════════════════════════════════════════════
//  Testhost test.kapbeni.com (09.12.2026, GO Burak): dieselbe VM, dieselbe App und
//  dieselbe Datenbank wie kapbeni.com, aber für automatische E2E-Tests der Agenten.
//  Unterschiede nur, wenn die Anfrage über test.kapbeni.com kommt:
//   - Turnstile mit den offiziellen Cloudflare-Testschlüsseln (lib/entegrasyon.js)
//   - Rücksprung nach der Zahlung und Links in Mails, die aus der Anfrage entstehen,
//     zeigen auf test.kapbeni.com (routes/odeme.js, routes/auth.js)
//
//  Entscheidend ist allein der Host-Header, den nginx setzt (proxy_set_header Host $host).
//  X-Forwarded-Host und Felder im Body werden bewusst NICHT gelesen, damit ein Client die
//  Test-Behandlung auf kapbeni.com nicht erzwingen kann. Wer test.kapbeni.com benutzt,
//  bekommt sie – das ist gewollt (der Host selbst ist der Schalter).
//  Voraussetzung: Cloudflare Tunnel reicht den Host unverändert durch (kein httpHostHeader
//  für test.kapbeni.com in /etc/cloudflared/config.yml).
// ════════════════════════════════════════════════════════════════════════════
const TEST_HOST = 'test.kapbeni.com';
const TEST_KOK = 'https://' + TEST_HOST;

/** Host der Anfrage (klein, ohne Port), nur aus dem Host-Header. */
function istekHost(req) {
  const h = String((req && req.headers && req.headers.host) || '').trim().toLowerCase();
  return h.replace(/:\d+$/, '');
}

/** true, wenn die Anfrage über test.kapbeni.com kam. */
function testHostMu(req) {
  return istekHost(req) === TEST_HOST;
}

/** Basisadresse für Links aus dieser Anfrage: test.kapbeni.com oder der übergebene Standard. */
function siteKok(req, standart) {
  return testHostMu(req) ? TEST_KOK : String(standart || 'https://kapbeni.com').replace(/\/+$/, '');
}

module.exports = { TEST_HOST, TEST_KOK, istekHost, testHostMu, siteKok };
