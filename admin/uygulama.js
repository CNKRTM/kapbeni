// ════════════════════════════════════════════════════════════════════════════
//  Admin-Gruppe „UYGULAMA“ (Paket D1, Sammelliste 4 P16/P20/P23, 07.12.2026, Muster Cankartım).
//
//  Seiten: Versiyon Yönetimi · Uygulama hataları · İstatistikler · Aktif Cihazlar · Push tanılama.
//  Rechte: Modul 'uygulama' (admin/yetki.js ROUTEN → /uygulama…). Store-Zahlen (Play Console,
//  App Store Connect) sind bewusst NICHT angebunden; gezählt werden Installationen (installId beim
//  ersten Start) und APK-Downloads aus dem nginx-Protokoll (/indir/…).
//  Keine T.C., keine IP-Ausgabe (Downloads nur als Zahl eindeutiger Besucher je Tag).
// ════════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const INDIR_DIR = '/opt/kapbeni-indir';
const INDIR_URL = 'https://kapbeni.com/indir/';
const NGINX_LOG_DIR = '/var/log/nginx';
const DILLER = ['tr', 'de', 'en', 'ar', 'ru', 'uk', 'az'];
const SURUM_RE = /^\d{1,3}(\.\d{1,3}){1,3}$/;

module.exports = function uygulama(app, { db, adminAuth, Y, hataYanit }) {
  const q = (sql, p) => db.query(sql, p);

  // ── Versiyon Yönetimi ─────────────────────────────────────────────────────────────
  function indirDosyalari() {
    try {
      return fs.readdirSync(INDIR_DIR).filter((f) => /\.apk$/i.test(f)).map((f) => {
        const st = fs.lstatSync(path.join(INDIR_DIR, f));
        let hedef = null;
        if (st.isSymbolicLink()) { try { hedef = fs.readlinkSync(path.join(INDIR_DIR, f)); } catch { /* egal */ } }
        return { ad: f, boyut: st.isSymbolicLink() ? null : st.size, tarih: st.mtime, baglanti: hedef, url: INDIR_URL + encodeURIComponent(f) };
      }).sort((a, b) => new Date(b.tarih) - new Date(a.tarih));
    } catch { return []; }
  }
  app.get('/admin/api/uygulama/surum', adminAuth, async (req, res) => {
    try {
      const { rows } = await q('SELECT * FROM app_surum ORDER BY platform, kanal');
      const dagilim = (await q(`SELECT platform, app_surum, count(*)::int n FROM app_kurulum
        WHERE son_gorulme > now() - interval '30 days' GROUP BY 1,2 ORDER BY 1, 3 DESC`)).rows;
      res.json({ surumler: rows, dosyalar: indirDosyalari(), dagilim, diller: DILLER });
    } catch (e) { hataYanit(res, e, 'uygulama-surum'); }
  });
  // Prüfsumme einer APK im Download-Ordner (für Ein-Klick-Update: App prüft die Datei nach dem Laden)
  app.get('/admin/api/uygulama/surum/sha256', adminAuth, async (req, res) => {
    try {
      const ad = path.basename(String(req.query.dosya || ''));
      if (!/^[A-Za-z0-9._-]+\.apk$/.test(ad)) return res.status(400).json({ hata: 'Geçersiz dosya adı' });
      const yol = fs.realpathSync(path.join(INDIR_DIR, ad));
      if (!yol.startsWith(INDIR_DIR + '/')) return res.status(400).json({ hata: 'Geçersiz dosya' });
      const h = crypto.createHash('sha256');
      await new Promise((ok, red) => fs.createReadStream(yol).on('data', (c) => h.update(c)).on('end', ok).on('error', red));
      res.json({ dosya: ad, sha256: h.digest('hex'), boyut: fs.statSync(yol).size });
    } catch (e) { if (e.code === 'ENOENT') return res.status(404).json({ hata: 'Dosya bulunamadı' }); hataYanit(res, e, 'uygulama-sha'); }
  });
  app.post('/admin/api/uygulama/surum', adminAuth, async (req, res) => {
    try {
      const b = req.body || {};
      const platform = ['android', 'ios'].includes(b.platform) ? b.platform : null;
      const kanal = ['store', 'test'].includes(b.kanal) ? b.kanal : null;
      if (!platform || !kanal) return res.status(400).json({ hata: 'Platform ve kanal seçin' });
      const surum = (v, alan) => { if (v == null || v === '') return null; if (!SURUM_RE.test(String(v).trim())) throw Object.assign(new Error(alan + ': sürüm biçimi 1.2.3 olmalı'), { kullanici: true }); return String(v).trim(); };
      const kod = (v, alan) => { if (v == null || v === '') return null; const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 2100000000) throw Object.assign(new Error(alan + ': pozitif tam sayı olmalı'), { kullanici: true }); return n; };
      let d;
      try {
        d = { son_surum: surum(b.son_surum, 'Son sürüm'), son_kod: kod(b.son_kod, 'Son sürüm kodu'),
          min_surum: surum(b.min_surum, 'Minimum sürüm'), min_kod: kod(b.min_kod, 'Minimum sürüm kodu') };
      } catch (e) { if (e.kullanici) return res.status(400).json({ hata: e.message }); throw e; }
      if (d.son_kod && d.min_kod && d.min_kod > d.son_kod) return res.status(400).json({ hata: 'Minimum sürüm kodu son sürüm kodundan büyük olamaz' });
      const apk = b.apk_url ? String(b.apk_url).trim() : null;
      if (apk && !/^https:\/\/kapbeni\.com\/indir\/[A-Za-z0-9._-]+\.apk$/.test(apk)) return res.status(400).json({ hata: 'APK adresi https://kapbeni.com/indir/… .apk olmalı' });
      if (apk && kanal === 'store') return res.status(400).json({ hata: 'Store kanalında APK adresi kullanılmaz' });
      const sha = b.sha256 ? String(b.sha256).trim().toLowerCase() : null;
      if (sha && !/^[0-9a-f]{64}$/.test(sha)) return res.status(400).json({ hata: 'SHA-256 64 haneli onaltılık olmalı' });
      const yen = {};
      for (const dil of DILLER) { const t = b.yenilikler && b.yenilikler[dil]; if (t && String(t).trim()) yen[dil] = String(t).trim().slice(0, 1500); }
      const once = (await q('SELECT * FROM app_surum WHERE platform=$1 AND kanal=$2', [platform, kanal])).rows[0] || null;
      const { rows } = await q(`INSERT INTO app_surum(platform, kanal, son_surum, son_kod, min_surum, min_kod, apk_url, sha256, yenilikler, guncelleme, guncelleyen)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,now(),$10)
        ON CONFLICT(platform, kanal) DO UPDATE SET son_surum=EXCLUDED.son_surum, son_kod=EXCLUDED.son_kod, min_surum=EXCLUDED.min_surum,
          min_kod=EXCLUDED.min_kod, apk_url=EXCLUDED.apk_url, sha256=EXCLUDED.sha256, yenilikler=EXCLUDED.yenilikler, guncelleme=now(), guncelleyen=EXCLUDED.guncelleyen
        RETURNING *`, [platform, kanal, d.son_surum, d.son_kod, d.min_surum, d.min_kod, apk, sha, JSON.stringify(yen), req.admin.id]);
      await Y.adminLog(req, { olay: 'uygulama.surum', hedefTip: 'app_surum', hedefId: platform + '/' + kanal,
        onceki: once && { son: once.son_surum, son_kod: once.son_kod, min: once.min_surum, min_kod: once.min_kod, apk: once.apk_url },
        sonraki: { son: d.son_surum, son_kod: d.son_kod, min: d.min_surum, min_kod: d.min_kod, apk } });
      res.json({ ok: true, surum: rows[0] });
    } catch (e) { hataYanit(res, e, 'uygulama-surum'); }
  });

  // ── Uygulama hataları ─────────────────────────────────────────────────────────────
  const HATA_DURUM = ['yeni', 'inceleniyor', 'duzeltildi', 'yoksay'];
  app.get('/admin/api/uygulama/hatalar', adminAuth, async (req, res) => {
    try {
      const w = [], p = [];
      if (HATA_DURUM.includes(req.query.durum)) { p.push(req.query.durum); w.push(`durum=$${p.length}`); }
      else if (req.query.durum !== 'hepsi') w.push(`durum IN ('yeni','inceleniyor')`);
      if (['android', 'ios'].includes(req.query.platform)) { p.push(req.query.platform); w.push(`platform=$${p.length}`); }
      if (req.query.ara) { p.push('%' + String(req.query.ara).slice(0, 100) + '%'); w.push(`(mesaj ILIKE $${p.length} OR ekran ILIKE $${p.length})`); }
      const gruplar = (await q(`SELECT g.*, (SELECT count(DISTINCT install_id)::int FROM app_hata a WHERE a.sig=g.sig) AS cihaz
        FROM app_hata_grup g ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY son_gorulme DESC LIMIT 300`, p)).rows;
      const ozet = (await q(`SELECT
          (SELECT count(*)::int FROM app_hata_grup WHERE durum='yeni') yeni,
          (SELECT count(*)::int FROM app_hata_grup WHERE durum='inceleniyor') inceleniyor,
          (SELECT count(*)::int FROM app_hata_grup WHERE tekrar_at IS NOT NULL AND durum='yeni') tekrar,
          (SELECT COALESCE(sum(adet),0)::int FROM app_hata WHERE alindi > now() - interval '24 hours') son24,
          (SELECT COALESCE(sum(adet),0)::int FROM app_hata WHERE alindi > now() - interval '7 days') son7`)).rows[0];
      const cihazlar = (await q(`SELECT COALESCE(marka,'?') || ' ' || COALESCE(model,'') AS ad, sum(adet)::int n FROM app_hata
        WHERE alindi > now() - interval '30 days' GROUP BY 1 ORDER BY 2 DESC LIMIT 8`)).rows;
      const surumler = (await q(`SELECT COALESCE(app_surum,'?') AS ad, sum(adet)::int n FROM app_hata
        WHERE alindi > now() - interval '30 days' GROUP BY 1 ORDER BY 2 DESC LIMIT 8`)).rows;
      const saklama = (await q("SELECT deger FROM site_ayarlari WHERE anahtar='app_hata_saklama_gun'")).rows[0]?.deger || '90';
      res.json({ gruplar, ozet, cihazlar, surumler, saklama_gun: Number(saklama) });
    } catch (e) { hataYanit(res, e, 'uygulama-hatalar'); }
  });
  app.get('/admin/api/uygulama/hatalar/:sig', adminAuth, async (req, res) => {
    try {
      if (!/^[0-9a-f]{40}$/.test(req.params.sig)) return res.status(404).json({ hata: 'Bulunamadı' });
      const g = (await q('SELECT * FROM app_hata_grup WHERE sig=$1', [req.params.sig])).rows[0];
      if (!g) return res.status(404).json({ hata: 'Bulunamadı' });
      const raporlar = (await q(`SELECT id, ts, kind, fatal, mesaj, stack, component_stack, ekran, app_surum, surum_kodu, build, platform,
          os_surum, marka, uretici, model, dil, left(install_id, 8) AS install_kisa, adet, alindi
        FROM app_hata WHERE sig=$1 ORDER BY ts DESC LIMIT 50`, [req.params.sig])).rows;
      res.json({ grup: g, raporlar });
    } catch (e) { hataYanit(res, e, 'uygulama-hata'); }
  });
  app.post('/admin/api/uygulama/hatalar/:sig', adminAuth, async (req, res) => {
    try {
      if (!/^[0-9a-f]{40}$/.test(req.params.sig)) return res.status(404).json({ hata: 'Bulunamadı' });
      const b = req.body || {};
      if (!HATA_DURUM.includes(b.durum)) return res.status(400).json({ hata: 'Geçersiz durum' });
      const fix = b.fix_surum ? String(b.fix_surum).trim() : null;
      if (fix && !SURUM_RE.test(fix)) return res.status(400).json({ hata: 'Düzeltildiği sürüm 1.2.3 biçiminde olmalı' });
      if (b.durum === 'duzeltildi' && !fix) return res.status(400).json({ hata: '„Düzeltildi“ için sürüm girin (tekrar gelirse yeniden açılır)' });
      const once = (await q('SELECT durum, fix_surum FROM app_hata_grup WHERE sig=$1', [req.params.sig])).rows[0];
      if (!once) return res.status(404).json({ hata: 'Bulunamadı' });
      await q(`UPDATE app_hata_grup SET durum=$2, fix_surum=$3, notiz=$4, tekrar_at=CASE WHEN $2='duzeltildi' THEN NULL ELSE tekrar_at END WHERE sig=$1`,
        [req.params.sig, b.durum, fix, b.notiz ? String(b.notiz).slice(0, 2000) : null]);
      await Y.adminLog(req, { olay: 'uygulama.hata_durum', hedefTip: 'app_hata_grup', hedefId: req.params.sig.slice(0, 12), onceki: once, sonraki: { durum: b.durum, fix_surum: fix } });
      res.json({ ok: true });
    } catch (e) { hataYanit(res, e, 'uygulama-hata'); }
  });
  app.post('/admin/api/uygulama/saklama', adminAuth, async (req, res) => {
    try {
      const gun = parseInt(req.body?.gun, 10);
      if (!(gun >= 1 && gun <= 365)) return res.status(400).json({ hata: '1 ile 365 gün arası girin' });
      const once = (await q("SELECT deger FROM site_ayarlari WHERE anahtar='app_hata_saklama_gun'")).rows[0]?.deger || null;
      await q(`INSERT INTO site_ayarlari(anahtar, deger, guncelleme) VALUES('app_hata_saklama_gun',$1,now())
        ON CONFLICT(anahtar) DO UPDATE SET deger=EXCLUDED.deger, guncelleme=now()`, [String(gun)]);
      await Y.adminLog(req, { olay: 'uygulama.saklama', onceki: { gun: once }, sonraki: { gun } });
      res.json({ ok: true, gun });
    } catch (e) { hataYanit(res, e, 'uygulama-saklama'); }
  });

  // ── İstatistikler ─────────────────────────────────────────────────────────────────
  // APK-Downloads aus dem nginx-Protokoll (access.log, .1 und .gz): je Tag und Datei Anzahl
  // erfolgreicher Abrufe (200) und eindeutiger Besucher. IPs werden nur im Speicher gezählt.
  let _indirCache = null;
  function indirSayim() {
    if (_indirCache && Date.now() - _indirCache.at < 10 * 60 * 1000) return _indirCache.veri;
    const AY = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
    const RE = /^(\S+) \S+ \S+ \[(\d{2})\/(\w{3})\/(\d{4}):[^\]]+\] "GET \/indir\/([^ ?"]+\.apk)[^"]*" (\d{3}) /;
    const gunler = new Map();   // gun → { n, ipler:Set, dosyalar:Map }
    let okunan = 0, hata = null;
    try {
      for (const f of fs.readdirSync(NGINX_LOG_DIR).filter((x) => /^access\.log(\.\d+)?(\.gz)?$/.test(x))) {
        let txt;
        try {
          const buf = fs.readFileSync(path.join(NGINX_LOG_DIR, f));
          txt = f.endsWith('.gz') ? zlib.gunzipSync(buf).toString('utf8') : buf.toString('utf8');
        } catch (e) { hata = e.code || e.message; continue; }
        okunan++;
        for (const satir of txt.split('\n')) {
          if (!satir.includes('/indir/')) continue;
          const m = RE.exec(satir); if (!m || m[6] !== '200') continue;
          const gun = `${m[4]}-${AY[m[3]] || '01'}-${m[2]}`;
          let g = gunler.get(gun); if (!g) { g = { n: 0, ipler: new Set(), dosyalar: new Map() }; gunler.set(gun, g); }
          g.n++; g.ipler.add(m[1]); g.dosyalar.set(m[5], (g.dosyalar.get(m[5]) || 0) + 1);
        }
      }
    } catch (e) { hata = e.code || e.message; }
    const liste = [...gunler.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([gun, g]) => ({ gun, indirme: g.n, tekil: g.ipler.size,
      dosyalar: Object.fromEntries(g.dosyalar) }));
    const veri = { okunan_dosya: okunan, hata, gunler: liste, toplam: liste.reduce((t, x) => t + x.indirme, 0),
      not: 'nginx günlüğü yaklaşık 14 gün tutulur; daha eski indirmeler sayılmaz.' };
    _indirCache = { at: Date.now(), veri };
    return veri;
  }
  app.get('/admin/api/uygulama/istatistik', adminAuth, async (req, res) => {
    try {
      const platformlar = (await q(`SELECT platform,
          count(*)::int kurulum,
          count(*) FILTER (WHERE son_gorulme > now() - interval '1 day')::int aktif1,
          count(*) FILTER (WHERE son_gorulme > now() - interval '7 days')::int aktif7,
          count(*) FILTER (WHERE son_gorulme > now() - interval '30 days')::int aktif30,
          count(*) FILTER (WHERE user_id IS NOT NULL)::int girisli,
          count(*) FILTER (WHERE ilk_gorulme > now() - interval '30 days')::int yeni30,
          COALESCE(sum(acilis),0)::int acilis
        FROM app_kurulum GROUP BY platform ORDER BY platform`)).rows;
      const surumler = (await q(`SELECT platform, COALESCE(app_surum,'?') surum, count(*)::int n FROM app_kurulum
        WHERE son_gorulme > now() - interval '30 days' GROUP BY 1,2 ORDER BY 1, 3 DESC`)).rows;
      const kaynaklar = (await q(`SELECT platform, kaynak, sum(sayi)::int n FROM app_gunluk WHERE gun > current_date - 30 GROUP BY 1,2 ORDER BY 1, 3 DESC`)).rows;
      const egri = (await q(`SELECT to_char(gun,'YYYY-MM-DD') gun, platform, sum(sayi)::int n FROM app_gunluk WHERE gun > current_date - 30 GROUP BY 1,2 ORDER BY 1`)).rows;
      res.json({ platformlar, surumler, kaynaklar, egri, indirme: indirSayim(),
        store_not: 'Google Play ve App Store indirme sayıları bağlı değil (Store API kullanılmıyor). Kurulum = uygulamanın ilk açılışı (installId).' });
    } catch (e) { hataYanit(res, e, 'uygulama-istatistik'); }
  });

  // ── Aktif Cihazlar ────────────────────────────────────────────────────────────────
  app.get('/admin/api/uygulama/cihazlar', adminAuth, async (req, res) => {
    try {
      const gun = [1, 7, 30, 365].includes(Number(req.query.gun)) ? Number(req.query.gun) : 30;
      const { rows } = await q(`SELECT left(k.install_id, 8) AS install_kisa, k.platform, k.app_surum, k.surum_kodu, k.os_surum, k.dil, k.marka, k.model,
          k.ilk_gorulme, k.son_gorulme, k.acilis, k.son_kaynak, u.musteri_no, COALESCE(u.test_verisi,false) AS test_verisi,
          (SELECT count(*)::int FROM push_cihazlari p WHERE p.install_id=k.install_id) AS push
        FROM app_kurulum k LEFT JOIN users u ON u.id=k.user_id
        WHERE k.son_gorulme > now() - make_interval(days => $1) ORDER BY k.son_gorulme DESC LIMIT 300`, [gun]);
      res.json({ cihazlar: rows, gun });
    } catch (e) { hataYanit(res, e, 'uygulama-cihazlar'); }
  });

  // ── Push tanılama ─────────────────────────────────────────────────────────────────
  app.get('/admin/api/uygulama/push', adminAuth, async (req, res) => {
    try {
      const push = require('../api/src/lib/push');
      const d = await push.durum();
      const cihazlar = (await q(`SELECT platform, dil, count(*)::int n, max(son_gorulme) son FROM push_cihazlari GROUP BY 1,2 ORDER BY 3 DESC`)).rows;
      const toplam = (await q('SELECT count(*)::int n, count(DISTINCT user_id)::int kullanici FROM push_cihazlari')).rows[0];
      const durumlar = (await q(`SELECT durum, count(*)::int n FROM push_log WHERE created_at > now() - interval '7 days' GROUP BY 1 ORDER BY 2 DESC`)).rows;
      const hatalar = (await q(`SELECT hata, count(*)::int n, max(created_at) son FROM push_log WHERE created_at > now() - interval '7 days'
        AND durum IN ('hata','gecersiz') GROUP BY 1 ORDER BY 2 DESC LIMIT 20`)).rows;
      // Fix-Paket 8a (E12): „Hata yok“ verschwieg, dass Sendungen mangels Gerät ausfielen → eigene Zähler.
      // kayit_hatasi = die App meldet, dass die Token-Registrierung scheiterte (POST /api/bildirimler/push-kayit-hatasi).
      const ozet7 = (await q(`SELECT count(*) FILTER (WHERE durum='cihaz_yok')::int cihaz_yok,
          count(DISTINCT user_id) FILTER (WHERE durum='cihaz_yok')::int cihaz_yok_kullanici,
          count(*) FILTER (WHERE durum='kayit_hatasi')::int kayit_hatasi,
          count(DISTINCT user_id) FILTER (WHERE durum='kayit_hatasi')::int kayit_hatasi_kullanici
        FROM push_log WHERE created_at > now() - interval '7 days'`)).rows[0];
      const kayitHatalari = (await q(`SELECT hata, count(*)::int n, max(created_at) son FROM push_log WHERE created_at > now() - interval '7 days'
        AND durum='kayit_hatasi' GROUP BY 1 ORDER BY 2 DESC LIMIT 20`)).rows;
      // Kanal → Arten (kb_fiyat_v1 dient fiyat und oneri; vorher doppelt aufgelistet)
      const kanalGruplari = {};
      for (const [tur, v] of Object.entries(push.TURLER)) (kanalGruplari[v.kanal] = kanalGruplari[v.kanal] || []).push(tur);
      const log = (await q(`SELECT l.id, l.created_at, l.platform, l.olay, l.tur, l.kanal, l.dil, l.durum, l.hata, l.deneme, l.sure_ms,
          u.musteri_no, COALESCE(u.test_verisi,false) test_verisi
        FROM push_log l LEFT JOIN users u ON u.id=l.user_id ORDER BY l.created_at DESC LIMIT 150`)).rows;
      res.json({ fcm: d, cihazlar, toplam, durumlar, hatalar, log, ozet7, kayit_hatalari: kayitHatalari, kanal_gruplari: kanalGruplari,
        deneme_yetki: Y.darf(req, 'uygulama', 'duzenle'),
        kanallar: Object.fromEntries(Object.entries(push.TURLER).map(([k, v]) => [k, v.kanal])), kanal_telefon: push.KANAL_TELEFON,
        kanal_sessiz: push.KANAL_SESSIZ, ios_ses: push.IOS_SES });
    } catch (e) { hataYanit(res, e, 'uygulama-push'); }
  });

  // ── Fix-Paket 8a (E12d): Deneme bildirimi an EINE Kullanıcı-ID (Admin) ─────────────────────────
  // Recht: Modul uygulama/duzenle (Tabelle yetki.js + ausdrücklich hier). Höchstens 1× je 15 s (je Admin).
  // Gleicher Weg wie der Testknopf in Hesabım (zorla = Schalter der Art egal), Ergebnis + admin_log.
  const sonAdminDeneme = new Map();
  app.post('/admin/api/uygulama/push/deneme', adminAuth, async (req, res) => {
    try {
      if (!Y.darf(req, 'uygulama', 'duzenle')) return res.status(403).json({ hata: 'Bu işlem için yetkiniz yok' });
      const userId = Number(req.body?.user_id);
      if (!Number.isInteger(userId) || userId < 1) return res.status(400).json({ hata: 'Geçerli bir kullanıcı ID girin.' });
      const simdi = Date.now();
      if (simdi - (sonAdminDeneme.get(req.admin.id) || 0) < 15000) return res.status(429).json({ hata: 'Lütfen 15 saniye bekleyip tekrar deneyin.' });
      const u = (await q('SELECT id, musteri_no, COALESCE(test_verisi,false) test_verisi FROM users WHERE id=$1 AND silindi_at IS NULL', [userId])).rows[0];
      if (!u) return res.status(404).json({ hata: 'Kullanıcı bulunamadı.' });
      sonAdminDeneme.set(req.admin.id, simdi);
      const push = require('../api/src/lib/push');
      const s = await push.gonderDetay(userId, { tur: 'mesajlar', zorla: true, olay: 'deneme-admin:' + userId + ':' + simdi,
        metin: { anahtar: 'deneme', p: {} }, baslik: 'Kap Beni deneme bildirimi', icerik: 'Bu bildirimi görüyor ve duyuyorsanız her şey hazır.',
        link: '/#/panel/bildirimler' });
      const sonuc = { durum: s.durum, gonderildi: s.gonderildi, hata: s.hata, cihaz: s.cihaz, hatalar: (s.hatalar || []).slice(0, 5) };
      await Y.adminLog(req, { olay: 'uygulama.push_deneme', modul: 'uygulama', aksiyon: 'duzenle', hedefTip: 'user', hedefId: userId,
        hedefOzet: u.musteri_no, sonraki: sonuc });
      res.json({ ok: true, musteri_no: u.musteri_no, ...sonuc });
    } catch (e) { hataYanit(res, e, 'uygulama-push-deneme'); }
  });

  // ── Fix 6: „Favorilerime benzer Süper İlanlar“ (Push mit Produktvorschau) ───────────────────
  // Zähler der Sendungen (benzer_super_gonderim), Zustimmungen, Ayarlar Tageshöchstzahl und Ruhezeiten.
  const BS_ANAHTAR = { gunluk_max: 'benzer_super_gunluk_max', sessiz_bas: 'benzer_super_sessiz_bas', sessiz_bit: 'benzer_super_sessiz_bit' };
  const BS_GRENZE = { gunluk_max: [0, 2], sessiz_bas: [0, 23], sessiz_bit: [0, 23] };
  app.get('/admin/api/uygulama/benzer-super', adminAuth, async (req, res) => {
    try {
      const bs = require('../api/src/lib/benzerSuper');
      const ayar = await bs.ayarlar(db);
      const HEUTE = "(date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')";
      const sayac = (await q(`SELECT
          count(*) FILTER (WHERE created_at >= ${HEUTE})::int bugun,
          count(*) FILTER (WHERE created_at > now() - interval '7 days')::int gun7,
          count(*) FILTER (WHERE created_at > now() - interval '30 days')::int gun30,
          count(*)::int toplam,
          count(*) FILTER (WHERE push_durum='gonderildi')::int push_ulasti,
          count(DISTINCT user_id)::int alici
        FROM benzer_super_gonderim`)).rows[0];
      const izin = (await q(`SELECT count(*) FILTER (WHERE push_benzer_super)::int acik,
          count(*) FILTER (WHERE push_benzer_super AND COALESCE(test_verisi,false))::int acik_test
        FROM users WHERE silindi_at IS NULL`)).rows[0];
      const izinLog = (await q(`SELECT count(*) FILTER (WHERE deger)::int onay, count(*) FILTER (WHERE NOT deger)::int geri_alma
        FROM bildirim_izin_log WHERE izin='benzer_super' AND created_at > now() - interval '30 days'`)).rows[0];
      const durumlar = (await q(`SELECT COALESCE(push_durum,'—') durum, count(*)::int n FROM benzer_super_gonderim
        WHERE created_at > now() - interval '30 days' GROUP BY 1 ORDER BY 2 DESC`)).rows;
      const son = (await q(`SELECT g.id, g.created_at, g.push_durum, g.push_cihaz, u.musteri_no, COALESCE(u.test_verisi,false) test_verisi,
          i.ilan_no, i.baslik
        FROM benzer_super_gonderim g LEFT JOIN users u ON u.id=g.user_id LEFT JOIN ilanlar i ON i.id=g.ilan_id
        ORDER BY g.created_at DESC LIMIT 50`)).rows;
      res.json({ ayar, sayac, izin, izin_log: izinLog, durumlar, son, fcm: await require('../api/src/lib/push').durum() });
    } catch (e) { hataYanit(res, e, 'uygulama-benzer-super'); }
  });
  app.post('/admin/api/uygulama/benzer-super/ayar', adminAuth, async (req, res) => {
    try {
      const b = req.body || {};
      const neu = {};
      for (const [k, [min, max]] of Object.entries(BS_GRENZE)) {
        if (b[k] === undefined) continue;
        const n = Number(b[k]);
        if (!Number.isInteger(n) || n < min || n > max) return res.status(400).json({ hata: `${k}: ${min}–${max} arası tam sayı girin` });
        neu[k] = n;
      }
      if (!Object.keys(neu).length) return res.status(400).json({ hata: 'Değişiklik yok' });
      const bs = require('../api/src/lib/benzerSuper');
      const once = await bs.ayarlar(db);
      for (const [k, n] of Object.entries(neu)) {
        await q(`INSERT INTO site_ayarlari(anahtar, deger, guncelleme) VALUES($1,$2,now())
          ON CONFLICT(anahtar) DO UPDATE SET deger=EXCLUDED.deger, guncelleme=now()`, [BS_ANAHTAR[k], String(n)]);
      }
      const sonra = await bs.ayarlar(db);
      await Y.adminLog(req, { olay: 'uygulama.benzer_super_ayar', hedefTip: 'site_ayarlari', hedefId: 'benzer_super', onceki: once, sonraki: sonra });
      res.json({ ok: true, ayar: sonra });
    } catch (e) { hataYanit(res, e, 'uygulama-benzer-super-ayar'); }
  });
};
