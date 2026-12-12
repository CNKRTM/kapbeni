// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin: Kategorien und Merkmalswerte (Auftragssammlung M, v1.27).
//  Kategoriler → Özellikler: Werte aus kategori_ozellik_secenekleri je Kategorie
//  pflegen (hinzufuegen, umbenennen, sortieren, entfernen). Vor allem Marken.
//  „Diğer“ bleibt immer am Ende (Konvention aus v1.12).
//  Ausserdem /admin/api/kategoriler aus der DB — die Seite rief bisher
//  /api/kategoriler relativ zur Domain auf, unter :3002 gab es das nicht
//  („0 ana kategori“, Backlog).
// ════════════════════════════════════════════════════════════════════════════
const ozellik = require('../api/src/lib/ozellik');
const { oeffentlichSql } = require('../api/src/lib/oeffentlich');
const yzT = require('../api/src/lib/yzTaksonomi');
const DIGER = 'Diğer';
const trLower = (s) => String(s || '').toLocaleLowerCase('tr-TR').trim();

module.exports = function kategoriRouten(app, { db, adminAuth, auditAdmin }) {
  const q = (sql, p) => db.query(sql, p);
  const fehler = (res, e, wo) => { console.error(`[kategori/${wo}]`, e.message); res.status(500).json({ hata: 'İşlem yapılamadı' }); };

  app.get('/admin/api/kategoriler', adminAuth, async (req, res) => {
    try {
      const { rows } = await q(`SELECT k.id, k.ad, k.slug, COALESCE(k.parent_id, k.ust_id) AS ust_id, k.icon, k.ikon, k.aktif, k.sira, k.sort_order, COALESCE(k.yeni,false) AS yeni, to_char(k.yeni_bitis,'YYYY-MM-DD') AS yeni_bitis, COALESCE(k.yakinda,false) AS yakinda,
          k.level, k.ceviriler, k.yz_olusturdu, k.guncelleme,
          -- Fix 18: Google-Zuordnung (nur intern), Quelle, Prüffall
          k.google_id, k.google_eslesme, k.kaynak, k.kontrol, k.kontrol_grund, g.yol_tr AS google_yol,
          (SELECT count(*) FROM ilanlar i WHERE i.kategori_id=k.id)::int AS ilan,
          (SELECT count(*) FROM ilanlar i WHERE i.kategori_id=k.id AND ${oeffentlichSql('i')})::int AS ilan_yayinda,
          (SELECT count(*) FROM kategori_ozellik_tanimlari t WHERE t.kategori_id=k.id)::int AS ozellik
        FROM kategoriler k LEFT JOIN google_taksonomi g ON g.id = k.google_id
        ORDER BY COALESCE(k.sort_order, k.sira, 0), k.id`);
      res.json(rows);
    } catch (e) { fehler(res, e, 'liste'); }
  });

  // ── Fix 20 (12.12.2026, Burak): Bölüm görünürlüğü – Araç, Emlak, Kiralama ein-/ausblenden ─────────────
  // Schalter in site_ayarlari (bereich_<kod>_goster, '1' = sichtbar, Standard/fehlend = '0' = ausgeblendet).
  // Ausgeblendet heißt: Website und App zeigen den Bereich nirgends, die API nimmt dort keine neuen İlanlar an,
  // die YZ wählt und legt dort nichts an. Kategorien, İlanlar und Code bleiben; im Admin bleibt alles bedienbar.
  // Die API (eigener Prozess) liest die Schalter alle 5 s neu (api/src/lib/bereich.js).
  const bereichLib = require('../api/src/lib/bereich');
  const bolumDurum = async () => {
    const { rows } = await q('SELECT anahtar, deger, guncelleme FROM site_ayarlari WHERE anahtar = ANY($1)', [bereichLib.ANAHTARLAR]);
    const w = Object.fromEntries(rows.map((r) => [r.anahtar, r]));
    const out = [];
    for (const b of bereichLib.BEREICHE) {
      const { rows: [z] } = await q(`SELECT count(*)::int AS ilan, count(*) FILTER (WHERE i.ilan_durum='aktif')::int AS aktif,
          (SELECT count(*)::int FROM kategoriler k2 JOIN kategoriler r2 ON r2.id=k2.yol[1] WHERE r2.slug = ANY($1)) AS kategori
        FROM ilanlar i JOIN kategoriler k ON k.id=i.kategori_id JOIN kategoriler r ON r.id=k.yol[1] WHERE r.slug = ANY($1)`, [b.sluglar]);
      out.push({ kod: b.kod, anahtar: b.anahtar, ad: b.ad, aciklama: b.aciklama, sluglar: b.sluglar,
        goster: (w[b.anahtar] && String(w[b.anahtar].deger).trim() === '1') || false,
        guncelleme: w[b.anahtar] ? w[b.anahtar].guncelleme : null, ilan: z.ilan, ilan_aktif: z.aktif, kategori: z.kategori });
    }
    return out;
  };
  app.get('/admin/api/kategoriler/bolumler', adminAuth, async (req, res) => {
    try { res.json(await bolumDurum()); } catch (e) { fehler(res, e, 'bolumler'); }
  });
  app.patch('/admin/api/kategoriler/bolumler/:kod', adminAuth, async (req, res) => {
    try {
      const b = bereichLib.BEREICHE.find((x) => x.kod === req.params.kod);
      if (!b) return res.status(404).json({ hata: 'Bölüm bulunamadı' });
      if (typeof req.body?.goster !== 'boolean') return res.status(400).json({ hata: 'Geçersiz değer' });
      const onceki = (await q('SELECT deger FROM site_ayarlari WHERE anahtar=$1', [b.anahtar])).rows[0];
      const deger = req.body.goster ? '1' : '0';
      await q(`INSERT INTO site_ayarlari(anahtar, deger) VALUES($1,$2) ON CONFLICT (anahtar) DO UPDATE SET deger=EXCLUDED.deger, guncelleme=now()`, [b.anahtar, deger]);
      await auditAdmin('kategori.bolum', req.admin.id, { hedefTip: 'site_ayari', hedefId: null,
        detay: { anahtar: b.anahtar, bolum: b.ad, onceki: onceki ? onceki.deger : null, sonraki: deger } });
      try { await bereichLib.yenile(); require('../api/src/lib/yzKategori').invalidate(); } catch { /* nur Cache */ }
      res.json({ ok: true, bolumler: await bolumDurum() });
    } catch (e) { fehler(res, e, 'bolum'); }
  });

  // Stufe C3: Etikett „Yeni“ mit Ablaufdatum (bis einschließlich yeni_bitis; leer = unbegrenzt).
  // Die Website wertet den Ablauf in api/src/routes/kategoriler.js aus.
  app.patch('/admin/api/kategoriler/:id(\\d+)/yeni', adminAuth, async (req, res) => {
    try {
      const yeni = req.body?.yeni === true;
      const bitis = req.body?.yeni_bitis ? String(req.body.yeni_bitis) : null;
      if (bitis && (!/^\d{4}-\d{2}-\d{2}$/.test(bitis) || isNaN(new Date(bitis).getTime()))) return res.status(400).json({ hata: 'Geçersiz tarih' });
      const alt = (await q('SELECT id, ad, yeni, yeni_bitis FROM kategoriler WHERE id=$1', [req.params.id])).rows[0];
      if (!alt) return res.status(404).json({ hata: 'Kategori bulunamadı' });
      await q('UPDATE kategoriler SET yeni=$1, yeni_bitis=$2 WHERE id=$3', [yeni, yeni ? bitis : null, alt.id]);
      await auditAdmin('kategori.yeni', req.admin.id, { hedefTip: 'kategori', hedefId: alt.id, detay: { ad: alt.ad, onceki: { yeni: alt.yeni, yeni_bitis: alt.yeni_bitis }, sonraki: { yeni, yeni_bitis: yeni ? bitis : null } } });
      res.json({ ok: true });
    } catch (e) { fehler(res, e, 'yeni'); }
  });

  // 03.12.2026: Etikett „Yakında“ (geht auf der Website vor „Yeni“). Nur das Etikett —
  // die Kategorie bleibt aktiv und bebuchbar. Rechte wie bei „Yeni“ (Modul kategoriler, yetki.js).
  app.patch('/admin/api/kategoriler/:id(\\d+)/yakinda', adminAuth, async (req, res) => {
    try {
      if (typeof req.body?.yakinda !== 'boolean') return res.status(400).json({ hata: 'Geçersiz değer' });
      const yakinda = req.body.yakinda;
      const alt = (await q('SELECT id, ad, COALESCE(yakinda,false) AS yakinda FROM kategoriler WHERE id=$1', [req.params.id])).rows[0];
      if (!alt) return res.status(404).json({ hata: 'Kategori bulunamadı' });
      await q('UPDATE kategoriler SET yakinda=$1 WHERE id=$2', [yakinda, alt.id]);
      await auditAdmin('kategori.yakinda', req.admin.id, { hedefTip: 'kategori', hedefId: alt.id, detay: { ad: alt.ad, onceki: { yakinda: alt.yakinda }, sonraki: { yakinda } } });
      res.json({ ok: true });
    } catch (e) { fehler(res, e, 'yakinda'); }
  });

  // Merkmale einer Kategorie: eigene + geerbte (Elternkette), mit Werten und Verwendung
  app.get('/admin/api/kategoriler/:id(\\d+)/ozellikler', adminAuth, async (req, res) => {
    try {
      const tan = await ozellik.tanimlarGetir(req.params.id, { query: q });
      const ids = tan.map((t) => t.id);
      const { rows: sec } = await q(`SELECT s.id, s.tanim_id, s.deger, s.sira,
          (SELECT count(*) FROM ilan_ozellik_degerleri v WHERE v.tanim_id=s.tanim_id AND v.deger=s.deger)::int AS kullanim
        FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = ANY($1::int[]) ORDER BY s.sira, s.id`, [ids]);
      const { rows: kat } = await q('SELECT id, ad FROM kategoriler WHERE id = ANY($1::int[])', [tan.map((t) => t.kategori_id)]);
      const katAd = new Map(kat.map((k) => [k.id, k.ad]));
      res.json(tan.map((t) => ({ id: t.id, alan_adi: t.alan_adi, etiket: t.etiket, tip: t.tip, zorunlu: t.zorunlu, serbest: t.serbest, ceviriler: t.ceviriler || null,
        kategori_id: t.kategori_id, kategori_ad: katAd.get(t.kategori_id), miras: String(t.kategori_id) !== String(req.params.id),
        secenekler: sec.filter((s) => s.tanim_id === t.id) })));
    } catch (e) { fehler(res, e, 'ozellikler'); }
  });

  async function tanim(id) { return (await q('SELECT * FROM kategori_ozellik_tanimlari WHERE id=$1', [id])).rows[0]; }
  // „Diğer“ ans Ende, die uebrigen 1..n durchnummerieren
  async function neuNummerieren(c, tanimId, reihenfolge = null) {
    const { rows } = await c.query('SELECT id, deger FROM kategori_ozellik_secenekleri WHERE tanim_id=$1 ORDER BY sira, id', [tanimId]);
    let liste = rows;
    if (reihenfolge) { const pos = new Map(reihenfolge.map((id, i) => [Number(id), i])); liste = [...rows].sort((a, b) => (pos.get(a.id) ?? 1e6) - (pos.get(b.id) ?? 1e6)); }
    const diger = liste.filter((r) => r.deger === DIGER), rest = liste.filter((r) => r.deger !== DIGER);
    let i = 1;
    for (const r of rest) await c.query('UPDATE kategori_ozellik_secenekleri SET sira=$1 WHERE id=$2', [i++, r.id]);
    for (const r of diger) await c.query('UPDATE kategori_ozellik_secenekleri SET sira=999 WHERE id=$1', [r.id]);
  }
  async function transaktion(fn) {
    const c = await db.connect();
    try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
    catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  }
  const wertPruefen = (v) => { const s = String(v || '').replace(/\s+/g, ' ').trim(); return s && s.length <= 100 ? s : null; };

  app.post('/admin/api/ozellik/:tid(\\d+)/secenek', adminAuth, async (req, res) => {
    try {
      const t = await tanim(req.params.tid);
      if (!t || t.tip !== 'secim') return res.status(404).json({ hata: 'Seçimli özellik bulunamadı' });
      const deger = wertPruefen(req.body?.deger);
      if (!deger) return res.status(400).json({ hata: 'Değer 1–100 karakter olmalı' });
      const { rows: vor } = await q('SELECT deger FROM kategori_ozellik_secenekleri WHERE tanim_id=$1', [t.id]);
      if (vor.some((r) => trLower(r.deger) === trLower(deger))) return res.status(409).json({ hata: 'Bu değer zaten listede' });
      const r = await transaktion(async (c) => {
        const x = await c.query('INSERT INTO kategori_ozellik_secenekleri(tanim_id,deger,sira) VALUES($1,$2,998) RETURNING id', [t.id, deger]);
        await neuNummerieren(c, t.id); return x.rows[0];
      });
      await auditAdmin('ozellik.secenek_ekle', req.admin.id, { hedefTip: 'ozellik', hedefId: t.id, detay: { deger } });
      res.json({ ok: true, id: r.id });
    } catch (e) { fehler(res, e, 'ekle'); }
  });

  // Umbenennen; mevcut=true zieht vorhandene Inseratswerte mit (z. B. Tippfehler einer Marke)
  app.put('/admin/api/secenek/:id(\\d+)', adminAuth, async (req, res) => {
    try {
      const s = (await q('SELECT * FROM kategori_ozellik_secenekleri WHERE id=$1', [req.params.id])).rows[0];
      if (!s) return res.status(404).json({ hata: 'Değer bulunamadı' });
      const deger = wertPruefen(req.body?.deger);
      if (!deger) return res.status(400).json({ hata: 'Değer 1–100 karakter olmalı' });
      if (s.deger === DIGER) return res.status(400).json({ hata: '„Diğer“ değiştirilemez' });
      const { rows: vor } = await q('SELECT id, deger FROM kategori_ozellik_secenekleri WHERE tanim_id=$1 AND id<>$2', [s.tanim_id, s.id]);
      if (vor.some((r) => trLower(r.deger) === trLower(deger))) return res.status(409).json({ hata: 'Bu değer zaten listede' });
      const mevcut = req.body?.mevcut === true;
      const n = await transaktion(async (c) => {
        await c.query('UPDATE kategori_ozellik_secenekleri SET deger=$1 WHERE id=$2', [deger, s.id]);
        if (!mevcut) return 0;
        const r = await c.query('UPDATE ilan_ozellik_degerleri SET deger=$1 WHERE tanim_id=$2 AND deger=$3 RETURNING ilan_id', [deger, s.tanim_id, s.deger]);
        return r.rows.map((x) => x.ilan_id);
      });
      // Suchindex der betroffenen, aktiven Inserate nachziehen (Marke ist filterbar)
      if (Array.isArray(n) && n.length) {
        try {
          const { syncListing } = require('../api/src/lib/meiliSync');
          const { rows } = await q("SELECT uuid FROM ilanlar WHERE id = ANY($1::int[]) AND ilan_durum='aktif'", [n]);
          for (const r of rows) await syncListing(String(r.uuid));
        } catch (e) { console.error('[kategori/meili]', e.message); }
      }
      await auditAdmin('ozellik.secenek_degistir', req.admin.id, { hedefTip: 'ozellik', hedefId: s.tanim_id, detay: { eski: s.deger, yeni: deger, ilanlar: Array.isArray(n) ? n.length : 0 } });
      res.json({ ok: true, guncellenen_ilan: Array.isArray(n) ? n.length : 0 });
    } catch (e) { fehler(res, e, 'degistir'); }
  });

  app.post('/admin/api/ozellik/:tid(\\d+)/sirala', adminAuth, async (req, res) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : null;
      if (!ids || !ids.length) return res.status(400).json({ hata: 'Sıra listesi eksik' });
      const { rows } = await q('SELECT id FROM kategori_ozellik_secenekleri WHERE tanim_id=$1', [req.params.tid]);
      const eigene = new Set(rows.map((r) => r.id));
      if (ids.some((id) => !eigene.has(id))) return res.status(400).json({ hata: 'Liste bu özelliğe ait değil' });
      await transaktion((c) => neuNummerieren(c, Number(req.params.tid), ids));
      await auditAdmin('ozellik.secenek_sirala', req.admin.id, { hedefTip: 'ozellik', hedefId: +req.params.tid });
      res.json({ ok: true });
    } catch (e) { fehler(res, e, 'sirala'); }
  });

  // Entfernen: vorhandene Inserate behalten ihren Wert (Marke ist frei eingebbar),
  // neue Inserate koennen ihn nicht mehr aus der Liste waehlen.
  app.delete('/admin/api/secenek/:id(\\d+)', adminAuth, async (req, res) => {
    try {
      const s = (await q('SELECT * FROM kategori_ozellik_secenekleri WHERE id=$1', [req.params.id])).rows[0];
      if (!s) return res.status(404).json({ hata: 'Değer bulunamadı' });
      if (s.deger === DIGER) return res.status(400).json({ hata: '„Diğer“ kaldırılamaz' });
      await transaktion(async (c) => { await c.query('DELETE FROM kategori_ozellik_secenekleri WHERE id=$1', [s.id]); await neuNummerieren(c, s.tanim_id); });
      await auditAdmin('ozellik.secenek_sil', req.admin.id, { hedefTip: 'ozellik', hedefId: s.tanim_id, detay: { deger: s.deger } });
      res.json({ ok: true });
    } catch (e) { fehler(res, e, 'sil'); }
  });

  // ══════════════════════════════════════════════════════════════════════════
  //  P9 (08.12.2026): Kategorien vollständig pflegbar.
  //  Anlegen, Umbenennen (Slug bleibt, Links bleiben gültig), Übersetzungen in 6 Sprachen
  //  (kategoriler.ceviriler; TR = ad), Sortieren, Umhängen (Elternwechsel, max. 3 Ebenen),
  //  Ausblenden/Einblenden (aktif) und İlanlar in eine andere Kategorie verschieben.
  //  Es wird NIE endgültig gelöscht: Ausblenden geht nur, wenn im Teilbaum keine İlanlar
  //  liegen (sonst erst verschieben) – so bleiben alle İlanlar sichtbar und auffindbar.
  //  Jede Änderung, die Kategoriename oder -kette eines İlan ändert, zieht den Meili-Index
  //  der betroffenen İlanlar nach (Meili = Liste). Jede Änderung → auditAdmin (admin_log).
  //  Merkmalsfelder: neues Feld anlegen, Etikett/Pflicht/Übersetzungen ändern (kein Löschen).
  // ══════════════════════════════════════════════════════════════════════════
  const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
  const TIPLER = ['secim', 'metin', 'sayi'];
  const meiliLib = () => require('../api/src/lib/meiliSync');
  const hata = (status, text) => Object.assign(new Error(text), { status });
  const antwortFehler = (res, e, wo) => (e.status ? res.status(e.status).json({ hata: e.message }) : fehler(res, e, wo));

  // Name prüfen: 2–100 Zeichen, keine spitzen Klammern
  const adPruefen = (v) => {
    const s = String(v || '').replace(/\s+/g, ' ').trim();
    if (s.length < 2 || s.length > 100) throw hata(400, 'Ad 2–100 karakter olmalı');
    if (/[<>]/.test(s)) throw hata(400, 'Ad < veya > içeremez');
    return s;
  };
  // Übersetzungen: nur bekannte Sprachen, leere weglassen, je ≤ 100 Zeichen; null wenn keine
  const ceviriPruefen = (obj) => {
    if (obj == null) return null;
    if (typeof obj !== 'object' || Array.isArray(obj)) throw hata(400, 'Çeviriler okunamadı');
    const out = {};
    for (const d of DILLER) {
      const s = String(obj[d] == null ? '' : obj[d]).replace(/\s+/g, ' ').trim();
      if (!s) continue;
      if (s.length > 100) throw hata(400, `Çeviri (${d}) en fazla 100 karakter olabilir`);
      if (/[<>]/.test(s)) throw hata(400, `Çeviri (${d}) < veya > içeremez`);
      out[d] = s;
    }
    return Object.keys(out).length ? out : null;
  };
  const ikonPruefen = (v) => {
    const s = String(v || '').trim();
    if (!s) return null;
    if (!/^ti-[a-z0-9-]{1,60}$/.test(s)) throw hata(400, 'Simge bir Tabler sınıfı olmalı (ör. ti-car)');
    return s;
  };
  async function kat(id, c = db) { return (await c.query('SELECT *, COALESCE(parent_id, ust_id) AS ust FROM kategoriler WHERE id=$1', [id])).rows[0]; }
  // Teilbaum (inkl. Knoten selbst) mit relativer Tiefe
  async function teilbaum(id, c = db) {
    const { rows } = await c.query(`WITH RECURSIVE t AS (SELECT id, 0 AS tiefe FROM kategoriler WHERE id=$1
        UNION ALL SELECT k.id, t.tiefe+1 FROM kategoriler k JOIN t ON COALESCE(k.parent_id, k.ust_id)=t.id WHERE t.tiefe<5)
      SELECT id, tiefe FROM t`, [id]);
    return rows;
  }
  // İlanlar eines Teilbaums im Suchindex nachziehen (Kategoriename/-kette geändert)
  async function meiliTeilbaum(ids) {
    if (!ids.length) return 0;
    const { rows } = await q('SELECT uuid FROM ilanlar WHERE kategori_id = ANY($1::int[])', [ids]);
    const m = meiliLib();
    for (const r of rows) await m.syncListing(String(r.uuid)).catch(() => {});
    return rows.length;
  }
  async function geschwisterNeu(c, ustId, reihenfolge = null) {
    const { rows } = await c.query(`SELECT id FROM kategoriler WHERE ${ustId ? 'COALESCE(parent_id, ust_id)=$1' : 'COALESCE(parent_id, ust_id) IS NULL'}
      ORDER BY COALESCE(sort_order, sira, 0), id`, ustId ? [ustId] : []);
    let ids = rows.map((r) => r.id);
    if (reihenfolge) ids = reihenfolge;
    let i = 1;
    for (const id of ids) await c.query('UPDATE kategoriler SET sira=$1, sort_order=$1 WHERE id=$2', [i++, id]);
  }
  const zuruecksetzenYz = () => { try { yzT.invalidate(); } catch { /* nur Cache */ } };

  // Übersetzungsvorschlag per Claude (schreibt nichts; der Admin prüft und speichert)
  app.post('/admin/api/kategoriler/cevir', adminAuth, async (req, res) => {
    try {
      const ad = adPruefen(req.body?.ad);
      const ai = require('../api/src/services/ai.service');
      const c = ai.kategoriCevir ? await ai.kategoriCevir(ad, String(req.body?.yol || '').slice(0, 200)) : null;
      if (!c) return res.status(503).json({ hata: 'Çeviri şu an alınamadı (YZ kapalı veya yanıt yok). Lütfen elle girin.' });
      res.json({ ceviriler: c });
    } catch (e) { antwortFehler(res, e, 'cevir'); }
  });

  // Neue Kategorie (ust_id leer = Hauptkategorie, am Ende einsortiert)
  app.post('/admin/api/kategoriler', adminAuth, async (req, res) => {
    try {
      const ad = adPruefen(req.body?.ad);
      const ceviriler = ceviriPruefen(req.body?.ceviriler);
      const ustId = req.body?.ust_id ? parseInt(req.body.ust_id, 10) : null;
      // Fix 18: optional Google-Knoten (nur intern). Ausgeschlossene nie, Prüffälle kommen inaktiv.
      const googleId = req.body?.google_id ? parseInt(req.body.google_id, 10) : null;
      let gk = null;
      if (googleId) {
        gk = (await q('SELECT id, durum FROM google_taksonomi WHERE id=$1', [googleId])).rows[0];
        if (!gk) throw hata(400, 'Google düğümü bulunamadı');
        if (gk.durum === 'haric') throw hata(400, 'Bu Google düğümü Kap Beni\'de yasak (hariç listesi)');
        if ((await q("SELECT 1 FROM kategoriler WHERE google_id=$1 AND kaynak='google'", [googleId])).rows[0]) throw hata(409, 'Bu Google düğümü zaten bir kategoriye bağlı');
      }
      let level = 1, slugBasis = yzT.slugify(ad);
      if (ustId) {
        const u = await kat(ustId);
        if (!u) throw hata(400, 'Üst kategori bulunamadı');
        level = (u.level || 1) + 1;
        if (level > 4) throw hata(400, 'En fazla 4 seviye: bu kategorinin altına kategori açılamaz');
        slugBasis = `${u.slug}-${yzT.slugify(ad)}`.slice(0, 90);
      }
      const ikon = level === 1 ? (ikonPruefen(req.body?.icon) || 'ti-package') : null;
      const { rows: dup } = await q(`SELECT 1 FROM kategoriler WHERE ${ustId ? 'COALESCE(parent_id, ust_id)=$2' : 'COALESCE(parent_id, ust_id) IS NULL'} AND lower(ad)=lower($1)`, ustId ? [ad, ustId] : [ad]);
      if (dup[0]) throw hata(409, 'Aynı seviyede bu adla bir kategori zaten var');
      let slug = slugBasis;
      for (let i = 2; (await q('SELECT 1 FROM kategoriler WHERE slug=$1', [slug])).rows[0]; i++) { if (i > 50) throw hata(409, 'Uygun adres (slug) bulunamadı'); slug = `${slugBasis}-${i}`; }
      const neu = await transaktion(async (c) => {
        const { rows: [m] } = await c.query(`SELECT COALESCE(max(COALESCE(sort_order, sira, 0)),0)+1 AS s FROM kategoriler WHERE ${ustId ? 'COALESCE(parent_id, ust_id)=$1' : 'COALESCE(parent_id, ust_id) IS NULL'}`, ustId ? [ustId] : []);
        const kontrol = !!(gk && gk.durum === 'pruefen');
        const { rows: [k] } = await c.query(`INSERT INTO kategoriler(slug, ad, ust_id, parent_id, level, aktif, sira, sort_order, icon, ikon, ceviriler, guncelleme,
            google_id, google_eslesme, kaynak, kontrol, kontrol_grund)
          VALUES($1,$2,$3,$3,$4,$8,$5,$5,$6,$6,$7,now(),$9,$10,$11,$12,$13) RETURNING id, slug`, [slug, ad, ustId, level, m.s, ikon, ceviriler ? JSON.stringify(ceviriler) : null,
            !kontrol, gk ? gk.id : null, gk ? 'exakt' : null, gk ? 'google' : 'kapbeni', kontrol, kontrol ? 'Google: kontrol listesi' : null]);
        return k;
      });
      zuruecksetzenYz();
      await auditAdmin('kategori.olustur', req.admin.id, { hedefTip: 'kategori', hedefId: neu.id, detay: { ad, slug: neu.slug, ust_id: ustId, level, ceviriler, google_id: gk ? gk.id : null } });
      res.json({ ok: true, id: neu.id, slug: neu.slug });
    } catch (e) { antwortFehler(res, e, 'olustur'); }
  });

  // Umbenennen / Übersetzungen / Simge. Slug bleibt unverändert (Links, Vitrin, Suche).
  app.put('/admin/api/kategoriler/:id(\\d+)', adminAuth, async (req, res) => {
    try {
      const k = await kat(req.params.id);
      if (!k) throw hata(404, 'Kategori bulunamadı');
      const ad = req.body?.ad !== undefined ? adPruefen(req.body.ad) : k.ad;
      const ceviriler = req.body?.ceviriler !== undefined ? ceviriPruefen(req.body.ceviriler) : k.ceviriler;
      const ikon = (k.level || 1) === 1 && req.body?.icon !== undefined ? (ikonPruefen(req.body.icon) || k.icon) : k.icon;
      if (ad !== k.ad) {
        const { rows: dup } = await q(`SELECT 1 FROM kategoriler WHERE ${k.ust ? 'COALESCE(parent_id, ust_id)=$2' : 'COALESCE(parent_id, ust_id) IS NULL'} AND lower(ad)=lower($1) AND id<>$${k.ust ? 3 : 2}`, k.ust ? [ad, k.ust, k.id] : [ad, k.id]);
        if (dup[0]) throw hata(409, 'Aynı seviyede bu adla bir kategori zaten var');
      }
      await q('UPDATE kategoriler SET ad=$1, ceviriler=$2, icon=$3, ikon=$3, guncelleme=now() WHERE id=$4', [ad, ceviriler ? JSON.stringify(ceviriler) : null, ikon, k.id]);
      let index = 0;
      if (ad !== k.ad) index = await meiliTeilbaum((await teilbaum(k.id)).map((r) => r.id));
      zuruecksetzenYz();
      await auditAdmin('kategori.duzenle', req.admin.id, { hedefTip: 'kategori', hedefId: k.id, detay: { onceki: { ad: k.ad, ceviriler: k.ceviriler, icon: k.icon }, sonraki: { ad, ceviriler, icon: ikon }, meili: index } });
      res.json({ ok: true, guncellenen_ilan: index });
    } catch (e) { antwortFehler(res, e, 'duzenle'); }
  });

  // Sortieren innerhalb der Geschwister: yon -1 = nach oben, 1 = nach unten
  app.post('/admin/api/kategoriler/:id(\\d+)/sirala', adminAuth, async (req, res) => {
    try {
      const yon = Number(req.body?.yon);
      if (![-1, 1].includes(yon)) throw hata(400, 'Yön -1 veya 1 olmalı');
      const k = await kat(req.params.id);
      if (!k) throw hata(404, 'Kategori bulunamadı');
      await transaktion(async (c) => {
        const { rows } = await c.query(`SELECT id FROM kategoriler WHERE ${k.ust ? 'COALESCE(parent_id, ust_id)=$1' : 'COALESCE(parent_id, ust_id) IS NULL'} ORDER BY COALESCE(sort_order, sira, 0), id`, k.ust ? [k.ust] : []);
        const ids = rows.map((r) => r.id); const i = ids.indexOf(k.id), j = i + yon;
        if (j < 0 || j >= ids.length) return;
        [ids[i], ids[j]] = [ids[j], ids[i]];
        await geschwisterNeu(c, k.ust, ids);
      });
      await auditAdmin('kategori.sirala', req.admin.id, { hedefTip: 'kategori', hedefId: k.id, detay: { ad: k.ad, yon } });
      res.json({ ok: true });
    } catch (e) { antwortFehler(res, e, 'sirala'); }
  });

  // Umhängen: neue Elternkategorie (leer = Hauptkategorie). Ebenen des Teilbaums werden neu gesetzt.
  app.post('/admin/api/kategoriler/:id(\\d+)/tasi', adminAuth, async (req, res) => {
    try {
      const k = await kat(req.params.id);
      if (!k) throw hata(404, 'Kategori bulunamadı');
      const ustId = req.body?.ust_id ? parseInt(req.body.ust_id, 10) : null;
      if ((ustId || null) === (k.ust || null)) throw hata(400, 'Kategori zaten bu üst kategoride');
      const baum = await teilbaum(k.id);
      if (ustId && baum.some((r) => r.id === ustId)) throw hata(400, 'Kategori kendi altına taşınamaz');
      const hoehe = Math.max(...baum.map((r) => r.tiefe));
      let level = 1;
      if (ustId) { const u = await kat(ustId); if (!u) throw hata(400, 'Üst kategori bulunamadı'); level = (u.level || 1) + 1; }
      if (level + hoehe > 4) throw hata(400, `En fazla 4 seviye: bu kategori ${hoehe ? hoehe + ' alt seviyesiyle ' : ''}buraya taşınamaz`);
      const { rows: dup } = await q(`SELECT 1 FROM kategoriler WHERE ${ustId ? 'COALESCE(parent_id, ust_id)=$2' : 'COALESCE(parent_id, ust_id) IS NULL'} AND lower(ad)=lower($1) AND id<>$${ustId ? 3 : 2}`, ustId ? [k.ad, ustId, k.id] : [k.ad, k.id]);
      if (dup[0]) throw hata(409, 'Hedefte bu adla bir kategori zaten var');
      await transaktion(async (c) => {
        const { rows: [m] } = await c.query(`SELECT COALESCE(max(COALESCE(sort_order, sira, 0)),0)+1 AS s FROM kategoriler WHERE ${ustId ? 'COALESCE(parent_id, ust_id)=$1' : 'COALESCE(parent_id, ust_id) IS NULL'}`, ustId ? [ustId] : []);
        await c.query('UPDATE kategoriler SET ust_id=$1, parent_id=$1, sira=$2, sort_order=$2, guncelleme=now() WHERE id=$3', [ustId, m.s, k.id]);
        for (const r of baum) await c.query('UPDATE kategoriler SET level=$1 WHERE id=$2', [level + r.tiefe, r.id]);
        await geschwisterNeu(c, k.ust);
      });
      const index = await meiliTeilbaum(baum.map((r) => r.id));
      zuruecksetzenYz();
      await auditAdmin('kategori.tasi', req.admin.id, { hedefTip: 'kategori', hedefId: k.id, detay: { ad: k.ad, onceki_ust: k.ust, sonraki_ust: ustId, level, alt_kategori: baum.length - 1, meili: index } });
      res.json({ ok: true, guncellenen_ilan: index });
    } catch (e) { antwortFehler(res, e, 'tasi'); }
  });

  // Ausblenden / Einblenden. Ausblenden nur ohne İlanlar im Teilbaum (nichts verschwindet).
  app.patch('/admin/api/kategoriler/:id(\\d+)/aktif', adminAuth, async (req, res) => {
    try {
      if (typeof req.body?.aktif !== 'boolean') throw hata(400, 'Geçersiz değer');
      const aktif = req.body.aktif;
      const k = await kat(req.params.id);
      if (!k) throw hata(404, 'Kategori bulunamadı');
      if (!aktif) {
        const ids = (await teilbaum(k.id)).map((r) => r.id);
        const { rows: [n] } = await q('SELECT count(*)::int n FROM ilanlar WHERE kategori_id = ANY($1::int[])', [ids]);
        if (n.n) throw hata(409, `Bu kategoride (alt kategoriler dahil) ${n.n} ilan var. Önce ilanları başka bir kategoriye taşıyın.`);
      } else if (k.ust) {
        const u = await kat(k.ust);
        if (u && u.aktif === false) throw hata(409, 'Üst kategori gizli. Önce üst kategoriyi gösterin.');
      }
      await q('UPDATE kategoriler SET aktif=$1, guncelleme=now() WHERE id=$2', [aktif, k.id]);
      zuruecksetzenYz();
      // Fix 18: Freischalten eines Prüffalls (kontrol) wird eigens vermerkt; kontrol bleibt als Kennzeichen stehen
      await auditAdmin(k.kontrol ? 'kategori.kontrol_aktif' : 'kategori.aktif', req.admin.id, { hedefTip: 'kategori', hedefId: k.id,
        detay: { ad: k.ad, onceki: { aktif: k.aktif }, sonraki: { aktif }, ...(k.kontrol ? { kontrol: true, kontrol_grund: k.kontrol_grund } : {}) } });
      res.json({ ok: true });
    } catch (e) { antwortFehler(res, e, 'aktif'); }
  });

  // Fix 18: Google-Unterknoten einer Kategorie (für „+ Alt“ auf Ebene 3 → Ebene 4). Nur interne Zuordnung;
  // der sichtbare Name wird im Admin selbst formuliert. Ausgeschlossene (haric) und schon belegte fehlen.
  app.get('/admin/api/kategoriler/:id(\\d+)/google-alt', adminAuth, async (req, res) => {
    try {
      const k = await kat(req.params.id);
      if (!k) throw hata(404, 'Kategori bulunamadı');
      if (!k.google_id) return res.json([]);
      const { rows } = await q(`SELECT g.id, g.yol_tr, g.durum FROM google_taksonomi g
          WHERE g.ust_id=$1 AND g.durum <> 'haric'
            AND NOT EXISTS (SELECT 1 FROM kategoriler x WHERE x.google_id=g.id AND x.kaynak='google')
          ORDER BY g.yol_tr`, [k.google_id]);
      res.json(rows);
    } catch (e) { antwortFehler(res, e, 'google-alt'); }
  });

  // İlanlar (nur mit genau dieser kategori_id) und gespeicherte Suchen in eine andere Kategorie verschieben
  app.post('/admin/api/kategoriler/:id(\\d+)/ilanlari-tasi', adminAuth, async (req, res) => {
    try {
      const k = await kat(req.params.id);
      if (!k) throw hata(404, 'Kategori bulunamadı');
      const hedef = await kat(parseInt(req.body?.hedef_id, 10) || 0);
      if (!hedef || hedef.aktif === false) throw hata(400, 'Görünür bir hedef kategori seçin');
      if (hedef.id === k.id) throw hata(400, 'Hedef aynı kategori');
      const r = await transaktion(async (c) => {
        const { rows } = await c.query('UPDATE ilanlar SET kategori_id=$2 WHERE kategori_id=$1 RETURNING id, uuid', [k.id, hedef.id]);
        await c.query('UPDATE kayitli_aramalar SET kategori_id=$2 WHERE kategori_id=$1', [k.id, hedef.id]);
        return rows;
      });
      const m = meiliLib();
      for (const x of r) await m.syncListing(String(x.uuid)).catch(() => {});
      await auditAdmin('kategori.ilanlari_tasi', req.admin.id, { hedefTip: 'kategori', hedefId: k.id, detay: { ad: k.ad, hedef_id: hedef.id, hedef_ad: hedef.ad, ilanlar: r.map((x) => x.id) } });
      res.json({ ok: true, tasinan: r.length });
    } catch (e) { antwortFehler(res, e, 'ilanlari-tasi'); }
  });

  // Suchindex vollständig neu aufbauen (nach größeren Umbauten; Meili = Liste)
  app.post('/admin/api/kategoriler/meili-yenile', adminAuth, async (req, res) => {
    try {
      const r = await meiliLib().reindexAll();
      if (r && r.hata) throw hata(502, 'Arama dizini yenilenemedi');
      await auditAdmin('kategori.meili_yenile', req.admin.id, { hedefTip: 'meili', detay: r });
      res.json({ ok: true, ...r });
    } catch (e) { antwortFehler(res, e, 'meili'); }
  });

  // Neues Merkmalsfeld an einer Kategorie (vererbt sich an Unterkategorien)
  app.post('/admin/api/kategoriler/:id(\\d+)/ozellik', adminAuth, async (req, res) => {
    try {
      const k = await kat(req.params.id);
      if (!k) throw hata(404, 'Kategori bulunamadı');
      const etiket = adPruefen(req.body?.etiket);
      const tip = String(req.body?.tip || '');
      if (!TIPLER.includes(tip)) throw hata(400, 'Tür seçim, metin veya sayı olmalı');
      const zorunlu = req.body?.zorunlu === true;
      if (zorunlu && tip === 'secim') throw hata(400, 'Seçimli alan önce seçeneklerle doldurulmalı; zorunluluğu sonra açın');
      const ceviriler = ceviriPruefen(req.body?.ceviriler);
      const alan = yzT.norm(etiket).replace(/ /g, '_').slice(0, 60) || 'alan';
      // gleicher alan_adi in Elternkette oder Teilbaum würde ein Feld still überdecken
      const kette = (await ozellik.tanimlarGetir(k.id, { query: q })).map((t) => t.alan_adi);
      const baum = (await teilbaum(k.id)).map((r) => r.id);
      const { rows: unten } = await q('SELECT 1 FROM kategori_ozellik_tanimlari WHERE kategori_id = ANY($1::int[]) AND alan_adi=$2', [baum, alan]);
      if (kette.includes(alan) || unten[0] || alan === 'durum') throw hata(409, 'Bu kategoride (veya üst/alt kategorilerinde) aynı alan zaten var');
      const { rows: [m] } = await q('SELECT COALESCE(max(sira),0)+1 AS s FROM kategori_ozellik_tanimlari WHERE kategori_id=$1', [k.id]);
      const { rows: [t] } = await q(`INSERT INTO kategori_ozellik_tanimlari(kategori_id, alan_adi, etiket, zorunlu, tip, sira, ceviriler)
        VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [k.id, alan, etiket, zorunlu, tip, m.s, ceviriler ? JSON.stringify(ceviriler) : null]);
      await auditAdmin('ozellik.olustur', req.admin.id, { hedefTip: 'ozellik', hedefId: t.id, detay: { kategori_id: k.id, alan_adi: alan, etiket, tip, zorunlu, ceviriler } });
      res.json({ ok: true, id: t.id, alan_adi: alan });
    } catch (e) { antwortFehler(res, e, 'ozellik-olustur'); }
  });

  // Merkmalsfeld: Etikett, Pflicht, Übersetzungen (alan_adi und Typ bleiben, Werte der İlanlar bleiben)
  app.put('/admin/api/ozellik/:tid(\\d+)', adminAuth, async (req, res) => {
    try {
      const t = await tanim(req.params.tid);
      if (!t) throw hata(404, 'Özellik bulunamadı');
      const etiket = req.body?.etiket !== undefined ? adPruefen(req.body.etiket) : t.etiket;
      const ceviriler = req.body?.ceviriler !== undefined ? ceviriPruefen(req.body.ceviriler) : t.ceviriler;
      const zorunlu = req.body?.zorunlu !== undefined ? req.body.zorunlu === true : t.zorunlu;
      if (zorunlu && !t.zorunlu && t.tip === 'secim' && t.alan_adi !== 'marka') {
        const { rows: [n] } = await q('SELECT count(*)::int n FROM kategori_ozellik_secenekleri WHERE tanim_id=$1', [t.id]);
        if (!n.n) throw hata(400, 'Önce seçenek ekleyin, sonra zorunlu yapın');
      }
      await q('UPDATE kategori_ozellik_tanimlari SET etiket=$1, ceviriler=$2, zorunlu=$3 WHERE id=$4', [etiket, ceviriler ? JSON.stringify(ceviriler) : null, zorunlu, t.id]);
      await auditAdmin('ozellik.duzenle', req.admin.id, { hedefTip: 'ozellik', hedefId: t.id, detay: { onceki: { etiket: t.etiket, zorunlu: t.zorunlu, ceviriler: t.ceviriler }, sonraki: { etiket, zorunlu, ceviriler } } });
      res.json({ ok: true });
    } catch (e) { antwortFehler(res, e, 'ozellik-duzenle'); }
  });
};
