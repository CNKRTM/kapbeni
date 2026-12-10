// ════════════════════════════════════════════════════════════════════════════
//  Login-Link aus der Mail (Süper-Sammelkasse, Sitzung 24, 07.12.2026, GO Burak).
//
//  Der Knopf in der Mail führt ohne Passwort in das eigene Konto – aber nur bis İlanlarım
//  und Kasse. Regeln:
//   - Token 32 Byte (base64url), in der DB nur sha256 (giris_baglantilari.token_hash).
//   - Einmal gültig (atomares UPDATE … WHERE kullanildi_at IS NULL), 30 Minuten, Zweck 'super_kasse',
//     an den Nutzer gebunden.
//   - Einlösen liefert ein EIGENES Sitzungs-Token (JWT mit kapsam='super_kasse', 2 h), signiert mit
//     einem abgeleiteten Schlüssel. Alle anderen jwt.verify-Stellen (optionale Nutzer in ilanlar,
//     destek, yz, mobile, canli …) kennen diesen Schlüssel nicht → dort gilt der Besucher als anonym.
//   - middleware/auth.js lässt ein solches Token nur auf die Routen in IZINLI durch. Passwort,
//     E-Mail, T.C., Konto löschen, Auszahlungen/Banka, Nachrichten usw. → 403 „normal giriş gerekli“.
//   - Jede Anforderung, Einlösung, jeder Fehlversuch und jede gesperrte Aktion → giris_baglanti_log.
//   - Rate-Limits: Anfordern aus der App 3 je Stunde und Nutzer (DB), Einlösen 10 je 15 min und IP
//     (index.js), gesperrte Aktionen werden je Sitzung und Pfad nur einmal protokolliert.
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { query, pool } = require('../db/pool');

const AMAC = 'super_kasse';
const GECERLILIK_DK = 30;
const OTURUM_SURE = '2h';
const APP_LIMIT_SAAT = 3;

const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
/** Abgeleiteter Schlüssel nur für Link-Sitzungen (nie JWT_SECRET selbst). */
const kapsamSecret = () => crypto.createHmac('sha256', String(process.env.JWT_SECRET || '')).update('kapbeni-giris-baglantisi-super-kasse-v1').digest('hex');

// Erlaubte Routen mit Link-Sitzung: [Methode, Pfad-Regex auf req.originalUrl ohne Query]
// Nur İlanlarım-Ansicht, Süper-Auswahl und Kasse/Zahlung (Nacharbeit 07.12.2026), keine Bestellübersicht
// (siparislerim). GET /odeme/siparis/KB-… bleibt für die Ergebnisanzeige nach der Zahlung.
// Fix 13 (10.12.2026): kontingent-kullan freigegeben – Einlösen eines (Admin-)Kontingents kostet nichts und
// ist damit gleichwertig zur 0-TL-Aktion, die über /super/siparis schon erlaubt war.
const IZINLI = [
  ['GET', /^\/api\/auth\/ben\/?$/],
  ['GET', /^\/api\/ilanlar\/benim(\/arsiv)?\/?$/],
  ['GET', /^\/api\/super\/(benim|onizleme)\/?$/],
  ['POST', /^\/api\/super\/(sepet-onizleme|sepet-siparis|siparis|kontingent-kullan)\/?$/],
  ['GET', /^\/api\/odeme\/(config|fatura-bilgisi)\/?$/],
  ['GET', /^\/api\/odeme\/siparis\/KB-\d{6,}\/?$/],
];
function izinliMi(method, url) {
  const p = String(url || '').split('?')[0];
  const m = String(method || '').toUpperCase();
  return IZINLI.some(([mm, re]) => (mm === m || (mm === 'GET' && m === 'HEAD')) && re.test(p));
}

async function log(olay, { baglantiId = null, userId = null, ip = null, ua = null, detay = {} } = {}) {
  try {
    await query('INSERT INTO giris_baglanti_log (baglanti_id, user_id, olay, ip, user_agent, detay) VALUES ($1,$2,$3,$4,$5,$6)',
      [baglantiId, userId, olay, ip ? String(ip).slice(0, 64) : null, ua ? String(ua).slice(0, 300) : null, detay]);
  } catch (e) { console.error('[giris-baglantisi] log', olay, e.message); }
}

/** Anforderungen aus der App in der letzten Stunde (Rate-Limit). */
async function appLimitAsildi(userId) {
  const { rows } = await query(`SELECT count(*)::int n FROM giris_baglantilari WHERE user_id=$1 AND kaynak='app' AND created_at > now() - interval '1 hour'`, [userId]);
  return rows[0].n >= APP_LIMIT_SAAT;
}

/** Neuen Link anlegen → { token, id, son_kullanma }. Der Klartext-Token geht nur in die Mail. */
async function olustur(userId, { kaynak, ilanId = null, ip = null } = {}) {
  const token = crypto.randomBytes(32).toString('base64url');
  const { rows: [r] } = await query(`INSERT INTO giris_baglantilari (user_id, amac, token_hash, ilan_id, kaynak, istek_ip, son_kullanma)
     VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(mins => $7)) RETURNING id, son_kullanma`,
  [userId, AMAC, hash(token), ilanId, kaynak, ip ? String(ip).slice(0, 64) : null, GECERLILIK_DK]);
  await log('istendi', { baglantiId: r.id, userId, ip, detay: { kaynak, ilan_id: ilanId } });
  return { token, id: r.id, son_kullanma: r.son_kullanma };
}

/**
 * Link einlösen. → { ok:true, user, baglanti, oturumToken } oder { ok:false, durum: 'gecersiz'|'suresi_doldu'|'kullanildi'|'hesap' }
 */
async function kullan(token, { ip = null, ua = null } = {}) {
  const t = String(token || '').trim();
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(t)) { await log('gecersiz', { ip, ua, detay: { sebep: 'bicim' } }); return { ok: false, durum: 'gecersiz' }; }
  const h = hash(t);
  const { rows: [b] } = await query(`UPDATE giris_baglantilari SET kullanildi_at=now(), kullanim_ip=$2, kullanim_ua=$3
      WHERE token_hash=$1 AND amac=$4 AND kullanildi_at IS NULL AND son_kullanma > now() RETURNING *`,
  [h, ip ? String(ip).slice(0, 64) : null, ua ? String(ua).slice(0, 300) : null, AMAC]);
  if (!b) {
    const { rows: [x] } = await query('SELECT id, user_id, kullanildi_at, son_kullanma FROM giris_baglantilari WHERE token_hash=$1', [h]);
    const durum = !x ? 'gecersiz' : x.kullanildi_at ? 'kullanildi' : 'suresi_doldu';
    await log(durum === 'kullanildi' ? 'tekrar' : durum, { baglantiId: x?.id || null, userId: x?.user_id || null, ip, ua });
    return { ok: false, durum };
  }
  const { rows: [u] } = await query(`SELECT id, uuid, rol, token_version, durum, silindi_at, email FROM users WHERE id=$1`, [b.user_id]);
  if (!u || u.durum !== 'aktif' || u.silindi_at) {
    await log('hesap', { baglantiId: b.id, userId: b.user_id, ip, ua, detay: { durum: u?.durum || null } });
    return { ok: false, durum: 'hesap' };
  }
  const oturumToken = jwt.sign({ id: u.id, uuid: u.uuid, rol: u.rol, kaynak: 'api', tv: u.token_version || 0, kapsam: AMAC, bid: b.id },
    kapsamSecret(), { expiresIn: OTURUM_SURE });
  await log('kullanildi', { baglantiId: b.id, userId: u.id, ip, ua });
  let ilanUuid = null;
  if (b.ilan_id) ilanUuid = (await query('SELECT uuid FROM ilanlar WHERE id=$1 AND user_id=$2', [b.ilan_id, u.id])).rows[0]?.uuid || null;
  return { ok: true, user: u, baglanti: b, oturumToken, ilanUuid: ilanUuid ? String(ilanUuid) : null };
}

/** Link-Sitzungs-Token prüfen (nur Middleware). Wirft bei ungültig. */
function oturumDogrula(token) {
  const d = jwt.verify(token, kapsamSecret());
  if (d.kapsam !== AMAC) throw new Error('kapsam');
  return d;
}

// Gesperrte Aktionen: je Sitzung (bid) und Pfad nur einmal protokollieren (kein Log-Fluten)
const gemeldet = new Map();
async function engellendi(req, d) {
  const p = `${req.method} ${String(req.originalUrl || '').split('?')[0]}`.slice(0, 200);
  const k = `${d.bid}|${p}`;
  if (gemeldet.has(k)) return;
  gemeldet.set(k, Date.now());
  if (gemeldet.size > 5000) for (const [kk, z] of gemeldet) if (Date.now() - z > 3 * 36e5) gemeldet.delete(kk);
  let ip = null;
  try { ip = require('./olay').istemciIp(req); } catch { /* egal */ }
  await log('engellendi', { baglantiId: d.bid || null, userId: d.id || null, ip, ua: req.headers['user-agent'], detay: { yol: p } });
}

/** Link zur Seite İlanlarım mit Vorauswahl und Login-Token (Hash-Route, Token geht nicht in Server-Logs). */
function linkUrl(site, token, ilanUuid = null) {
  return `${site}/#/panel/ilanlarim?super=1${ilanUuid ? `&ilan=${encodeURIComponent(ilanUuid)}` : ''}${token ? `&gb=${encodeURIComponent(token)}` : ''}`;
}

/** E-Mail für Antworten maskieren (b***@c***.com). */
function epostaMaske(e) {
  const [a, d] = String(e || '').split('@');
  if (!a || !d) return '';
  const [dn, ...rest] = d.split('.');
  return `${a[0]}***@${dn ? dn[0] : ''}***.${rest.join('.') || ''}`;
}

module.exports = { AMAC, GECERLILIK_DK, APP_LIMIT_SAAT, hash, izinliMi, log, appLimitAsildi, olustur, kullan, oturumDogrula, engellendi, linkUrl, epostaMaske, kapsamSecret, pool };
