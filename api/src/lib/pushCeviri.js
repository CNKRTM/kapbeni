// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 9 (G7, 10.12.2026): Push-Texte ohne eigene Vorlage in der Sprache des Empfängers.
//
//  Viele Ereignisse (Teklif kabul/red/karşı, Değerlendirme, Satış, Kargo/Banka im Chat, Kimlik-Bekleme,
//  Kayıtlı arama …) schicken ihren Push mit dem türkischen Bildirim-Text. Die SPA übersetzt genau diese
//  Texte schon beim Anzeigen (Kapbeni_Prod/src/src/lib/bildirimMetin.ts: VORLAGEN + i18n/<dil>/bildirim.ts).
//  Damit es nur EINE Quelle für die Übersetzungen gibt, liest dieser Helfer dieselben Dateien beim ersten
//  Aufruf (reiner Text-Parser, kein eval) und setzt die Werte wieder ein – wie bildirimCevir() in der SPA:
//   - feste Vorlage erkannt → Text der Empfängersprache, Werte (Name, İlan-Titel) unverändert,
//     nur die festen Platzhalterwörter („Bir kullanıcı“, „Satıcı“ …) übersetzt;
//   - Beträge nach Sprache (pushMetin.tlNachSprache), in AR Werte/Kennungen isoliert (FSI/LRI … PDI);
//   - keine Vorlage (Freitext, Admin-Text, Chat-Nachricht) → Text bleibt wie er ist (Türkisch = Rückfall).
//  Fehlen die Dateien (z. B. reiner API-Container ohne SPA-Quelle), bleibt alles Türkisch – wirft nie.
// ════════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');
const pushMetin = require('./pushMetin');

const SRC = process.env.KAPBENI_SPA_SRC || path.join(__dirname, '..', '..', '..', 'Kapbeni_Prod', 'src', 'src');
const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
const PARAM_WOERTER = new Set(['Bir kullanıcı', 'Satıcı', 'Alıcı', 'satıcıyı', 'alıcıyı', 'Filtre araması']);
const FSI = '⁨', PDI = '⁩', LRI = '⁦';

// Doppelt gequotete JS-/JSON-Strings ("…" mit \" und \\) aus einem Quelltextabschnitt holen
const STR_RE = /"((?:[^"\\\n]|\\.)*)"/g;
const strLesen = (roh) => { try { return JSON.parse('"' + roh + '"'); } catch { return null; } };

let _cache = null;   // { muster: [{ vorlage, re, namen }], woerter: { de: Map } }

/** Vorlagen aus bildirimMetin.ts (Array VORLAGEN). */
function vorlagenLesen(text) {
  const a = text.indexOf('VORLAGEN');
  if (a < 0) return [];
  const start = text.indexOf('[', a), ende = text.indexOf('\n]', start);
  if (start < 0 || ende < 0) return [];
  const teil = text.slice(start, ende).split('\n').filter((z) => !z.trim().startsWith('//')).join('\n');
  const liste = [];
  for (const m of teil.matchAll(STR_RE)) { const s = strLesen(m[1]); if (s) liste.push(s); }
  return liste;
}

/** Wörterbuch aus i18n/<dil>/bildirim.ts: Zeilen "schlüssel": "wert", */
function woerterLesen(text) {
  const map = new Map();
  for (const z of text.split('\n')) {
    const m = /^\s*"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,?\s*$/.exec(z);
    if (!m) continue;
    const k = strLesen(m[1]), v = strLesen(m[2]);
    if (k != null && v != null) map.set(k, v);
  }
  return map;
}

/** Vorlage → verankerter Ausdruck; {name} wird zu einer Gruppe (wie vorlageMuster in der SPA). */
function vorlageMuster(vorlage) {
  const namen = [];
  const quelle = vorlage.split(/(\{\w+\})/).map((x) => {
    const m = /^\{(\w+)\}$/.exec(x);
    if (m) { namen.push(m[1]); return '([\\s\\S]+?)'; }
    return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('');
  return { vorlage, re: new RegExp('^' + quelle + '$'), namen };
}

function laden() {
  if (_cache) return _cache;
  const c = { muster: [], woerter: {} };
  try {
    const v = vorlagenLesen(fs.readFileSync(path.join(SRC, 'lib', 'bildirimMetin.ts'), 'utf8'));
    // Längere (spezifischere) Vorlagen zuerst
    c.muster = [...v].sort((a, b) => b.length - a.length).map(vorlageMuster);
    for (const d of DILLER) {
      try { c.woerter[d] = woerterLesen(fs.readFileSync(path.join(SRC, 'i18n', d, 'bildirim.ts'), 'utf8')); }
      catch { c.woerter[d] = new Map(); }
    }
  } catch (e) { console.warn('[pushCeviri] Vorlagen nicht gelesen:', e.message); }
  _cache = c;
  return c;
}

const doldur = (s, p) => s.replace(/\{(\w+)\}/g, (g, k) => (k in p ? p[k] : g));
// Altbestand „…“ → "…" (wie anfuehrungNormal in lib/bidi.ts)
const anfuehrungNormal = (t) => t.replace(/„([^“”„]*)[“”]/g, '"$1"');

/** Türkischen Bildirim-Text in die Sprache dil bringen. Ohne Treffer: unverändert (Türkisch). */
function cevir(text, dil) {
  if (text == null || text === '') return text;
  const d = pushMetin.dilNorm(dil);
  const s = anfuehrungNormal(String(text));
  if (d === 'tr') return pushMetin.tlNachSprache(s, 'tr');
  const c = laden();
  const w = c.woerter[d];
  if (!w || !w.size) return text;
  for (const m of c.muster) {
    const r = m.re.exec(s);
    if (!r) continue;
    const ziel = w.get(m.vorlage);
    if (!ziel) return text;   // Vorlage ohne Übersetzung → Türkisch lassen (Test prüft Vollständigkeit)
    const p = {};
    m.namen.forEach((n, i) => {
      const wert = r[i + 1];
      if (PARAM_WOERTER.has(wert)) { p[n] = w.get(wert) || wert; return; }
      const mitBetrag = pushMetin.tlNachSprache(wert, d);
      // AR: eingesetzte Werte als eigene Einheit (Beträge sind schon LTR-isoliert)
      p[n] = d === 'ar' && mitBetrag && !mitBetrag.startsWith(LRI) && !mitBetrag.startsWith(FSI) ? FSI + mitBetrag + PDI : mitBetrag;
    });
    return pushMetin.kennungenIsolieren(doldur(ziel, p), d);
  }
  return pushMetin.kennungenIsolieren(pushMetin.tlNachSprache(s, d), d);
}

/** Für Tests: Vorlagen und Wörterbücher (nur lesend). */
function _daten() { return laden(); }
function _sifirla() { _cache = null; }

module.exports = { cevir, _daten, _sifirla, PARAM_WOERTER };
