// ════════════════════════════════════════════════════════════════════════════
//  Entegrasyonlar — gemeinsame Konfiguration aller externen Dienste.
//  Aufbau nach Cankartım 04-sistem (lib/integrations/unified-config.ts,
//  readiness.ts, api/admin/system/integrations/test/route.ts).
//
//  - Tabelle entegrasyon_ayarlari (Migration 20261108_06): je Anbieter eine
//    Zeile, Zugangsdaten als AES-256-GCM-Umschlag {v,iv,tag,ct} in credentials.
//  - Schluessel: INTEGRATION_ENCRYPTION_KEY (64 Hex-Zeichen) aus /etc/kapbeni.env.
//  - Lesereihenfolge je Feld: DB -> .env -> Standard; die Herkunft wird mitgeliefert.
//  - Geheime Werte verlassen den Server nur maskiert (••••1234). Kommt eine
//    Maske oder ein leerer Wert zurueck, bleibt der gespeicherte Wert stehen.
//  Benutzt von admin/server.js (Maske, Test) und der API (Turnstile, Mailer,
//  Google/Apple für Kunden, Meili, Nominatim, Claude-Modell).
//  03.12.2026 entfernt: SMTP (Mails nur über Resend), Google-Login für den Admin,
//  R2 als Sicherungsziel (Yedekleme nur auf das externe NAS). R2 für Medien bleibt.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const crypto = require('crypto');
const { Pool } = require('pg');

let _pool = null;
const pool = () => (_pool ||= new Pool({ connectionString: process.env.DATABASE_URL, max: 3 }));

const ORTAM = process.env.KAPBENI_ORTAM === 'prod' ? 'prod' : 'staging';

/** Gateway-Modus ohne DB-Zeile: KAPBENI_GATEWAY_MOD bzw. GATEWAY_KAPBENI_MOD; fehlt er und sind die Schlüssel da → „test“ außerhalb prod. */
function gatewayStandardMod() {
  const m = process.env.KAPBENI_GATEWAY_MOD || process.env.GATEWAY_KAPBENI_MOD;
  if (['disabled', 'test', 'live'].includes(m)) return m;
  const da = (a, b) => String(process.env[a] || process.env[b] || '').trim() !== '';
  const komplett = da('KAPBENI_GATEWAY_KEY_ID', 'GATEWAY_KAPBENI_KEY_ID') && da('KAPBENI_GATEWAY_SECRET', 'GATEWAY_KAPBENI_SECRET')
    && da('KAPBENI_GATEWAY_WEBHOOK_SECRET', 'GATEWAY_KAPBENI_WEBHOOK_SECRET');
  return komplett && ORTAM !== 'prod' ? 'test' : 'disabled';
}
const MASKE = '••••';

// Offizielle Cloudflare-Testschluessel (bestehen immer) — https://developers.cloudflare.com/turnstile/troubleshooting/testing/
const TURNSTILE_TEST = { siteKey: '1x00000000000000000000AA', secretKey: '1x0000000000000000000000000000000AA' };

// ── Anbieter-Definitionen ───────────────────────────────────────────────────
// alan: key, label, secret, zorunlu (Pflicht fuer „Hazır“), env (Rueckfall),
// varsayilan (Standard), envSadece (nur .env, in der Maske nicht editierbar),
// tip ('text'|'textarea'|'select'), secenekler (bei select).
const SAGLAYICILAR = [
  { key: 'claude', ad: 'Claude (Anthropic)', aciklama: 'YZ moderasyonu, açıklama önerisi, mesaj kontrolü', kategori: 'yapay_zeka', ikon: '🤖',
    modlar: ['disabled', 'live'], varsayilanMod: 'live',
    alanlar: [
      { key: 'apiKey', label: 'API Key (ANTHROPIC_API_KEY, .env)', secret: true, zorunlu: true, env: 'ANTHROPIC_API_KEY', envSadece: true },
      { key: 'model', label: 'Model', tip: 'select', dinamik: 'claude-modeller', zorunlu: true, env: 'KAPBENI_MOD_MODEL', varsayilan: 'claude-haiku-5-5' },
    ] },
  { key: 'iyzico', ad: 'iyzico Ödeme', aciklama: 'Paket ve kredi ödemeleri (Checkout Form, geri dönüş: https://kapbeni.com/api/odeme/iyzico-callback)', kategori: 'odeme', ikon: '💳',
    modlar: ['disabled', 'test', 'live'], varsayilanMod: 'test',
    alanlar: [
      { key: 'apiKey', label: 'API Key', secret: true, zorunlu: true, env: 'IYZICO_API_KEY' },
      { key: 'secretKey', label: 'Secret Key', secret: true, zorunlu: true, env: 'IYZICO_SECRET_KEY' },
      { key: 'merchantId', label: 'Merchant ID' },
      { key: 'baseUrl', label: 'Base URL (Live)', varsayilan: 'https://api.iyzipay.com' },
      { key: 'sandboxUrl', label: 'Sandbox URL (Test)', varsayilan: 'https://sandbox-api.iyzipay.com' },
    ] },
  // Etappe 2 (08.12.2026): Rechnung über KolayBi (Compendus, gleicher Zugang wie Cankartim). lib/kolaybi.js, lib/fatura.js.
  // Schlüssel trägt nur Burak ein. live schreibt Belege nur auf Prod und nur für echte iyzico-Zahlungen (lib/fatura.js).
  { key: 'kolaybi', ad: 'KolayBi e-Fatura / e-Arşiv', aciklama: 'Paket/kredi ödemesinden sonra otomatik fatura (Compendus KolayBi hesabı). Test = KolayBi sandbox. Staging’de canlı modda yalnız bağlantı testi; yasal belge yalnız Prod + gerçek ödeme', kategori: 'muhasebe', ikon: '🧾',
    modlar: ['disabled', 'test', 'live'], varsayilanMod: 'disabled',
    alanlar: [
      { key: 'apiKey', label: 'API Key', secret: true, zorunlu: true, env: 'KOLAYBI_API_KEY' },
      { key: 'channel', label: 'Channel', secret: true, zorunlu: true, env: 'KOLAYBI_CHANNEL' },
      { key: 'baseUrl', label: 'Base URL (Live)', varsayilan: 'https://ofis-api.kolaybi.com' },
      { key: 'sandboxUrl', label: 'Sandbox URL (Test)', varsayilan: 'https://ofis-sandbox-api.kolaybi.com' },
      { key: 'otomatik', label: 'Ödeme sonrası otomatik fatura', tip: 'select', secenekler: ['evet', 'hayir'], varsayilan: 'evet' },
    ] },
  // Paket 26-G (08.12.2026): Zahlung + Rechnung über das CNKRT-Gateway (lib/gateway.js). Schlüssel nur aus
  // /etc/kapbeni.env (KAPBENI_GATEWAY_*, trägt Burak ein), im Admin nur „tanımlı / değil“. Modus-Standard aus
  // KAPBENI_GATEWAY_MOD. Aktiv = Kasse läuft über das Gateway statt direkt über iyzico.
  // v1.102.1: Rückfall auf die Namen des Gateway-Betreibers GATEWAY_KAPBENI_* (envYedek), KAPBENI_GATEWAY_* hat Vorrang.
  // Ohne gesetzten Modus: sind die Schlüssel da, gilt „test“ (nur außerhalb prod); „live“ nie ohne ausdrücklichen Wert.
  { key: 'cankartim_gateway', ad: 'Cankartim Ödeme Gateway', aciklama: 'Paket/kredi/Süper ödemeleri ve faturalar Cankartim sunucusu üzerinden (iyzico + KolayBi). Webhook: https://kapbeni.com/api/odeme/gateway-webhook', kategori: 'odeme', ikon: '🏦',
    modlar: ['disabled', 'test', 'live'], varsayilanMod: gatewayStandardMod(),
    alanlar: [
      { key: 'baseUrl', label: 'Gateway Base URL', zorunlu: true, env: 'KAPBENI_GATEWAY_BASE_URL', envYedek: 'GATEWAY_KAPBENI_BASE_URL', varsayilan: 'https://test.cankartim.com/api/odeme-gateway/kapbeni/v1' },
      { key: 'keyId', label: 'Key-Id (KAPBENI_GATEWAY_KEY_ID, .env)', secret: true, zorunlu: true, env: 'KAPBENI_GATEWAY_KEY_ID', envYedek: 'GATEWAY_KAPBENI_KEY_ID', envSadece: true },
      { key: 'secret', label: 'Secret (KAPBENI_GATEWAY_SECRET, .env)', secret: true, tamGizli: true, zorunlu: true, env: 'KAPBENI_GATEWAY_SECRET', envYedek: 'GATEWAY_KAPBENI_SECRET', envSadece: true },
      { key: 'webhookSecret', label: 'Webhook-Secret (KAPBENI_GATEWAY_WEBHOOK_SECRET, .env)', secret: true, tamGizli: true, zorunlu: true, env: 'KAPBENI_GATEWAY_WEBHOOK_SECRET', envYedek: 'GATEWAY_KAPBENI_WEBHOOK_SECRET', envSadece: true },
      { key: 'webhookUrl', label: 'Webhook URL (Gateway’e bildirilen)', env: 'KAPBENI_GATEWAY_WEBHOOK_URL', envYedek: 'GATEWAY_KAPBENI_WEBHOOK_URL', varsayilan: 'https://kapbeni.com/api/odeme/gateway-webhook' },
      { key: 'returnOrigin', label: 'Return-Origin', env: 'KAPBENI_GATEWAY_RETURN_ORIGIN', envYedek: 'GATEWAY_KAPBENI_RETURN_ORIGIN', varsayilan: 'https://kapbeni.com' },
    ] },
  // Sammelliste 2, Punkt 19: Push an die App. Service-Account-JSON trägt Burak selbst ein (Firebase-Konsole).
  { key: 'fcm', ad: 'Firebase Push (FCM)', aciklama: 'Uygulamaya anlık bildirim: yeni mesaj', kategori: 'bildirim', ikon: '🔔',
    modlar: ['disabled', 'live'], varsayilanMod: 'disabled',
    alanlar: [
      { key: 'projectId', label: 'Firebase Project ID', zorunlu: true, placeholder: 'kapbeni-app' },
      { key: 'serviceAccount', label: 'Service Account JSON (içeriğin tamamı)', secret: true, zorunlu: true, tip: 'textarea' },
    ] },
  { key: 'resend', ad: 'Resend E-Posta', aciklama: 'Sistem e-postaları (şifre sıfırlama, bildirimler) Resend API ile', kategori: 'eposta', ikon: '📨',
    modlar: ['disabled', 'live'], varsayilanMod: 'disabled',
    alanlar: [
      { key: 'apiKey', label: 'API Key', secret: true, zorunlu: true, env: 'RESEND_API_KEY' },
      { key: 'from', label: 'Gönderen (From)', zorunlu: true, env: 'RESEND_FROM', placeholder: 'Kap Beni <destek@compendus.com>' },
      { key: 'replyTo', label: 'Reply-To', env: 'RESEND_REPLY_TO', placeholder: 'destek@compendus.com' },
    ] },
  { key: 'turnstile', ad: 'Cloudflare Turnstile', aciklama: 'Bot koruması: admin girişi, şifre sıfırlama, müşteri giriş/kayıt', kategori: 'guvenlik', ikon: '🛡️',
    modlar: ['disabled', 'test', 'live'], varsayilanMod: 'test',
    alanlar: [
      { key: 'siteKey', label: 'Site Key', zorunlu: true, env: 'TURNSTILE_SITE_KEY' },
      { key: 'secretKey', label: 'Secret Key', secret: true, zorunlu: true, env: 'TURNSTILE_SECRET_KEY' },
    ] },
  { key: 'google_musteri', ad: 'Google ile Giriş (Müşteri)', aciklama: 'Müşteri girişi ve kaydı için Google OAuth', kategori: 'giris', ikon: '🔑',
    modlar: ['disabled', 'live'], varsayilanMod: 'disabled',
    alanlar: [
      { key: 'clientId', label: 'Client ID', zorunlu: true, placeholder: 'xxxx.apps.googleusercontent.com' },
      { key: 'clientSecret', label: 'Client Secret', secret: true, zorunlu: true },
      { key: 'redirectUris', label: 'İzinli Redirect URI’lar (satır başına bir)', tip: 'textarea', zorunlu: true, placeholder: 'https://kapbeni.com/api/auth/google/callback' },
    ] },
  // v1.60 Apple (Sitzung 15: Team 58BFRTMC2M, Services ID com.kapbeni.web, Key 9W7RBTRS65 „Kap Beni Sign in with Apple“).
  // Die IDs sind nicht geheim (Standard vorbelegt); den privaten Schlüssel (.p8) trägt Burak selbst ein.
  { key: 'apple_musteri', ad: 'Apple ile Giriş (Müşteri)', aciklama: 'Müşteri girişi ve kaydı için Sign in with Apple', kategori: 'giris', ikon: '🍎',
    modlar: ['disabled', 'live'], varsayilanMod: 'disabled',
    alanlar: [
      { key: 'teamId', label: 'Team ID', zorunlu: true, varsayilan: '58BFRTMC2M', placeholder: '58BFRTMC2M' },
      { key: 'servicesId', label: 'Services ID (client_id)', zorunlu: true, varsayilan: 'com.kapbeni.web', placeholder: 'com.kapbeni.web' },
      { key: 'keyId', label: 'Key ID', zorunlu: true, varsayilan: '9W7RBTRS65', placeholder: '9W7RBTRS65' },
      { key: 'privateKey', label: 'Private Key (.p8 dosyasının içeriği, BEGIN/END satırlarıyla)', secret: true, zorunlu: true },
      { key: 'redirectUris', label: 'İzinli Return URL’ler (satır başına bir)', tip: 'textarea', zorunlu: true,
        varsayilan: 'https://kapbeni.com/api/auth/apple/callback', placeholder: 'https://kapbeni.com/api/auth/apple/callback' },
    ] },
  // Stufe 1 (08.12.2026): Versand über lib/sms/netgsm.js (OTP-API). Zugangsdaten trägt nur Burak ein.
  // Aktif-Schalter = Çalışma Modu (Devre dışı / Canlı). Passwort wird ohne Endziffern maskiert (tamGizli).
  { key: 'netgsm', ad: 'NetGSM SMS', aciklama: 'OTP SMS (doğrulama kodu) NetGSM API ile. Yalnız TR cep numaraları, tek tek, en fazla 155 karakter, Türkçe karakter yok', kategori: 'sms', ikon: '📱',
    modlar: ['disabled', 'live'], varsayilanMod: 'disabled',
    alanlar: [
      { key: 'usercode', label: 'Kullanıcı Adı (Abone No)', zorunlu: true, placeholder: '850xxxxxxx' },
      { key: 'password', label: 'Şifre (API Kullanıcısı alt kullanıcı şifresi)', secret: true, tamGizli: true, zorunlu: true },
      { key: 'msgheader', label: 'Başlık (Gönderici Adı)', zorunlu: true, varsayilan: 'COMPENDSBIL', placeholder: 'COMPENDSBIL' },
      // App 0.7.1: automatische Code-Übernahme (lib/sms/otp.js smsMetni). Kein Geheimnis: der App-Hash steht in jeder SMS.
      // Test-Hash = Test-Keystore (android-kyc/keystore, Zertifikat-SHA-256 05cfdb25…). Play-Hash erst nach Play App Signing.
      { key: 'otpOtomatik', label: 'Kodu otomatik okuma satırı (SMS sonuna @alan #kod + uygulama hash)', tip: 'select', secenekler: ['evet', 'hayir'], varsayilan: 'evet' },
      { key: 'appHashTest', label: 'Android uygulama hash – test APK (11 karakter; birden fazla: boşlukla)', varsayilan: 'DHhGDVkw55o', placeholder: 'DHhGDVkw55o' },
      { key: 'appHashPlay', label: 'Android uygulama hash – Google Play imza anahtarı (yayından sonra)', placeholder: 'Play uygulama imzalama sertifikasından hesaplanır' },
      { key: 'webotpAlan', label: 'WebOTP alan adı (tarayıcıda otomatik kod)', varsayilan: 'kapbeni.com', placeholder: 'kapbeni.com' },
    ] },
  // v1.64: aktiv (lib/medyaDepo.js). Öffentliche Medien gehen zusätzlich nach R2, Löschen löscht auch dort.
  { key: 'r2', ad: 'Cloudflare R2', aciklama: 'Görseller ve videolar R2’ye de yüklenir; silinen dosya R2’den de silinir', kategori: 'depolama', ikon: '☁️',
    modlar: ['disabled', 'live'], varsayilanMod: 'disabled',
    alanlar: [
      { key: 'accountId', label: 'Account ID', zorunlu: true, env: 'R2_ACCOUNT_ID' },
      { key: 'accessKeyId', label: 'Access Key ID', secret: true, zorunlu: true, env: 'R2_ACCESS_KEY_ID' },
      { key: 'secretAccessKey', label: 'Secret Access Key', secret: true, zorunlu: true, env: 'R2_SECRET_ACCESS_KEY' },
      { key: 'bucket', label: 'Bucket', zorunlu: true, env: 'R2_BUCKET' },
      { key: 'publicUrl', label: 'Public URL (opsiyonel)', env: 'R2_PUBLIC_URL' },
      { key: 'endpoint', label: 'Endpoint (opsiyonel, ör. AB yetki alanı)', placeholder: 'https://<account>.eu.r2.cloudflarestorage.com' },
    ] },
  // Yedekleme: einziges Fernziel ist das externe NAS (wie bei Cankartim). Standard aus/leer.
  { key: 'nas_yedek', ad: 'NAS Yedek', aciklama: 'Yedekler rsync/ssh ile NAS’a (Tailscale). Öneri: cankartim-nas (100.85.213.68), yalnız Kap Beni’ye ait ayrı bir klasör (ör. …/kapbeni-yedek, Burak açar); Cankartim verilerine erişim yok. SSH anahtarı yalnız dosya olarak sunucuda durur', kategori: 'depolama', ikon: '🗃️',
    modlar: ['disabled', 'live'], varsayilanMod: 'disabled',
    alanlar: [
      { key: 'host', label: 'Host (Tailscale adı)', zorunlu: true, placeholder: 'ör. cankartim-nas' },
      { key: 'port', label: 'SSH port', varsayilan: '22' },
      { key: 'kullanici', label: 'Kullanıcı', zorunlu: true, placeholder: 'kapbeni-yedek' },
      { key: 'hedef_yol', label: 'Hedef yol (rrsync ile boş bırakılabilir)', placeholder: 'ör. /mnt/…/kapbeni-yedek (yalnız Kap Beni)' },
      { key: 'anahtar_dosya', label: 'SSH anahtar dosyası (sunucuda)', varsayilan: '/root/.ssh/kapbeni_yedek' },
    ] },
  { key: 'meilisearch', ad: 'Meilisearch', aciklama: 'İlan arama motoru', kategori: 'arama', ikon: '🔎',
    modlar: ['disabled', 'live'], varsayilanMod: 'live',
    alanlar: [
      { key: 'host', label: 'Host', zorunlu: true, env: 'MEILI_HOST', varsayilan: 'http://127.0.0.1:7700' },
      { key: 'apiKey', label: 'Master/API Key', secret: true, zorunlu: true, env: 'MEILI_MASTER_KEY' },
    ] },
  { key: 'nominatim', ad: 'Nominatim (OSM)', aciklama: '“Konumu Kullan”: koordinattan il/ilçe', kategori: 'harita', ikon: '🗺️',
    modlar: ['disabled', 'live'], varsayilanMod: 'live',
    alanlar: [
      { key: 'userAgent', label: 'User-Agent', zorunlu: true, varsayilan: 'KapBeni/1.0 (+https://kapbeni.com; destek@compendus.com)' },
      { key: 'email', label: 'İletişim e-postası', varsayilan: 'destek@compendus.com' },
    ] },
];
const tanim = (key) => SAGLAYICILAR.find((s) => s.key === key);

// ── Verschluesselung (AES-256-GCM) ──────────────────────────────────────────
function anahtar() {
  const hex = process.env.INTEGRATION_ENCRYPTION_KEY || '';
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error('INTEGRATION_ENCRYPTION_KEY fehlt oder ist ungültig');
  return Buffer.from(hex, 'hex');
}
function sifrele(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', anahtar(), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj || {}), 'utf8'), c.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}
function coz(zarf) {
  if (!zarf || !zarf.ct) return {};
  const d = crypto.createDecipheriv('aes-256-gcm', anahtar(), Buffer.from(zarf.iv, 'base64'));
  d.setAuthTag(Buffer.from(zarf.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(zarf.ct, 'base64')), d.final()]).toString('utf8'));
}
const maskele = (v) => { const s = String(v || ''); return s ? MASKE + (s.length > 8 ? s.slice(-4) : '') : ''; };
const maskeMi = (v) => typeof v === 'string' && v.startsWith(MASKE);
const dolu = (v) => v != null && String(v).trim() !== '';

// ── Lesen (mit kurzem Zwischenspeicher) ─────────────────────────────────────
// 10 s: Aenderungen aus dem Admin-Prozess erreichen die API spaetestens nach 10 s.
const _cache = new Map(); const CACHE_MS = 10_000;
function cacheLeeren(key) { key ? _cache.delete(key) : _cache.clear(); }

async function satirOku(key) {
  try { const { rows } = await pool().query('SELECT e.*, a.ad_soyad AS guncelleyen_ad FROM entegrasyon_ayarlari e LEFT JOIN admin_users a ON a.id=e.guncelleyen WHERE e.provider=$1', [key]); return rows[0] || null; }
  catch (e) { if (e.code === '42P01') return null; throw e; } // Tabelle fehlt -> wie leer
}

/** Effektive Konfiguration: { key, mod, aktif, degerler, kaynak:{feld:'db'|'env'|'default'|null}, satir } */
async function ayar(key) {
  const t = tanim(key); if (!t) throw new Error('Bilinmeyen sağlayıcı: ' + key);
  const c = _cache.get(key); if (c && Date.now() - c.at < CACHE_MS) return c.v;
  const satir = await satirOku(key);
  let db = {};
  if (satir?.credentials) { try { db = coz(satir.credentials); } catch (e) { console.error('[entegrasyon] entschluesseln', key, e.message); db = {}; } }
  const cfg = satir?.config || {};
  const degerler = {}; const kaynak = {};
  for (const a of t.alanlar) {
    const dbWert = a.envSadece ? undefined : (a.secret ? db[a.key] : cfg[a.key]);
    if (dolu(dbWert)) { degerler[a.key] = String(dbWert); kaynak[a.key] = 'db'; }
    else if (a.env && dolu(process.env[a.env])) { degerler[a.key] = process.env[a.env]; kaynak[a.key] = 'env'; }
    else if (a.envYedek && dolu(process.env[a.envYedek])) { degerler[a.key] = process.env[a.envYedek]; kaynak[a.key] = 'env'; }
    else if (dolu(a.varsayilan)) { degerler[a.key] = a.varsayilan; kaynak[a.key] = 'default'; }
    else { degerler[a.key] = ''; kaynak[a.key] = null; }
  }
  let mod = satir?.mod || t.varsayilanMod;
  if (!t.modlar.includes(mod)) mod = t.varsayilanMod;
  const v = { key, mod, aktif: mod !== 'disabled', degerler, kaynak, satir, modKaynak: satir ? 'db' : 'default' };
  _cache.set(key, { at: Date.now(), v });
  return v;
}

/** Bereitschaft wie Cankartım readiness.ts: disabled | missing | ready | verified */
function hazirlik(t, a) {
  const zorunlu = t.alanlar.filter((x) => x.zorunlu);
  // Turnstile im Testmodus nutzt die offiziellen Testschluessel — dann fehlt nichts.
  const testSchluessel = t.key === 'turnstile' && a.mod === 'test';
  const eksik = testSchluessel ? [] : zorunlu.filter((x) => !dolu(a.degerler[x.key])).map((x) => x.label);
  const mevcut = zorunlu.length - eksik.length;
  let durum;
  if (a.mod === 'disabled') durum = 'disabled';
  else if (eksik.length) durum = 'missing';
  else if (a.satir?.son_test_sonuc === 'ok' && a.satir.son_test_at && (!a.satir.guncellendi_at || new Date(a.satir.son_test_at) >= new Date(a.satir.guncellendi_at))) durum = 'verified';
  else durum = 'ready';
  const ozet = { disabled: 'Devre dışı bırakıldı', missing: `${eksik.length} zorunlu alan eksik`,
    ready: testSchluessel ? 'Test modu: Cloudflare test anahtarları kullanılıyor' : 'Zorunlu alanlar tamam, bağlantı testi bekleniyor', verified: testSchluessel ? 'Test modu: Cloudflare test anahtarları, son test başarılı' : 'Zorunlu alanlar tamam, son test başarılı' }[durum];
  return { durum, eksik, mevcut, toplam: zorunlu.length, ozet };
}

/** Fuer die Admin-Maske: alles maskiert, nie Klartext-Geheimnisse. */
async function listeMaskeli() {
  const out = [];
  for (const t of SAGLAYICILAR) {
    const a = await ayar(t.key);
    const h = hazirlik(t, a);
    out.push({
      key: t.key, ad: t.ad, aciklama: t.aciklama, kategori: t.kategori, ikon: t.ikon, hazirlik: !!t.hazirlik,
      modlar: t.modlar, mod: a.mod, modKaynak: a.modKaynak, aktif: a.aktif, readiness: h,
      alanlar: t.alanlar.map((x) => ({ key: x.key, label: x.label, secret: !!x.secret, zorunlu: !!x.zorunlu,
        envSadece: !!x.envSadece, tip: x.tip || 'text', secenekler: x.secenekler || null, dinamik: x.dinamik || null, placeholder: x.placeholder || x.varsayilan || '',
        env: x.env ? (x.envYedek ? `${x.env} / ${x.envYedek}` : x.env) : null, kaynak: a.kaynak[x.key], dolu: dolu(a.degerler[x.key]),
        deger: x.secret ? (x.tamGizli ? (dolu(a.degerler[x.key]) ? MASKE : '') : maskele(a.degerler[x.key])) : a.degerler[x.key] })),
      son_test_at: a.satir?.son_test_at || null, son_test_sonuc: a.satir?.son_test_sonuc || null,
      son_test_mesaj: a.satir?.son_test_mesaj || null, guncellendi_at: a.satir?.guncellendi_at || null,
      guncelleyen: a.satir?.guncelleyen_ad || null,
      turnstileTest: t.key === 'turnstile' && a.mod === 'test',
    });
  }
  return out;
}

/** Speichern. Geheime Felder: leer oder Maske -> gespeicherten Wert behalten; "__SIL__" leert. */
async function kaydet(key, { mod, degerler = {} }, adminId) {
  const t = tanim(key); if (!t) { const e = new Error('Bilinmeyen sağlayıcı'); e.status = 404; throw e; }
  if (mod && !t.modlar.includes(mod)) { const e = new Error('Geçersiz mod: ' + mod); e.status = 400; throw e; }
  if (key === 'cankartim_gateway' && mod === 'live' && ORTAM !== 'prod') { const e = new Error('Staging sunucusunda gateway canlı moda alınamaz (yalnız test).'); e.status = 400; throw e; }
  if (key === 'iyzico' && mod === 'live' && ORTAM !== 'prod') { const e = new Error('Staging sunucusunda iyzico canlı moda alınamaz (yalnız test/sandbox).'); e.status = 400; throw e; }
  const satir = await satirOku(key);
  let gizli = {}; if (satir?.credentials) { try { gizli = coz(satir.credentials); } catch { gizli = {}; } }
  const cfg = { ...(satir?.config || {}) };
  for (const a of t.alanlar) {
    if (a.envSadece || !(a.key in degerler)) continue;
    let v = degerler[a.key]; v = v == null ? '' : String(v).trim();
    if (a.secret) {
      if (v === '__SIL__') delete gizli[a.key];
      else if (v && !maskeMi(v)) gizli[a.key] = v.slice(0, 4000);
    } else if (v) cfg[a.key] = v.slice(0, 4000); else delete cfg[a.key];
  }
  const yeniMod = mod || satir?.mod || t.varsayilanMod;
  await pool().query(
    `INSERT INTO entegrasyon_ayarlari(provider,kategori,mod,aktif,credentials,config,guncelleyen,guncellendi_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,NOW())
     ON CONFLICT(provider) DO UPDATE SET kategori=EXCLUDED.kategori, mod=EXCLUDED.mod, aktif=EXCLUDED.aktif,
       credentials=EXCLUDED.credentials, config=EXCLUDED.config, guncelleyen=EXCLUDED.guncelleyen, guncellendi_at=NOW()`,
    [key, t.kategori, yeniMod, yeniMod !== 'disabled', Object.keys(gizli).length ? sifrele(gizli) : null, cfg, adminId || null]);
  cacheLeeren(key);
  return ayar(key);
}

// ── Verbindungstests (lesend, ohne Nebenwirkungen) ──────────────────────────
const zamanAsimi = (ms) => AbortSignal.timeout(ms);

function iyzicoAuth(apiKey, secretKey, uriPath, body) {
  // IYZWSv2: HMAC-SHA256(secret, randomKey + uriPath + body) -> base64("apiKey:..&randomKey:..&signature:..")
  const rnd = Date.now() + crypto.randomBytes(6).toString('hex');
  const sig = crypto.createHmac('sha256', secretKey).update(rnd + uriPath + body).digest('hex');
  const auth = 'IYZWSv2 ' + Buffer.from(`apiKey:${apiKey}&randomKey:${rnd}&signature:${sig}`).toString('base64');
  return { Authorization: auth, 'x-iyzi-rnd': rnd, 'Content-Type': 'application/json' };
}

const TESTLER = {
  async claude(a) {
    const Anthropic = require('@anthropic-ai/sdk');
    const client = new Anthropic({ apiKey: a.degerler.apiKey, timeout: 10000, maxRetries: 0 });
    const m = await client.models.retrieve(a.degerler.model);
    return `Anahtar geçerli, model erişilebilir (${m.id})`;
  },
  async iyzico(a) {
    // Immer gegen die Sandbox, solange nicht prod (keine echten Zahlungen).
    const basis = (a.mod === 'live' && ORTAM === 'prod') ? a.degerler.baseUrl : a.degerler.sandboxUrl;
    const uri = '/payment/iyzipos/installment';
    const body = JSON.stringify({ locale: 'tr', conversationId: 'kp-admin-test-' + Date.now(), binNumber: '450634', price: '100.00' });
    const r = await fetch(basis.replace(/\/$/, '') + uri, { method: 'POST', headers: iyzicoAuth(a.degerler.apiKey, a.degerler.secretKey, uri, body), body, signal: zamanAsimi(12000) });
    const d = await r.json().catch(() => ({}));
    if (d.status !== 'success') throw new Error(`${d.errorCode || r.status}: ${d.errorMessage || 'iyzico yanıtı başarısız'}`);
    return `installmentInfo başarılı (${basis.includes('sandbox') ? 'sandbox' : 'live'})`;
  },
  async resend(a) {
    const r = await fetch('https://api.resend.com/domains', { headers: { Authorization: `Bearer ${a.degerler.apiKey}` }, signal: zamanAsimi(10000) });
    if (r.status === 401 || r.status === 403) throw new Error('API anahtarı reddedildi (' + r.status + ')');
    if (!r.ok) throw new Error('Resend yanıtı ' + r.status);
    const d = await r.json().catch(() => ({}));
    return `API anahtarı geçerli (${(d.data || []).length} alan adı)`;
  },
  async turnstile(a) {
    const secret = a.mod === 'test' ? TURNSTILE_TEST.secretKey : a.degerler.secretKey;
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST',
      body: new URLSearchParams({ secret, response: 'XXXX.DUMMY.TOKEN.XXXX' }), signal: zamanAsimi(10000) });
    const d = await r.json();
    const kodlar = d['error-codes'] || [];
    if (a.mod === 'test') { if (!d.success) throw new Error('Test anahtarı beklenen sonucu vermedi: ' + kodlar.join(',')); return 'Test modu: Cloudflare test anahtarları çalışıyor'; }
    if (kodlar.includes('invalid-input-secret')) throw new Error('Secret Key geçersiz');
    return 'Secret Key Cloudflare tarafından kabul edildi';
  },
  async google_musteri(a) { return googleTest(a); },
  async apple_musteri(a) { return appleTest(a); },
  async meilisearch(a) {
    const h = a.degerler.host.replace(/\/$/, '');
    const r1 = await fetch(h + '/health', { signal: zamanAsimi(5000) });
    if (!r1.ok) throw new Error('Meilisearch erreichbar değil (' + r1.status + ')');
    const r2 = await fetch(h + '/indexes', { headers: { Authorization: `Bearer ${a.degerler.apiKey}` }, signal: zamanAsimi(5000) });
    if (!r2.ok) throw new Error('Anahtar reddedildi (' + r2.status + ')');
    const d = await r2.json();
    return `Sağlıklı, ${d.total ?? (d.results || []).length} indeks`;
  },
  async nominatim(a) {
    const r = await fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=41.0082&lon=28.9784&zoom=10',
      { headers: { 'User-Agent': a.degerler.userAgent }, signal: zamanAsimi(10000) });
    if (!r.ok) throw new Error('Nominatim yanıtı ' + r.status);
    const d = await r.json();
    return `Yanıt alındı (${d.address?.province || d.address?.city || d.display_name?.split(',')[0] || 'ok'})`;
  },
  // Nur Başlık-Liste abfragen (GET msgheader) – es wird keine SMS gesendet
  async netgsm(a) { return require('./sms/netgsm').baglantiTesti(a.degerler); },
  async r2(a) { return require('./medyaDepo').baglantiTesti(a.degerler); },
  async fcm(a) { return require('./push').test(a); },
  async nas_yedek(a) { return require('./nasYedek').yoklama(a.degerler); },
  // Nur Token holen – es wird nichts angelegt (kein Cari, kein Beleg)
  async kolaybi(a) { return require('./kolaybi').baglantiTesti(a.degerler, a.mod); },
  // Paket 26-G: signierter GET /odeme/ping (keine Zahlung, kein Beleg)
  async cankartim_gateway(a) {
    const G = require('./gateway');
    const cfg = G.cfgAus(a);
    if (!cfg) throw new Error('Gateway yapılandırması eksik veya Base URL geçersiz (https gerekli)');
    return G.ping(cfg);
  },
};
async function googleTest(a) {
  // Unbrauchbarer Code: invalid_grant = Client-ID/Secret stimmen, invalid_client = falsch.
  const uri = String(a.degerler.redirectUris || '').split(/\s+/).filter(Boolean)[0] || 'https://kapbeni.com';
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', signal: zamanAsimi(10000),
    body: new URLSearchParams({ code: 'kp-test', client_id: a.degerler.clientId, client_secret: a.degerler.clientSecret, redirect_uri: uri, grant_type: 'authorization_code' }) });
  const d = await r.json().catch(() => ({}));
  if (d.error === 'invalid_client' || d.error === 'unauthorized_client') throw new Error('Client ID/Secret reddedildi (' + d.error + ')');
  if (d.error === 'invalid_grant' || d.error === 'redirect_uri_mismatch') return 'Client ID/Secret Google tarafından tanındı';
  throw new Error('Beklenmeyen yanıt: ' + (d.error || r.status));
}

// ── Sign in with Apple (v1.60) ──────────────────────────────────────────────
// Client-Secret = ES256-JWT, signiert mit dem .p8-Schlüssel (kid = Key ID, iss = Team ID, sub = Services ID).
// Das Admin-Feld ist ein Passwortfeld und verliert beim Einfügen die Zeilenumbrüche → PEM neu aufbauen.
function applePem(roh) {
  const b64 = String(roh || '').replace(/-----(BEGIN|END)[A-Z ]*-----/g, '').replace(/[^A-Za-z0-9+/=]/g, '');
  if (b64.length < 100) throw new Error('Private Key eksik veya geçersiz');
  return `-----BEGIN PRIVATE KEY-----\n${b64.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
}
function appleClientSecret(d) {
  const jwt = require('jsonwebtoken');
  let key;
  try { key = crypto.createPrivateKey(applePem(d.privateKey)); } catch { throw new Error('Private Key okunamadı (.p8 içeriğini kontrol edin)'); }
  if (key.asymmetricKeyType !== 'ec') throw new Error('Private Key bir Apple .p8 (EC P-256) anahtarı değil');
  return jwt.sign({ iss: d.teamId, sub: d.servicesId, aud: 'https://appleid.apple.com' }, key,
    { algorithm: 'ES256', keyid: d.keyId, expiresIn: '10m' });
}
async function appleTest(a) {
  // Unbrauchbarer Code: invalid_grant = Client stimmt, invalid_client = Team/Key/Services/Schlüssel falsch.
  const d = a.degerler;
  const uri = String(d.redirectUris || '').split(/\s+/).filter(Boolean)[0];
  const r = await fetch('https://appleid.apple.com/auth/token', { method: 'POST', signal: zamanAsimi(10000),
    body: new URLSearchParams({ client_id: d.servicesId, client_secret: appleClientSecret(d), code: 'kp-test', grant_type: 'authorization_code', redirect_uri: uri }) });
  const j = await r.json().catch(() => ({}));
  if (j.error === 'invalid_client') throw new Error('Apple istemciyi reddetti (invalid_client): Team ID, Key ID, Services ID veya Private Key hatalı');
  if (j.error === 'invalid_grant') return 'Apple istemciyi tanıdı (Team, Key, Services ID ve anahtar doğru)';
  throw new Error('Beklenmeyen yanıt: ' + (j.error || r.status));
}
/** Apple-Login nur live und vollständig (Schlüssel muss sich lesen lassen). */
async function appleAyar() {
  const a = await ayar('apple_musteri').catch(() => null);
  if (!a || a.mod !== 'live') return null;
  const d = a.degerler;
  const uris = String(d.redirectUris || '').split(/\s+/).filter(Boolean);
  if (!dolu(d.teamId) || !dolu(d.servicesId) || !dolu(d.keyId) || !dolu(d.privateKey) || !uris.length) return null;
  try { applePem(d.privateKey); } catch { return null; }
  return { teamId: d.teamId, servicesId: d.servicesId, keyId: d.keyId, privateKey: d.privateKey, redirectUris: uris };
}
function appleAuthUrl(cfg, state, nonce, redirectUri = cfg.redirectUris[0]) {
  const u = new URL('https://appleid.apple.com/auth/authorize');
  u.search = new URLSearchParams({ client_id: cfg.servicesId, redirect_uri: redirectUri, response_type: 'code',
    scope: 'name email', response_mode: 'form_post', state, nonce }).toString();
  return u.toString();
}
// Apple-Schlüssel (JWKS) 1 h zwischenspeichern; unbekannte kid → einmal neu laden (Schlüsselwechsel)
let _appleJwks = { at: 0, keys: [] };
async function appleSchluessel(kid) {
  const finde = () => _appleJwks.keys.find((k) => k.kid === kid);
  if (!finde() || Date.now() - _appleJwks.at > 3600e3) {
    const r = await fetch('https://appleid.apple.com/auth/keys', { signal: zamanAsimi(10000) });
    const j = await r.json();
    if (!Array.isArray(j.keys)) throw new Error('Apple: JWKS alınamadı');
    _appleJwks = { at: Date.now(), keys: j.keys };
  }
  const k = finde();
  if (!k) throw new Error('Apple: anahtar bulunamadı');
  return crypto.createPublicKey({ key: k, format: 'jwk' });
}
/** id_token prüfen: Signatur gegen Apple-JWKS (RS256), iss, aud = Services ID, Ablauf, nonce. */
async function appleIdTokenPruefen(cfg, idToken, nonce) {
  const jwt = require('jsonwebtoken');
  const kopf = jwt.decode(String(idToken || ''), { complete: true });
  if (!kopf?.header?.kid) throw new Error('Apple: id_token biçimi hatalı');
  const c = jwt.verify(idToken, await appleSchluessel(kopf.header.kid),
    { algorithms: ['RS256'], issuer: 'https://appleid.apple.com', audience: cfg.servicesId });
  if (!nonce || c.nonce !== nonce) throw new Error('Apple: nonce uyuşmuyor');
  if (!c.sub) throw new Error('Apple: sub yok');
  const email = c.email ? String(c.email).toLowerCase() : null;
  const dogrulandi = c.email_verified === true || c.email_verified === 'true';
  return { sub: String(c.sub), email, emailDogrulandi: !!email && dogrulandi,
    gizli: c.is_private_email === true || c.is_private_email === 'true' };
}
/** Code gegen Tokens tauschen und das id_token prüfen. */
async function appleCodeTausch(cfg, code, nonce, redirectUri = cfg.redirectUris[0]) {
  const r = await fetch('https://appleid.apple.com/auth/token', { method: 'POST', signal: zamanAsimi(10000),
    body: new URLSearchParams({ client_id: cfg.servicesId, client_secret: appleClientSecret(cfg), code: String(code || ''),
      grant_type: 'authorization_code', redirect_uri: redirectUri }) });
  const d = await r.json().catch(() => ({}));
  if (!d.id_token) throw new Error('Apple: ' + (d.error || 'id_token yok'));
  return appleIdTokenPruefen(cfg, d.id_token, nonce);
}

async function test(key, adminId) {
  const t = tanim(key); if (!t) { const e = new Error('Bilinmeyen sağlayıcı'); e.status = 404; throw e; }
  const a = await ayar(key);
  let sonuc, mesaj;
  const eksik = hazirlik(t, a).eksik;
  if (a.mod === 'disabled') { sonuc = 'hata'; mesaj = 'Devre dışı — test yapılmadı'; }
  else if (eksik.length && !(key === 'turnstile' && a.mod === 'test')) { sonuc = 'hata'; mesaj = 'Eksik alanlar: ' + eksik.join(', '); }
  else {
    try { mesaj = await TESTLER[key](a); sonuc = 'ok'; }
    catch (e) { sonuc = 'hata'; mesaj = String(e.message || e).slice(0, 300); }
  }
  // Nur die Testspalten schreiben; eine Zeile entsteht notfalls mit dem Standardmodus.
  await pool().query(
    `INSERT INTO entegrasyon_ayarlari(provider,kategori,mod,aktif,son_test_at,son_test_sonuc,son_test_mesaj)
     VALUES($1,$2,$3,$4,NOW(),$5,$6)
     ON CONFLICT(provider) DO UPDATE SET son_test_at=NOW(), son_test_sonuc=EXCLUDED.son_test_sonuc, son_test_mesaj=EXCLUDED.son_test_mesaj`,
    [key, t.kategori, a.mod, a.aktif, sonuc, mesaj]);
  cacheLeeren(key);
  return { ok: sonuc === 'ok', sonuc, mesaj, test_at: new Date().toISOString() };
}

// ── Helfer fuer die Nutzung im Code ─────────────────────────────────────────
/**
 * Turnstile-Einstellungen fuer die Oberflaeche (nie das Secret).
 * opt.testHost (09.12.2026): Anfrage kam ueber test.kapbeni.com (lib/host.js, nur Host-Header) →
 * offizielle Cloudflare-Testschluessel, solange Turnstile nicht ganz abgeschaltet ist.
 */
async function turnstileGenel(opt = {}) {
  const a = await ayar('turnstile').catch(() => null);
  if (!a || a.mod === 'disabled') return { aktif: false, mod: 'disabled', siteKey: null };
  if (a.mod === 'test' || opt.testHost) return { aktif: true, mod: 'test', siteKey: TURNSTILE_TEST.siteKey };
  if (!dolu(a.degerler.siteKey) || !dolu(a.degerler.secretKey)) return { aktif: false, mod: 'live', siteKey: null };
  return { aktif: true, mod: 'live', siteKey: a.degerler.siteKey };
}
/**
 * Serverseitige Pruefung. live: siteverify (ohne Token oder bei Ablehnung -> ok:false).
 * test: offizielle Testschluessel, es wird nicht geprueft. disabled/ohne Schluessel: nicht geprueft.
 */
async function turnstileDogrula(token, ip, opt = {}) {
  const a = await ayar('turnstile').catch(() => null);
  if (!a || a.mod === 'disabled') return { ok: true, geprueft: false, mod: 'disabled' };
  if (a.mod === 'test') return { ok: true, geprueft: false, mod: 'test' };
  // Testhost: Widget laeuft mit dem Testschluessel, dessen Token besteht immer → keine Pruefung.
  // opt.testHost setzt nur der Server aus dem Host-Header (lib/host.js), nie aus Body/Query.
  // opt.testSchluesselPruefen (Admin-Login auf dem Testhost, 09.12.2026): Token muss da sein und wird gegen das
  // offizielle Test-Secret geprüft (besteht immer) – so läuft der Admin-Login dort wie live, nur mit Testschlüssel.
  if (opt.testHost && !opt.testSchluesselPruefen) return { ok: true, geprueft: false, mod: 'test-host' };
  const secret = opt.testHost ? TURNSTILE_TEST.secretKey : a.degerler.secretKey;
  const modus = opt.testHost ? 'test-host' : 'live';
  if (!opt.testHost && (!dolu(a.degerler.siteKey) || !dolu(a.degerler.secretKey))) return { ok: true, geprueft: false, mod: 'live-eksik' };
  if (!token) return { ok: false, geprueft: true, mod: modus, hata: 'Güvenlik doğrulaması eksik' };
  try {
    const body = new URLSearchParams({ secret, response: String(token) });
    if (ip) body.set('remoteip', ip);
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body, signal: zamanAsimi(8000) });
    const d = await r.json();
    return d.success ? { ok: true, geprueft: true, mod: modus } : { ok: false, geprueft: true, mod: modus, hata: 'Güvenlik doğrulaması başarısız', kodlar: d['error-codes'] };
  } catch (e) {
    console.error('[turnstile] siteverify', e.message);
    return { ok: false, geprueft: true, mod: modus, hata: 'Güvenlik doğrulaması şu an yapılamıyor, lütfen tekrar deneyin' };
  }
}
/** Google-Login (nur Kunden, google_musteri): live und Client-ID/Secret/Redirect gesetzt. Der Parameter bleibt für bestehende Aufrufer. */
async function googleAyar(_hangisi = 'musteri') {
  const a = await ayar('google_musteri').catch(() => null);
  if (!a || a.mod !== 'live') return null;
  const d = a.degerler;
  const uris = String(d.redirectUris || '').split(/\s+/).filter(Boolean);
  if (!dolu(d.clientId) || !dolu(d.clientSecret) || !uris.length) return null;
  return { clientId: d.clientId, clientSecret: d.clientSecret, redirectUris: uris };
}
/** Mail-Kanal: resend (live + Schluessel) > log. SMTP ist am 03.12.2026 entfallen (war nie eingerichtet). */
async function mailKanal() {
  const r = await ayar('resend').catch(() => null);
  if (r && r.mod === 'live' && dolu(r.degerler.apiKey) && dolu(r.degerler.from)) return { kanal: 'resend', ayar: r.degerler };
  return { kanal: 'log', ayar: null };
}

/** Verfuegbare Claude-Modelle (models.list kostet keine Tokens). */
async function claudeModeller() {
  const a = await ayar('claude');
  if (!dolu(a.degerler.apiKey)) return [];
  const Anthropic = require('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: a.degerler.apiKey, timeout: 10000, maxRetries: 0 });
  const liste = [];
  for await (const m of client.models.list({ limit: 100 })) liste.push({ id: m.id, ad: m.display_name || m.id });
  return liste;
}

// ── Google OAuth (Geruest, v1.21) ───────────────────────────────────────────
// Wird nur benutzt, wenn googleAyar() eine vollstaendige, live geschaltete
// Konfiguration liefert. Prueft das ID-Token ueber Googles tokeninfo (aud, email_verified).
// redirectUri: vom Aufrufer passend zum Host gewählt (muss in cfg.redirectUris stehen), sonst die erste.
function googleAuthUrl(cfg, state, redirectUri = cfg.redirectUris[0]) {
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search = new URLSearchParams({ client_id: cfg.clientId, redirect_uri: redirectUri, response_type: 'code',
    scope: 'openid email profile', state, prompt: 'select_account' }).toString();
  return u.toString();
}
async function googleCodeTausch(cfg, code, redirectUri = cfg.redirectUris[0]) {
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', signal: zamanAsimi(10000),
    body: new URLSearchParams({ code: String(code || ''), client_id: cfg.clientId, client_secret: cfg.clientSecret,
      redirect_uri: redirectUri, grant_type: 'authorization_code' }) });
  const d = await r.json().catch(() => ({}));
  if (!d.id_token) throw new Error('Google: ' + (d.error || 'id_token yok'));
  const t = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(d.id_token), { signal: zamanAsimi(10000) });
  const info = await t.json().catch(() => ({}));
  if (info.aud !== cfg.clientId) throw new Error('Google: aud uyuşmuyor');
  if (String(info.email_verified) !== 'true' || !info.email) throw new Error('Google: e-posta doğrulanmamış');
  return { sub: String(info.sub), email: String(info.email).toLowerCase(), ad: info.given_name || null, soyad: info.family_name || null };
}

const kapat = async () => { if (_pool) { const p = _pool; _pool = null; await p.end(); } };

module.exports = { googleAuthUrl, googleCodeTausch, kapat, claudeModeller, SAGLAYICILAR, tanim, ayar, listeMaskeli, kaydet, test, hazirlik, cacheLeeren,
  turnstileGenel, turnstileDogrula, googleAyar, mailKanal, maskele, sifrele, coz, TURNSTILE_TEST, ORTAM, iyzicoAuth,
  appleAyar, appleAuthUrl, appleCodeTausch, appleIdTokenPruefen, appleClientSecret, applePem };
