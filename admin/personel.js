// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin: Personel & Roller, İşlem Günlüğü (Stufe C1, 07, 02.12.2026)
//  Rechte prüft adminAuth über yetki.js (personel.*, log.*). Zusätzliche Schutzregeln:
//  - letzter aktiver Süper Admin: nicht deaktivierbar, nicht herabstufbar
//  - niemand ändert seine eigene Rolle oder deaktiviert sich selbst
//  - Rolle super_admin vergeben/entziehen nur durch einen Süper Admin
//  - Systemrollen und Rollen mit Mitgliedern nicht löschbar; super_admin-Matrix fest
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');

module.exports = function personelRouten(app, { db, adminAuth, Y, clientIp, sendResetLink }) {
  const q = (sql, p) => db.query(sql, p);
  const fehler = (res, e, wo) => { console.error(`[personel/${wo}]`, e.message); res.status(500).json({ hata: 'İşlem yapılamadı' }); };
  const superRolId = async () => (await q("SELECT id FROM admin_roller WHERE kod='super_admin'")).rows[0]?.id;
  async function aktiveSuperAnzahl(ohneId) {
    return (await q(`SELECT count(*)::int n FROM admin_users a JOIN admin_roller r ON r.id=a.rol_id
       WHERE r.kod='super_admin' AND a.aktif AND a.id<>$1`, [ohneId || 0])).rows[0].n;
  }

  app.get('/admin/api/yetki-modulleri', adminAuth, (req, res) => {
    res.json({ moduller: Y.MODULLER.map(([kod, ad]) => ({ kod, ad })), aksiyonlar: Y.AKSIYONLAR,
      yetkiler: Y.yetkiListe(req), rol_kod: req.admin.rolKod });
  });

  // ── PERSONEL ─────────────────────────────────────────────────────────────
  app.get('/admin/api/personel', adminAuth, async (req, res) => {
    try {
      const { rows } = await q(`SELECT a.id, a.email, a.ad_soyad, a.aktif, a.son_giris, a.created_at, a.test_verisi, a.rol_id, r.kod AS rol_kod, r.ad AS rol_ad,
          (SELECT count(*)::int FROM admin_oturumlar o WHERE o.admin_id=a.id AND o.kapandi_at IS NULL AND o.bitis>now()) AS acik_oturum
        FROM admin_users a LEFT JOIN admin_roller r ON r.id=a.rol_id ORDER BY a.aktif DESC, a.id`);
      res.json({ personel: rows, ben: req.admin.id, duzenleyebilir: Y.darf(req, 'personel', 'duzenle') });
    } catch (e) { fehler(res, e, 'liste'); }
  });

  app.post('/admin/api/personel', adminAuth, async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 200);
      const ad = String(req.body?.ad_soyad || '').trim().slice(0, 200);
      const rolId = Number(req.body?.rol_id);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ hata: 'Geçerli bir e-posta girin' });
      if (!ad) return res.status(400).json({ hata: 'Ad soyad zorunlu' });
      const rol = (await q('SELECT id, kod FROM admin_roller WHERE id=$1', [rolId])).rows[0];
      if (!rol) return res.status(400).json({ hata: 'Rol seçin' });
      if (rol.kod === 'super_admin' && !Y.istSuper(req)) return res.status(403).json({ hata: 'Süper Admin rolünü yalnız Süper Admin verebilir' });
      if ((await q('SELECT 1 FROM admin_users WHERE lower(email)=$1', [email])).rowCount) return res.status(409).json({ hata: 'Bu e-posta zaten kayıtlı' });
      // Unbrauchbares Zufallspasswort; die Person setzt ihr Passwort über den Einmal-Link.
      const hash = await require('bcryptjs').hash(crypto.randomBytes(24).toString('base64url'), 12);
      const { rows } = await q(`INSERT INTO admin_users(email,password_hash,ad_soyad,rol,rol_id,aktif,test_verisi)
         VALUES($1,$2,$3,$4,$5,true,$6) RETURNING id`, [email, hash, ad, rol.kod, rol.id, !!req.body?.test_verisi]);
      const link = await sendResetLink(rows[0].id, req, 24 * 60);
      await Y.adminLog(req, { olay: 'personel.ekle', hedefTip: 'admin', hedefId: rows[0].id, hedefOzet: email, sonraki: { ad_soyad: ad, rol: rol.kod } });
      // Der Link wird nur dem anlegenden Admin einmal angezeigt (falls kein Mailkanal steht).
      res.json({ ok: true, id: rows[0].id, kanal: link.kanal, link: link.kanal === 'log' ? link.link : null });
    } catch (e) { fehler(res, e, 'ekle'); }
  });

  app.put('/admin/api/personel/:id(\\d+)', adminAuth, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const a = (await q('SELECT a.*, r.kod AS rol_kod FROM admin_users a LEFT JOIN admin_roller r ON r.id=a.rol_id WHERE a.id=$1', [id])).rows[0];
      if (!a) return res.status(404).json({ hata: 'Personel bulunamadı' });
      const neu = {};
      if (req.body?.ad_soyad !== undefined) { const ad = String(req.body.ad_soyad || '').trim().slice(0, 200); if (!ad) return res.status(400).json({ hata: 'Ad soyad zorunlu' }); neu.ad_soyad = ad; }
      let rolNeu = null;
      if (req.body?.rol_id !== undefined && Number(req.body.rol_id) !== a.rol_id) {
        if (id === req.admin.id) return res.status(400).json({ hata: 'Kendi rolünüzü değiştiremezsiniz' });
        rolNeu = (await q('SELECT id, kod FROM admin_roller WHERE id=$1', [Number(req.body.rol_id)])).rows[0];
        if (!rolNeu) return res.status(400).json({ hata: 'Rol bulunamadı' });
        if ((rolNeu.kod === 'super_admin' || a.rol_kod === 'super_admin') && !Y.istSuper(req)) return res.status(403).json({ hata: 'Süper Admin rolünü yalnız Süper Admin değiştirebilir' });
        if (a.rol_kod === 'super_admin' && a.aktif && await aktiveSuperAnzahl(id) === 0) return res.status(409).json({ hata: 'Son aktif Süper Admin başka role alınamaz' });
        neu.rol_id = rolNeu.id; neu.rol = rolNeu.kod;
      }
      if (req.body?.aktif !== undefined && !!req.body.aktif !== a.aktif) {
        if (id === req.admin.id) return res.status(400).json({ hata: 'Kendinizi pasif yapamazsınız' });
        if (a.rol_kod === 'super_admin' && !Y.istSuper(req)) return res.status(403).json({ hata: 'Süper Admin hesabını yalnız Süper Admin değiştirebilir' });
        if (!req.body.aktif && a.rol_kod === 'super_admin' && await aktiveSuperAnzahl(id) === 0) return res.status(409).json({ hata: 'Son aktif Süper Admin pasif yapılamaz' });
        neu.aktif = !!req.body.aktif;
      }
      const keys = Object.keys(neu);
      if (!keys.length) return res.json({ ok: true, degisiklik: false });
      await q(`UPDATE admin_users SET ${keys.map((k, i) => `${k}=$${i + 1}`).join(',')} WHERE id=$${keys.length + 1}`, [...keys.map((k) => neu[k]), id]);
      if (neu.aktif === false || neu.rol_id) await q('UPDATE admin_oturumlar SET kapandi_at=NOW() WHERE admin_id=$1 AND kapandi_at IS NULL', [id]);
      const onceki = {}; keys.forEach((k) => { onceki[k] = k === 'rol' ? a.rol_kod : a[k]; });
      await Y.adminLog(req, { olay: 'personel.guncelle', hedefTip: 'admin', hedefId: id, hedefOzet: a.email, onceki, sonraki: neu });
      res.json({ ok: true });
    } catch (e) { fehler(res, e, 'guncelle'); }
  });

  app.post('/admin/api/personel/:id(\\d+)/sifre-linki', adminAuth, async (req, res) => {
    try {
      const a = (await q('SELECT a.id, a.email, a.aktif, r.kod FROM admin_users a LEFT JOIN admin_roller r ON r.id=a.rol_id WHERE a.id=$1', [req.params.id])).rows[0];
      if (!a || !a.aktif) return res.status(404).json({ hata: 'Aktif personel bulunamadı' });
      if (a.kod === 'super_admin' && !Y.istSuper(req)) return res.status(403).json({ hata: 'Yetkiniz yok' });
      const link = await sendResetLink(a.id, req, 24 * 60);
      await Y.adminLog(req, { olay: 'personel.sifre_linki', hedefTip: 'admin', hedefId: a.id, hedefOzet: a.email });
      res.json({ ok: true, kanal: link.kanal, link: link.kanal === 'log' ? link.link : null });
    } catch (e) { fehler(res, e, 'sifre-linki'); }
  });

  // ── ROLLER ───────────────────────────────────────────────────────────────
  app.get('/admin/api/roller', adminAuth, async (req, res) => {
    try {
      const { rows } = await q(`SELECT r.*, (SELECT count(*)::int FROM admin_users a WHERE a.rol_id=r.id) AS uye,
          COALESCE((SELECT json_agg(y.modul||':'||y.aksiyon) FROM admin_rol_yetki y WHERE y.rol_id=r.id),'[]') AS yetkiler
        FROM admin_roller r ORDER BY r.sistem DESC, r.id`);
      res.json({ roller: rows, moduller: Y.MODULLER.map(([kod, ad]) => ({ kod, ad })), aksiyonlar: Y.AKSIYONLAR, duzenleyebilir: Y.darf(req, 'personel', 'duzenle') });
    } catch (e) { fehler(res, e, 'roller'); }
  });
  app.post('/admin/api/roller', adminAuth, async (req, res) => {
    try {
      const ad = String(req.body?.ad || '').trim().slice(0, 80);
      const kod = String(req.body?.kod || ad).toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c')
        .replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
      if (!ad || !kod) return res.status(400).json({ hata: 'Rol adı zorunlu' });
      if ((await q('SELECT 1 FROM admin_roller WHERE kod=$1', [kod])).rowCount) return res.status(409).json({ hata: 'Bu rol zaten var' });
      const { rows } = await q('INSERT INTO admin_roller(kod,ad,aciklama,sistem) VALUES($1,$2,$3,false) RETURNING id', [kod, ad, String(req.body?.aciklama || '').slice(0, 500) || null]);
      await Y.adminLog(req, { olay: 'rol.ekle', hedefTip: 'rol', hedefId: rows[0].id, hedefOzet: ad });
      res.json({ ok: true, id: rows[0].id });
    } catch (e) { fehler(res, e, 'rol-ekle'); }
  });
  app.put('/admin/api/roller/:id(\\d+)', adminAuth, async (req, res) => {
    try {
      const r = (await q('SELECT * FROM admin_roller WHERE id=$1', [req.params.id])).rows[0];
      if (!r) return res.status(404).json({ hata: 'Rol bulunamadı' });
      const ad = String(req.body?.ad ?? r.ad).trim().slice(0, 80) || r.ad;
      const aciklama = req.body?.aciklama !== undefined ? String(req.body.aciklama || '').slice(0, 500) || null : r.aciklama;
      await q('UPDATE admin_roller SET ad=$1, aciklama=$2, updated_at=now() WHERE id=$3', [ad, aciklama, r.id]);
      await Y.adminLog(req, { olay: 'rol.guncelle', hedefTip: 'rol', hedefId: r.id, hedefOzet: ad, onceki: { ad: r.ad, aciklama: r.aciklama }, sonraki: { ad, aciklama } });
      res.json({ ok: true });
    } catch (e) { fehler(res, e, 'rol-guncelle'); }
  });
  app.put('/admin/api/roller/:id(\\d+)/yetkiler', adminAuth, async (req, res) => {
    const c = await db.connect();
    try {
      const r = (await c.query('SELECT * FROM admin_roller WHERE id=$1', [req.params.id])).rows[0];
      if (!r) return res.status(404).json({ hata: 'Rol bulunamadı' });
      if (r.kod === 'super_admin') return res.status(400).json({ hata: 'Süper Admin her zaman tüm yetkilere sahiptir' });
      if (req.admin.rolId === r.id && !Y.istSuper(req)) return res.status(400).json({ hata: 'Kendi rolünüzün yetkilerini değiştiremezsiniz' });
      const liste = [...new Set((Array.isArray(req.body?.yetkiler) ? req.body.yetkiler : []).map(String))]
        .filter((x) => { const [m, a] = x.split(':'); return Y.MODUL_SET.has(m) && Y.AKSIYONLAR.includes(a); });
      // Wer duzenle/sil hat, hat auch oku
      liste.slice().forEach((x) => { const m = x.split(':')[0]; if (!liste.includes(m + ':oku')) liste.push(m + ':oku'); });
      const vorher = (await c.query('SELECT modul||\':\'||aksiyon AS y FROM admin_rol_yetki WHERE rol_id=$1', [r.id])).rows.map((x) => x.y);
      await c.query('BEGIN');
      await c.query('DELETE FROM admin_rol_yetki WHERE rol_id=$1', [r.id]);
      for (const x of liste) { const [m, a] = x.split(':'); await c.query('INSERT INTO admin_rol_yetki(rol_id,modul,aksiyon) VALUES($1,$2,$3)', [r.id, m, a]); }
      await c.query('UPDATE admin_roller SET updated_at=now() WHERE id=$1', [r.id]);
      await c.query('COMMIT');
      Y.cacheLeeren();
      await Y.adminLog(req, { olay: 'rol.yetkiler', hedefTip: 'rol', hedefId: r.id, hedefOzet: r.ad,
        onceki: { eklendi: [], kaldirildi: vorher.filter((x) => !liste.includes(x)) }, sonraki: { eklendi: liste.filter((x) => !vorher.includes(x)) } });
      res.json({ ok: true, yetkiler: liste });
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); fehler(res, e, 'rol-yetkiler'); }
    finally { c.release(); }
  });
  app.delete('/admin/api/roller/:id(\\d+)', adminAuth, async (req, res) => {
    try {
      const r = (await q('SELECT r.*, (SELECT count(*)::int FROM admin_users a WHERE a.rol_id=r.id) AS uye FROM admin_roller r WHERE id=$1', [req.params.id])).rows[0];
      if (!r) return res.status(404).json({ hata: 'Rol bulunamadı' });
      if (r.sistem) return res.status(400).json({ hata: 'Sistem rolleri silinemez' });
      if (r.uye) return res.status(409).json({ hata: 'Bu role atanmış personel var' });
      await q('DELETE FROM admin_roller WHERE id=$1', [r.id]);
      Y.cacheLeeren();
      await Y.adminLog(req, { olay: 'rol.sil', hedefTip: 'rol', hedefId: r.id, hedefOzet: r.ad });
      res.json({ ok: true });
    } catch (e) { fehler(res, e, 'rol-sil'); }
  });

  // ── İŞLEM GÜNLÜĞÜ (admin_log + Anmeldeereignisse aus audit_log) ─────────
  // Wer kein personel.oku hat, sieht nur Einträge der Module, die er selbst bearbeiten darf
  // (z. B. Muhasebe → nur paketler).
  async function logAbfrage(req, limitMax) {
    const w = [], p = [];
    const par = (v) => { p.push(v); return '$' + p.length; };
    const qy = req.query;
    if (qy.admin_id && /^\d+$/.test(qy.admin_id)) w.push(`admin_id=${par(Number(qy.admin_id))}`);
    if (qy.modul) w.push(`modul=${par(String(qy.modul).slice(0, 40))}`);
    if (qy.aksiyon) w.push(`aksiyon=${par(String(qy.aksiyon).slice(0, 10))}`);
    if (qy.olay) w.push(`olay ILIKE ${par('%' + String(qy.olay).slice(0, 60) + '%')}`);
    if (qy.hedef) { const h = par(String(qy.hedef).slice(0, 200)); w.push(`(hedef_id=${h} OR hedef_ozet ILIKE '%'||${h}||'%')`); }
    if (qy.bas && /^\d{4}-\d{2}-\d{2}$/.test(qy.bas)) w.push(`created_at >= ${par(qy.bas)}::date`);
    if (qy.bit && /^\d{4}-\d{2}-\d{2}$/.test(qy.bit)) w.push(`created_at < ${par(qy.bit)}::date + 1`);
    if (!Y.istSuper(req) && !Y.darf(req, 'personel', 'oku')) {
      const erlaubt = [...req.yetki.set].filter((x) => x.endsWith(':duzenle')).map((x) => x.split(':')[0]);
      w.push(`modul = ANY(${par(erlaubt)})`);
    }
    const girisDahil = !qy.modul && !qy.aksiyon && (Y.istSuper(req) || Y.darf(req, 'personel', 'oku'));
    const sayfa = Math.max(1, Number(qy.sayfa) || 1);
    const limit = Math.min(limitMax, Math.max(10, Number(qy.limit) || 50));
    const wh = w.length ? 'WHERE ' + w.join(' AND ') : '';
    const sql = `SELECT * FROM (
        SELECT 'log' AS kaynak, id, created_at, admin_id, modul, aksiyon, olay, hedef_tip, hedef_id, hedef_ozet, onceki, sonraki, sebep, yontem, yol, durum_kodu, ip FROM admin_log
        ${girisDahil ? `UNION ALL SELECT 'audit', id, created_at, admin_id, 'oturum', NULL, olay, NULL, NULL, detay->>'email', NULL, NULL, detay->>'sebep', NULL, NULL, NULL, ip_adresi
          FROM audit_log WHERE kaynak='admin' AND olay LIKE 'admin.%'` : ''}
      ) x ${wh} ORDER BY created_at DESC LIMIT ${limit + 1} OFFSET ${(sayfa - 1) * limit}`;
    const { rows } = await q(sql, p);
    return { rows: rows.slice(0, limit), dahaVar: rows.length > limit, sayfa };
  }
  app.get('/admin/api/log', adminAuth, async (req, res) => {
    try {
      const csv = req.query.bicim === 'csv';
      const r = await logAbfrage(req, csv ? 5000 : 200);
      const adminler = (await q('SELECT id, ad_soyad, email FROM admin_users')).rows;
      const ad = Object.fromEntries(adminler.map((a) => [a.id, a.ad_soyad || a.email]));
      const satir = r.rows.map((x) => ({ ...x, admin_ad: ad[x.admin_id] || (x.admin_id ? '#' + x.admin_id : '—') }));
      if (csv) {
        await Y.adminLog(req, { olay: 'log.disa_aktar', sonraki: { filtre: req.query } });
        const esc = (v) => { const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
        const kopf = ['created_at', 'admin_ad', 'modul', 'aksiyon', 'olay', 'hedef_tip', 'hedef_id', 'hedef_ozet', 'sebep', 'onceki', 'sonraki', 'yontem', 'yol', 'durum_kodu', 'ip'];
        const body = '﻿' + [kopf.join(';'), ...satir.map((x) => kopf.map((k) => esc(k === 'created_at' ? new Date(x[k]).toISOString() : x[k])).join(';'))].join('\n');
        return res.set('Content-Disposition', `attachment; filename="islem-gunlugu-${new Date().toISOString().slice(0, 10)}.csv"`).type('text/csv; charset=utf-8').send(body);
      }
      res.json({ kayitlar: satir, daha_var: r.dahaVar, sayfa: r.sayfa, adminler: adminler.map((a) => ({ id: a.id, ad: a.ad_soyad || a.email })) });
    } catch (e) { fehler(res, e, 'log'); }
  });
  // Alt-Endpunkt (ohne Oberfläche) — jetzt parametrisiert, nur noch Lesesicht auf audit_log
  app.get('/admin/api/audit', adminAuth, async (req, res) => {
    try {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
      const olay = req.query.olay ? '%' + String(req.query.olay).slice(0, 60) + '%' : null;
      const { rows } = await q(`SELECT id, olay, kaynak, user_id, admin_id, hedef_tip, hedef_id, created_at FROM audit_log
        WHERE ($1::text IS NULL OR olay ILIKE $1) ORDER BY created_at DESC LIMIT $2`, [olay, limit]);
      res.json(rows);
    } catch (e) { fehler(res, e, 'audit'); }
  });
};
