// ════════════════════════════════════════════════════════════════════════════
//  Harte Sperre für verbotene Produkte beim Anlegen/Ändern eines İlans (Burak 22.12.2026).
//  Grund: Die Kamera/KI erkennt verbotene Ware (Tabak, Alkohol, Waffen …) schon im
//  Kategorie-Schritt, aber der Kunde konnte die Felder trotzdem ausfüllen und das İlan
//  online stellen. Jetzt wird beim Veröffentlichen zusätzlich geprüft:
//    1. Text  — Titel/Beschreibung/Marke gegen die Verbotsgruppen (yz_yasakli), billig, immer.
//    2. Titelfoto — Claude-Vision gegen dieselben Gruppen, solange ein Schlüssel da und der
//       Admin-Schalter an ist. Das Foto wird vorher per sharp klein gerechnet.
//  Treffer → 422 (kod 'yasakli_urun'); es wird NICHTS angelegt, die Felder bleiben beim Kunden.
//  Fehler, fehlender Schlüssel oder abgeschaltete KI sperren NIE (fail-open) — der Textabgleich
//  greift trotzdem. Das ist KEINE Vorabprüfung aller İlanlar, sondern eine feste Verbotsliste.
// ════════════════════════════════════════════════════════════════════════════
const yz = require('./yzTaksonomi');

// Türkischer Text ist zugleich der i18n-Schlüssel (Übersetzungen in src/i18n/<lang>/moderasyon.ts)
const HATA = "Bu ürün Kap Beni'de yasaklı ürünler arasında olduğu için ilan yayınlanamaz. Ayrıntılar: Yasaklı Ürünler.";
const LINK = '/#/yasakli-urunler';

// Von Claude-Vision unterstützte Bildtypen (nach dem sharp-Verkleinern immer image/webp)
const VISION_TYP = 'image/webp';

/** Text gegen die Verbotsgruppen (yz_yasakli). Liefert den Gruppennamen oder null. */
async function metinBul({ baslik, aciklama, marka, model }) {
  try {
    const c = await yz.yukle();
    const gesamt = [baslik, aciklama, marka, model].filter(Boolean).join(' ');
    if (!gesamt.trim()) return null;
    const kurz = [baslik, marka, model].filter(Boolean).join(' ') || gesamt;
    return yz.yasakliKontrol(c, gesamt, kurz) || null;
  } catch (e) { console.error('[yasakliUrun] metin:', e.message); return null; }
}

let _client = null;
function claude() {
  if (!_client) {
    const Anthropic = require('@anthropic-ai/sdk');
    _client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 30_000, maxRetries: 1 });
  }
  return _client;
}

const SCHEMA = {
  type: 'object',
  properties: { yasakli: { type: 'boolean' }, grup: { type: 'string' } },
  required: ['yasakli', 'grup'],
  additionalProperties: false,
};

/**
 * Titelfoto gegen die Verbotsgruppen einstufen. Liefert den Gruppennamen oder null.
 * Fail-open: ohne Schlüssel, abgeschalteter KI, unlesbarem Bild oder API-Fehler → null (keine Sperre).
 */
async function gorselBul(query, cover) {
  if (!cover || !cover.length) return null;
  if (!/^sk-ant-/.test(process.env.ANTHROPIC_API_KEY || '')) return null;
  // Admin-Schalter: Standard an; nur '0' schaltet die Foto-Verbotsprüfung ab
  let a; try { a = await require('./moderasyon').ayarlar(query); } catch { a = {}; }
  if (a.moderasyon_yasakli_gorsel === '0') return null;
  let c; try { c = await yz.yukle(); } catch { return null; }
  if (!c.yasakli || !c.yasakli.length) return null;
  let model = 'claude-haiku-5-5';
  try {
    const e = await require('./entegrasyon').ayar('claude');
    if (e.mod === 'disabled') return null;
    if (e.degerler?.model) model = e.degerler.model;
  } catch { /* Standardmodell */ }
  // Foto klein rechnen (jedes Format, das sharp lesen kann) → ~512 px WebP. Scheitert sharp
  // (z. B. HEIC ohne Decoder), entscheidet allein der Text.
  let klein;
  try { klein = await require('sharp')(cover).rotate().resize(512, 512, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 70 }).toBuffer(); }
  catch (e) { console.warn('[yasakliUrun] sharp:', e.message); return null; }
  const gruppen = c.yasakli.map((y) => `- ${y.grup}: ${(y.ornekler || []).join(', ')}`).join('\n');
  const system = `Sen kapbeni.com (Türkiye, ikinci el ve sıfır ürün ilan sitesi) için yasaklı ürün görsel filtresisin.
Fotoğraftaki ürün aşağıdaki yasaklı gruplardan birine açıkça giriyorsa yasakli=true ve grup=o grubun adı ver.
Aksi halde yasakli=false ve grup boş bırak. Emin değilsen yasakli=false ver. Yasak olmayan her ürün temizdir.

Yasaklı ürün grupları:
${gruppen}`;
  try {
    const msg = await claude().messages.create({
      model,
      max_tokens: 300,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: VISION_TYP, data: klein.toString('base64') } },
        { type: 'text', text: 'Bu ilan kapak fotoğrafını şemaya göre değerlendir.' },
      ] }],
    });
    if (msg.stop_reason === 'refusal') return null;   // Ablehnung ist unklar → Text entscheidet
    const t = msg.content.find((x) => x.type === 'text');
    const r = t ? JSON.parse(t.text) : null;
    if (!r || typeof r.yasakli !== 'boolean') return null;
    return r.yasakli ? (String(r.grup || '').slice(0, 80) || 'Yasaklı ürün') : null;
  } catch (e) { console.warn('[yasakliUrun] görsel:', e.message); return null; }
}

/**
 * Verbotsprüfung für ein İlan. Text zuerst (billig), dann Titelfoto.
 * Liefert { grup, kaynak: 'metin'|'gorsel' } bei Verbot, sonst null.
 */
async function kontrol(query, { baslik, aciklama, marka, model, cover }) {
  const t = await metinBul({ baslik, aciklama, marka, model });
  if (t) return { grup: t, kaynak: 'metin' };
  const g = await gorselBul(query, cover);
  if (g) return { grup: g, kaynak: 'gorsel' };
  return null;
}

/** Fertige 422-Antwort für die Route. */
function redGovde(grup) {
  return { status: 422, govde: { hata: HATA, kod: 'yasakli_urun', yasakli_grup: grup || undefined, bilgi_link: LINK } };
}

module.exports = { kontrol, metinBul, gorselBul, redGovde, HATA, LINK };
