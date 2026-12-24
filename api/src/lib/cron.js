const cron = require('node-cron');
const pool = require('../db/pool'); // exportiert { query, pool, auditLog } → pool.query() ok

// ── Nachholen (Stufe C, 07, 02.12.2026) ─────────────────────────────────────
// Der Staging-Server läuft nachts oft nicht (Neustart morgens). Ein Lauf um 03:30
// fiel dann still aus — so wurde z. B. ein fälliger Löschantrag erst Tage später
// bearbeitet. Jeder Tagesjob wird deshalb in cron_kayit vermerkt; beim Start wird
// nachgeholt, was seit über 23 h nicht lief. Advisory-Lock je Job gegen Doppelläufe.
const GOREVLER = [];
function plan(ad, ausdruck, fn) {
  const lauf = async () => {
    const c = await pool.pool.connect().catch(() => null);
    if (!c) return fn();
    try {
      const l = await c.query('SELECT pg_try_advisory_lock(hashtext($1)) AS ok', ['kapbeni_cron_' + ad]);
      if (!l.rows[0].ok) return;
      try { await fn(); } finally {
        await c.query(`INSERT INTO cron_kayit(ad, son_calisma) VALUES($1, now())
          ON CONFLICT (ad) DO UPDATE SET son_calisma=now()`, [ad]).catch((e) => console.warn('[CRON] cron_kayit:', e.message));
        await c.query('SELECT pg_advisory_unlock(hashtext($1))', ['kapbeni_cron_' + ad]);
      }
    } finally { c.release(); }
  };
  GOREVLER.push({ ad, lauf });
  cron.schedule(ausdruck, lauf, { timezone: 'Europe/Istanbul' });
}

// Hilfsfunktion: E-Mail senden (Stub — echte SMTP-Implementierung separat)
function sendEmail(to, subject, text) {
  console.log(`[MAIL] To: ${to} | Subject: ${subject}`);
  // TODO: echtes Nodemailer/SMTP hier einfügen
}

// Täglich 09:00: Ablauf-Checks
plan('ilan_park', '0 9 * * *', async () => {
  console.log('[CRON] Täglicher İlan-Check startet...');
  try {
    // ── Tag 13: Warnmail ──────────────────────────────────────────────────
    // (users hat ad/soyad getrennt, kein ad_soyad → hier zusammensetzen)
    const { rows: warn13 } = await pool.query(`
      SELECT i.id, i.baslik, u.email, (u.ad || ' ' || COALESCE(u.soyad,'')) AS ad_soyad
      FROM ilanlar i
      JOIN users u ON u.id = i.user_id
      WHERE i.parked = FALSE
        AND i.ilan_bitis_tarihi BETWEEN NOW() + INTERVAL '23 hours'
                                     AND NOW() + INTERVAL '25 hours'
    `);
    for (const r of warn13) {
      sendEmail(r.email, 'İlanınız yarın parklanacak — Kapbeni',
        `Merhaba ${r.ad_soyad},\n\n"${r.baslik}" başlıklı ilanınız yarın sona erecek ve otomatik olarak parklanacaktır.\n\nhttps://kapbeni.com/#/panel/ilanlarim\n\nKapbeni Ekibi`);
      console.log(`[CRON] Uyarı maili gönderildi: ${r.email} (${r.baslik})`);
    }

    // ── İlan Parklama (bitis_tarihi geçmiş, henüz aktif) ─────────────────
    const { rows: topark } = await pool.query(`
      SELECT i.id, i.uuid, i.baslik, u.email, (u.ad || ' ' || COALESCE(u.soyad,'')) AS ad_soyad
      FROM ilanlar i
      JOIN users u ON u.id = i.user_id
      WHERE i.parked = FALSE
        AND i.ilan_bitis_tarihi IS NOT NULL
        AND i.ilan_bitis_tarihi < NOW()
    `);
    for (const r of topark) {
      await pool.query(`UPDATE ilanlar SET parked = TRUE, parked_at = NOW() WHERE id = $1`, [r.id]);
      await require('./satildiSoru').sureSor(r.id, 'park');   // Fix 29: bei Ablauf „Ürününü sattın mı?“
      sendEmail(r.email, 'İlanınız parklandı — Kapbeni',
        `Merhaba ${r.ad_soyad},\n\n"${r.baslik}" başlıklı ilanınızın yayın süresi doldu ve parklandı.\n\nhttps://kapbeni.com/#/panel/ilanlarim\n\nKapbeni Ekibi`);
      console.log(`[CRON] İlan parked: #${r.id} (${r.baslik}) -> ${r.email}`);
      // Parked → aus dem Meili-Suchindex entfernen (echtes Interface: meiliSync.deleteListing(uuid))
      try {
        const { deleteListing } = require('./meiliSync');
        await deleteListing(r.uuid);
      } catch (e) {
        console.warn('[CRON] Meili update failed (non-fatal):', e.message);
      }
    }

    // Boost-Tage: seit Sitzung 21 nicht mehr hier – Süper läuft über boost_bitis (Job „super_ilan“ unten)

    console.log(`[CRON] Check abgeschlossen. Parked: ${topark.length}, Warned: ${warn13.length}`);
  } catch (err) {
    console.error('[CRON] Fehler:', err.message);
  }
});

// Sitzung 21: Süper İlan stündlich – Push TR einen Tag vorher, Ablauf (boost_bitis <= now) + Push, Resttage
plan('super_ilan', '7 * * * *', async () => {
  try { const o = await require('./superIlan').cronLauf(); if (o.uyari || o.biten) console.log('[CRON] Süper İlan:', JSON.stringify(o)); }
  catch (err) { console.error('[CRON] Süper İlan hatası:', err.message); }
});

// Täglich 10:00: Süresi dolmuş Teklifler schließen
plan('teklif_sure', '0 10 * * *', async () => {
  try {
    const { rowCount } = await pool.query(`
      UPDATE teklifler SET status = 'suresi_doldu'
      WHERE status = 'bekliyor' AND created_at < NOW() - INTERVAL '7 days'
    `);
    console.log(`[CRON] ${rowCount} teklif süresi dolmuş olarak işaretlendi`);
  } catch (err) {
    console.error('[CRON] Teklif cron hatası:', err.message);
  }
});

// Täglich 11:00: Kayıtlı aramalar – neue Treffer melden (P6, 07.12.2026; vorher nur Log)
plan('kayitli_arama', '0 11 * * *', async () => {
  try {
    const o = await kayitliAramaLauf();
    console.log(`[CRON] Kayıtlı arama: ${o.arama} geprüft, ${o.bildirim} Bildirim, ${o.ilan} neue İlanlar`);
  } catch (err) {
    console.error('[CRON] Kayıtlı arama cron hatası:', err.message);
  }
});

// ── Kayıtlı aramalar: Treffer-Abfrage ─────────────────────────────────────────
// Gemeldet werden öffentliche İlanlar (lib/oeffentlich.js), die nach dem letzten Lauf
// (kayitli_aramalar.son_bildirim_at, beim ersten Mal nach dem Anlegen der Suche) eingestellt
// wurden, nicht vom Suchenden selbst stammen und Begriff/Kategorie (samt Unterkategorien)/
// Preis/İl/İlçe/Zustand/Video der Suche erfüllen. Merkmal-Filter (oz/ozAralik) prüft der Cron
// nicht – die Meldung ist ein Hinweis, die genaue Liste zeigt das Öffnen der Suche.
// Je Suche höchstens EINE Bildirim pro Lauf (mit Anzahl), Push in der App über bildirim.js
// (Art „fiyat“ = Takip/Fırsat-Kanal), wenn FCM eingerichtet ist. Abgeschaltete Suchen
// (bildirim_aktif=false), gelöschte/gesperrte Konten und Testkonten-Fremde bleiben außen vor.
const FALTEN_VON = 'ÇĞİIÖŞÜÂÎÛçğıöşüâîû';
const FALTEN_NACH = 'cgiiosuaiucgiosuaiu';
const faltenJs = (s) => String(s || '').split('').map((c) => { const i = FALTEN_VON.indexOf(c); return i >= 0 ? FALTEN_NACH[i] : c; }).join('').toLowerCase();
const faltenSql = (ausdruck) => `lower(translate(${ausdruck}, '${FALTEN_VON}', '${FALTEN_NACH}'))`;

function kayitliAramaSql(s) {
  const f = s.filtreler && typeof s.filtreler === 'object' ? s.filtreler : {};
  const p = [s.user_id, s.seit];
  const w = [require('./oeffentlich').oeffentlichSql('i'), 'i.user_id <> $1', 'i.created_at > $2'];
  const kelimeler = faltenJs(s.arama_terimi).split(/\s+/).filter((k) => k.length >= 2).slice(0, 6);
  for (const k of kelimeler) {
    p.push('%' + k.replace(/[%_\\]/g, (c) => '\\' + c) + '%');
    w.push(`(${faltenSql('i.baslik')} LIKE $${p.length} OR ${faltenSql("COALESCE(i.aciklama,'')")} LIKE $${p.length})`);
  }
  if (s.kategori_id) {
    p.push(s.kategori_id);
    w.push(`i.kategori_id IN (WITH RECURSIVE alt AS (SELECT id FROM kategoriler WHERE id=$${p.length}
      UNION SELECT k.id FROM kategoriler k JOIN alt ON COALESCE(k.parent_id, k.ust_id)=alt.id) SELECT id FROM alt)`);
  }
  const min = s.fiyat_min != null ? Number(s.fiyat_min) : null, max = s.fiyat_max != null ? Number(s.fiyat_max) : null;
  if (Number.isFinite(min) && min > 0) { p.push(min); w.push(`i.fiyat >= $${p.length}`); }
  if (Number.isFinite(max) && max > 0) { p.push(max); w.push(`i.fiyat <= $${p.length}`); }
  if (f.il) { p.push(faltenJs(f.il)); w.push(`${faltenSql("COALESCE(i.sehir,'')")} = $${p.length}`); }
  if (f.ilce) { p.push(faltenJs(f.ilce)); w.push(`${faltenSql("COALESCE(i.ilce,'')")} = $${p.length}`); }
  if (Array.isArray(f.durum) && f.durum.length) { p.push(f.durum.map(String)); w.push(`i.durum = ANY($${p.length}::text[])`); }
  if (f.videolu) w.push(require('./videoSuper').videoSql('i'));   // K6: nur sichtbare Videos (Süper)
  // Fix 9 (G2): Satıcı tipi
  if (f.saticiTipi === 'kurumsal') w.push(`EXISTS (SELECT 1 FROM users su WHERE su.id=i.user_id AND su.hesap_tipi='kurumsal')`);
  else if (f.saticiTipi === 'bireysel') w.push(`NOT EXISTS (SELECT 1 FROM users su WHERE su.id=i.user_id AND su.hesap_tipi='kurumsal')`);
  return { sql: `SELECT count(*)::int AS n, (array_agg(i.baslik ORDER BY i.created_at DESC))[1] AS son
    FROM ilanlar i WHERE ${w.join(' AND ')}`, p };
}

async function kayitliAramaLauf({ nurIds = null } = {}) {
  const bildirim = require('./bildirim');
  const { rows: aramalar } = await pool.query(`
    SELECT ks.id, ks.user_id, ks.arama_terimi, ks.kategori_id, ks.fiyat_min, ks.fiyat_max, ks.filtreler,
           COALESCE(ks.son_bildirim_at, ks.created_at) AS seit, k.ad AS kategori_ad
      FROM kayitli_aramalar ks
      JOIN users u ON u.id = ks.user_id
      LEFT JOIN kategoriler k ON k.id = ks.kategori_id
     WHERE COALESCE(ks.bildirim_aktif, true) = true
       AND u.silindi_at IS NULL AND COALESCE(u.durum,'aktif') IN ('aktif','silme_bekliyor')
       AND ($1::int[] IS NULL OR ks.id = ANY($1::int[]))
     ORDER BY ks.id`, [nurIds]);
  const o = { arama: aramalar.length, bildirim: 0, ilan: 0 };
  for (const s of aramalar) {
    const simdi = new Date();
    try {
      const q = kayitliAramaSql(s);
      const { rows: [r] } = await pool.query(q.sql, q.p);
      if (r && r.n > 0) {
        const ad = bildirim.kisalt(s.arama_terimi || s.kategori_ad || 'Filtre araması', 60);
        await bildirim.gonder({
          userId: s.user_id, tip: 'kayitli_arama',
          baslik: r.n === 1 ? `Kayıtlı aramanda yeni ilan: ${ad}` : `Kayıtlı aramanda ${r.n} yeni ilan: ${ad}`,
          icerik: r.son ? bildirim.kisalt(r.son, 120) : null,
          link: '/#/panel/aramalar', kaynakTip: 'kayitli_arama', kaynakId: s.id,
          push: { tur: 'fiyat' },
        });
        o.bildirim++; o.ilan += r.n;
      }
      await pool.query('UPDATE kayitli_aramalar SET son_bildirim_at=$2 WHERE id=$1', [s.id, simdi]);
    } catch (e) { console.warn('[CRON] Kayıtlı arama', s.id, e.message); }
  }
  return o;
}

// Täglich 03:30: Kontoloeschung — Antraege nach 30 Tagen anonymisieren
// (Auftragssammlung H, Logik in lib/hesapSilme.js). Ruhige Uhrzeit, damit
// niemand mitten in einer Sitzung anonymisiert wird.
plan('hesap_silme', '30 3 * * *', async () => {
  try {
    const { fristAbgelaufenLauf } = require('./hesapSilme');
    const r = await fristAbgelaufenLauf();
    console.log(`[CRON] Hesap silme: ${r.gefunden} fällig, ${r.anonimlestirildi} anonimleştirildi`);
  } catch (err) {
    console.error('[CRON] Hesap silme hatası:', err.message);
  }
});

// v1.64: R2 abgleichen (fehlende Uploads nachholen, offene Löschungen wiederholen) — stündlich.
plan('medya_r2', '17 * * * *', async () => {
  try { const r = await require('./medyaDepo').esitle(); if (r.aktif) console.log(`[CRON] R2: ${r.yuklendi} hochgeladen, ${r.silindi} gelöscht, ${r.hata} Fehler`); }
  catch (err) { console.error('[CRON] R2 hatası:', err.message); }
});

// v1.64: Bilder von Konten, die sich über 3 Monate nicht angemeldet haben (Burak 03.12.2026):
// Fotos und Videos ihrer BEENDETEN İlanlar löschen (lokal + R2). Laufende İlanlar und das
// Profilbild bleiben; İlanlar mit Şikayet/İşlem behalten ihre Bilder als Beleg.
plan('inaktif_medya', '45 3 * * *', async () => {
  try { const r = await require('./hesapSilme').inaktifMedyaSil(); console.log(`[CRON] Inaktiv-Medien: ${r.ilanlar} İlanlar, ${r.dosyalar} Dateien gelöscht`); }
  catch (err) { console.error('[CRON] Inaktiv-Medien hatası:', err.message); }
});

// Täglich 04:00: Aufbewahrungsfristen (5651 / Auftragssammlung A, G) — Ereignisprotokoll
// musteri_olaylari (lib/olay.js) und ilan_arsiv samt Dateien (lib/ilanArsiv.js) nach 2 Jahren loeschen.
plan('saklama_sureleri', '0 4 * * *', async () => {
  try {
    const n = await require('./olay').eskileriSil();
    console.log(`[CRON] musteri_olaylari: ${n} Einträge älter als 2 Jahre gelöscht`);
    const m = await require('./ilanArsiv').eskileriSil();
    console.log(`[CRON] ilan_arsiv: ${m} Snapshots älter als 2 Jahre samt Dateien gelöscht`);
    // G2: Änderungsverlauf der Kurumsal-Angaben: 10 Jahre nach Kontoschließung (Entwurf KVKK-Text, offen für Anwalt)
    const k = await pool.query(`DELETE FROM kurumsal_bilgi_gecmisi g USING users u
       WHERE u.id=g.user_id AND u.silindi_at IS NOT NULL AND u.silindi_at < NOW() - INTERVAL '10 years'`);
    console.log(`[CRON] kurumsal_bilgi_gecmisi: ${k.rowCount} Einträge (Konto > 10 Jahre geschlossen) gelöscht`);
  } catch (err) {
    console.error('[CRON] Olay-Aufbewahrung hatası:', err.message);
  }
});

// Täglich 08:00: İlan-Ablauf (vorher cron/ilanExpiry.js, wurde nie geladen). Nur İlanlar mit
// gesetztem son_gecerlilik laufen ab (heute vergibt die API keins → nichts läuft ab, bis eine
// Laufzeitregel kommt). Abgelaufene fliegen sofort aus der Suche (syncListing).
plan('ilan_sure', '0 8 * * *', async () => {
  try {
    const { syncListing } = require('./meiliSync');
    const { rows } = await pool.query(`UPDATE ilanlar SET yayin_durum='sona_erdi'
       WHERE COALESCE(yayin_durum,'canli')='canli' AND son_gecerlilik IS NOT NULL AND son_gecerlilik < NOW() RETURNING id, uuid`);
    for (const r of rows) await syncListing(String(r.uuid));
    for (const r of rows) await require('./satildiSoru').sureSor(r.id, 'sure');   // Fix 29: bei Ablauf „Ürününü sattın mı?“
    console.log(`[CRON] İlan süresi: ${rows.length} ilan sona erdi`);
  } catch (err) { console.error('[CRON] İlan süresi hatası:', err.message); }
});

// Etappe 1 Zahlung: offene Paket-Bestellungen nach 30 min auf „basarisiz“ (zusätzlich beim Abruf)
plan('siparis_sure', '*/5 * * * *', async () => {
  try { const n = await require('./paketSiparis').suresiDolanlar(); if (n) console.log(`[CRON] Sipariş süresi: ${n} sipariş basarisiz`); }
  catch (err) { console.error('[CRON] Sipariş süresi hatası:', err.message); }
});

// Etappe 2: Rechnungs-Warteschlange (KolayBi) alle 10 min, mit Backoff in lib/fatura.js.
// Ohne KolayBi-Schlüssel passiert nichts (kein Netz, keine Änderung).
plan('fatura_kuyruk', '*/10 * * * *', async () => {
  try { const r = await require('./fatura').kuyruk(); if (r.islenen) console.log(`[CRON] Fatura kuyruğu: ${r.islenen} sipariş işlendi`); }
  catch (err) { console.error('[CRON] Fatura kuyruğu hatası:', err.message); }
});

// Paket 26-G: Gateway-Abgleich alle 5 min (Zahlungen ohne Webhook, PDF/Mail nachholen, alte Nonces).
// Ohne Gateway-Einstellung nur das Löschen alter Nonces (kein Netz).
plan('gateway_esitle', '*/5 * * * *', async () => {
  try { const o = await require('./gateway').cronLauf(); if (o.esitlenen || o.pdf) console.log('[CRON] Gateway:', JSON.stringify(o)); }
  catch (err) { console.error('[CRON] Gateway hatası:', err.message); }
});

// Paket A (P15): İlanlar ohne Kimlik-Prüfung – Erinnerungen nach 1/3 Tagen, nach 7 Tagen nur die
// wartenden İlanlar löschen (nicht das Konto). Protokoll in kimlik_bekleme_log (Admin).
plan('kimlik_bekleme', '0 10 * * *', async () => {
  try { const o = await require('./kimlikBekleme').gunluk(); console.log('[CRON] Kimlik bekleme:', JSON.stringify(o)); }
  catch (err) { console.error('[CRON] Kimlik bekleme hatası:', err.message); }
});

// Paket B (P4): stündlich blinde Bewertungen nach 14 Tagen veröffentlichen und Bewertungs-Erinnerungen
// verschicken (Elden 2 Std., Kargo 3 Tage nach Kargo-Nummer bzw. Abschluss, zweite nach 7 Tagen; lib/degerlendirme.js).
// Portalbewertung (lib/portalDavet.js): offene Einladungen alle 10 Minuten, Verkäufernote täglich 04:40. Ohne Schlüssel passiert nichts.
plan('portal_davet', '*/10 * * * *', async () => {
  try { const o = await require('./portalDavet').isle(); if (o.gonderilen || o.atlanan || o.hata || o.tekrar || o.geri_alinan) console.log('[CRON] Portal davet:', JSON.stringify(o)); }
  catch (err) { console.error('[CRON] Portal davet hatası:', err.message); }
});
plan('portal_satici_puani', '40 4 * * *', async () => {
  try { const o = await require('./portalDavet').saticiPuaniBildir(); if (o) console.log('[CRON] Portal satıcı puanı:', JSON.stringify(o)); }
  catch (err) { console.error('[CRON] Portal satıcı puanı hatası:', err.message); }
});
plan('degerlendirme_saatlik', '20 * * * *', async () => {
  try {
    const dg = require('./degerlendirme');
    const g = await dg.gorunurlukIsle();
    const h = await dg.hatirlatmaIsle();
    if (g.yayinlanan || h.gonderilen) console.log('[CRON] Değerlendirme:', JSON.stringify({ ...g, ...h }));
  } catch (err) { console.error('[CRON] Değerlendirme hatası:', err.message); }
});

// Paket D1 (P20): Absturzmeldungen nach der im Admin eingestellten Frist (Standard 90 Tage, 1–365),
// leere alte Gruppen und Push-Protokoll älter als 30 Tage löschen.
plan('uygulama_temizlik', '20 4 * * *', async () => {
  try {
    const { rows } = await pool.query("SELECT deger FROM site_ayarlari WHERE anahtar='app_hata_saklama_gun'");
    const gun = Math.min(Math.max(parseInt(rows[0]?.deger, 10) || 90, 1), 365);
    const h = await pool.query('DELETE FROM app_hata WHERE alindi < now() - make_interval(days => $1)', [gun]);
    const g = await pool.query(`DELETE FROM app_hata_grup gr WHERE son_gorulme < now() - make_interval(days => $1)
      AND NOT EXISTS (SELECT 1 FROM app_hata a WHERE a.sig=gr.sig)`, [gun]);
    const p = await pool.query("DELETE FROM push_log WHERE created_at < now() - interval '30 days'");
    if (h.rowCount || g.rowCount || p.rowCount) console.log('[CRON] Uygulama temizlik:', JSON.stringify({ hata: h.rowCount, grup: g.rowCount, push_log: p.rowCount }));
  } catch (err) { console.error('[CRON] Uygulama temizlik hatası:', err.message); }
});

// 07.12.2026: Info-Mail „İlanınız yayında“ – jede Minute neu aktive Anzeigen (je Anzeige einmal,
// lib/ilanYayindaMail.js). Läuft getrennt vom Einstellen; ein Mailfehler blockiert nichts.
plan('ilan_yayinda_mail', '* * * * *', async () => {
  try { const s = await require('./ilanYayindaMail').bekleyenleriIsle(); if (Object.keys(s).length) console.log('[CRON] İlan yayında e-postası:', JSON.stringify(s)); }
  catch (err) { console.error('[CRON] İlan yayında e-postası hatası:', err.message); }
});

// Fix 6 (09.12.2026): „Favorilerime benzer Süper İlanlar“ – stündlich, nur an Konten mit ausdrücklicher
// Zustimmung; Ruhezeiten und Tageshöchstzahl prüft lib/benzerSuper.js selbst (Admin-Ayarlar).
plan('benzer_super', '37 * * * *', async () => {
  try { const o = await require('./benzerSuper').lauf(); if (o.gonderilen || o.hata) console.log('[CRON] Benzer Süper:', JSON.stringify(o)); }
  catch (err) { console.error('[CRON] Benzer Süper hatası:', err.message); }
});

// Fix-Paket 8b (K9.3, 10.12.2026): Suchverlauf für „son aramalarıma benzer Süper İlanlar“ höchstens 30 Tage
// aufbewahren (arama_gecmisi), dazu Reste von Konten ohne Zustimmung entfernen. Täglich 04:05.
plan('arama_gecmisi', '5 4 * * *', async () => {
  try { const o = await require('./benzerSuper').aramaTemizle(); if (o.eski || o.izinsiz) console.log('[CRON] Arama geçmişi:', JSON.stringify(o)); }
  catch (err) { console.error('[CRON] Arama geçmişi hatası:', err.message); }
});

// Fix-Paket 8a (K6, 10.12.2026): Video nur für Süper İlan – täglich 04:40 „seit wann ohne Süper“ pflegen
// (ilanlar.video_gizli_at) und Videos löschen, die seit über 90 Tagen ohne Süper sind (Protokoll video_silme_log).
// Läuft nie in der Testinstanz (KAPBENI_TEST_INSTANZ=1 lädt cron.js gar nicht).
plan('video_super', '40 4 * * *', async () => {
  try { const o = await require('./videoSuper').gunlukLauf(); if (o.silinen || o.isaretlenen || o.temizlenen) console.log('[CRON] Video/Süper:', JSON.stringify(o)); }
  catch (err) { console.error('[CRON] Video/Süper hatası:', err.message); }
});

// Fix 29 (Burak 20.12.2026): Örnek-Vitrin – neue echte İlanlar lösen Muster-İlanlar ab (lib/ornekVitrin.js,
// Admin-Schalter ornek_vitrin_degisim). Alle 2 Minuten; Testdaten zählen nie.
plan('ornek_vitrin', '*/2 * * * *', async () => {
  try { const o = await require('./ornekVitrin').degisimLauf(); if (o.gezaehlt || o.super_gezaehlt) console.log('[CRON] Örnek vitrin:', JSON.stringify(o)); }
  catch (err) { console.error('[CRON] Örnek vitrin hatası:', err.message); }
});
// Fix 29: „Ürününü sattın mı? / Ürünü aldın mı?“ – neue Anlässe, Erinnerungen; nie automatisch „Satıldı“ (lib/satildiSoru.js)
plan('firma_paket', '10 * * * *', async () => {   // Firmenpakete: Ankündigung, Frist, Pause, Rückkehr (lib/firmaPaket.js)
  try { const o = await require('./firmaPaket').lauf(); if (Object.values(o).some(Boolean)) console.log('[CRON] Firma paketi:', JSON.stringify(o)); }
  catch (err) { console.error('[CRON] Firma paketi hatası:', err.message); }
});
plan('satildi_soru', '25 * * * *', async () => {
  try { const o = await require('./satildiSoru').lauf(); if (Object.values(o).some(Boolean)) console.log('[CRON] Satıldı sorusu:', JSON.stringify(o)); }
  catch (err) { console.error('[CRON] Satıldı sorusu hatası:', err.message); }
});

// Beim Start nachholen (90 s Verzögerung, damit DB/Meili bereit sind)
setTimeout(async () => {
  try {
    const { rows } = await pool.query("SELECT ad FROM cron_kayit WHERE son_calisma > now() - interval '23 hours'");
    const frisch = new Set(rows.map((r) => r.ad));
    for (const g of GOREVLER) {
      if (frisch.has(g.ad)) continue;
      console.log('[CRON] Nachholen:', g.ad);
      await g.lauf().catch((e) => console.error('[CRON] Nachholen', g.ad, e.message));
    }
  } catch (e) { console.warn('[CRON] Nachholen übersprungen:', e.message); }
}, 90000).unref();

console.log('[CRON] Scheduler başlatıldı (timezone: Europe/Istanbul)');
module.exports = { kayitliAramaLauf, kayitliAramaSql };   // P6: für Tests und manuelle Läufe
