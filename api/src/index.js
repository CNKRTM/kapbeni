require('dotenv').config({ path: '/etc/kapbeni.env' });
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

// Länderfreigabe vor allem anderen; /_geo ist die Rückfrage von nginx (nur intern erreichbar), siehe lib/ulkeKapisi.js
app.use(require('./lib/ulkeKapisi'));
app.get('/_geo', (req, res) => res.status(204).end());

// Middleware
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
// CORS: wie bisher '*' für alle. Ausnahme Android-App (Capacitor-WebView, Origin https://localhost,
// App-Vertrag 2): Origin gespiegelt + Allow-Credentials, weil die SPA mit credentials:'include'
// abfragt (bei '*' verwirft der Browser solche Antworten). Erlaubte Request-Header spiegelt cors
// (Authorization, Content-Type, X-Kapbeni-Istemci). Die API authentifiziert weiterhin nur per Bearer.
const APP_ORIGINS = ['https://localhost'];
const corsWeb = { origin: '*', methods: ['GET','POST','PUT','DELETE','PATCH'] };
const corsApp = { origin: true, credentials: true, methods: ['GET','POST','PUT','DELETE','PATCH'], maxAge: 600 };
app.use(cors((req, cb) => cb(null, APP_ORIGINS.includes(req.headers.origin) ? corsApp : corsWeb)));
// Paket 26-G: Gateway-Webhook braucht den Rohkörper für die HMAC-Prüfung → vor express.json()
app.post('/api/odeme/gateway-webhook', express.raw({ type: () => true, limit: '256kb' }), require('./routes/gatewayWebhook'));
app.use(express.json({ limit: '10mb' }));
// Fix 26: Bereichs-Sicht nur für Testanfragen (Kopf X-KB-Test-Bereich, nur Testinstanz + 127.0.0.1), siehe lib/bereich.js
app.use(require('./lib/bereich').testGorunum);
// Fix 29: Satıldı-Sichtbarkeit nur für Testanfragen (Kopf X-KB-Test-Satildi, nur Testinstanz + 127.0.0.1), siehe lib/ornekVitrin.js
app.use(require('./lib/ornekVitrin').testGorunum);
app.use(morgan('combined'));
// Archiv beendeter Inserate (Auftragssammlung G) ist NIE oeffentlich — der Admin
// liest es ueber /admin/api/arsiv/dosya/… (authentifiziert). Muss vor dem Static stehen.
app.use(['/uploads/archiv', '/uploads/kyc_temp', '/uploads/belgeler'], (req, res) => res.status(404).json({ hata: 'Bulunamadı' }));
// v1.64: Dateinamen sind eindeutig (uuid/Zeitstempel, Avatar mit ?v) → Browser 1 Jahr,
// Cloudflare-Rand 1 Tag (gelöschte Bilder verschwinden spätestens nach 24 h). Fehlt eine
// Datei lokal, liefert medyaDepo sie aus R2 (wenn im Admin eingerichtet).
const medyaDepo = require('./lib/medyaDepo');
// Fix 8b: Video-/Posterdateien ausgeblendeter Videos (kein aktives Süper) nicht mehr direkt abrufbar (lib/videoSuper.js)
app.use('/uploads/ilanlar', require('./lib/videoSuper').dosyaKoruma());
app.use('/uploads', express.static('/var/www/kapbeni/uploads', { setHeaders: (res) => res.set('Cache-Control', medyaDepo.CACHE) }), medyaDepo.r2Yedek());

// Rate limiting
//
// Die enge Schranke gehoert auf die Zugangsdaten-Routen (Anmelden, Registrieren),
// NICHT auf /api/auth als Ganzes: dort liegt auch GET /ben, das bei JEDEM
// Seitenaufruf mitlaeuft. Mit 20 Anfragen je 15 Minuten war ein Nutzer nach rund
// zwanzig Seitenaufrufen gesperrt — und weil das Frontend einen Fehlschlag von
// /ben wie eine Abmeldung behandelte, flog er dabei aus seiner Sitzung.
//
// Schluessel ist die ECHTE Client-IP (v1.24): ohne keyGenerator sah Express hinter
// nginx jede Anfrage als 127.0.0.1 — alle Besucher teilten sich EIN Limit, z. B.
// 20 Anmeldungen je 15 Minuten fuer die ganze Seite. X-Real-IP zaehlt nur, wenn
// die Anfrage vom lokalen nginx kommt (lib/olay.js istemciIp).
const ipSchluessel = (req) => require('./lib/olay').istemciIp(req) || 'unbekannt';
app.use(['/api/auth/giris', '/api/auth/kayit', '/api/auth/kurumsal-kayit'],
  rateLimit({ windowMs: 15*60*1000, max: 20, keyGenerator: ipSchluessel, message: { hata: 'Çok fazla istek' } }));
// Android-App (X-Kapbeni-Istemci: android/…): ohne Turnstile, dafür enger (App-Vertrag 2).
// Giriş: 5 Fehlversuche / 15 Min je IP + E-Posta; Kayıt: 3 / Std je IP; Şifremi unuttum: 3 / Std je IP;
// Einlösen des OAuth-Einmalcodes: 10 / 10 Min je IP. Web-Anfragen (ohne Header) sind nicht betroffen.
// RISIKO: Header fälschbar → später Play Integrity.
{
  const { appIstemci } = require('./routes/auth');
  const nurApp = (o) => rateLimit({ standardHeaders: true, legacyHeaders: false, keyGenerator: ipSchluessel,
    message: { hata: 'Çok fazla deneme. Lütfen daha sonra tekrar deneyin.' }, ...o, skip: (req) => !appIstemci(req) });
  app.use('/api/auth/giris', nurApp({ windowMs: 15*60*1000, limit: 5, skipSuccessfulRequests: true,
    keyGenerator: (req) => ipSchluessel(req) + '|' + String(req.body?.email || '').trim().toLowerCase().slice(0, 200) }));
  app.use(['/api/auth/kayit', '/api/auth/kurumsal-kayit'], nurApp({ windowMs: 60*60*1000, limit: 3 }));
  app.use('/api/auth/sifre-unuttum', nurApp({ windowMs: 60*60*1000, limit: 3 }));
  app.use('/api/auth/app/tek-kod', rateLimit({ windowMs: 10*60*1000, limit: 10, keyGenerator: ipSchluessel,
    standardHeaders: true, legacyHeaders: false, message: { hata: 'Çok fazla deneme. Lütfen daha sonra tekrar deneyin.' } }));
}
// /ben ist ein billiger, angemeldeter Lesezugriff — grosszuegiger, aber nicht offen.
// Sitzung 24: Login-Link einlösen – 10 Versuche je 15 min und IP (Fehlversuche stehen zusätzlich in giris_baglanti_log)
app.use('/api/auth/giris-baglantisi', rateLimit({ windowMs: 15*60*1000, max: 10, keyGenerator: ipSchluessel, standardHeaders: true, legacyHeaders: false,
  message: { hata: 'Çok fazla deneme. Lütfen daha sonra tekrar deneyin.' } }));
// Fix 31 (Punkt 1): Angemeldete zählen nach Nutzer-Id statt nach IP (Geräte hinter einem Anschluss, WLAN,
// Mobilfunk-CGNAT, teilten sich sonst ein Limit). Lesende Anfragen (GET/HEAD) großzügig, schreibende streng wie
// bisher. Login, Kayıt, OTP, Şifre & Co. behalten oben ihre engen Grenzen. 429 trägt kod COK_FAZLA_ISTEK,
// die SPA zeigt dafür „Çok fazla istek, birazdan tekrar dene.“ mit Tekrar-dene-Knopf (api/index.ts).
const { sinirSchluessel } = require('./lib/istekSiniri');
const COK_FAZLA = { hata: 'Çok fazla istek, birazdan tekrar dene.', kod: 'COK_FAZLA_ISTEK' };
const okuma = (req) => req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
app.use('/api/auth/ben', rateLimit({ windowMs: 1*60*1000, max: 60, keyGenerator: (req) => sinirSchluessel(req, ipSchluessel),
  standardHeaders: true, legacyHeaders: false, message: COK_FAZLA }));
app.use('/api', rateLimit({ windowMs: 1*60*1000, max: 600, keyGenerator: (req) => 'o|' + sinirSchluessel(req, ipSchluessel),
  skip: (req) => !okuma(req), standardHeaders: true, legacyHeaders: false, message: COK_FAZLA }));
app.use('/api', rateLimit({ windowMs: 1*60*1000, max: 120, keyGenerator: (req) => 'y|' + sinirSchluessel(req, ipSchluessel),
  skip: okuma, standardHeaders: true, legacyHeaders: false, message: COK_FAZLA }));

// Routes — hepsi /api/* altında
// Paket D1 (P20/P23): App-Endpunkte, öffentlich, eng begrenzt (Absturzmeldungen 60/h, Ping 30/min je IP)
app.use('/api/mobile/crash', rateLimit({ windowMs: 60*60*1000, max: 60, keyGenerator: ipSchluessel, standardHeaders: true, legacyHeaders: false, message: { hata: 'Çok fazla istek' } }));
app.use('/api/mobile/ping', rateLimit({ windowMs: 60*1000, max: 30, keyGenerator: ipSchluessel, standardHeaders: true, legacyHeaders: false, message: { hata: 'Çok fazla istek' } }));
// Paket 26-K (08.12.2026): Kimlik-Pflicht zentral für schreibende Aktionen (lib/kimlikZorunlu.js)
app.use('/api', require('./lib/kimlikZorunlu').kapi);
app.use('/api/mobile',     require('./routes/mobile'));
app.use('/api/auth',       require('./routes/auth'));
app.use('/api/ilanlar',    require('./routes/ilanlar-ekstra')); // overnight5: /boosted,/:id/takip,/:id/fiyat,/:id/view (VOR ilanlar.js)
app.use('/api/ilanlar',    require('./routes/ilanlar'));
app.use('/api/mesajlar',   require('./routes/mesajlar'));
// Etappe 1 Zahlung (07.12.2026): Treuhand-Kasse (routes/islemler.js) abgeschaltet — Kap Beni ist nur Plattform,
// kein Kauf und keine Kasse zwischen Nutzern. Datei bleibt erhalten, wird nicht mehr geladen.
app.use('/api/islemler', (req, res) => res.status(410).json({ hata: 'Bu özellik kullanılmıyor. Kap Beni alıcı ile satıcı arasındaki ödemelere aracılık etmez.' }));
app.use('/api/kategoriler',require('./routes/kategoriler'));
app.use('/api/yz',         require('./routes/yz'));          // Paket E: YZ-Taxonomie, Erkennung, Cloud-Stufe
app.use('/api/iller',      require('./routes/iller'));
app.use('/api/bildirimler',                            require('./routes/bildirimler'));
app.use('/api/og',         require('./routes/og'));        // Fix 16: Teilen-Vorschau /ilan/<id>, /satici/<id> (nginx)
app.use('/api/sepet',                                  require('./routes/sepet'));
app.use('/api/tickets',    require('./routes/tickets'));
// Stufe D2: alte Selfie-KYC abgeschaltet (410 + Log). routes/kyc.js und der Dienst kapbeni-kyc bleiben
// erhalten, werden aber nicht mehr aufgerufen. Einzige Prüfung = T.C. (services/tcDogrulama.js).
app.use('/api/kyc', (req, res) => {
  console.warn(`[kyc] abgeschaltete Route ${req.method} ${req.originalUrl}`);
  res.status(410).json({ hata: 'Kimlik fotoğrafı/selfie doğrulaması kullanılmıyor. Tek kontrol T.C. kimlik numarasıdır.' });
});
app.use('/api/dogrulama/kyc', (req, res) => {
  console.warn(`[kyc] abgeschaltete Route ${req.method} ${req.originalUrl}`);
  res.status(410).json({ hata: 'Kimlik fotoğrafı/selfie doğrulaması kullanılmıyor. Tek kontrol T.C. kimlik numarasıdır.' });
});
app.use('/api/kuponlar',    require('./routes/kuponlar'));
app.use('/api/teklifler',   require('./routes/teklifler'));
app.use('/api/vitaminler',  require('./routes/vitaminler'));
app.use('/api/vitamin',    require('./routes/vitamin'));
app.use('/api/homepage',   require('./routes/homepage'));
app.use('/api/slider',     require('./routes/slider'));
app.use('/api/site',       require('./routes/site'));    // P8: Firmendaten, Footer, SEO (Admin › Sistem Ayarları)
app.use('/api/ilan-disa-aktarim', require('./routes/ilanDisaAktarim')); // Fix 22: „İlanlarımı indir“ (ZIP, 3 je 24 h)
app.use('/api/duyurular',  require('./routes/duyurular')); // P10: Duyurular, Laufband, Nasıl çalışır (Admin › İçerik)
app.use('/api/odeme',      require('./routes/odeme'));
app.use('/api/super',      require('./routes/super'));   // Sitzung 21: Süper İlan (Preise, Kauf, Kontingent)
app.use('/api/krediler',    require('./routes/krediler'));
app.use('/api/odul-avcisi', require('./routes/odul'));
app.use('/api/kazanim',     require('./routes/kazanim'));
app.use('/api/agim',        require('./routes/agim'));
app.use('/api/kayitli-aramalar',require('./routes/kayitli'));
app.use('/api/kazanc',      require('./routes/kazanc')); // overnight7: Kapbeni Kazancım
app.use('/api/geri-bildirim',require('./routes/geribildirim'));
app.use('/api/yardim',      require('./routes/yardim'));
app.use('/api/satici-dogrulama',require('./routes/dogrulama'));
app.use('/api/kimlik/app',     require('./routes/kimlikApp')); // Sitzung 17: Kimlik-Kontrolle mit der Android-App (NFC-Chip)
app.use('/api/dogrulama',   require('./routes/hesap-dogrulama')); // overnight5: email/gsm/kyc/status
app.use('/api/favoriler',   require('./routes/favoriler'));
app.use('/api/users',       require('./routes/users'));
app.use('/api/sikayet',       require('./routes/sikayet'));
app.use('/api/engel',         require('./routes/engel'));
app.use('/api/banka',         require('./routes/banka'));   // Paket B (P5): Banka bilgilerim
app.use('/api/ayarlar',       require('./routes/ayarlar'));
app.use('/api/firma',         require('./routes/firma'));     // Burak 23.12.2026: Wechsel zum Firmenkonto
app.use('/api/magaza/v1',     require('./routes/magazaApi'));   // Burak 23.12.2026: Händler-API und KI-Agenten (eigener Schlüssel)
app.use('/api/magaza',        require('./routes/magaza'));      // Händler-Dashboard, Import, Schlüssel, Hilfe-Ticket
app.use('/api/isletme',       require('./routes/isletme'));   // v1.60 Kurumsal: Adres, Belgen
app.use('/api/adresler',      require('./routes/adresler'));
app.use('/api/abonelik',      require('./routes/abonelik'));
app.use('/api/degerlendirme', require('./routes/degerlendirme'));
app.use('/api/destek',        require('./routes/destek'));
app.use('/api',               require('./routes/ekstra'));
app.use('/api/gsm',         require('./routes/gsm'));
app.use('/api/arama',       require('./routes/arama'));
app.use('/api/app-kanit', require('./routes/appKanit'));   // Fix 35: Google Play Integrity
app.use('/api/satildi-soru', require('./routes/satildiSoru'));   // Fix 29: „Ürününü sattın mı?“
app.use('/api/dashboard',   require('./routes/dashboard'));
app.use('/api/satici',      require('./routes/satici'));
app.use('/api/admin',       require('./routes/admin'));
app.use('/api/admin',       require('./routes/admin-ekstra')); // overnight5: payments,coupons,ilan-takip,geri-bildirimler

// Health check — Nginx ve Admin bu endpoint'i izler
app.get('/api/health', (req, res) => res.json({ durum: 'ok', zaman: new Date() }));

// Socket.IO — gerçek zamanlı mesajlaşma
const onlineUsers = {};
// Sammelliste 4 (P7): Live-Zähler Glocke/Mesajlar je Konto (lib/canli.js, JWT im Handshake)
require('./lib/canli').kur(io);
io.on('connection', (socket) => {
  socket.on('giris', (userId) => { onlineUsers[userId] = socket.id; });
  socket.on('konusma_gir', (konusmaId) => socket.join(`konusma_${konusmaId}`));
  socket.on('mesaj_gonder', (data) => io.to(`konusma_${data.konusma_id}`).emit('yeni_mesaj', data));
  socket.on('disconnect', () => {
    Object.keys(onlineUsers).forEach(k => { if (onlineUsers[k]===socket.id) delete onlineUsers[k]; });
  });
});

// 404
app.use((req, res) => res.status(404).json({ hata: 'Endpoint bulunamadı' }));

// Global error
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ hata: 'Sunucu hatası' });
});

const PORT = process.env.API_PORT || 3001;
server.listen(PORT, () => console.log(`✓ kapbeni API Port ${PORT}`));

// Zweite Instanz nur für Tests (KAPBENI_TEST_INSTANZ=1, eigener API_PORT): keine Cron-Jobs, kein Start-Neuindex,
// damit sie neben dem laufenden pm2-Prozess nichts doppelt verschickt oder den gemeinsamen Index umschreibt.
const TEST_INSTANZ = process.env.KAPBENI_TEST_INSTANZ === '1';
if (TEST_INSTANZ) console.log('[TEST-INSTANZ] Cron und Start-Neuindex abgeschaltet');

// overnight5 Phase 1: Cron-Scheduler (Auto-Park, Süper-Ablauf, Teklif-Ablauf)
if (TEST_INSTANZ) require('./lib/iceAktarim/motor').starten();   // sonst eigener Dienst kapbeni-aktarim (src/aktarimMotoru.js)
if (!TEST_INSTANZ) { try { require('./lib/cron'); } catch (e) { console.error('[CRON] init skipped:', e.message); } }

// Meilisearch: Initial-Reindex nach Start (fehlertolerant, non-fatal)
if (!TEST_INSTANZ) try {
  const { reindexAll } = require('./lib/meiliSync');
  setTimeout(() => reindexAll().catch(e => console.error('[Meili] reindex startup:', e.message)), 3000);
} catch (e) { console.error('[Meili] init skipped:', e.message); }
