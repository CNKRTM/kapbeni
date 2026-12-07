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
//  Modell: site_ayarlari.yz_bulut_model (Standard claude-opus-5-5), serverseitiger Rückfall bei
//  Ablehnung (server-side fallback, "default").
// ════════════════════════════════════════════════════════════════════════════
const { query } = require('../db/pool');
const yz = require('./yzTaksonomi');
const entegrasyon = require('./entegrasyon');

// Fassung des Einwilligungstextes (SPA zeigt ihn, Server speichert die Fassung je Nutzer)
const ONAY_SURUM = '2026-12-07';
const ANAHTAR_VAR = () => /^sk-ant-/.test(process.env.ANTHROPIC_API_KEY || '');

let _client = null;
function client() {
  if (!_client) {
    const Anthropic = require('@anthropic-ai/sdk');
    _client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 45_000, maxRetries: 1 });
  }
  return _client;
}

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
  const out = { bulut: !sebep, sebep, gunluk_limit: limit, onay_surum: ONAY_SURUM, model: a.yz_bulut_model || 'claude-opus-5-5' };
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

// System-Prompt: fest + Taxonomie (Slug | Pfad | Merkmale) + Verbotsgruppen → wird zwischengespeichert
let _sys = null;
async function systemPrompt() {
  const ex = await yz.exportListe();
  if (_sys && _sys.etag === ex.etag) return _sys.text;
  const d = JSON.parse(ex.json);
  const satirlar = d.dugumler.map((n) => `${n.s} | ${n.y}${n.o && n.o.length ? ' | ' + n.o.join(',') : ''}`).join('\n');
  const yas = d.yasakli.map((y) => `- ${y.g}: ${(y.o || []).join(', ')}`).join('\n');
  const text = `Sen kapbeni.com (Türkiye, ikinci el ve sıfır ürün ilan sitesi) için ürün fotoğrafı tanıma asistanısın.
Fotoğraftaki tek ana ürünü belirle: başlık, marka, model, kategori ve fotoğrafta görünen/okunan teknik değerler.

Kurallar:
- Yalnız fotoğrafta görünen veya okunan bilgilere dayan. Emin olmadığın marka/modeli boş bırak, uydurma.
- baslik: Türkçe, en çok 70 karakter, "Marka Model Ürün türü" biçiminde; fiyat, telefon, iletişim yazma.
- kategori_slug: aşağıdaki listeden en uygun, en ayrıntılı slug. Uygun bir alt kategori yoksa en yakın üst slug'ı ver ve
  yeni_alt_kategori_ad alanına eksik alt kategorinin kısa Türkçe adını yaz (yeni_alt_kategori_ust_slug = o üst slug).
  Listede hiçbir ana kategori uymuyorsa kategori_slug boş, yeni_ana_kategori_ad doldur.
- ozellikler: yalnız kategorinin özellik alanları (listede | sonrasındaki adlar) ve yalnız fotoğrafta görülen/okunan
  nesnel değerler (marka, model, renk, kapasite, ölçü …). Üretici metni veya tanıtım cümlesi kopyalama.
- yasakli: ürün aşağıdaki yasaklı gruplardan birine giriyorsa true ve yasakli_grup = grup adı; o zaman kategori ve yeni kategori boş.
- guven: 0–1 arası kendi güvenin.

Yasaklı ürün grupları:
${yas}

Kategori listesi (slug | yol | özellik alanları):
${satirlar}`;
  _sys = { etag: ex.etag, text };
  return text;
}

const SCHEMA = {
  type: 'object',
  properties: {
    baslik: { type: 'string' },
    marka: { type: 'string' },
    model: { type: 'string' },
    kategori_slug: { type: 'string' },
    yeni_alt_kategori_ust_slug: { type: 'string' },
    yeni_alt_kategori_ad: { type: 'string' },
    yeni_ana_kategori_ad: { type: 'string' },
    ozellikler: { type: 'array', items: { type: 'object', properties: { alan: { type: 'string' }, deger: { type: 'string' } }, required: ['alan', 'deger'], additionalProperties: false } },
    yasakli: { type: 'boolean' },
    yasakli_grup: { type: 'string' },
    guven: { type: 'number' },
  },
  required: ['baslik', 'marka', 'model', 'kategori_slug', 'yeni_alt_kategori_ust_slug', 'yeni_alt_kategori_ad', 'yeni_ana_kategori_ad', 'ozellikler', 'yasakli', 'yasakli_grup', 'guven'],
  additionalProperties: false,
};

/**
 * Cloud-Erkennung. foto = base64 (ohne data:), mediaType image/jpeg|png|webp. ipuclari = Handy-Ergebnis (optional).
 * Wirft Error mit .kod bei Ablehnung/Fehler.
 */
async function tani({ foto, mediaType, ipuclari = {}, userId }) {
  const a = await yz.ayarlar();
  const model = a.yz_bulut_model || 'claude-opus-5-5';
  const hinweis = [
    ipuclari.metin ? `Telefonun okuduğu yazı: ${String(ipuclari.metin).slice(0, 600)}` : '',
    Array.isArray(ipuclari.etiketler) && ipuclari.etiketler.length ? `Telefonun görsel etiketleri: ${ipuclari.etiketler.slice(0, 8).map((e) => e.ad).join(', ')}` : '',
    ipuclari.barkod ? `Barkod: ${String(ipuclari.barkod).slice(0, 40)}` : '',
  ].filter(Boolean).join('\n');
  const msg = await client().beta.messages.create({
    model,
    max_tokens: 2048,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: [{ type: 'text', text: await systemPrompt(), cache_control: { type: 'ephemeral' } }],
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data: foto } },
        { type: 'text', text: (hinweis ? hinweis + '\n\n' : '') + 'Bu fotoğraftaki ürünü şemaya göre tanımla.' },
      ],
    }],
  });
  if (msg.stop_reason === 'refusal') { const e = new Error('model reddetti'); e.kod = 'reddedildi'; throw e; }
  if (msg.stop_reason === 'max_tokens') { const e = new Error('yanıt kesildi'); e.kod = 'hata'; throw e; }
  const text = msg.content.find((b) => b.type === 'text');
  let r = null;
  try { r = JSON.parse(text ? text.text : ''); } catch { /* unten */ }
  if (!r || typeof r !== 'object') { const e = new Error('geçersiz yanıt'); e.kod = 'hata'; throw e; }
  return pruefen(r, { userId });
}

// Antwort gegen DB prüfen und in die Form von /api/yz/eslestir bringen
async function pruefen(r, { userId }) {
  const c = await yz.yukle();
  const kurz = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const out = { kaynak: 'bulut', baslik: kurz(r.baslik, 70) || undefined, marka: kurz(r.marka, 60) || undefined, model: kurz(r.model, 60) || undefined,
    guven: Math.max(0, Math.min(1, Number(r.guven) || 0)), kategori: null };
  // Verboten (Modell oder eigene Liste) → nie eine Kategorie
  const yasak = r.yasakli ? (kurz(r.yasakli_grup, 80) || 'Yasaklı ürün') : yz.yasakliKontrol(c, [out.baslik, out.marka, out.model].join(' '), out.baslik || '');
  if (yasak) return { ...out, yasakli: true, yasakli_grup: yasak, baslik: undefined };
  let knoten = c.nBySlug.get(kurz(r.kategori_slug, 100)) || null;
  // Neue Unterkategorie unter vorhandener Stelle
  const ustKnoten = c.nBySlug.get(kurz(r.yeni_alt_kategori_ust_slug, 100)) || null;
  const yeniAd = kurz(r.yeni_alt_kategori_ad, 60);
  if (yeniAd && (ustKnoten || knoten)) {
    const basis = ustKnoten || knoten;
    const cz = c.canliVon(basis);
    if (cz && (cz.kat.level || 1) < 3) {
      const res = await yz.altKategoriOlustur({ ad: yeniAd, ustKategoriId: cz.kat.id, kaynak: 'bulut', userId, ipuclari: { baslik: out.baslik } }).catch(() => null);
      if (res && res.kategori) {
        const c2 = await yz.yukle();
        const k = c2.kById.get(res.kategori.id) || res.kategori;
        out.kategori = { id: k.id, slug: k.slug, ad: k.ad, level: k.level, yol: c2.kYol(k.id) };
        out.yeni_kategori = !!res.yeni;
      }
    }
  }
  if (!out.kategori && knoten) {
    const cz = c.canliVon(knoten);
    if (cz) out.kategori = { id: cz.kat.id, slug: cz.kat.slug, ad: cz.kat.ad, level: cz.kat.level, yol: c.kYol(cz.kat.id) };
    out.taksonomi = { yol: knoten.yol, slug: knoten.slug };
  }
  const yeniAna = kurz(r.yeni_ana_kategori_ad, 60);
  if (!out.kategori && yeniAna) { await yz.anaOneri({ ad: yeniAna, kaynak: 'bulut', userId }).catch(() => {}); out.ana_oneri = yeniAna; }
  // Merkmale: nur Felder, die der Knoten kennt (+ marka/model), Werte kurz
  const erlaubt = new Set(['marka', 'model', ...((knoten && knoten.ozellikler) || [])]);
  out.ozellikler = (Array.isArray(r.ozellikler) ? r.ozellikler : []).filter((o) => o && erlaubt.has(String(o.alan))).slice(0, 15)
    .map((o) => ({ alan: String(o.alan), deger: kurz(o.deger, 80) })).filter((o) => o.deger);
  out.grund = 'bulut';
  return out;
}

module.exports = { durum, onayKaydet, kontingentNehmen, tani, ONAY_SURUM, ANAHTAR_VAR };
