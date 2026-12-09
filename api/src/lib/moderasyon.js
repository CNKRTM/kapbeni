// ════════════════════════════════════════════════════════════════════════════
//  Automatische Sperren (Burak 07.12.2026)
//  1. Küfür-Sperre: Nachrichten, Teklif-Notizen und Bewertungen zwischen Kunden mit
//     Flüchen/Beleidigungen werden NICHT zugestellt (422, kod 'kufur'), Text bleibt beim
//     Absender zum Ändern. Mehrere Verstöße in kurzer Zeit → Eintrag für den Admin
//     (sikayet + risk_bayraklari, erscheint unter „Riskli Hesaplar“ und „Moderasyon“).
//  2. Sexartikel-Sperre: İlan-Titel/Beschreibung mit Sexartikeln/Erotik → 422
//     (kod 'yasakli_urun'). Fotos: optionale Einstufung durch Claude (vorhandener
//     Schlüssel), Treffer → İlan geht auf 'moderasyonda' (nicht öffentlich, Admin entscheidet).
//
//  Die Wortliste steht in der DB (moderasyon_kelimeler, Admin „Moderasyon“), Startbestand
//  und Rückfall in lib/moderasyonListe.js. Schreibweise der Einträge dort erklärt.
//  Normalisierung gegen Umgehung: Groß/Klein (türkisch), ç ş ğ ı ö ü â ə → c s g i o u a e,
//  Akzente weg, Leetspeak (0→o 1→i 3→e 4→a 5→s 7→t @→a $→s), Zeichen zwischen Buchstaben
//  („b.o.k“, „s*ktir“), einzeln geschriebene Buchstaben („i b n e“), wiederholte Buchstaben
//  („boook“), arabische Schreibvarianten (أإآ→ا, ة→ه, ى→ي, Artikel „ال“), ё→е.
//  Geprüft wird je Wort (ganzes Wort / Wortanfang / Wortfolge), damit „bokser“, „sikke“,
//  „şikayet“, „masal“ usw. nicht fallen; Ausnahmen (Typ izinli) heben Treffer auf.
//  Kap Beni prüft İlanlar nicht vorab: das hier ist eine feste Verbotsliste, keine Prüfung.
// ════════════════════════════════════════════════════════════════════════════
const { LISTE } = require('./moderasyonListe');

// ── Normalisierung ──────────────────────────────────────────────────────────
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '€': 'e' };
// Maß-/Modellangabe: „5m“, „4k“, „3d“ bzw. „10kg“, „128gb“, „2.5m“ wird vorher getrennt („2“, „5m“)
const OLCU = /^(?:\d\p{L}|\d{2,}\p{L}+)$/u;
// Ziffern, die keine Leetspeak-Buchstaben sind: Einträge wie „s2m“, „s2k“ behalten sie (sonst „sm“/„sk“)
const KEIN_LEET = /[2689]/;

/** Grundform: NFKC, türkisch klein, arabische/kyrillische Varianten, Leetspeak, Trennzeichen im Wort weg. */
function vorbereiten(s, streng) {
  let t = String(s || '').normalize('NFKC').replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
  // Arabisch: Tashkeel/Tatweel weg, Alef-Formen, Ta marbuta, Alef maqsura
  t = t.replace(/[ً-ٰٟـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  t = t.replace(/ё/g, 'е').replace(/ə/g, 'e').replace(/ß/g, 'ss');
  if (!streng) {
    t = t.replace(/ı/g, 'i').normalize('NFKD').replace(/\p{M}/gu, '').normalize('NFC');
  }
  // Leetspeak nur in Folgen, die mindestens einen Buchstaben enthalten („500 TL“ bleibt).
  // Fix-Paket 2 (E2E2 Befund 1): Maße/Modellangaben bleiben unverändert – Zahl + EIN Buchstabe („5m“, „4k“,
  // „3d“) oder mehrstellige Zahl + Einheit („10kg“, „500gb“). Sonst wurde „5m“ zu „sm“ = Eintrag „s2m“.
  // Umgehungen wie „4mk“, „1bne“, „0r0spu“ (eine Ziffer + mehrere Buchstaben) werden weiter übersetzt.
  t = t.replace(/[\p{L}\p{M}0-9@$€]+/gu, (lauf) => {
    if (!/\p{L}/u.test(lauf) || OLCU.test(lauf)) return lauf;
    return lauf.replace(/[0134579@$€]/g, (c) => LEET[c] || c);
  });
  // Trennzeichen zwischen Buchstaben entfernen: b.o.k, s*ktir, o-r-o-s-p-u
  t = t.replace(/(?<=\p{L})[.\-_*'’`´~^+|/\\]+(?=\p{L})/gu, '');
  return t;
}

const verdichten = (w) => w.replace(/(\p{L})\1+/gu, '$1');

/** Wörter eines Textes + Zusatzwörter aus einzeln geschriebenen Buchstaben („i b n e“ → „ibne“).
 *  ziffer = true: Ziffern gehören zum Wort (nur für Einträge mit Nicht-Leet-Ziffer wie „s2m“). */
function woerter(s, streng, ziffer = false) {
  const liste = vorbereiten(s, streng).match(ziffer ? /[\p{L}\p{M}\p{N}]+/gu : /[\p{L}\p{M}]+/gu) || [];
  const extra = [];
  let lauf = [];
  const schliessen = () => { if (lauf.length >= 2) extra.push(lauf.join('')); lauf = []; };
  for (const w of liste) { if ([...w].length === 1) lauf.push(w); else schliessen(); }
  schliessen();
  return { liste, extra };
}

// ── Liste übersetzen ────────────────────────────────────────────────────────
function teilDerle(teil, streng) {
  let modus = 'tam';
  let kern = teil;
  if (kern.startsWith('*') && kern.endsWith('*') && kern.length > 2) { modus = 'ic'; kern = kern.slice(1, -1); }
  else if (kern.endsWith('*')) { modus = 'on'; kern = kern.slice(0, -1); }
  const ziffer = KEIN_LEET.test(kern);
  const roh = (vorbereiten(kern, streng).match(ziffer ? /[\p{L}\p{M}\p{N}]+/gu : /[\p{L}\p{M}]+/gu) || []).join('');
  return roh ? { modus, roh, kurz: verdichten(roh), ziffer } : null;
}

function passt(t, w) {
  const vgl = (a, b) => (t.modus === 'tam' ? a === b : t.modus === 'on' ? a.startsWith(b) : a.includes(b));
  return vgl(w, t.roh) || vgl(verdichten(w), t.kurz);
}
// Ausnahmen nur auf der unverdichteten Form (sonst würde „sikke“→„sike“ auch „sikerim“ freistellen)
function passtRoh(t, w) {
  return t.modus === 'tam' ? w === t.roh : t.modus === 'on' ? w.startsWith(t.roh) : w.includes(t.roh);
}

/** Einträge [{kelime, tip, baglam}] → Prüfobjekt. */
function derle(eintraege) {
  const m = { kufur: [], cinsel: [], izinli: [] };
  for (const e of eintraege || []) {
    if (!e || !e.kelime || !m[e.tip]) continue;
    let k = String(e.kelime).trim();
    const streng = k.startsWith('=');
    if (streng) k = k.slice(1);
    const teile = k.split(/\s+/).map((x) => teilDerle(x, streng));
    if (!teile.length || teile.some((x) => !x)) continue;
    m[e.tip].push({ kelime: e.kelime, baglam: e.baglam || 'ikisi', streng, teile, ziffer: teile.some((x) => x.ziffer) });
  }
  return m;
}

const baglamPasst = (e, baglam) => e.baglam === 'ikisi' || e.baglam === baglam;

/**
 * Prüft einen Text. baglam = 'mesaj' | 'ilan'.
 * Ergebnis { temiz, tip ('kufur'|'cinsel'|null), kufur:[…], cinsel:[…] } – Listen = getroffene Einträge.
 */
function kontrol(m, metin, baglam = 'mesaj') {
  const leer = { temiz: true, tip: null, kufur: [], cinsel: [] };
  if (!metin || !String(metin).trim()) return leer;
  const normal = woerter(metin, false);
  let strengW = null;
  const zifferW = {};   // Wortlisten mit Ziffern (normal/streng), nur bei Bedarf
  // Ausnahmen: Wortpositionen freistellen
  const frei = new Set();
  for (const e of m.izinli) {
    if (!baglamPasst(e, baglam)) continue;
    const n = e.teile.length;
    for (let i = 0; i + n <= normal.liste.length; i++) {
      let ok = true;
      for (let j = 0; j < n && ok; j++) ok = passtRoh(e.teile[j], normal.liste[i + j]);
      if (ok) for (let j = 0; j < n; j++) frei.add(i + j);
    }
  }
  const treffer = { kufur: new Set(), cinsel: new Set() };
  for (const tip of ['kufur', 'cinsel']) {
    for (const e of m[tip]) {
      if (!baglamPasst(e, baglam)) continue;
      let w = normal;
      if (e.ziffer) w = zifferW[e.streng ? 's' : 'n'] || (zifferW[e.streng ? 's' : 'n'] = woerter(metin, e.streng, true));
      else if (e.streng) w = strengW || (strengW = woerter(metin, true));
      const n = e.teile.length;
      let hit = false;
      for (let i = 0; i + n <= w.liste.length && !hit; i++) {
        if (!e.streng && n === 1 && frei.has(i)) continue;
        let ok = true;
        for (let j = 0; j < n && ok; j++) ok = passt(e.teile[j], w.liste[i + j]);
        hit = ok;
      }
      // Zusatzwörter aus Einzelbuchstaben nur für Ein-Wort-Einträge
      if (!hit && n === 1) hit = w.extra.some((x) => passt(e.teile[0], x));
      if (hit) treffer[tip].add(e.kelime);
    }
  }
  const kufur = [...treffer.kufur], cinsel = [...treffer.cinsel];
  if (!kufur.length && !cinsel.length) return leer;
  return { temiz: false, tip: cinsel.length ? 'cinsel' : 'kufur', kufur, cinsel };
}

// ── DB: Liste und Einstellungen (60 s zwischengespeichert, je Prozess) ──────
const ONBELLEK_MS = 60_000;
let _liste = { at: 0, m: null, kaynak: null };
let _ayar = { at: 0, v: null };
const STANDART_AYAR = { moderasyon_esik_sayi: '3', moderasyon_esik_saat: '24', moderasyon_gorsel: '1' };

async function denetci(query) {
  if (_liste.m && Date.now() - _liste.at < ONBELLEK_MS) return _liste.m;
  let m, kaynak;
  try {
    const r = await query('SELECT kelime, tip, baglam FROM moderasyon_kelimeler WHERE aktif');
    m = derle(r.rows); kaynak = 'db';
  } catch (e) {
    // Tabelle fehlt (Migration noch nicht gelaufen) oder DB-Fehler → eingebaute Liste
    m = derle(LISTE); kaynak = 'dosya';
  }
  _liste = { at: Date.now(), m, kaynak };
  return m;
}

async function ayarlar(query) {
  if (_ayar.v && Date.now() - _ayar.at < ONBELLEK_MS) return _ayar.v;
  const v = { ...STANDART_AYAR };
  try {
    const r = await query(`SELECT anahtar, deger FROM site_ayarlari WHERE anahtar LIKE 'moderasyon\\_%'`);
    for (const z of r.rows) v[z.anahtar] = z.deger;
  } catch { /* Standard */ }
  _ayar = { at: Date.now(), v };
  return v;
}

function onbellekSil() { _liste = { at: 0, m: null, kaynak: null }; _ayar = { at: 0, v: null }; }

// ── Texte (TR = Schlüssel für die Übersetzung im Frontend, i18n/*/moderasyon.ts) ──
const KUFUR_HATA = 'Mesajınızda hakaret veya küfür içeren bir ifade var. Mesajınız gönderilmedi. Lütfen nazik bir dille yeniden yazın.';
const KUFUR_ILAN_HATA = 'İlan metninde hakaret veya küfür içeren bir ifade var. Lütfen başlığı ve açıklamayı düzeltin.';
const YASAKLI_HATA = "Bu ürünün satışı Kap Beni'de yasaktır. Cinsel içerikli ve yetişkinlere yönelik ürünler ilan olarak verilemez. Ayrıntılar: Yasaklı Ürünler.";
const YASAKLI_LINK = '/#/yasakli-urunler';

// ── Verstöße protokollieren, ab Schwelle Eintrag für den Admin ─────────────
/**
 * Schreibt einen Verstoß. Ab `moderasyon_esik_sayi` Verstößen in `moderasyon_esik_saat` Stunden
 * (je Nutzer, gleicher Typ) einmal: risk_bayraklari (tip kufur|yasakli_urun) und – wenn ein
 * İlan/Konuşma-Bezug besteht – ein sikayet (System, sikayet_eden NULL, tip 'kufur_otomatik').
 * Wirft nie.
 */
async function ihlalKaydet(query, { userId, kaynak, tip, eslesen = [], metin = '', konusmaId = null, ilanUuid = null, ilanId = null, karsiId = null }) {
  try {
    await query(`INSERT INTO moderasyon_ihlaller(user_id, kaynak, tip, eslesen, metin, konusma_id, ilan_uuid, ilan_id, karsi_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [userId || null, kaynak, tip, eslesen.slice(0, 20), String(metin || '').slice(0, 500), konusmaId, ilanUuid, ilanId, karsiId]);
    if (!userId) return;
    const a = await ayarlar(query);
    const esik = Math.max(1, parseInt(a.moderasyon_esik_sayi, 10) || 3);
    const saat = Math.max(1, parseInt(a.moderasyon_esik_saat, 10) || 24);
    const { rows: [z] } = await query(`SELECT count(*)::int c FROM moderasyon_ihlaller
      WHERE user_id=$1 AND tip=$2 AND olusturma > NOW() - make_interval(hours => $3)`, [userId, tip, saat]);
    if (!z || z.c < esik) return;
    const bayrakTip = tip === 'cinsel' ? 'yasakli_urun' : 'kufur';
    const { rows: [var_] } = await query(`SELECT 1 FROM risk_bayraklari WHERE kullanici_id=$1 AND tip=$2 AND NOT cozuldu
      AND olusturma_tarihi > NOW() - make_interval(hours => $3) LIMIT 1`, [userId, bayrakTip, saat]);
    if (var_) return;   // schon gemeldet
    const aciklama = tip === 'cinsel'
      ? `${z.c} kez yasaklı (cinsel içerikli) ürün ilanı denemesi, son ${saat} saat (otomatik).`
      : `${z.c} kez küfür/hakaret içeren mesaj denemesi, son ${saat} saat; mesajlar iletilmedi (otomatik).`;
    await query(`INSERT INTO risk_bayraklari(kullanici_id, tip, aciklama, ilan_id, kaynak) VALUES($1,$2,$3,$4,'moderasyon')`,
      [userId, bayrakTip, aciklama, ilanId]);
    if (!ilanUuid && ilanId) ilanUuid = (await query('SELECT uuid FROM ilanlar WHERE id=$1', [ilanId])).rows[0]?.uuid || null;
    if (ilanUuid) {
      await query(`INSERT INTO sikayet(ilan_uuid, sikayet_eden, sikayet_tipi, aciklama, konusma_id, sikayet_edilen_id)
        VALUES($1, NULL, $2, $3, $4, $5)`, [ilanUuid, tip === 'cinsel' ? 'yasakli_urun_otomatik' : 'kufur_otomatik', aciklama, konusmaId, userId]);
    }
  } catch (e) { console.error('[moderasyon] ihlal:', e.message); }
}

// ── Bausteine für die Routen ────────────────────────────────────────────────
/**
 * Für alle Texte zwischen Kunden (Nachricht, Teklif-Notiz, Bewertung, Antwort).
 * Liefert true, wenn gesperrt wurde (Antwort 422 ist dann schon gesendet).
 */
async function mesajEngelle(req, res, { query, metin, kaynak = 'mesaj', konusmaId = null, ilanUuid = null, ilanId = null, karsiId = null }) {
  let r;
  try { r = kontrol(await denetci(query), metin, 'mesaj'); }
  catch (e) { console.error('[moderasyon] kontrol:', e.message); return false; }   // Fehler sperrt nie
  if (r.temiz) return false;
  await ihlalKaydet(query, { userId: req.user?.id, kaynak, tip: 'kufur', eslesen: [...r.kufur, ...r.cinsel], metin, konusmaId, ilanUuid, ilanId, karsiId });
  res.status(422).json({ hata: KUFUR_HATA, kod: 'kufur' });
  return true;
}

/**
 * İlan-Text prüfen (Anlegen/Ändern). Liefert null (ok) oder { status, govde } für die Antwort.
 * Sexartikel haben Vorrang vor Flüchen.
 */
async function ilanKontrol(query, { userId, baslik, aciklama, ilanUuid = null, ilanId = null, kaynak = 'ilan' }) {
  let r;
  try { r = kontrol(await denetci(query), [baslik, aciklama].filter(Boolean).join('\n'), 'ilan'); }
  catch (e) { console.error('[moderasyon] ilan:', e.message); return null; }
  if (r.temiz) return null;
  await ihlalKaydet(query, { userId, kaynak, tip: r.tip, eslesen: r.tip === 'cinsel' ? r.cinsel : r.kufur,
    metin: [baslik, aciklama].filter(Boolean).join(' · '), ilanUuid, ilanId });
  if (r.tip === 'cinsel') return { status: 422, govde: { hata: YASAKLI_HATA, kod: 'yasakli_urun', bilgi_link: YASAKLI_LINK } };
  return { status: 422, govde: { hata: KUFUR_ILAN_HATA, kod: 'kufur' } };
}

// ── Fotos: Einstufung durch Claude (nur mit vorhandenem Schlüssel) ──────────
const GORSEL_SCHEMA = {
  type: 'object',
  properties: {
    uygunsuz: { type: 'boolean' },
    tur: { type: 'string', enum: ['temiz', 'ciplaklik', 'cinsel_urun', 'erotik'] },
    sebep: { type: 'string' },
  },
  required: ['uygunsuz', 'tur', 'sebep'],
  additionalProperties: false,
};
const GORSEL_SYSTEM = `Sen bir ilan sitesinin görsel filtresisin. Sadece şu durumlarda uygunsuz=true ver:
- çıplaklık veya cinsel içerikli görüntü (ciplaklik)
- seks oyuncağı, vibratör, dildo, yapay vajina, şişme bebek, prezervatif, kayganlaştırıcı gibi cinsel ürün (cinsel_urun)
- erotik iç giyim pozları veya pornografik/erotik içerik (erotik)
Normal giyim, mayo/iç çamaşırı ürün fotoğrafı (manken pozu olmadan), tıbbi cihaz, heykel, sanat eseri ve diğer tüm ürünler temizdir.
sebep: tek kısa Türkçe cümle.`;

let _client = null;
function claude() {
  if (!_client) {
    const Anthropic = require('@anthropic-ai/sdk');
    _client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 30_000, maxRetries: 1 });
  }
  return _client;
}

/**
 * Prüft bis zu 3 Bilder (Puffer, WebP). Ergebnis { sonuc: 'temiz'|'uygunsuz'|'kapali'|'hata', tur, sebep }.
 * 'kapali' = kein Schlüssel, Claude im Admin deaktiviert oder Schalter moderasyon_gorsel aus.
 */
async function gorselKontrol(query, puffer, mediaType = 'image/webp') {
  if (!/^sk-ant-/.test(process.env.ANTHROPIC_API_KEY || '')) return { sonuc: 'kapali', sebep: 'anahtar yok' };
  const a = await ayarlar(query);
  if (a.moderasyon_gorsel !== '1') return { sonuc: 'kapali', sebep: 'ayar kapalı' };
  let model = 'claude-haiku-5-5';
  try {
    const e = await require('./entegrasyon').ayar('claude');
    if (e.mod === 'disabled') return { sonuc: 'kapali', sebep: 'Entegrasyonlar: Claude devre dışı' };
    if (e.degerler?.model) model = e.degerler.model;
  } catch { /* Standard */ }
  const bilder = (puffer || []).filter(Boolean).slice(0, 3);
  if (!bilder.length) return { sonuc: 'temiz', tur: 'temiz', sebep: '' };
  try {
    const msg = await claude().messages.create({
      model,
      max_tokens: 1024,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: GORSEL_SCHEMA } },
      system: GORSEL_SYSTEM,
      messages: [{ role: 'user', content: [
        ...bilder.map((b) => ({ type: 'image', source: { type: 'base64', media_type: mediaType, data: Buffer.from(b).toString('base64') } })),
        { type: 'text', text: 'Bu ilan fotoğraflarını şemaya göre değerlendir.' },
      ] }],
    });
    // Ablehnung durch das Modell bei Bildern ist fast immer ein Zeichen für sexuelle Inhalte → Admin entscheidet
    if (msg.stop_reason === 'refusal') return { sonuc: 'uygunsuz', tur: 'belirsiz', sebep: 'Model görseli değerlendirmeyi reddetti' };
    const text = msg.content.find((b) => b.type === 'text');
    const r = text ? JSON.parse(text.text) : null;
    if (!r || typeof r.uygunsuz !== 'boolean') return { sonuc: 'hata', sebep: 'geçersiz yanıt' };
    return { sonuc: r.uygunsuz ? 'uygunsuz' : 'temiz', tur: r.tur, sebep: r.sebep };
  } catch (e) {
    console.warn('[moderasyon] görsel:', e.message);
    return { sonuc: 'hata', sebep: e.status ? `API ${e.status}` : 'hata' };
  }
}

/**
 * Nach dem Anlegen im Hintergrund: Fotos prüfen; bei Treffer İlan auf 'moderasyonda' (nicht
 * öffentlich), Grund in ai_not, Verstoß + Risiko-Markierung, Suchindex nachziehen. Wirft nie.
 */
function gorselArkaPlan(query, { ilan, userId, puffer }) {
  setImmediate(async () => {
    try {
      const g = await gorselKontrol(query, puffer);
      if (g.sonuc !== 'uygunsuz') return;
      const not = `Otomatik görsel filtresi: ${g.tur || ''} – ${g.sebep || ''}`.slice(0, 500);
      const { rowCount } = await query(`UPDATE ilanlar SET ilan_durum='moderasyonda', ai_karar='reddedildi', ai_not=$2
        WHERE id=$1 AND ilan_durum IN ('aktif','kimlik_bekliyor')`, [ilan.id, not]);
      await ihlalKaydet(query, { userId, kaynak: 'ilan_gorsel', tip: 'cinsel', eslesen: [`gorsel:${g.tur || 'belirsiz'}`],
        metin: ilan.baslik, ilanUuid: ilan.uuid, ilanId: ilan.id });
      if (rowCount) await require('./meiliSync').syncListing(ilan.uuid);
    } catch (e) { console.error('[moderasyon] görsel arka plan:', e.message); }
  });
}

module.exports = {
  vorbereiten, woerter, derle, kontrol, denetci, ayarlar, onbellekSil, ihlalKaydet,
  mesajEngelle, ilanKontrol, gorselKontrol, gorselArkaPlan,
  KUFUR_HATA, KUFUR_ILAN_HATA, YASAKLI_HATA, YASAKLI_LINK, STANDART_AYAR,
};
