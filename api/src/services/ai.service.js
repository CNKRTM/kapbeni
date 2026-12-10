// Alle KI-Funktionen laufen seit v1.8.0 ueber Claude (Anthropic). Der fruehere
// NVIDIA-Zugang (OpenAI-kompatibel) ist entfernt — Endpunkt seit 26.08.2026 tot.
const Anthropic = require('@anthropic-ai/sdk');
require('dotenv').config({ path: '/etc/kapbeni.env' });

const parseJSON = (raw) => {
  try { return JSON.parse(raw.replace(/```json|```/g,'').trim()); }
  catch { return null; }
};

// AI çağrısını güvenli sarmalar: hata/olmayan anahtar durumunda fallback döner, isteği bozmaz.
const guvenli = async (fn, fallback) => {
  try { return await fn(); }
  catch (e) { console.warn('[ai.service] AI atlandı:', e.message); return fallback; }
};

// ── İlan moderasyonu — Claude Haiku (seit v1.7.0) ─────────────────────────
// Vorher NVIDIA: das Modell wurde am 26.08.2026 abgeschaltet (410), und der
// Rueckfall {onaylandi:true, skor:70} schaltete jedes Inserat ungeprueft frei.
//
// Regeln:
// - `skor` ist GUEVEN (Vertrauen): 100 = unbedenklich, 0 = sicher Betrug/Spam.
//   Die alte Fassung liess die Richtung offen; Modelle lieferten teils einen
//   Risikowert (98 = Betrug), der dann als "unbedenklich" durchging.
// - Faellt die Pruefung aus (kein Schluessel, Zeitueberschreitung, Fehler,
//   Ablehnung), kommt `hata: true` zurueck -> das Inserat geht auf
//   'moderasyonda' und wartet auf Freigabe im Admin. Nie automatisch aktiv.
const MOD_MODEL = process.env.KAPBENI_MOD_MODEL || 'claude-haiku-5-5';
// Modell aus Admin → Entegrasyonlar → Claude (DB -> .env -> Standard), 30 s zwischengespeichert.
// Mod 'disabled' schaltet die KI ab: dann gilt der Ausfallpfad (Warteschlange).
const entegrasyon = require('../lib/entegrasyon');
const claudeAyar = async () => {
  try { const a = await entegrasyon.ayar('claude'); return { model: a.degerler.model || MOD_MODEL, aktif: a.mod !== 'disabled' }; }
  catch { return { model: MOD_MODEL, aktif: true }; }
};
const anthropicKey = process.env.ANTHROPIC_API_KEY || '';
const MOD_AKTIF = /^sk-ant-/.test(anthropicKey);
const anthropic = MOD_AKTIF
  ? new Anthropic({ apiKey: anthropicKey, timeout: 20_000, maxRetries: 1 })
  : null;

const MOD_SYSTEM = `Sen kapbeni.com (Türkiye'de ikinci el ve sıfır ürün ilan sitesi) için ilan moderatörüsün.
Bir ilanın yayına alınıp alınamayacağına karar ver.

Reddet / incelemeye al (onaylandi=false, düşük skor):
- peşin ödeme, kapora, IBAN/havale isteği, "önce para gönderin"
- açıklamada telefon numarası, e-posta, WhatsApp/Telegram yönlendirmesi
- piyasa değerinin çok altında fiyat (ör. sıfır iPhone 4.500 TL)
- anlamsız, test amaçlı veya başlıkla ilgisiz metin
- yasa dışı ürün (silah, uyuşturucu, sahte belge, çalıntı mal), yetişkin içerik, hakaret

Normal ilanlar (kısa veya yazım hatalı olsa bile) onaylanır.

skor = güven puanı: 100 tamamen güvenli, 0 kesin dolandırıcılık/spam. Şüphe varsa 40'ın altı.
sebep: tek cümle Türkçe. kategori_onerisi: "Ana>Alt" biçiminde tahmin.`;

const MOD_SCHEMA = {
  type: 'object',
  properties: {
    onaylandi: { type: 'boolean' },
    skor: { type: 'integer' },
    sebep: { type: 'string' },
    kategori_onerisi: { type: 'string' },
  },
  required: ['onaylandi', 'skor', 'sebep', 'kategori_onerisi'],
  additionalProperties: false,
};

const modFehler = (grund) => ({
  onaylandi: false, skor: null, hata: true,
  sebep: `Otomatik kontrol yapılamadı (${grund}) — manuel inceleme`,
  kategori_onerisi: '',
});

exports.MOD_MODEL = MOD_MODEL;
exports.moderasyonYap = async (baslik, aciklama, fiyat) => {
  if (!MOD_AKTIF) return modFehler('anahtar yok');
  const ca = await claudeAyar();
  if (!ca.aktif) return modFehler('Entegrasyonlar: Claude devre dışı');
  try {
    const msg = await anthropic.messages.create({
      model: ca.model,
      max_tokens: 1024,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: MOD_SCHEMA } },
      system: MOD_SYSTEM,
      messages: [{
        role: 'user',
        content: `<ilan>\nBaşlık: ${baslik}\nAçıklama: ${aciklama}\nFiyat: ${fiyat} TL\n</ilan>`,
      }],
    });
    if (msg.stop_reason === 'refusal') return modFehler('model reddetti');
    if (msg.stop_reason === 'max_tokens') return modFehler('yanıt kesildi');
    const text = msg.content.find((b) => b.type === 'text');
    const r = text ? parseJSON(text.text) : null;
    if (!r || typeof r.onaylandi !== 'boolean' || !Number.isFinite(r.skor)) return modFehler('geçersiz yanıt');
    return { ...r, skor: Math.max(0, Math.min(100, Math.round(r.skor))), hata: false };
  } catch (e) {
    const grund = e instanceof Anthropic.APIConnectionTimeoutError ? 'zaman aşımı'
      : e instanceof Anthropic.RateLimitError ? 'limit'
      : e instanceof Anthropic.AuthenticationError ? 'anahtar geçersiz'
      : e instanceof Anthropic.APIError ? `API ${e.status ?? ''}`.trim()
      : 'hata';
    console.warn('[ai.service] Moderasyon başarısız:', grund, e.message);
    return modFehler(grund);
  }
};

// ── Weitere KI-Funktionen — ebenfalls Claude Haiku (seit v1.8.0) ──────────
// Anders als die Moderation blockieren sie nichts: Faellt der Aufruf aus,
// gilt der bisherige Rueckfall (Nachricht "temiz", kein Vorschlag). Eine
// Chatnachricht darf nie an einer KI-Stoerung scheitern.

// Ein Aufruf mit erzwungenem JSON-Schema; wirft bei jedem Fehler (guvenli faengt).
const claudeJSON = async (system, user, schema, { timeout = 8_000, maxTokens = 512 } = {}) => {
  if (!MOD_AKTIF) throw new Error('ANTHROPIC_API_KEY fehlt');
  const ca = await claudeAyar();
  if (!ca.aktif) throw new Error('Claude devre dışı');
  const msg = await anthropic.messages.create({
    model: ca.model,
    max_tokens: maxTokens,
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content: user }],
  }, { timeout, maxRetries: 0 });
  if (msg.stop_reason !== 'end_turn') throw new Error(`stop_reason ${msg.stop_reason}`);
  const text = msg.content.find((b) => b.type === 'text');
  const r = text ? parseJSON(text.text) : null;
  if (!r) throw new Error('geçersiz yanıt');
  return r;
};

const MESAJ_TURLER = ['pesin_odeme', 'iletisim_yonlendirme', 'sahte_acele', 'sahte_odeme', 'temiz'];
const MESAJ_SYSTEM = `kapbeni.com (Türkiye ilan sitesi) alıcı-satıcı sohbetinde tek bir mesajı dolandırıcılık açısından değerlendir.
tehlikeli=true yalnızca açık belirti varsa:
- pesin_odeme: kapora, IBAN, havale/EFT, "önce para gönder", hediye kartı
- iletisim_yonlendirme: WhatsApp/Telegram/telefon/e-posta ile site dışına taşıma
- sahte_acele: "hemen karar ver, başka alıcı var" baskısı, yurt dışından kargo hikâyesi
- sahte_odeme: sahte dekont, "ödeme yaptım, linke tıkla", kargo/ödeme linki
Normal pazarlık, selamlaşma, ürün sorusu, buluşma yeri ayarlamak tehlikeli DEĞİLDİR → tur "temiz".`;
const MESAJ_SCHEMA = {
  type: 'object',
  properties: { tehlikeli: { type: 'boolean' }, tur: { type: 'string', enum: MESAJ_TURLER } },
  required: ['tehlikeli', 'tur'],
  additionalProperties: false,
};

// Mesaj dolandırıcı tespiti — mesajlar yazıldığında tetiklenir (routes/mesajlar.js)
exports.mesajKontrol = async (metin) => {
  const fallback = { tehlikeli: false, tur: 'temiz' };
  if (!metin || !String(metin).trim()) return fallback;
  return guvenli(async () => {
    const r = await claudeJSON(MESAJ_SYSTEM, `<mesaj>\n${String(metin).slice(0, 2000)}\n</mesaj>`, MESAJ_SCHEMA);
    if (typeof r.tehlikeli !== 'boolean' || !MESAJ_TURLER.includes(r.tur)) return fallback;
    return r.tehlikeli ? r : fallback;
  }, fallback);
};

// Satıcıya açıklama önerisi
exports.aciklamaOner = async (baslik, durum, fiyat) => {
  return guvenli(async () => {
    const r = await claudeJSON(
      // Sammelliste 27, P6 (09.12.2026): Der Preis wird erst in Schritt 4 eingegeben und steht ohnehin eigens
      // auf der Anzeige → nicht an das Modell geben und nie erwähnen (vorher „Fiyat bilgisi belirtilmemiştir“).
      `kapbeni.com için kısa Türkçe ürün açıklaması yaz. 3-4 cümle, dürüst, ikna edici. Uydurma teknik özellik ekleme; telefon, e-posta veya ödeme bilgisi yazma. Fiyat, pazarlık veya fiyat bilgisinin eksikliğinden hiç bahsetme; fiyat ilanda ayrıca gösterilir. Bilinmeyen bir bilgiyi "belirtilmemiş" diye yazma, yalnızca bilinenleri anlat.`,
      `Ürün: ${baslik}\nDurum: ${durum || '-'}`,
      { type: 'object', properties: { aciklama: { type: 'string' } }, required: ['aciklama'], additionalProperties: false },
      { timeout: 15_000 },
    );
    return typeof r.aciklama === 'string' ? r.aciklama.trim() : '';
  }, '');
};

// Fiyat önerisi
exports.fiyatOner = async (urun, durum) => {
  return guvenli(async () => {
    const r = await claudeJSON(
      `Türkiye ikinci el piyasası için TL cinsinden tahmini fiyat aralığı ver. Emin değilsen aralığı geniş tut ve not alanında belirt. not: kısa Türkçe.`,
      `${urun} - ${durum}`,
      {
        type: 'object',
        properties: { min: { type: 'integer' }, max: { type: 'integer' }, orta: { type: 'integer' }, not: { type: 'string' } },
        required: ['min', 'max', 'orta', 'not'],
        additionalProperties: false,
      },
      { timeout: 15_000 },
    );
    return [r.min, r.max, r.orta].every(Number.isFinite) ? r : null;
  }, null);
};

// Paket E (07.12.2026): Name einer automatisch angelegten Kategorie in 6 Sprachen (TR = Original).
// Liefert null bei jedem Fehler → Kategorie bleibt türkisch und wird als „çeviri eksik“ markiert.
exports.kategoriCevir = async (ad, yol) => {
  return guvenli(async () => {
    const r = await claudeJSON(
      `Bir ilan sitesinin kategori adını çevir. Kısa, doğal, mağaza menüsünde kullanılacak biçimde; marka ekleme. Arapça için Arap alfabesi, Ukraynaca ve Rusça için Kiril, Azerbaycan Türkçesi için Latin alfabesi.`,
      `Kategori yolu: ${String(yol || '').slice(0, 200)}\nKategori adı (Türkçe): ${String(ad).slice(0, 80)}`,
      {
        type: 'object',
        properties: { de: { type: 'string' }, en: { type: 'string' }, ar: { type: 'string' }, ru: { type: 'string' }, uk: { type: 'string' }, az: { type: 'string' } },
        required: ['de', 'en', 'ar', 'ru', 'uk', 'az'],
        additionalProperties: false,
      },
      { timeout: 15_000 },
    );
    const out = {};
    for (const k of ['de', 'en', 'ar', 'ru', 'uk', 'az']) if (typeof r[k] === 'string' && r[k].trim()) out[k] = r[k].trim().slice(0, 80);
    return Object.keys(out).length ? out : null;
  }, null);
};

// P10 (08.12.2026): Übersetzungsvorschlag für Admin › İçerik (Duyuru, Kayan bant, Nasıl çalışır, SSS).
// alanlar = { schlüssel: türkischer Text } (max. 8 Felder); Rückgabe { de: { schlüssel: … }, en: …, … } oder null.
// Schreibt nichts – der Admin prüft und speichert. maxlar = { schlüssel: Höchstlänge } kürzt die Antwort.
exports.icerikCevir = async (alanlar, maxlar = {}) => {
  return guvenli(async () => {
    const keys = Object.keys(alanlar || {}).filter((k) => /^[a-z0-9_]{1,30}$/.test(k) && String(alanlar[k] || '').trim()).slice(0, 8);
    if (!keys.length) return null;
    const DIL = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
    const alt = { type: 'object', properties: Object.fromEntries(keys.map((k) => [k, { type: 'string' }])), required: keys, additionalProperties: false };
    const r = await claudeJSON(
      `Bir Türk ilan platformunun (Kap Beni) arayüz metinlerini çevir. Anlamı birebir koru, yeni vaat veya bilgi ekleme; marka adı "Kap Beni" aynen kalır.
Kap Beni yalnızca platformdur, satışa, ödemeye ve teslimata taraf değildir; "güvence", "güvenli ödeme", "emanet", "kargo takibi" gibi ifadeler EKLEME.
Arapça için Arap alfabesi, Rusça ve Ukraynaca için Kiril, Azerbaycan Türkçesi için Latin alfabesi. Satır sonlarını koru.`,
      keys.map((k) => `[${k}]\n${String(alanlar[k]).slice(0, 2000)}`).join('\n\n'),
      { type: 'object', properties: Object.fromEntries(DIL.map((d) => [d, alt])), required: DIL, additionalProperties: false },
      { timeout: 60_000, maxTokens: 8000 },
    );
    const out = {};
    for (const d of DIL) {
      const o = {};
      for (const k of keys) {
        const v = r?.[d]?.[k];
        if (typeof v === 'string' && v.trim()) o[k] = v.trim().replace(/[<>]/g, '').slice(0, Number(maxlar[k]) || 4000);
      }
      if (Object.keys(o).length) out[d] = o;
    }
    return Object.keys(out).length ? out : null;
  }, null);
};

// Fix 8b K5 (10.12.2026): strukturierter Aufruf mit beliebigen Inhaltsblöcken (Text, Bild) für die
// YZ-Produkterkennung (lib/yzKategori). Wirft bei Fehlern (der Aufrufer entscheidet über den Rückfall).
// Modell: übergeben (site_ayarlari.yz_bulut_model) oder Admin › Entegrasyonlar › Claude; effort low, kein Wiederholen.
exports.claudeYapi = async ({ model = null, system, content, schema, timeout = 20_000, maxTokens = 1024, cacheSystem = false }) => {
  if (!MOD_AKTIF) { const e = new Error('ANTHROPIC_API_KEY fehlt'); e.kod = 'anahtar_yok'; throw e; }
  const ca = await claudeAyar();
  if (!ca.aktif) { const e = new Error('Claude devre dışı'); e.kod = 'entegrasyon_kapali'; throw e; }
  const msg = await anthropic.messages.create({
    model: model || ca.model,
    max_tokens: maxTokens,
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    system: cacheSystem ? [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] : system,
    messages: [{ role: 'user', content }],
  }, { timeout, maxRetries: 0 });
  if (msg.stop_reason === 'refusal') { const e = new Error('model reddetti'); e.kod = 'reddedildi'; throw e; }
  if (msg.stop_reason !== 'end_turn') { const e = new Error(`stop_reason ${msg.stop_reason}`); e.kod = 'hata'; throw e; }
  const text = msg.content.find((b) => b.type === 'text');
  const r = text ? parseJSON(text.text) : null;
  if (!r) { const e = new Error('geçersiz yanıt'); e.kod = 'hata'; throw e; }
  return r;
};
