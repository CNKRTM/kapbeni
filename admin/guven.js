// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin Stufe G (09, 02.12.2026): Vertrauen & Betrugsschutz
//  - Değerlendirmeler: Liste mit Filtern, ausblenden (Grund Pflicht) / wieder zeigen,
//    Şikayetler je Bewertung. Keine Vorabprüfung: Bewertungen sind sofort sichtbar.
//  - Kurumsal kontrol (G2): Kurumsal-Konten mit Formatprüfung je Feld, fehlende Pflichtangaben,
//    Abzeichen „Kayıtlı satıcı“ und Änderungsverlauf. Nur lesen – keine Vorabprüfung von İlanlar,
//    keine Abfrage bei Behörden (Modul „musteriler“).
//  Rechte: admin/yetki.js (Modul „degerlendirmeler“), Protokoll: Y.adminLog (admin_log).
// ════════════════════════════════════════════════════════════════════════════
const dgLib = require('../api/src/lib/degerlendirme');
const bildirimLib = require('../api/src/lib/bildirim');
const kurumsalLib = require('../api/src/lib/kurumsal');

module.exports = function guvenKur(app, { db, adminAuth, Y, hataYanit }) {
  const q = (sql, p) => db.query(sql, p);

  // ── DEĞERLENDİRMELER ──────────────────────────────────────────────────────
  // Filter: durum (yayinda|gizli), rol (satici|alici), puan (1–5), sikayetli=1, ara (Name/Kundennr./Text), test=0|1
  app.get('/admin/api/degerlendirme', adminAuth, async (req, res) => {
    try {
      const w = ['1=1']; const p = [];
      const add = (sql, v) => { p.push(v); w.push(sql.replace('$?', '$' + p.length)); };
      if (['yayinda', 'gizli'].includes(req.query.durum)) add('d.durum=$?', req.query.durum);
      if (['satici', 'alici'].includes(req.query.rol)) add('d.rol=$?', req.query.rol);
      if (/^[1-5]$/.test(String(req.query.puan || ''))) add('d.puan=$?', Number(req.query.puan));
      if (req.query.sikayetli === '1') w.push('d.sikayet_sayisi>0');
      if (req.query.test === '0') w.push('NOT d.test_verisi'); else if (req.query.test === '1') w.push('d.test_verisi');
      const ara = String(req.query.ara || '').trim().slice(0, 80);
      if (ara) {
        p.push('%' + ara + '%'); const n = '$' + p.length;
        w.push(`(v.musteri_no ILIKE ${n} OR a.musteri_no ILIKE ${n} OR concat_ws(' ',v.ad,v.soyad) ILIKE ${n}
          OR concat_ws(' ',a.ad,a.soyad) ILIKE ${n} OR d.yorum ILIKE ${n} OR i.baslik ILIKE ${n})`);
      }
      const sql = w.join(' AND ');
      const { rows } = await q(`
        SELECT d.id, d.puan, d.yorum, d.rol, d.durum, d.created_at, d.cevap, d.cevap_at, d.gizli_sebep, d.gizli_at,
               d.sikayet_sayisi, d.test_verisi, i.uuid AS ilan_uuid, i.baslik AS ilan_baslik,
               v.musteri_no AS veren_no, concat_ws(' ',v.ad,v.soyad) AS veren_ad, v.cinsiyet AS veren_c, v.hesap_tipi AS veren_tip,
               a.musteri_no AS alan_no, concat_ws(' ',a.ad,a.soyad) AS alan_ad, a.cinsiyet AS alan_c, a.hesap_tipi AS alan_tip,
               au.ad_soyad AS gizleyen
          FROM degerlendirmeler d
          JOIN users v ON v.id=d.degerlendiren JOIN users a ON a.id=d.degerlendirilen
          LEFT JOIN ilanlar i ON i.id=d.ilan_id
          LEFT JOIN admin_users au ON au.id=d.gizli_admin_id
         WHERE ${sql} ORDER BY d.created_at DESC LIMIT 300`, p);
      const { rows: k } = await q(`SELECT count(*)::int toplam, count(*) FILTER (WHERE durum='gizli')::int gizli,
          count(*) FILTER (WHERE sikayet_sayisi>0 AND durum='yayinda')::int sikayetli, ROUND(AVG(puan)::numeric,2) ort
          FROM degerlendirmeler`);
      res.json({ ozet: k[0], degerlendirmeler: rows });
    } catch (e) { hataYanit(res, e); }
  });

  app.get('/admin/api/degerlendirme/:id/sikayetler', adminAuth, async (req, res) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ hata: 'Bulunamadı' });
      const { rows } = await q(`SELECT s.id, s.neden, s.aciklama, s.durum, s.created_at, u.musteri_no, concat_ws(' ',u.ad,u.soyad) AS ad
          FROM degerlendirme_sikayetleri s LEFT JOIN users u ON u.id=s.sikayet_eden
         WHERE s.degerlendirme_id=$1 ORDER BY s.created_at DESC`, [Number(req.params.id)]);
      res.json(rows);
    } catch (e) { hataYanit(res, e); }
  });

  // Ausblenden (Grund Pflicht) oder wieder zeigen: { durum:'gizli'|'yayinda', sebep }
  app.patch('/admin/api/degerlendirme/:id', adminAuth, async (req, res) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ hata: 'Bulunamadı' });
      const durum = req.body?.durum;
      if (!['gizli', 'yayinda'].includes(durum)) return res.status(400).json({ hata: 'Geçersiz durum' });
      const sebep = String(req.body?.sebep || '').trim().slice(0, 500);
      if (durum === 'gizli' && !sebep) return res.status(400).json({ hata: 'Gizleme sebebi zorunludur.' });
      const { rows: alt } = await q('SELECT id, durum, degerlendirilen, degerlendiren, puan FROM degerlendirmeler WHERE id=$1', [Number(req.params.id)]);
      if (!alt[0]) return res.status(404).json({ hata: 'Bulunamadı' });
      await q(durum === 'gizli'
        ? `UPDATE degerlendirmeler SET durum='gizli', gizli_sebep=$2, gizli_admin_id=$3, gizli_at=NOW() WHERE id=$1`
        : `UPDATE degerlendirmeler SET durum='yayinda', gizli_sebep=NULL, gizli_admin_id=NULL, gizli_at=NULL WHERE id=$1`,
        durum === 'gizli' ? [alt[0].id, sebep, req.admin.id] : [alt[0].id]);
      // Şikayetler zu dieser Bewertung gelten damit als bearbeitet
      await q(`UPDATE degerlendirme_sikayetleri SET durum='incelendi' WHERE degerlendirme_id=$1 AND durum='beklemede'`, [alt[0].id]);
      await dgLib.puanGuncelle(alt[0].degerlendirilen);
      await Y.adminLog(req, { olay: durum === 'gizli' ? 'degerlendirme.gizle' : 'degerlendirme.goster', modul: 'degerlendirmeler', aksiyon: 'duzenle',
        hedefTip: 'degerlendirme', hedefId: alt[0].id, onceki: { durum: alt[0].durum }, sonraki: { durum }, sebep: sebep || null });
      if (durum === 'gizli') {
        await bildirimLib.gonder({ userId: alt[0].degerlendiren, tip: 'degerlendirme', kaynakTip: 'degerlendirme', kaynakId: alt[0].id,
          baslik: 'Değerlendirmeniz yayından kaldırıldı', icerik: `Sebep: ${sebep}`, link: '/#/panel/degerlendirmeler' });
      }
      res.json({ ok: true });
    } catch (e) { hataYanit(res, e); }
  });

  // ── KURUMSAL KONTROL (G2) ─────────────────────────────────────────────────
  // durum: kayitli | eksik | hatali ; ara: Unvan, Kundennr., VKN, E-Mail ; test=0|1
  app.get('/admin/api/kurumsal-kontrol', adminAuth, async (req, res) => {
    try {
      const w = ["u.hesap_tipi='kurumsal'", 'u.silindi_at IS NULL'], p = [];
      const ara = String(req.query.ara || '').trim();
      if (ara) { p.push('%' + ara + '%'); const n = '$' + p.length; w.push(`(u.firma_adi ILIKE ${n} OR u.musteri_no ILIKE ${n} OR u.vkn ILIKE ${n} OR u.email ILIKE ${n})`); }
      if (req.query.test === '0') w.push('u.test_verisi IS NOT TRUE');
      if (req.query.test === '1') w.push('u.test_verisi IS TRUE');
      const { rows } = await q(`SELECT u.id, u.musteri_no, u.cinsiyet, u.email, u.created_at, u.test_verisi, u.hesap_tipi, u.tc_dogrulama_durumu,
          u.kayitli_satici, u.kayitli_satici_at, ${kurumsalLib.ALANLAR.map((a) => 'u.' + a).join(', ')},
          (SELECT max(created_at) FROM kurumsal_bilgi_gecmisi g WHERE g.user_id=u.id) son_degisiklik
        FROM users u WHERE ${w.join(' AND ')} ORDER BY u.created_at DESC LIMIT 500`, p);
      let liste = rows.map((u) => {
        const kontrol = kurumsalLib.formatKontrol(u);
        return { ...u, kontrol, eksikler: kurumsalLib.eksikler(u), hatali: Object.values(kontrol).includes('hatali'),
          tur_etiket: kurumsalLib.TUR_ETIKET[u.isletme_turu] || '—' };
      });
      const ozet = { toplam: liste.length, kayitli: liste.filter((x) => x.kayitli_satici).length,
        eksik: liste.filter((x) => !x.kayitli_satici).length, hatali: liste.filter((x) => x.hatali).length };
      const d = req.query.durum;
      if (d === 'kayitli') liste = liste.filter((x) => x.kayitli_satici);
      if (d === 'eksik') liste = liste.filter((x) => !x.kayitli_satici);
      if (d === 'hatali') liste = liste.filter((x) => x.hatali);
      res.json({ ozet, kullanicilar: liste, etiketler: kurumsalLib.ETIKET });
    } catch (e) { hataYanit(res, e); }
  });
  app.get('/admin/api/kurumsal-kontrol/:id/gecmis', adminAuth, async (req, res) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ hata: 'Bulunamadı' });
      const { rows } = await q(`SELECT g.alan, g.eski, g.yeni, g.degistiren, g.ip, g.created_at FROM kurumsal_bilgi_gecmisi g
        WHERE g.user_id=$1 ORDER BY g.created_at DESC, g.id DESC LIMIT 300`, [Number(req.params.id)]);
      res.json(rows.map((r) => ({ ...r, etiket: r.alan === 'kayitli_satici' ? 'Kayıtlı satıcı' : (kurumsalLib.ETIKET[r.alan] || r.alan) })));
    } catch (e) { hataYanit(res, e); }
  });
};
