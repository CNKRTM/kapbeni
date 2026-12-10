// ════════════════════════════════════════════════════════════════════════════
//  YZ Cloud-Stufe (Paket E, Sammelliste 4 P17, Stufe 6 „nur wenn alles andere nichts findet“)
//
//  POST /api/yz/tani → Foto (verkleinert, ~1024 px) + optionale Handy-Hinweise → Claude (Bild verstehen,
//  Aufschriften lesen) mit der Taxonomie als zwischengespeichertem System-Prompt → festes JSON-Schema.
//  Der Server prüft die Antwort gegen die DB (Slug muss existieren, Merkmale nur bekannte Felder),
//  verbotene Produkte bekommen nie eine Kategorie, neue Unterkategorien laufen über lib/yzTaksonomi.
//  Das Foto wird NICHT gespeichert (nur im Arbeitsspeicher für den einen Aufruf).
//
//  An nur, wenn: ANTHROPIC_API_KEY gesetzt (Wert wird nie gelesen/ausgegeben, nur Form geprüft),
//  Admin › Entegrasyonlar › Claude nicht „disabled“, und Schalter yz_bulut_aktif = '1'
//  (Admin › YZ Kategori Önerileri; Standard aus – Kosten und KVKK entscheidet Burak).
//  Modell: site_ayarlari.yz_bulut_model (Standard claude-opus-5-5; Fix 10, 10.12.2026: Burak „bei Opus bleiben“),
//  effort low, kein Wiederholen.
// ════════════════════════════════════════════════════════════════════════════
const { query } = require('../db/pool');
const yz = require('./yzTaksonomi');
const entegrasyon = require('./entegrasyon');

// Fassung des Einwilligungstextes (SPA zeigt ihn, Server speichert die Fassung je Nutzer)
const ONAY_SURUM = '2026-12-07';
const ANAHTAR_VAR = () => /^sk-ant-/.test(process.env.ANTHROPIC_API_KEY || '');

/** Zustand der Cloud-Stufe (ohne Geheimnisse). */
async function durum(userId = null) {
  const a = await yz.ayarlar();
  let sebep = null;
  if (!ANAHTAR_VAR()) sebep = 'anahtar_yok';
  else {
    try { const e = await entegrasyon.ayar('claude'); if (e.mod === 'disabled') sebep = 'entegrasyon_kapali'; } catch { /* Standard live */ }
    if (!sebep && a.yz_bulut_aktif !== '1') sebep = 'admin_kapali';
  }
  const limit = Math.max(0, parseInt(a.yz_bulut_gunluk_limit || '5', 10) || 0);
  const out = { bulut: !sebep, sebep, gunluk_limit: limit, onay_surum: ONAY_SURUM, model: a.yz_bulut_model || 'claude-opus-5-5', ...(await metinDurum(userId)) };
  if (userId) {
    const [k, o] = await Promise.all([
      query('SELECT sayi FROM yz_bulut_kullanim WHERE user_id=$1 AND gun=CURRENT_DATE', [userId]),
      query('SELECT metin_surum FROM yz_bulut_onay WHERE user_id=$1', [userId]),
    ]);
    out.kalan = Math.max(0, limit - (k.rows[0]?.sayi || 0));
    out.onay = o.rows[0]?.metin_surum === ONAY_SURUM;
  }
  return out;
}

async function onayKaydet(userId) {
  await query(`INSERT INTO yz_bulut_onay(user_id, metin_surum) VALUES($1,$2)
               ON CONFLICT (user_id) DO UPDATE SET metin_surum=EXCLUDED.metin_surum, zaman=now()`, [userId, ONAY_SURUM]);
}

// Tageslimit je Nutzer + Monatsdeckel gesamt; zählt vor dem Aufruf (auch Fehlschläge kosten)
async function kontingentNehmen(userId) {
  const a = await yz.ayarlar();
  const limit = Math.max(0, parseInt(a.yz_bulut_gunluk_limit || '5', 10) || 0);
  const ay = Math.max(0, parseInt(a.yz_bulut_aylik_limit || '500', 10) || 0);
  const { rows: [m] } = await query("SELECT COALESCE(sum(sayi),0)::int n FROM yz_bulut_kullanim WHERE gun >= date_trunc('month', CURRENT_DATE)");
  if (m.n >= ay) return { ok: false, sebep: 'aylik_limit' };
  const { rows: [r] } = await query(`INSERT INTO yz_bulut_kullanim(user_id, gun, sayi) VALUES($1, CURRENT_DATE, 1)
      ON CONFLICT (user_id, gun) DO UPDATE SET sayi = yz_bulut_kullanim.sayi + 1 RETURNING sayi`, [userId]);
  if (r.sayi > limit) { await query('UPDATE yz_bulut_kullanim SET sayi=sayi-1 WHERE user_id=$1 AND gun=CURRENT_DATE', [userId]); return { ok: false, sebep: 'gunluk_limit' }; }
  return { ok: true, kalan: limit - r.sayi };
}

// Fix 8b K5 (10.12.2026): Erkennung zweistufig in lib/yzKategori (Produkt bestimmen → Kategorie,
// fehlende Kategorien mit Dublettenprüfung anlegen). Das Foto bleibt nur im Arbeitsspeicher.
async function tani({ foto, mediaType, ipuclari = {}, userId }) {
  return require('./yzKategori').tani({ bild: { data: foto, mediaType }, metin: ipuclari || {}, userId, kaynak: 'bulut' });
}

// Text-Erkennung (ohne Foto): Schalter yz_metin_aktif, Tageslimit yz_metin_gunluk_limit je Nutzer
async function metinDurum(userId = null) {
  const a = await yz.ayarlar();
  let sebep = null;
  if (!ANAHTAR_VAR()) sebep = 'anahtar_yok';
  else {
    try { const e = await entegrasyon.ayar('claude'); if (e.mod === 'disabled') sebep = 'entegrasyon_kapali'; } catch { /* Standard live */ }
    if (!sebep && a.yz_metin_aktif === '0') sebep = 'admin_kapali';
  }
  const limit = Math.max(0, parseInt(a.yz_metin_gunluk_limit || '20', 10) || 0);
  const out = { metin: !sebep, metin_sebep: sebep, metin_limit: limit };
  if (userId) {
    const { rows } = await query('SELECT sayi FROM yz_metin_kullanim WHERE user_id=$1 AND gun=CURRENT_DATE', [userId]);
    out.metin_kalan = Math.max(0, limit - (rows[0]?.sayi || 0));
  }
  return out;
}
async function metinKontingent(userId) {
  const { metin_limit: limit } = await metinDurum(null);
  const { rows: [r] } = await query(`INSERT INTO yz_metin_kullanim(user_id, gun, sayi) VALUES($1, CURRENT_DATE, 1)
      ON CONFLICT (user_id, gun) DO UPDATE SET sayi = yz_metin_kullanim.sayi + 1 RETURNING sayi`, [userId]);
  if (r.sayi > limit) { await query('UPDATE yz_metin_kullanim SET sayi=sayi-1 WHERE user_id=$1 AND gun=CURRENT_DATE', [userId]); return { ok: false }; }
  return { ok: true, kalan: limit - r.sayi };
}

module.exports = { durum, onayKaydet, kontingentNehmen, tani, metinDurum, metinKontingent, ONAY_SURUM, ANAHTAR_VAR };
