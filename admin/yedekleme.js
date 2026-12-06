// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin: SİSTEM → Yedekleme (Portierung Cankartim, Y0–Y8, 03.12.2026).
//
//  - Die Sicherung läuft NIE im Webprozess: Aufträge starten als eigener
//    systemd-Prozess (systemctl start --no-block bzw. systemd-run, transient).
//  - Ausgeliefert INAKTIV. Der Kopf zeigt die vier Riegel GEMESSEN:
//    yedek_ayarlari.aktif, installierte/aktivierte Timer, SHOW archive_mode, Slot.
//  - Wiederherstellung aus der Oberfläche nur in die Wegwerf-DB sattigitti_geri.
//    Selektiv (ein Kunde samt Objektbaum) nur Inserts, nur Süper Admin,
//    Bestätigungswort „GERİ YÜKLE“, KVKK-gelöschte Konten gesperrt.
//  - Löschen von Fernkopien nur per freigegebenem Plan (SİL), ausgeführt von yasam.js.
//  - Einziges Fernziel ist das externe NAS (wie bei Cankartim). R2 als
//    Sicherungsziel ist am 03.12.2026 entfallen (R2 für Medien bleibt unberührt).
// ════════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { Pool } = require('pg');
const entegrasyon = require('../api/src/lib/entegrasyon');
const yasam = require('../ops/yedekleme/yasam');

const YDIR = path.join(__dirname, '..', 'ops', 'yedekleme');
const GERI_DB = 'sattigitti_geri';
const ZAMANLAYICILAR = ['gece', 'uploads', 'taban', 'wal-gonder', 'izleme', 'yasam', 'pitr-saklama', 'test'];
const SECICI_TABLOLAR = ['users', 'ilanlar', 'ilan_fotograflar', 'ilan_ozellik_degerleri', 'ilan_vitaminler', 'ilan_takipciler', 'favoriler', 'adresler',
  'kayitli_aramalar', 'bildirimler', 'konusmalar', 'mesajlar', 'teklifler', 'degerlendirmeler', 'musteri_belgeleri', 'kurumsal_bilgi_gecmisi', 'takipler'];

const calistir = (bin, args, ms = 8000) => new Promise((ok) => execFile(bin, args, { timeout: ms }, (e, out, err) => ok({ rc: e ? (e.code ?? 1) : 0, out: String(out || '').trim(), err: String(err || '').trim() })));
const sayi = (v) => (v == null ? null : Number(v));

module.exports = function yedeklemeRouten(app, { db, adminAuth, auditAdmin, Y, hataYanit }) {
  const q = (sql, p) => db.query(sql, p);
  const nurSuper = (req, res, next) => req.admin?.rolKod === 'super_admin' ? next()
    : res.status(403).json({ hata: 'Bu işlem yalnızca süper yönetici içindir.' });
  const ayar = async (k, yedek = null) => (await q('SELECT deger FROM yedek_ayarlari WHERE anahtar=$1', [k])).rows[0]?.deger ?? yedek;
  const ayarYaz = (k, v, adminId) => q(`INSERT INTO yedek_ayarlari(anahtar,deger,updated_at,admin_id) VALUES($1,$2,now(),$3)
      ON CONFLICT(anahtar) DO UPDATE SET deger=EXCLUDED.deger, updated_at=now(), admin_id=EXCLUDED.admin_id`, [k, JSON.stringify(v), adminId]);
  const kok = async () => process.env.YEDEK_KOK || (await ayar('hedefler', {}))?.yerel?.kok || '/var/backups/kapbeni';
  const meta = (k, ad) => { try { return JSON.parse(fs.readFileSync(path.join(k, 'meta', ad + '.json'), 'utf8')); } catch { return null; } };

  /** Auftrag als eigener Prozess (transiente systemd-Unit), nie im Webprozess. YEDEK_*-Umgebung wird für Testläufe weitergereicht. */
  async function isBaslat(ad, skript, args = []) {
    const env = Object.entries(process.env).filter(([k]) => /^YEDEK_/.test(k)).flatMap(([k, v]) => ['--setenv', `${k}=${v}`]);
    const unit = `kapbeni-yedek-elle-${ad}-${Date.now()}`;
    const r = await calistir('systemd-run', ['--unit', unit, '--collect', '--no-block', '-p', 'Nice=19', '-p', 'IOSchedulingClass=idle',
      '--setenv', 'TZ=Europe/Istanbul', ...env, path.join(YDIR, skript), ...args]);
    if (r.rc !== 0) throw new Error('systemd-run: ' + r.err.slice(0, 200));
    return unit;
  }

  // ── Riegel (gemessen) ────────────────────────────────────────────────────
  async function riegel() {
    const aktif = (await ayar('aktif', false)) === true;
    const timer = {};
    for (const t of ZAMANLAYICILAR) {
      const u = `kapbeni-yedek-${t}.timer`;
      const kurulu = fs.existsSync('/etc/systemd/system/' + u);
      timer[t] = { kurulu, etkin: kurulu ? (await calistir('systemctl', ['is-enabled', u])).out === 'enabled' : false };
    }
    const servis = fs.existsSync('/etc/systemd/system/kapbeni-yedek-gece.service');
    const archive = (await q('SHOW archive_mode').catch(() => ({ rows: [{}] }))).rows[0]?.archive_mode || '?';
    const slot = (await q(`SELECT wal_status FROM pg_replication_slots WHERE slot_name='kapbeni_pitr'`).catch(() => ({ rows: [] }))).rows[0] || null;
    const conf = fs.existsSync('/etc/postgresql/16/main/conf.d/90-kapbeni-pitr.conf');
    const etkinTimer = Object.values(timer).filter((x) => x.etkin).length;
    return { aktif, timer, etkin_timer: etkinTimer, gece_servisi: servis, archive_mode: archive, pitr_conf: conf, slot: slot ? slot.wal_status : null,
      pasif: !aktif && etkinTimer === 0 && archive !== 'on' && !slot };
  }

  // ── Kopf: Status, Kennzahlen, Alarme ─────────────────────────────────────
  app.get('/admin/api/yedekleme/durum', adminAuth, async (req, res) => {
    try {
      const k = await kok(); const r = await riegel();
      const { rows: son } = await q(`SELECT id, dosya, boyut, bitis, hedefler FROM yedek_gecmisi WHERE tur IN ('gece','elle') AND durum='basarili' AND NOT test_verisi ORDER BY bitis DESC LIMIT 1`);
      const { rows: uyari } = await q(`SELECT id, tip, seviye, mesaj, ilk, son, adet, mail_at FROM yedek_olaylari WHERE cozuldu_at IS NULL AND NOT test ORDER BY CASE seviye WHEN 'kritik' THEN 0 WHEN 'uyari' THEN 1 ELSE 2 END, son DESC LIMIT 20`);
      let disk = null; try { const st = fs.statfsSync(fs.existsSync(k) ? k : '/'); disk = { toplam: st.blocks * st.bsize, bos: st.bavail * st.bsize }; } catch { /* */ }
      const lt = await calistir('systemctl', ['list-timers', 'kapbeni-yedek-*', '--no-legend', '--no-pager']);
      const sonraki = lt.rc === 0 && lt.out ? lt.out.split('\n')[0].replace(/\s+/g, ' ').trim() : null;
      const nasa = await entegrasyon.ayar('nas_yedek').catch(() => null);
      const hedefDurum = (a) => a ? { mod: a.mod, son_test_at: a.satir?.son_test_at || null, son_test_sonuc: a.satir?.son_test_sonuc || null, son_test_mesaj: a.satir?.son_test_mesaj || null } : null;
      const hedefler = await ayar('hedefler', {});
      const pitr = meta(k, 'pitr-izleme');
      const simdiNeden = !r.aktif ? 'Yedekleme pasif' : !r.gece_servisi ? 'systemd birimi kurulu değil (aktiflestir.sh --temel)' : null;
      res.json({ riegel: r, son_yedek: son[0] || null, uyarilar: uyari, disk, sonraki_plan: sonraki,
        nas: { ...hedefDurum(nasa), aktif: hedefler?.nas?.aktif === true, yoklama: meta(k, 'nas-yoklama') },
        pitr, simdi_yedekle: { izin: !simdiNeden && req.admin.rolKod === 'super_admin', neden: simdiNeden },
        duzenleyebilir: req.admin.rolKod === 'super_admin' });
    } catch (e) { hataYanit(res, e, 'yedekleme/durum'); }
  });

  // ── Lokale tägliche DB-Sicherung (08.12.2026): ohne NAS, ohne Schlüssel, ohne Mail ──
  // ops/yedekleme/yerel-db-yedek.sh + yerel-db-test.sh, Timer kapbeni-yerel-db(.test).timer.
  // Unabhängig von yedek_ayarlari.aktif (das bleibt der Schalter der vollen Nachtsicherung).
  const YEREL_KOK = '/var/backups/kapbeni/yerel-db';
  const jsonOku = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
  app.get('/admin/api/yedekleme/yerel-db', adminAuth, async (req, res) => {
    try {
      let dosyalar = [];
      try { dosyalar = fs.readdirSync(YEREL_KOK).filter((f) => /\.dump$/.test(f)).map((f) => { const st = fs.statSync(path.join(YEREL_KOK, f)); return { ad: f, boyut: st.size, zaman: st.mtime }; }).sort((a, b) => b.zaman - a.zaman); } catch { /* Ordner fehlt */ }
      const tm = await calistir('systemctl', ['list-timers', 'kapbeni-yerel-db*', '--no-legend', '--no-pager']);
      const en = await calistir('systemctl', ['is-enabled', 'kapbeni-yerel-db.timer']);
      const ak = await calistir('systemctl', ['is-active', 'kapbeni-yerel-db.service']);
      const akt = await calistir('systemctl', ['is-active', 'kapbeni-yerel-db-test.service']);
      const a = Object.fromEntries((await q('SELECT anahtar, deger FROM yedek_ayarlari')).rows.map((r) => [r.anahtar, r.deger]));
      const nasA = await entegrasyon.ayar('nas_yedek').catch(() => null);
      const eksik = [];
      if (!(nasA && nasA.mod === 'live' && nasA.degerler.host && nasA.degerler.kullanici)) eksik.push({ kod: 'nas', metin: 'NAS hedefi — Entegrasyonlar › NAS Yedek (host, kullanıcı, hedef yol), Burak NAS’ta yalnız Kap Beni klasörü açar' });
      if (!fs.existsSync((a.sifreleme || {}).anahtar_dosya || '/etc/kapbeni-yedek/yedek.anahtar')) eksik.push({ kod: 'anahtar', metin: 'şifreleme anahtarı — Burak’ın GO’su ile ops/yedekleme/aktiflestir.sh --anahtar; anahtarı Burak kâğıt/parola yöneticisinde saklar' });
      if (!fs.existsSync('/root/.ssh/kapbeni_yedek')) eksik.push({ kod: 'ssh', metin: 'NAS SSH anahtarı (/root/.ssh/kapbeni_yedek, aktiflestir.sh --anahtar) — açık anahtar NAS’a rrsync ile eklenir' });
      if (!((a.bildirim || {}).eposta)) eksik.push({ kod: 'eposta', metin: 'alarm e-postası — Yedekleme › Yapılandırma › Bildirim' });
      if (a.aktif !== true) eksik.push({ kod: 'aktif', metin: 'tam gece yedeği kapalı — yukarıdakiler tamamlanınca aktiflestir.sh --temel ve „Yedekleme aktif“' });
      res.json({ timer_aktif: en.out === 'enabled', calisiyor: ak.out === 'activating' || akt.out === 'activating',
        plan: tm.out ? tm.out.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean) : [],
        son: jsonOku(path.join(YEREL_KOK, 'durum.json')), test: jsonOku(path.join(YEREL_KOK, 'test.json')),
        dosyalar: dosyalar.slice(0, 20), adet: dosyalar.length, toplam_boyut: dosyalar.reduce((x, f) => x + f.boyut, 0), eksik,
        duzenleyebilir: req.admin.rolKod === 'super_admin' });
    } catch (e) { hataYanit(res, e, 'yedekleme/yerel-db'); }
  });
  app.post('/admin/api/yedekleme/yerel-db/:ne(simdi|test)', adminAuth, nurSuper, async (req, res) => {
    try {
      const unit = req.params.ne === 'test' ? 'kapbeni-yerel-db-test.service' : 'kapbeni-yerel-db.service';
      const r = await calistir('systemctl', ['start', '--no-block', unit]);
      if (r.rc !== 0) return res.status(500).json({ hata: 'Başlatılamadı: ' + (r.err || r.out).slice(0, 200) });
      await Y.adminLog(req, { olay: 'yedekleme.yerel_' + req.params.ne, hedefTip: 'unit', hedefId: unit });
      res.json({ ok: true, unit });
    } catch (e) { hataYanit(res, e, 'yedekleme/yerel-db/baslat'); }
  });

  app.get('/admin/api/yedekleme/ozet', adminAuth, async (req, res) => {
    try {
      const aktif = (await ayar('aktif', false)) === true;
      const { rows } = await q(`SELECT bitis, hedefler FROM yedek_gecmisi WHERE tur IN ('gece','elle') AND durum='basarili' AND NOT test_verisi ORDER BY bitis DESC LIMIT 1`);
      const n = (await q(`SELECT count(*)::int n FROM yedek_olaylari WHERE cozuldu_at IS NULL AND NOT test AND seviye <> 'bilgi'`)).rows[0].n;
      res.json({ aktif, son: rows[0] || null, acik_uyari: n });
    } catch (e) { hataYanit(res, e, 'yedekleme/ozet'); }
  });

  // ── Yapılandırma ──────────────────────────────────────────────────────────
  app.get('/admin/api/yedekleme/ayarlar', adminAuth, async (req, res) => {
    try {
      const { rows } = await q('SELECT anahtar, deger, updated_at FROM yedek_ayarlari');
      const a = Object.fromEntries(rows.map((r) => [r.anahtar, r.deger]));
      const s = a.sifreleme || {};
      const parmak = (p) => { try { return require('crypto').createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 16); } catch { return null; } };
      res.json({ ayarlar: a, sifreleme_durum: { anahtar_var: !!parmak(s.anahtar_dosya), parmak_izi: parmak(s.anahtar_dosya),
        alicilar_var: fs.existsSync(s.alicilar_dosya || '/x'), age_kurulu: (await calistir('sh', ['-c', 'command -v age'])).rc === 0 },
      standart: yasam.STANDART, duzenleyebilir: req.admin.rolKod === 'super_admin' });
    } catch (e) { hataYanit(res, e, 'yedekleme/ayarlar'); }
  });

  app.post('/admin/api/yedekleme/aktif', adminAuth, nurSuper, async (req, res) => {
    try {
      if (typeof req.body?.aktif !== 'boolean') return res.status(400).json({ hata: 'aktif: true/false' });
      const once = (await ayar('aktif', false)) === true;
      await ayarYaz('aktif', req.body.aktif, req.admin.id);
      await auditAdmin('yedek.aktif', req.admin.id, { hedefTip: 'yedek_ayarlari', detay: { once, sonra: req.body.aktif } });
      res.json({ ok: true, aktif: req.body.aktif });
    } catch (e) { hataYanit(res, e, 'yedekleme/aktif'); }
  });

  const tam = (v, a, b) => Number.isInteger(Number(v)) && Number(v) >= a && Number(v) <= b;
  app.post('/admin/api/yedekleme/ayarlar', adminAuth, nurSuper, async (req, res) => {
    try {
      const b = req.body || {}; const degisen = {};
      if (b.saklama) {
        const s = b.saklama, g = s.gfs || {};
        const kontrol = [[s.yerel_gece, 1, 10], [s.yerel_taban, 1, 5], [g.gunluk, 1, 365], [g.haftalik, 0, 104], [g.aylik, 0, 120], [g.yillik, 0, 30],
          [s.uploads_gun, 1, 365], [s.wal_yerel_gun, 1, 60], [s.wal_harici_gun, 1, 365], [s.freeze_son, 1, 50], [s.kuyruk_alarm_saat, 1, 720]];
        if (!kontrol.every(([v, x, y]) => tam(v, x, y))) return res.status(400).json({ hata: 'Saklama değerleri izin verilen aralıkta değil' });
        const v = { yerel_gece: +s.yerel_gece, yerel_taban: +s.yerel_taban, gfs: { gunluk: +g.gunluk, haftalik: +g.haftalik, aylik: +g.aylik, yillik: +g.yillik },
          uploads_gun: +s.uploads_gun, wal_yerel_gun: +s.wal_yerel_gun, wal_harici_gun: +s.wal_harici_gun, freeze_son: +s.freeze_son, kuyruk_alarm_saat: +s.kuyruk_alarm_saat };
        await ayarYaz('saklama', v, req.admin.id); degisen.saklama = v;
      }
      if (b.sifreleme) {
        const s = b.sifreleme; const yol = (p) => typeof p === 'string' && /^\/(etc\/kapbeni-yedek|root)\/[A-Za-z0-9._\-/]+$/.test(p) && !p.includes('..');
        if (!['openssl', 'age'].includes(s.yontem) || !yol(s.anahtar_dosya) || !yol(s.alicilar_dosya) || !yol(s.kimlik_dosya))
          return res.status(400).json({ hata: 'Şifreleme: yöntem openssl/age, yollar /etc/kapbeni-yedek/… veya /root/… olmalı' });
        if (s.yontem === 'age' && (await calistir('sh', ['-c', 'command -v age'])).rc !== 0) return res.status(400).json({ hata: 'age kurulu değil (paket kurulumu Burak’ın onayıyla)' });
        const v = { yontem: s.yontem, anahtar_dosya: s.anahtar_dosya, alicilar_dosya: s.alicilar_dosya, kimlik_dosya: s.kimlik_dosya };
        await ayarYaz('sifreleme', v, req.admin.id); degisen.sifreleme = v;
      }
      if (b.bildirim) {
        const e = String(b.bildirim.eposta || '').trim();
        if (e && !/^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/i.test(e)) return res.status(400).json({ hata: 'Geçersiz e-posta' });
        if (!tam(b.bildirim.cooldown_dk ?? 120, 10, 1440)) return res.status(400).json({ hata: 'Bekleme 10–1440 dk' });
        const v = { eposta: e, cooldown_dk: Number(b.bildirim.cooldown_dk ?? 120) };
        await ayarYaz('bildirim', v, req.admin.id); degisen.bildirim = v;
      }
      if (b.hedefler) {
        const h = await ayar('hedefler', {});
        const { r2: _r2Alt, ...rest } = h;   // ein alter R2-Schalter fällt beim Speichern weg
        const v = { ...rest, nas: { ...(h.nas || {}), aktif: b.hedefler.nas === true } };
        await ayarYaz('hedefler', v, req.admin.id); degisen.hedefler = { nas: v.nas.aktif };
      }
      await auditAdmin('yedek.ayarlar', req.admin.id, { hedefTip: 'yedek_ayarlari', detay: degisen });
      res.json({ ok: true, degisen });
    } catch (e) { hataYanit(res, e, 'yedekleme/ayarlar_kaydet'); }
  });

  app.post('/admin/api/yedekleme/bildirim/test', adminAuth, nurSuper, async (req, res) => {
    try {
      const b = await ayar('bildirim', {});
      if (!b?.eposta) return res.status(400).json({ hata: 'Önce alıcı e-posta adresini kaydedin' });
      const { sendMail } = require('../api/src/utils/mailer');
      const r = await sendMail({ to: b.eposta, subject: '[Kap Beni Yedekleme] Test e-postası', text: 'Yedekleme uyarı e-postaları bu adrese gelir. (Test)' });
      await auditAdmin('yedek.bildirim_test', req.admin.id, { hedefTip: 'yedek_ayarlari', detay: { kanal: r.kanal, gonderildi: r.gonderildi } });
      res.json({ ok: !!r.gonderildi, kanal: r.kanal, hata: r.gonderildi ? null : (r.hata ? 'Gönderilemedi' : 'E-posta kanalı yapılandırılmamış (yalnız günlüğe yazıldı)') });
    } catch (e) { hataYanit(res, e, 'yedekleme/bildirim_test'); }
  });

  // ── Yedek geçmişi ─────────────────────────────────────────────────────────
  app.get('/admin/api/yedekleme/gecmis', adminAuth, async (req, res) => {
    try {
      const sayfa = Math.max(1, +req.query.sayfa || 1); const p = [];
      let w = 'WHERE NOT test_verisi';
      if (['gece', 'uploads', 'taban', 'dondur', 'elle'].includes(req.query.tur)) { p.push(req.query.tur); w += ` AND tur=$${p.length}`; }
      const { rows } = await q(`SELECT id, tur, dosya, boyut, sha256, sifreli, durum, baslangic, bitis, hata, hedefler, detay->>'rel' AS rel,
          (yerel_yol IS NOT NULL) AS yerel_var FROM yedek_gecmisi ${w} ORDER BY id DESC LIMIT 51 OFFSET ${(sayfa - 1) * 50}`, p);
      res.json({ kayitlar: rows.slice(0, 50), sonraki: rows.length > 50, sayfa, indirebilir: req.admin.rolKod === 'super_admin' });
    } catch (e) { hataYanit(res, e, 'yedekleme/gecmis'); }
  });

  app.post('/admin/api/yedekleme/gecmis/:id(\\d+)/dogrula', adminAuth, async (req, res) => {
    try {
      const g = (await q('SELECT id FROM yedek_gecmisi WHERE id=$1', [req.params.id])).rows[0];
      if (!g) return res.status(404).json({ hata: 'Kayıt yok' });
      const unit = await isBaslat('dogrula', 'yedek-cli.js', ['dogrula', String(g.id)]);
      await auditAdmin('yedek.dogrula', req.admin.id, { hedefTip: 'yedek_gecmisi', hedefId: g.id, detay: { unit } });
      res.json({ ok: true, unit });
    } catch (e) { hataYanit(res, e, 'yedekleme/dogrula'); }
  });

  app.get('/admin/api/yedekleme/gecmis/:id(\\d+)/indir', adminAuth, nurSuper, async (req, res) => {
    try {
      const g = (await q('SELECT id, yerel_yol, dosya FROM yedek_gecmisi WHERE id=$1', [req.params.id])).rows[0];
      const k = path.resolve(await kok());
      if (!g?.yerel_yol || !path.resolve(g.yerel_yol).startsWith(k + path.sep) || !fs.existsSync(g.yerel_yol)) return res.status(404).json({ hata: 'Dosya yerelde yok' });
      await auditAdmin('yedek.indir', req.admin.id, { hedefTip: 'yedek_gecmisi', hedefId: g.id, detay: { dosya: g.dosya } });
      res.download(g.yerel_yol, path.basename(g.yerel_yol));
    } catch (e) { hataYanit(res, e, 'yedekleme/indir'); }
  });

  app.post('/admin/api/yedekleme/simdi', adminAuth, nurSuper, async (req, res) => {
    try {
      const r = await riegel();
      if (!r.aktif) return res.status(409).json({ hata: 'Yedekleme pasif' });
      if (!r.gece_servisi) return res.status(409).json({ hata: 'systemd birimi kurulu değil (aktiflestir.sh --temel)' });
      const s = await calistir('systemctl', ['start', '--no-block', 'kapbeni-yedek-gece.service']);
      if (s.rc !== 0) return res.status(500).json({ hata: 'Başlatılamadı' });
      await auditAdmin('yedek.simdi', req.admin.id, { hedefTip: 'yedek_gecmisi', detay: {} });
      res.json({ ok: true });
    } catch (e) { hataYanit(res, e, 'yedekleme/simdi'); }
  });

  app.post('/admin/api/yedekleme/dondur', adminAuth, nurSuper, async (req, res) => {
    try {
      const etiket = String(req.body?.etiket || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
      if (!etiket) return res.status(400).json({ hata: 'Etiket gerekli (a-z, 0-9, -)' });
      if (!(await ayar('aktif', false))) return res.status(409).json({ hata: 'Yedekleme pasif' });
      const unit = await isBaslat('dondur', 'dondur.sh', [etiket]);
      await auditAdmin('yedek.dondur', req.admin.id, { hedefTip: 'yedek_gecmisi', detay: { etiket, unit } });
      res.json({ ok: true, unit });
    } catch (e) { hataYanit(res, e, 'yedekleme/dondur'); }
  });

  // ── Depolama ──────────────────────────────────────────────────────────────
  app.get('/admin/api/yedekleme/depolama', adminAuth, async (req, res) => {
    try {
      const k = await kok(); const hedefler = await ayar('hedefler', {});
      const kart = async (key) => { const a = await entegrasyon.ayar(key).catch(() => null); if (!a) return null;
        const t = entegrasyon.tanim(key); const h = entegrasyon.hazirlik(t, a);
        return { mod: a.mod, hazirlik: h.durum, ozet: h.ozet, host: a.degerler.host,
          son_test_at: a.satir?.son_test_at || null, son_test_sonuc: a.satir?.son_test_sonuc || null, son_test_mesaj: a.satir?.son_test_mesaj || null }; };
      const { rows: say } = await q(`SELECT hedef, tur, count(*)::int n, COALESCE(sum(boyut),0)::bigint bayt, count(*) FILTER (WHERE dogrulandi_at IS NOT NULL)::int dogrulanan
          FROM yedek_dosyalari WHERE silindi_at IS NULL AND NOT test_verisi GROUP BY 1,2 ORDER BY 1,2`);
      const { rows: kuyruk } = await q(`SELECT y.yol, y.ctime FROM yedek_dosyalari y WHERE y.hedef='yerel' AND y.tur IN ('full','base','freeze','uploads') AND y.silindi_at IS NULL AND NOT y.test_verisi
          AND NOT EXISTS (SELECT 1 FROM yedek_dosyalari z WHERE z.yol=y.yol AND z.hedef<>'yerel' AND z.dogrulandi_at IS NOT NULL AND z.silindi_at IS NULL) ORDER BY y.ctime LIMIT 50`);
      let disk = null; try { const st = fs.statfsSync(fs.existsSync(k) ? k : '/'); disk = { toplam: st.blocks * st.bsize, bos: st.bavail * st.bsize }; } catch { /* */ }
      res.json({ yerel: { kok: k, var: fs.existsSync(k), disk }, nas: { ...(await kart('nas_yedek')), aktif: hedefler?.nas?.aktif === true, yoklama: meta(k, 'nas-yoklama') },
        saklama: { ...yasam.STANDART, ...(await ayar('saklama', {})) }, sayim: say, kuyruk, yasam: meta(k, 'yasam'),
        duzenleyebilir: req.admin.rolKod === 'super_admin' });
    } catch (e) { hataYanit(res, e, 'yedekleme/depolama'); }
  });

  app.post('/admin/api/yedekleme/depolama/:hedef(nas)/test', adminAuth, nurSuper, async (req, res) => {
    try {
      const key = 'nas_yedek';
      // Ohne Konfiguration keine Verbindung versuchen (NAS: bewusst erst mit eigener Kap-Beni-NAS testen)
      const a = await entegrasyon.ayar(key).catch(() => null);
      if (!a || a.mod === 'disabled' || entegrasyon.hazirlik(entegrasyon.tanim(key), a).eksik.length)
        return res.json({ ok: false, sonuc: 'yapilandirilmadi', mesaj: 'Yapılandırılmadı' });
      const r = await entegrasyon.test(key, req.admin.id);
      await auditAdmin('entegrasyon.test', req.admin.id, { hedefTip: 'entegrasyon', detay: { provider: key, sonuc: r.sonuc, kaynak: 'yedekleme' } });
      res.json(r);
    } catch (e) { res.status(e.status || 500).json({ hata: e.status ? e.message : 'Test çalıştırılamadı' }); }
  });

  // ── WAL / PITR ────────────────────────────────────────────────────────────
  app.get('/admin/api/yedekleme/wal', adminAuth, async (req, res) => {
    try {
      const k = await kok();
      const ayarlar = Object.fromEntries((await q(`SELECT name, setting FROM pg_settings WHERE name IN ('archive_mode','archive_command','archive_timeout','wal_level','wal_compression','max_slot_wal_keep_size','max_wal_size')`)).rows.map((r) => [r.name, r.setting]));
      const arsiv = (await q(`SELECT archived_count, failed_count, last_archived_wal, last_archived_time, last_failed_wal, last_failed_time FROM pg_stat_archiver`)).rows[0];
      const slot = (await q(`SELECT slot_name, active, wal_status, restart_lsn::text FROM pg_replication_slots WHERE slot_name='kapbeni_pitr'`)).rows[0] || null;
      const taban = (await q(`SELECT id, dosya, durum, bitis, detay FROM yedek_gecmisi WHERE tur='taban' AND NOT test_verisi ORDER BY id DESC LIMIT 1`)).rows[0] || null;
      const { rows: walSay } = await q(`SELECT hedef, count(*)::int n, COALESCE(sum(boyut),0)::bigint bayt FROM yedek_dosyalari WHERE tur='wal' AND silindi_at IS NULL AND NOT test_verisi GROUP BY 1`);
      res.json({ ayarlar, arsiv, slot, olcum: meta(k, 'pitr-izleme'), gonderim: meta(k, 'wal-gonder'), acil_cikis: meta(k, 'pitr-acil-cikis'), son_taban: taban, wal: walSay,
        conf_kurulu: fs.existsSync('/etc/postgresql/16/main/conf.d/90-kapbeni-pitr.conf') });
    } catch (e) { hataYanit(res, e, 'yedekleme/wal'); }
  });

  // ── Dosyalar: Hauptbuch + Aufräumplan ─────────────────────────────────────
  async function planHesapla() {
    const dosyalar = (await q(`SELECT id, hedef, tur, yol, boyut, sha256, mtime, dogrulandi_at FROM yedek_dosyalari WHERE silindi_at IS NULL AND NOT test_verisi`)).rows;
    const walUzanti = (await ayar('sifreleme', {}))?.yontem === 'age' ? 'age' : 'enc';
    const plan = yasam.temizlikPlani(dosyalar, await ayar('saklama', {}), new Date(), { walUzanti });
    plan.plan_id = yasam.planKimlik(plan.kalemler.filter((x) => !x.otomatik));
    return plan;
  }
  app.get('/admin/api/yedekleme/dosyalar', adminAuth, async (req, res) => {
    try {
      const p = [];
      let w = 'WHERE NOT test_verisi';
      if (['yerel', 'nas'].includes(req.query.hedef)) { p.push(req.query.hedef); w += ` AND hedef=$${p.length}`; }
      if (['full', 'uploads', 'base', 'wal', 'freeze'].includes(req.query.tur)) { p.push(req.query.tur); w += ` AND tur=$${p.length}`; }
      if (req.query.silinen !== '1') w += ' AND silindi_at IS NULL';
      const { rows } = await q(`SELECT id, hedef, tur, yol, boyut, sha256, mtime, ctime, dogrulandi_at, silindi_at, silme_gerekce, plan_id FROM yedek_dosyalari ${w} ORDER BY yol DESC, hedef LIMIT 500`, p);
      const plan = await planHesapla();
      res.json({ dosyalar: rows, plan, onayli_plan: await ayar('silme_plani', null), duzenleyebilir: req.admin.rolKod === 'super_admin' });
    } catch (e) { hataYanit(res, e, 'yedekleme/dosyalar'); }
  });

  app.post('/admin/api/yedekleme/dosyalar/plan/onayla', adminAuth, nurSuper, async (req, res) => {
    try {
      if (String(req.body?.onay || '').toLocaleUpperCase('tr-TR') !== 'SİL') return res.status(400).json({ hata: 'Onay kelimesi: SİL', alan: 'onay' });
      const plan = await planHesapla();
      if (Number(req.body?.plan_id) !== plan.plan_id) return res.status(409).json({ hata: 'Plan değişti; önizlemeyi yenileyin.' });
      const kalemler = plan.kalemler.filter((x) => x.karar === 'sil' && !x.otomatik);
      if (!kalemler.length) return res.status(400).json({ hata: 'Onay gerektiren silme yok' });
      const kayit = { plan_id: plan.plan_id, kalemler, onay_at: new Date().toISOString(), onaylayan: req.admin.id, bayt: kalemler.reduce((a, x) => a + x.boyut, 0) };
      await ayarYaz('silme_plani', kayit, req.admin.id);
      await auditAdmin('yedek.plan_onay', req.admin.id, { hedefTip: 'yedek_dosyalari', hedefId: plan.plan_id, detay: { adet: kalemler.length, bayt: kayit.bayt } });
      res.json({ ok: true, plan_id: plan.plan_id, adet: kalemler.length, not: 'Silme bir sonraki yaşam döngüsü çalışmasında (en geç 10 dk) hauptbuch kontrolüyle yapılır.' });
    } catch (e) { hataYanit(res, e, 'yedekleme/plan_onay'); }
  });

  // ── Geri yükleme ──────────────────────────────────────────────────────────
  const geriVar = async () => (await q('SELECT 1 FROM pg_database WHERE datname=$1', [GERI_DB])).rows.length > 0;
  function geriPool() {
    const u = new URL(process.env.DATABASE_URL); u.pathname = '/' + GERI_DB;
    return new Pool({ connectionString: u.toString(), max: 2 });
  }
  app.get('/admin/api/yedekleme/geri-yukle', adminAuth, async (req, res) => {
    try {
      const { rows: isler } = await q(`SELECT id, tur, kaynak, hedef_db, hedef_zaman, durum, adimlar, ozet, admin_id, baslangic, bitis FROM yedek_geri_yukleme WHERE NOT test_verisi ORDER BY id DESC LIMIT 30`);
      const { rows: yedekler } = await q(`SELECT id, dosya, boyut, bitis, hedefler, detay->>'rel' AS rel FROM yedek_gecmisi WHERE tur IN ('gece','elle') AND durum='basarili' AND NOT test_verisi ORDER BY id DESC LIMIT 60`);
      res.json({ isler, yedekler, geri_db: { ad: GERI_DB, var: await geriVar() }, aktif: (await ayar('aktif', false)) === true, duzenleyebilir: req.admin.rolKod === 'super_admin' });
    } catch (e) { hataYanit(res, e, 'yedekleme/geri'); }
  });
  app.get('/admin/api/yedekleme/geri-yukle/:id(\\d+)', adminAuth, async (req, res) => {
    try { const r = (await q('SELECT * FROM yedek_geri_yukleme WHERE id=$1', [req.params.id])).rows[0]; r ? res.json(r) : res.status(404).json({ hata: 'Yok' }); }
    catch (e) { hataYanit(res, e, 'yedekleme/geri_is'); }
  });
  const isAc = async (tur, kaynak, hedefZaman, adminId) => (await q(`INSERT INTO yedek_geri_yukleme(tur,kaynak,hedef_db,hedef_zaman,durum,admin_id,test_verisi)
      VALUES($1,$2,$3,$4,'bekliyor',$5,$6) RETURNING id`, [tur, kaynak, tur === 'secici' ? 'sattigitti_db' : GERI_DB, hedefZaman || null, adminId, process.env.YEDEK_TEST === '1'])).rows[0].id;
  const zamanOku = (s) => { const t = String(s || '').trim(); if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(t)) return null; return t.replace('T', ' ') + (t.length === 16 ? ':00' : '') + '+03'; };

  app.post('/admin/api/yedekleme/geri-yukle/tam', adminAuth, nurSuper, async (req, res) => {
    try {
      if (!(await ayar('aktif', false)) && process.env.YEDEK_ZORLA !== '1') return res.status(409).json({ hata: 'Yedekleme pasif' });
      const g = (await q(`SELECT id, detay->>'rel' AS rel FROM yedek_gecmisi WHERE id=$1 AND durum='basarili' AND tur IN ('gece','elle')`, [req.body?.gecmis_id])).rows[0];
      if (!g?.rel) return res.status(404).json({ hata: 'Başarılı gece yedeği bulunamadı' });
      const id = await isAc('tam', g.rel, null, req.admin.id);
      const unit = await isBaslat('geri-tam', 'geri-yukle.sh', ['--rel', g.rel, '--is', String(id), '--tur', 'tam']);
      await auditAdmin('yedek.geri_tam', req.admin.id, { hedefTip: 'yedek_geri_yukleme', hedefId: id, detay: { rel: g.rel, hedef_db: GERI_DB, unit } });
      res.json({ ok: true, id });
    } catch (e) { hataYanit(res, e, 'yedekleme/geri_tam'); }
  });

  app.post('/admin/api/yedekleme/geri-yukle/pitr', adminAuth, nurSuper, async (req, res) => {
    try {
      if (!(await ayar('aktif', false)) && process.env.YEDEK_ZORLA !== '1') return res.status(409).json({ hata: 'Yedekleme pasif' });
      const z = zamanOku(req.body?.hedef_zaman); if (!z) return res.status(400).json({ hata: 'Zaman: YYYY-AA-GG SS:DD (İstanbul)' });
      if (new Date(z.replace(' ', 'T').replace('+03', '+03:00')) > new Date()) return res.status(400).json({ hata: 'Hedef zaman gelecekte' });
      const tur = req.body?.test === true ? 'pitr_test' : 'pitr';
      const id = await isAc(tur, 'otomatik', z, req.admin.id);
      const unit = await isBaslat('geri-pitr', 'postgres/pitr-geri-yukle.sh', ['--hedef', z, '--is', String(id), '--tur', tur, '--uzak']);
      await auditAdmin('yedek.geri_pitr', req.admin.id, { hedefTip: 'yedek_geri_yukleme', hedefId: id, detay: { hedef_zaman: z, tur, unit } });
      res.json({ ok: true, id });
    } catch (e) { hataYanit(res, e, 'yedekleme/geri_pitr'); }
  });

  app.post('/admin/api/yedekleme/geri-yukle/aylik-test', adminAuth, nurSuper, async (req, res) => {
    try {
      if (!(await ayar('aktif', false)) && process.env.YEDEK_ZORLA !== '1') return res.status(409).json({ hata: 'Yedekleme pasif' });
      const unit = await isBaslat('aylik-test', 'geri-yukle-test.sh', []);
      await auditAdmin('yedek.aylik_test', req.admin.id, { hedefTip: 'yedek_geri_yukleme', detay: { unit } });
      res.json({ ok: true, unit });
    } catch (e) { hataYanit(res, e, 'yedekleme/aylik_test'); }
  });

  app.post('/admin/api/yedekleme/geri-yukle/geri-db-sil', adminAuth, nurSuper, async (req, res) => {
    try {
      const r = await calistir('sudo', ['-u', 'postgres', 'psql', '-qAtc', `DROP DATABASE IF EXISTS ${GERI_DB} WITH (FORCE)`], 30000);
      if (r.rc !== 0) return res.status(500).json({ hata: 'Silinemedi' });
      await auditAdmin('yedek.geri_db_sil', req.admin.id, { hedefTip: 'database', detay: { db: GERI_DB } });
      res.json({ ok: true });
    } catch (e) { hataYanit(res, e, 'yedekleme/geri_db_sil'); }
  });

  /** Kuru çalışma: Basisabbild + lückenlose WAL-Kette bis zur Zielzeit? Schreibt nichts außer dem Protokoll. */
  const sonrakiSegment = (ad) => { const tl = ad.slice(0, 8); let log = parseInt(ad.slice(8, 16), 16); let seg = parseInt(ad.slice(16, 24), 16);
    seg++; if (seg > 0xff) { seg = 0; log++; } return tl + log.toString(16).toUpperCase().padStart(8, '0') + seg.toString(16).toUpperCase().padStart(8, '0'); };
  async function kuruAnaliz(z) {
    const k = await kok(); const hedefT = new Date(z.replace(' ', 'T').replace('+03', '+03:00'));
    const hz = yasam.duvarSaati(hedefT);
    const { rows: bazlar } = await q(`SELECT DISTINCT ON (d.yol) d.yol, g.detay->>'baslangic_wal' AS wal, array_agg(d.hedef) OVER (PARTITION BY d.yol) AS hedefler, d.boyut
        FROM yedek_dosyalari d LEFT JOIN yedek_gecmisi g ON g.id=d.gecmis_id WHERE d.tur='base' AND d.silindi_at IS NULL AND NOT d.test_verisi ORDER BY d.yol DESC`);
    const baz = bazlar.find((b) => { const d = yasam.archivDatum(path.basename(b.yol)); return d && d <= hz; });
    const sonuc = { hedef: z, taban: baz ? { yol: baz.yol, hedefler: baz.hedefler, baslangic_wal: baz.wal } : null, segmentler: 0, luckeler: [], uyarilar: [], ok: false };
    if (!baz) { sonuc.luckeler.push('Hedef zamandan önce başlamış temel yedek yok'); return sonuc; }
    if (!baz.wal) { sonuc.luckeler.push('Temel yedeğin başlangıç WAL segmenti bilinmiyor'); return sonuc; }
    const var_ = new Map();
    try { for (const f of fs.readdirSync(path.join(k, 'pg-wal-arsiv'))) { const m = f.match(/^([0-9A-F]{24})\.zst$/); if (m) var_.set(m[1], { yer: ['yerel'], mtime: fs.statSync(path.join(k, 'pg-wal-arsiv', f)).mtime }); } } catch { /* yok */ }
    for (const r of (await q(`SELECT yol, hedef, mtime FROM yedek_dosyalari WHERE tur='wal' AND silindi_at IS NULL AND (hedef='yerel' OR dogrulandi_at IS NOT NULL) AND NOT test_verisi`)).rows) {
      const m = path.basename(r.yol).match(/^([0-9A-F]{24})/); if (!m) continue;
      const e = var_.get(m[1]) || { yer: [], mtime: r.mtime }; if (!e.yer.includes(r.hedef)) e.yer.push(r.hedef); var_.set(m[1], e);
    }
    let seg = baz.wal, n = 0;
    for (let i = 0; i < 200000; i++) {
      const e = var_.get(seg);
      if (!e) { const sonra = [...var_.keys()].some((x) => x > seg);
        if (sonra) sonuc.luckeler.push(`Eksik WAL segmenti ${seg}`);
        else sonuc.uyarilar.push(`Son arşivlenmiş segment hedef zamandan önce bitiyor; kalan kısım için yerel akış (pg-wal-stream) gerekir`);
        break; }
      n++;
      if (new Date(e.mtime) >= hedefT) break;
      seg = sonrakiSegment(seg);
    }
    sonuc.segmentler = n;
    sonuc.tahmini_sure_sn = Math.round(Number(baz.boyut || 0) / (40 * 1024 * 1024) + n * 0.3 + 30);
    sonuc.ok = sonuc.luckeler.length === 0;
    return sonuc;
  }
  app.post('/admin/api/yedekleme/geri-yukle/kuru', adminAuth, async (req, res) => {
    try {
      const z = zamanOku(req.body?.hedef_zaman); if (!z) return res.status(400).json({ hata: 'Zaman: YYYY-AA-GG SS:DD (İstanbul)' });
      const s = await kuruAnaliz(z);
      const id = await isAc('kuru', s.taban?.yol || null, z, req.admin.id);
      await q(`UPDATE yedek_geri_yukleme SET durum=$2, bitis=now(), ozet=$3 WHERE id=$1`, [id, s.ok ? 'basarili' : 'hata', JSON.stringify(s)]);
      res.json({ id, ...s });
    } catch (e) { hataYanit(res, e, 'yedekleme/kuru'); }
  });

  // ── Seçici geri yükleme (Quelle: sattigitti_geri, Ziel: Live, nur INSERT) ──
  async function katalog(gp) {
    const fk = (await gp.query(`SELECT c.conrelid::regclass::text AS tablo, a.attname AS kolon, c.confrelid::regclass::text AS ust, fa.attname AS ust_kolon
        FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
        JOIN pg_attribute fa ON fa.attrelid=c.confrelid AND fa.attnum=c.confkey[1]
        WHERE c.contype='f' AND array_length(c.conkey,1)=1 AND c.conrelid::regclass::text = ANY($1)`, [SECICI_TABLOLAR])).rows;
    return fk;
  }
  async function agac(gp, userId) {
    const fk = await katalog(gp);
    const satirlar = Object.fromEntries(SECICI_TABLOLAR.map((t) => [t, new Map()]));
    const u = (await gp.query('SELECT row_to_json(x) j FROM users x WHERE id=$1', [userId])).rows[0];
    if (!u) return null;
    satirlar.users.set(String(u.j.id), u.j);
    for (let tur = 0; tur < 6; tur++) {
      let yeni = 0;
      for (const f of fk) {
        if (f.tablo === 'users' || !satirlar[f.ust] || f.ust_kolon !== 'id') continue;
        const ids = [...satirlar[f.ust].keys()]; if (!ids.length) continue;
        const { rows } = await gp.query(`SELECT row_to_json(x) j FROM ${f.tablo} x WHERE ${f.kolon}::text = ANY($1)`, [ids]);
        for (const r of rows) { const k = String(r.j.id ?? JSON.stringify(r.j)); if (!satirlar[f.tablo].has(k)) { satirlar[f.tablo].set(k, r.j); yeni++; } }
      }
      if (!yeni) break;
    }
    return { satirlar, fk };
  }
  async function benzersizler(tablo) {
    return (await q(`SELECT i.indexrelid::regclass::text AS ad, array_agg(a.attname::text ORDER BY k.n) AS kolonlar, i.indpred IS NOT NULL AS kismi
        FROM pg_index i CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY k(attnum,n) JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum
        WHERE i.indrelid=$1::regclass AND i.indisunique AND i.indexprs IS NULL GROUP BY 1,3`, [tablo])).rows;
  }
  async function onizle(userId) {
    if (!(await geriVar())) return { hata: 'sattigitti_geri yok: önce Tam veya PITR geri yükleme yapın', kod: 409 };
    const gp = geriPool();
    try {
      const a = await agac(gp, userId);
      if (!a) return { hata: 'Kullanıcı sattigitti_geri içinde yok', kod: 404 };
      const u = a.satirlar.users.get(String(userId));
      const kilit = [];
      const canli = (await q(`SELECT id, durum, email FROM users WHERE id=$1 OR uuid=$2 OR musteri_no=$3`, [u.id, u.uuid, u.musteri_no])).rows;
      if (canli.some((x) => ['silindi', 'silme_bekliyor'].includes(x.durum) || /@silindi\.kapbeni\.invalid$/.test(x.email || ''))) kilit.push('Hesap KVKK kapsamında silinmiş/anonimleştirilmiş: geri getirilemez');
      if ((await q(`SELECT 1 FROM audit_log WHERE user_id=$1 AND olay IN ('hesap.anonimlestirildi','hesap.hemen_silindi') LIMIT 1`, [u.id])).rows.length) kilit.push('Audit: hesap anonimleştirilmiş (KVKK): geri getirilemez');
      if (['silindi', 'silme_bekliyor'].includes(u.durum)) kilit.push('Yedekteki hesap zaten silme sürecinde');
      const catismalar = []; const ozet = {};
      for (const t of SECICI_TABLOLAR) {
        const liste = [...a.satirlar[t].values()]; ozet[t] = liste.length; if (!liste.length) continue;
        for (const idx of await benzersizler(t)) {
          for (const r of liste) {
            const vals = idx.kolonlar.map((c) => r[c]); if (vals.some((v) => v == null)) continue;
            const w = idx.kolonlar.map((c, i) => `${c}::text = $${i + 1}::text`).join(' AND ');
            if ((await q(`SELECT 1 FROM ${t} WHERE ${w} LIMIT 1`, vals.map(String))).rows.length) catismalar.push({ tablo: t, id: r.id, anahtar: idx.kolonlar.join(','), deger: idx.kolonlar.includes('email') ? '(e-posta)' : vals.join(',') });
          }
        }
        for (const f of a.fk.filter((x) => x.tablo === t)) {
          for (const r of liste) {
            const v = r[f.kolon]; if (v == null) continue;
            if (a.satirlar[f.ust]?.has(String(v))) continue;
            if (!(await q(`SELECT 1 FROM ${f.ust} WHERE ${f.ust_kolon}::text=$1 LIMIT 1`, [String(v)])).rows.length) catismalar.push({ tablo: t, id: r.id, anahtar: f.kolon, deger: `${f.ust}#${v} canlıda yok` });
          }
        }
      }
      const ilanlar = [...a.satirlar.ilanlar.values()].map((i) => ({ id: i.id, uuid: i.uuid, baslik: i.baslik, test_verisi: i.test_verisi }));
      const fotolar = [...a.satirlar.ilan_fotograflar.values()].map((f) => f.url || f.dosya || f.yol).filter(Boolean);
      const medyaEksik = fotolar.filter((p) => !fs.existsSync(path.join(process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads', String(p).replace(/^\/?uploads\//, '').split('?')[0])));
      return { kullanici: { id: u.id, uuid: u.uuid, musteri_no: u.musteri_no, email: u.email, ad: u.ad, soyad: u.soyad, durum: u.durum, test_verisi: u.test_verisi },
        ozet, ilanlar, catismalar: catismalar.slice(0, 200), catisma_sayisi: catismalar.length, kilit, medya_eksik: medyaEksik.slice(0, 50),
        uygulanabilir: !kilit.length && !catismalar.length, _agac: a };
    } finally { await gp.end().catch(() => {}); }
  }
  app.get('/admin/api/yedekleme/geri-yukle/secici/ara', adminAuth, async (req, res) => {
    try {
      const s = String(req.query.q || '').trim().slice(0, 80);
      if (s.length < 3) return res.status(400).json({ hata: 'En az 3 karakter' });
      if (!(await geriVar())) return res.status(409).json({ hata: 'sattigitti_geri yok: önce Tam veya PITR geri yükleme yapın' });
      const gp = geriPool();
      try {
        const { rows } = await gp.query(`SELECT id, uuid, musteri_no, email, ad, soyad, durum, created_at FROM users WHERE musteri_no ILIKE $1 OR email ILIKE $1 ORDER BY id LIMIT 20`, [`%${s}%`]);
        const canli = new Set((await q('SELECT uuid::text FROM users WHERE uuid = ANY($1::uuid[])', [rows.map((r) => r.uuid)])).rows.map((r) => r.uuid));
        res.json({ sonuclar: rows.map((r) => ({ ...r, canlida_var: canli.has(String(r.uuid)) })) });
      } finally { await gp.end().catch(() => {}); }
    } catch (e) { hataYanit(res, e, 'yedekleme/secici_ara'); }
  });
  app.get('/admin/api/yedekleme/geri-yukle/secici/onizle', adminAuth, async (req, res) => {
    try {
      if (!/^\d+$/.test(String(req.query.id || ''))) return res.status(400).json({ hata: 'id' });
      const o = await onizle(Number(req.query.id));
      if (o.hata) return res.status(o.kod).json({ hata: o.hata });
      delete o._agac; res.json(o);
    } catch (e) { hataYanit(res, e, 'yedekleme/secici_onizle'); }
  });
  app.post('/admin/api/yedekleme/geri-yukle/secici/uygula', adminAuth, nurSuper, async (req, res) => {
    let istemci = null;
    try {
      if (String(req.body?.onay || '').toLocaleUpperCase('tr-TR') !== 'GERİ YÜKLE') return res.status(400).json({ hata: 'Onay kelimesi: GERİ YÜKLE', alan: 'onay' });
      if (!/^\d+$/.test(String(req.body?.user_id || ''))) return res.status(400).json({ hata: 'user_id' });
      const o = await onizle(Number(req.body.user_id));
      if (o.hata) return res.status(o.kod).json({ hata: o.hata });
      if (!o.uygulanabilir) return res.status(409).json({ hata: o.kilit.length ? o.kilit[0] : `${o.catisma_sayisi} çakışma var: hiçbir şey yazılmadı`, kilit: o.kilit, catisma_sayisi: o.catisma_sayisi });
      const id = await isAc('secici', `${GERI_DB}:users#${o.kullanici.id}`, null, req.admin.id);
      istemci = await db.connect();
      await istemci.query('BEGIN');
      const eklenen = {};
      for (const t of SECICI_TABLOLAR) {
        const liste = [...o._agac.satirlar[t].values()]; if (!liste.length) continue;
        const kol = (await istemci.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND is_generated='NEVER' ORDER BY ordinal_position`, [t])).rows.map((r) => r.column_name);
        const k = kol.filter((c) => c in liste[0]).map((c) => `"${c}"`).join(',');
        for (const r of liste) await istemci.query(`INSERT INTO ${t} (${k}) SELECT ${k} FROM json_populate_record(NULL::${t}, $1)`, [JSON.stringify(r)]);
        eklenen[t] = liste.length;
      }
      await istemci.query('COMMIT');
      // Suche nachziehen (nur die zurückgeholten İlanlar)
      try { const { syncListing } = require('../api/src/lib/meiliSync'); for (const i of o.ilanlar) await syncListing(String(i.uuid)); } catch (e) { console.warn('[yedek/secici] meili', e.message); }
      const ozet = { kullanici: o.kullanici, eklenen, medya_eksik: o.medya_eksik };
      await q(`UPDATE yedek_geri_yukleme SET durum='basarili', bitis=now(), ozet=$2, adimlar=$3 WHERE id=$1`, [id, JSON.stringify(ozet),
        JSON.stringify([{ ad: 'onizleme', durum: 'tamam', mesaj: 'çakışma yok, KVKK kilidi yok' }, { ad: 'insert', durum: 'tamam', mesaj: JSON.stringify(eklenen) }])]);
      await auditAdmin('yedek.secici_geri', req.admin.id, { hedefTip: 'users', hedefId: o.kullanici.id, detay: { eklenen, kaynak: GERI_DB, is: id } });
      res.json({ ok: true, id, eklenen, medya_eksik: o.medya_eksik });
    } catch (e) {
      if (istemci) await istemci.query('ROLLBACK').catch(() => {});
      hataYanit(res, e, 'yedekleme/secici_uygula');
    } finally { istemci?.release(); }
  });

  // ── Rapor ─────────────────────────────────────────────────────────────────
  async function raporVeri() {
    const { rows } = await q(`SELECT id, tur, kaynak, hedef_zaman, durum, adimlar, ozet, baslangic, bitis FROM yedek_geri_yukleme
        WHERE tur IN ('aylik_test','pitr_test','tam','pitr') AND NOT test_verisi ORDER BY id DESC LIMIT 40`);
    const son = (t) => rows.find((r) => r.tur === t) || null;
    const yas = (r) => r?.bitis ? Math.floor((Date.now() - new Date(r.bitis).getTime()) / 864e5) : null;
    const at = son('aylik_test'), pt = son('pitr_test');
    return { aylik: at, aylik_gun: yas(at), pitr: pt, pitr_gun: yas(pt), gecmis: rows };
  }
  app.get('/admin/api/yedekleme/rapor', adminAuth, async (req, res) => {
    try { res.json(await raporVeri()); } catch (e) { hataYanit(res, e, 'yedekleme/rapor'); }
  });

  // ── Kılavuz + PDF über die lokale PDF-Engine (kapbeni-pdf) ────────────────
  const belge = require('./yedeklemeBelge');
  app.get('/admin/api/yedekleme/kilavuz', adminAuth, (req, res) => res.json({ bolumler: belge.KILAVUZ.map(([baslik, html]) => ({ baslik, html })) }));
  app.get('/admin/api/yedekleme/pdf/:belge(kilavuz|rapor)', adminAuth, async (req, res) => {
    try {
      let html;
      if (req.params.belge === 'kilavuz') html = belge.kilavuzHtml();
      else {
        const son = (await q(`SELECT bitis FROM yedek_gecmisi WHERE tur IN ('gece','elle') AND durum='basarili' AND NOT test_verisi ORDER BY bitis DESC LIMIT 1`)).rows[0] || null;
        html = belge.raporHtml(await raporVeri(), { aktif: (await ayar('aktif', false)) === true, son_yedek: son });
      }
      const pdf = await require('../api/src/lib/pdfMotoru').htmlPdf(html, { format: 'A4' });
      await auditAdmin('yedek.pdf', req.admin.id, { hedefTip: 'yedekleme', detay: { belge: req.params.belge, bayt: pdf.length } });
      const ad = req.params.belge === 'kilavuz' ? 'kapbeni-felaket-kurtarma-kilavuzu' : 'kapbeni-yedekleme-raporu';
      res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${ad}-${new Date().toISOString().slice(0, 10)}.pdf"`, 'Cache-Control': 'no-store' });
      res.end(pdf);
    } catch (e) {
      if (e.status) return res.status(e.status === 503 ? 503 : 502).json({ hata: e.status === 503 ? 'PDF motoru yapılandırılmamış' : 'PDF motoru yanıt vermedi' });
      hataYanit(res, e, 'yedekleme/pdf');
    }
  });
};
module.exports.SECICI_TABLOLAR = SECICI_TABLOLAR;
