// ════════════════════════════════════════════════════════════════════════════
//  Fix 23 (13.12.2026, GO Burak): Rechtstexte an den echten Stand, ehrliches Kurumsal-Abzeichen,
//  eigene Musterfotos statt fremder Bilder. Nur lesend (Dateien + DB), schreibt nichts.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { q, pool } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const LEGAL = path.join(SRC, 'pages', 'legal');
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');
const metin = (slug) => fs.readFileSync(path.join(LEGAL, 'metinler', slug + '.html'), 'utf8');
const SLUGS = fs.readdirSync(path.join(LEGAL, 'metinler')).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5));

test.after(async () => { await pool.end(); });

test('Rechtstexte: kein Taslak-/Anwalt-Hinweis, kein Mersin-Server, keine verbotenen Versprechen', () => {
  assert.ok(SLUGS.length >= 15);
  for (const s of SLUGS) {
    const h = metin(s);
    // Die echten Speicher-Schlüssel des İlan-Entwurfs (Çerez-Tabelle) sind kein Taslak-Hinweis
    assert.doesNotMatch(h.replace(/kb[_-]ilan[_-]taslak/g, ''), /taslak|avukat kontrol|kb-hukuk-not/i, s);
    assert.doesNotMatch(h, /\(Mersin\)|Mersin[^<]{0,40}sunucu/i, s);
    assert.doesNotMatch(h, /güvence|güvenli ödeme|Treuhand|Kargo takibi|ilan incelenir/i, s);
    assert.doesNotMatch(h, /\{\{(verbis|saklamaTc|saklamaMesaj|kismiKullanimKurali|kurumsalIadeSuresi|yetkiliMahkeme)\}\}/, s);
  }
  // 5651 m.9 ist aufgehoben: kein Verweis „5651 … uyarınca“ für Kişilik hakları, keine Sulh-Ceza-Zeile dafür
  assert.doesNotMatch(metin('hak-ihlali-bildirimi'), /5651 sayılı Kanun uyarınca içeriğin kaldırılması/);
  assert.doesNotMatch(metin('kunye'), /Sulh Ceza Hâkimlikleri<\/td><td>Kişilik hakkı/);
  assert.match(metin('kunye'), /Hollanda’da bulunan bir veri merkezindeki sunucularda/);
});

test('Token: jeder Platzhalter hat einen Wert, Yürürlük ohne Datum entfällt, kein „Anwalt prüft“', () => {
  const ts = fs.readFileSync(path.join(LEGAL, 'hukukMetinleri.ts'), 'utf8');
  assert.doesNotMatch(ts, /Anwalt prüft/);
  assert.match(ts, /if \(!YURURLUK_TARIHI\) html = html\.replace/);
  for (const t of ['odemeKurulusu', 'barindirmaSaglayici', 'epostaSaglayici', 'smsSaglayici', 'konumServisi']) {
    assert.match(ts, new RegExp(`${t}: '[^']+'`), t);
  }
  assert.match(ts, /t === 'kvkkEposta' \|\| t === 'hakIhlaliEposta'\) return mail\(SIRKET\.eposta\)/);
  const bekannt = new Set(['unvan', 'adres', 'telefon', 'vkn', 'vergiDairesi', 'mersis', 'kep', 'ticaretSicilNo', 'odaAdi', 'yururluk',
    'odemeKurulusu', 'barindirmaSaglayici', 'epostaSaglayici', 'smsSaglayici', 'konumServisi', 'eposta', 'kvkkEposta', 'hakIhlaliEposta',
    'destekEposta', 'web', 'etbis']);
  for (const s of SLUGS) for (const m of metin(s).matchAll(/\{\{([a-zA-Z]+)\}\}/g)) assert.ok(bekannt.has(m[1]), `${s}: {{${m[1]}}}`);
  const sirket = lies('data', 'sirket.ts');
  assert.match(sirket, /info@compendus\.com/);
  assert.match(sirket, /compendusbilisimteknolojileri@hs01\.kep\.tr/);
});

test('KVKK: automatische Kontrollen ehrlich (Anthropic, Fotos, Mesajlar), m.9 und Speicherfristen', () => {
  const k = metin('kvkk');
  assert.match(k, /Anthropic, PBC \(ABD\)/);
  assert.match(k, /en fazla üç fotoğrafının küçük boyutlu kopyası/);
  assert.match(k, /sohbet mesajlarının metni/);
  assert.match(k, /Hollanda’da bulunan bir veri merkezinde/);
  assert.match(k, /KVKK m\.9/);
  assert.match(k, /standart sözleşmelere dayanır/);
  assert.match(k, /2 yıl; sonra otomatik olarak silinir/);
  assert.doesNotMatch(k, /VERBİS/);
  assert.doesNotMatch(k, /5651 sayılı Kanun ve ilgili yönetmelikte öngörülen süre/);
  // Açık rıza: biometrischer Gesichtsvergleich jetzt ehrlich mit Rıza (kein „biyometrik veri hiçbir şekilde talep edilmez“)
  const r = metin('acik-riza');
  assert.match(r, /<h2 id="yuz">2\. Kimlik Doğrulamasında Yüz Karşılaştırması<\/h2>/);
  assert.match(r, /KVKK m\.6/);
  assert.doesNotMatch(r, /biyometrik veri hiçbir şekilde talep edilmez/);
  // Çerez: echte Speicherschlüssel aus dem Quelltext
  const c = metin('cerez-politikasi');
  for (const key of ['sg_token', 'kapbeni_cookie_consent', 'kb_dil', 'kb_il', 'kapbeni_son_aramalar', 'kb-ilan-taslak', 'kb_install_id', 'Cloudflare Turnstile']) {
    assert.ok(c.includes(key), key);
  }
  assert.match(c, /Şu anda böyle bir araç kullanılmamaktadır/);
  // 23.12.2026: Siegel, Cloudflare Web Analytics, Länderzählung, Portalbewertung, Kimlik-Pflicht
  assert.match(c, /static\.cloudflareinsights\.com/);
  for (const s of ['kvkk', 'cerez-politikasi', 'acik-riza', 'gizlilik-politikasi', 'kunye']) assert.match(metin(s), /security\.compendus\.com/, s);
  assert.match(r, /<h2 id="platform-degerlendirme">5\. /);
  for (const s of ['kvkk', 'acik-riza', 'kullanim-kosullari', 'uyelik-sozlesmesi'])
    assert.doesNotMatch(metin(s), /mesajlaşma için kimlik doğrulaması gerekmez|favoriler ve mesajlaşma etkilenmez|Sunucuya yalnızca doğrulamanın sonucu/, s);
});

test('surumler.json: Fassungen und sha256 stimmen, alte Fassungen liegen im Archiv', () => {
  const J = JSON.parse(fs.readFileSync(path.join(LEGAL, 'surumler.json'), 'utf8'));
  for (const m of J.metinler) {
    const h = metin(m.slug);
    assert.strictEqual(crypto.createHash('sha256').update(h, 'utf8').digest('hex'), m.sha256, m.slug);
    assert.ok(h.includes(`Sürüm ${m.surum}`), `${m.slug} Sürüm ${m.surum}`);
    if (['13.12.2026', '23.12.2026', '24.12.2026'].includes(m.tarih)) {
      const alt = fs.readFileSync(path.join(LEGAL, m.onceki.arsiv), 'utf8');
      assert.strictEqual(crypto.createHash('sha256').update(alt, 'utf8').digest('hex'), m.onceki.sha256, m.onceki.arsiv);
    }
  }
  assert.strictEqual(J.metinler.find((m) => m.slug === 'kvkk').surum, '2.9');
});

test('Abzeichen Kurumsal ehrlich in 7 Sprachen, Hızlı İlan ohne „reddeder“', () => {
  const g = lies('components', 'kb', 'GuvenRozeti.tsx');
  assert.match(g, /t\('Kimliği doğrulanmış kurumsal satıcı'\)/);
  assert.match(g, /vergi numarası yalnızca kontrol hanesiyle denetlenir, resmî kayıtlarla eşleştirilmez/);
  assert.doesNotMatch(g, /kayıtları doğrulanmış/);
  const h = lies('components', 'HizliIlanModal.tsx');
  assert.doesNotMatch(h, /Yapay zekâ denetimi bu tür ilanları reddeder/);
  const m = /const s: Record<string, string> = \{([\s\S]*?)\n\}/.exec(lies('i18n', 'de', 'fix23.ts'));
  const keys = [...m[1].matchAll(/^\s*"((?:[^"\\]|\\.)*)":/gm)].map((x) => JSON.parse('"' + x[1] + '"'));
  assert.strictEqual(keys.length, 3);
  for (const k of keys) assert.ok((g + h).includes(k), 'im Quelltext: ' + k);
  for (const d of ['de', 'en', 'ar', 'ru', 'uk', 'az']) {
    const t = lies('i18n', d, 'fix23.ts');
    for (const k of keys) assert.ok(t.includes(JSON.stringify(k) + ':'), `${d}: ${k}`);
    assert.doesNotMatch(t, /güvence|güvenli ödeme|Treuhand|Kargo takibi/i);
    assert.doesNotMatch(lies('i18n', d, 'fix16.ts'), /kayıtları doğrulanmış/);
  }
});

test('Musterfotos: eigene „Örnek“-Bilder oder belegte Fix-30-Fotos', async () => {
  const { rows } = await q(`SELECT f.url FROM ilan_fotograflar f JOIN ilanlar i ON i.id=f.ilan_id JOIN users u ON u.id=i.user_id
    WHERE i.test_verisi AND u.test_verisi AND u.id NOT IN (1,547,548)`);
  assert.ok(rows.length > 0);
  // Fix 30 (20.12.2026, Burak): Die Örnek-İlanlar zeigen jetzt echte, frei lizenzierte Fotos statt ÖRNEK-Platzhaltern.
  // Die Regel „keine Fotos ohne belegte Herkunft“ (Fix 23) bleibt: ein Foto ist nur erlaubt, wenn es ein eigenes
  // ÖRNEK-Bild ist ODER als <uuid>_ornekfoto<n>_lg.webp mit Quelle, Urheber und Lizenz in BILDQUELLEN.md steht.
  const quellen = fs.readFileSync(path.join(ROOT, 'Kapbeni_Prod', 'src', 'BILDQUELLEN.md'), 'utf8');
  for (const r of rows) {
    if (/_ornek\d+_lg\.webp$/.test(r.url)) continue;
    assert.match(r.url, /_ornekfoto\d+_lg\.webp$/, r.url);
    assert.ok(quellen.includes('`' + path.basename(r.url) + '`'), `nicht in BILDQUELLEN.md belegt: ${r.url}`);
  }
  const skript = fs.readFileSync(path.join(ROOT, 'api', 'scripts', 'ornek-gorsel-yenile.js'), 'utf8');
  assert.match(skript, /const KORUNAN = \[1, 547, 548\]/);
});
