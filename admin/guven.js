// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin Stufe G (09, 02.12.2026): Vertrauen & Betrugsschutz
//  - Değerlendirmeler: Liste mit Filtern, ausblenden (Grund Pflicht) / wieder zeigen,
//    Şikayetler je Bewertung. Keine Vorabprüfung: Bewertungen sind sofort sichtbar.
//  - Kurumsal kontrol (G2): Kurumsal-Konten mit Formatprüfung je Feld, fehlende Pflichtangaben,
//    Abzeichen „Kayıtlı satıcı“ und Änderungsverlauf. Nur lesen – keine Vorabprüfung von İlanlar,
//    keine Abfrage bei Behörden (Modul „musteriler“).
//  - Riskli Hesaplar (G3): Signale je Konto (riskante Nachrichten, Dolandırıcılık-Şikayet, Blockaden,
//    doppelte Fotos, Stundenbremse), nur Liste + „incelendi“, keine Automatik (Modul „musteriler“).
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
      if (['yayinda', 'gizli', 'bekliyor'].includes(req.query.durum)) add('d.durum=$?', req.query.durum);   // Paket C: blind wartende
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
        SELECT d.id, d.puan, d.yorum, d.rol, d.durum, d.gorunur_at, d.created_at, d.cevap, d.cevap_at, d.gizli_sebep, d.gizli_at,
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
          count(*) FILTER (WHERE sikayet_sayisi>0 AND durum='yayinda')::int sikayetli, count(*) FILTER (WHERE durum='bekliyor')::int bekliyor, ROUND((AVG(puan) FILTER (WHERE durum='yayinda'))::numeric,2) ort  -- E2E2: Ø nur sichtbare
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

  // ── RİSKLİ HESAPLAR (G3) ──────────────────────────────────────────────────
  // Signale der letzten 30 Tage je Konto; Punkte nur zur Sortierung (keine Automatik, kein Sperren).
  const RISK_SQL = `
    WITH s AS (
      SELECT u.id,
        (u.created_at > NOW() - INTERVAL '7 days') AS yeni,
        (SELECT count(*)::int FROM mesajlar m WHERE m.gonderen_id=u.id AND m.tehlikeli AND m.created_at > NOW() - INTERVAL '30 days') AS tehlikeli_mesaj,
        (SELECT count(*)::int FROM sikayet k WHERE k.sikayet_edilen_id=u.id AND k.sikayet_tipi='dolandiricilik' AND k.created_at > NOW() - INTERVAL '30 days') AS dol_sikayet,
        (SELECT count(*)::int FROM sikayet k WHERE k.sikayet_edilen_id=u.id AND k.created_at > NOW() - INTERVAL '30 days') AS sikayet,
        (SELECT count(*)::int FROM kullanici_engeller e WHERE e.engellenen=u.id) AS engelleyen,
        (SELECT count(*)::int FROM risk_bayraklari r WHERE r.kullanici_id=u.id AND r.tip='foto_tekrar' AND NOT r.cozuldu) AS foto_tekrar,
        (SELECT count(*)::int FROM risk_bayraklari r WHERE r.kullanici_id=u.id AND r.tip='limit' AND NOT r.cozuldu AND r.olusturma_tarihi > NOW() - INTERVAL '30 days') AS limit_asimi,
        -- Fix 35: automatische Einstell-Pause wegen auffälligen Tempos (lib/ilanSinir.js)
        (SELECT count(*)::int FROM risk_bayraklari r WHERE r.kullanici_id=u.id AND r.tip='hizli_ilan' AND NOT r.cozuldu AND r.olusturma_tarihi > NOW() - INTERVAL '30 days') AS hizli_ilan,
        -- E2E 23: Moderations-Flags (lib/moderasyon.js, tip kufur|yasakli_urun) – vorher nicht gezählt, Konten ohne Şikayet fehlten
        (SELECT count(*)::int FROM risk_bayraklari r WHERE r.kullanici_id=u.id AND r.tip='kufur' AND NOT r.cozuldu AND r.olusturma_tarihi > NOW() - INTERVAL '30 days') AS kufur_oto,
        (SELECT count(*)::int FROM risk_bayraklari r WHERE r.kullanici_id=u.id AND r.tip='yasakli_urun' AND NOT r.cozuldu AND r.olusturma_tarihi > NOW() - INTERVAL '30 days') AS yasakli_oto,
        -- 23.12.2026: Händler-Erkennung (api/src/lib/ticari.js)
        (SELECT count(*)::int FROM risk_bayraklari r WHERE r.kullanici_id=u.id AND r.tip='ticari' AND NOT r.cozuldu) AS ticari
      FROM users u WHERE u.silindi_at IS NULL
    )
    SELECT s.*, (s.tehlikeli_mesaj*2 + s.dol_sikayet*3 + (s.sikayet - s.dol_sikayet) + s.engelleyen*2 + s.foto_tekrar*3 + s.limit_asimi + s.hizli_ilan*4 + s.kufur_oto*2 + s.yasakli_oto*2 + s.ticari*2 + CASE WHEN s.yeni THEN 1 ELSE 0 END) AS puan,
      u.musteri_no, u.cinsiyet, u.hesap_tipi, u.ad, u.soyad, u.firma_adi, u.email, u.created_at, u.durum, u.test_verisi, u.ilan_durak_bitis
    FROM s JOIN users u ON u.id=s.id
    WHERE (s.tehlikeli_mesaj + s.dol_sikayet + s.sikayet + s.engelleyen + s.foto_tekrar + s.limit_asimi + s.hizli_ilan + s.kufur_oto + s.yasakli_oto + s.ticari) > 0`;
  app.get('/admin/api/riskli-hesaplar', adminAuth, async (req, res) => {
    try {
      const w = []; if (req.query.test === '0') w.push('test_verisi IS NOT TRUE'); if (req.query.test === '1') w.push('test_verisi IS TRUE');
      if (req.query.yeni === '1') w.push('yeni');
      const { rows } = await q(`SELECT * FROM (${RISK_SQL}) x ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY puan DESC, created_at DESC LIMIT 300`);
      res.json(rows);
    } catch (e) { hataYanit(res, e); }
  });
  app.get('/admin/api/riskli-hesaplar/:id', adminAuth, async (req, res) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ hata: 'Bulunamadı' });
      const id = Number(req.params.id);
      const [b, m, k] = await Promise.all([
        q(`SELECT r.id, r.tip, r.aciklama, r.kaynak, r.cozuldu, r.olusturma_tarihi, i.uuid ilan_uuid, i.baslik FROM risk_bayraklari r LEFT JOIN ilanlar i ON i.id=r.ilan_id
           WHERE r.kullanici_id=$1 ORDER BY r.olusturma_tarihi DESC LIMIT 50`, [id]),
        q(`SELECT id, metin, tehlike_turu, created_at FROM mesajlar WHERE gonderen_id=$1 AND tehlikeli ORDER BY id DESC LIMIT 20`, [id]),
        q(`SELECT id, sikayet_tipi, aciklama, created_at, konusma_id FROM sikayet WHERE sikayet_edilen_id=$1 ORDER BY id DESC LIMIT 20`, [id]),
      ]);
      res.json({ bayraklar: b.rows, mesajlar: m.rows, sikayetler: k.rows });
    } catch (e) { hataYanit(res, e); }
  });
  // ── TİCARİ SATIŞ ŞÜPHESİ (23.12.2026): Entscheidung trifft immer ein Mensch ──
  app.get('/admin/api/ticari-inceleme', adminAuth, async (req, res) => {
    try {
      const { rows } = await q(`SELECT t.*, (t.serbest_bitis > now()) AS serbest_mi, u.musteri_no, u.cinsiyet, u.hesap_tipi, u.ad, u.soyad, u.firma_adi, u.email, u.test_verisi,
          (SELECT count(*)::int FROM ilanlar i WHERE i.user_id=u.id AND i.ilan_durum='aktif') AS aktif_ilan,
          (SELECT count(*)::int FROM ilan_verme_kaydi k WHERE k.user_id=u.id AND k.olusturma > now() - interval '12 months') AS yil_ilan
        FROM ticari_inceleme t JOIN users u ON u.id=t.user_id WHERE u.silindi_at IS NULL
        ORDER BY (t.itiraz_at IS NOT NULL AND t.itiraz_at > COALESCE(t.karar_at, 'epoch')) DESC, (t.durum='engelli') DESC, t.updated_at DESC LIMIT 200`);
      res.json({ liste: rows, isaretler: require('../api/src/lib/ticari').ISARET_AD });
    } catch (e) { hataYanit(res, e); }
  });
  app.patch('/admin/api/ticari-inceleme/:id', adminAuth, async (req, res) => {
    try {
      if (!/^\d{1,9}$/.test(req.params.id)) return res.status(404).json({ hata: 'Bulunamadı' });
      const id = Number(req.params.id), karar = String(req.body?.karar || ''), sebep = String(req.body?.sebep || '').trim().slice(0, 500);
      if (!['serbest', 'engelli'].includes(karar)) return res.status(400).json({ hata: 'Geçersiz karar.' });
      if (!sebep) return res.status(400).json({ hata: 'Açıklama zorunludur.' });
      const a = await require('../api/src/lib/siteAyar').ilanSinirAyar(q);
      const { rows: [alt] } = await q('SELECT durum FROM ticari_inceleme WHERE user_id=$1', [id]);
      if (!alt) return res.status(404).json({ hata: 'Bulunamadı' });
      const { rows: [n] } = await q(`UPDATE ticari_inceleme SET durum=$2::text, serbest_bitis=CASE WHEN $2::text='serbest' THEN now()+make_interval(days => $3) END,
          engel_at=CASE WHEN $2::text='engelli' THEN now() END, admin_id=$4, admin_not=$5, karar_at=now(), updated_at=now() WHERE user_id=$1 RETURNING durum, serbest_bitis`,
        [id, karar, a.ticariSerbest, req.admin.id, sebep]);
      await q(`UPDATE risk_bayraklari SET cozuldu=true, admin_id=$2 WHERE kullanici_id=$1 AND tip='ticari' AND NOT cozuldu`, [id, req.admin.id]);
      await Y.adminLog(req, { olay: 'ticari.karar', modul: 'mesajlar', aksiyon: 'duzenle', hedefTip: 'user', hedefId: id, onceki: alt, sonraki: { durum: n.durum }, sebep });
      await require('../api/src/lib/bildirim').gonder({ userId: id, tip: 'firma_oneri', kaynakTip: 'user', kaynakId: id, link: '/#/panel/genel?firma=1',
        ...(karar === 'serbest' ? { baslik: 'Hesabın incelendi', icerik: 'Bireysel hesabınla ilan vermeye devam edebilirsin.' }
          : { baslik: 'Hesabın incelendi', icerik: 'Yeni ilan vermek için kurumsal hesaba geçmen gerekiyor. Mevcut ilanların yayında kalır.' }) }).catch(() => {});
      res.json({ ok: true, ...n });
    } catch (e) { hataYanit(res, e); }
  });
  // Markierungen (foto_tekrar/limit) als geprüft abhaken – Begründung Pflicht
  app.patch('/admin/api/riskli-hesaplar/:id/cozuldu', adminAuth, async (req, res) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ hata: 'Bulunamadı' });
      const sebep = String(req.body?.sebep || '').trim().slice(0, 500);
      if (!sebep) return res.status(400).json({ hata: 'Açıklama zorunludur.' });
      const r = await q(`UPDATE risk_bayraklari SET cozuldu=true, admin_id=$2 WHERE kullanici_id=$1 AND NOT cozuldu`, [Number(req.params.id), req.admin.id]);
      // Fix 35: geprüft = automatische Einstell-Pause aufheben; Zähler leeren, sonst löst das nächste İlan sie sofort wieder aus
      const d = await q(`UPDATE users SET ilan_durak_bitis=NULL WHERE id=$1 AND ilan_durak_bitis IS NOT NULL`, [Number(req.params.id)]);
      if (d.rowCount) await q(`DELETE FROM ilan_verme_kaydi WHERE user_id=$1 AND olusturma > now() - interval '1 hour'`, [Number(req.params.id)]);
      await Y.adminLog(req, { olay: 'risk.incelendi', modul: 'mesajlar', aksiyon: 'duzenle', hedefTip: 'user', hedefId: Number(req.params.id), sonraki: { kapatilan: r.rowCount }, sebep });
      res.json({ ok: true, kapatilan: r.rowCount });
    } catch (e) { hataYanit(res, e); }
  });
};
