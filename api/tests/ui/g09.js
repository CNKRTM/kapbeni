// ════════════════════════════════════════════════════════════════════════════
//  Stufe G (09, 02.12.2026): Kurz-E2E Değerlendirme, Kayıtlı satıcı, Rozet,
//  Chat-Sicherheit, Admin-Seiten. 375 px und 1280 px, Fotos /tmp/kp-ui/09-g-*.jpg
//    UI_BASIS=https://kapbeni.com node /opt/kapbeni/api/tests/ui/g09.js
//  Nur Testkonten: Ayşe (71, Käuferin), Elif (Verkäuferin), Kaya Elektronik (73).
//  Sitzungen per kurzlebigem Token (tokenFuer), Admin per adminGiris (Test-Admin
//  id=3, vorher aktiv, danach wieder aus). Kein Passwort im Browser, keine Ausgabe
//  von Zugangsdaten. Alles Angelegte wird am Ende entfernt, Konto 73 zurückgesetzt.
// ════════════════════════════════════════════════════════════════════════════
const path = require('path');
const fs = require('fs');
const { chromium } = require('/opt/_pwtest/node_modules/playwright-core');
const { q, pool, tokenFuer, api, adminGiris, kimlikSicher } = require('../_hilfe');
const kurumsal = require('../../src/lib/kurumsal');
const dg = require('../../src/lib/degerlendirme');

const BASIS = process.env.UI_BASIS || 'https://kapbeni.com';
// Fix 9 (G1): Öffentliche Admin-Adresse ist per IP gesperrt (403 auch vom Server selbst) → Standard lokal :3002
const ADMIN = process.env.UI_ADMIN || 'http://127.0.0.1:3002/admin';
const AUS = '/tmp/kp-ui';
// Fix 9 (G1): Browser – UI_CHROME, sonst Playwright-Cache (alter Server), sonst Snap-Chromium (VM 102)
const PW = '/root/.cache/ms-playwright';
const CHROME = process.env.UI_CHROME || (fs.existsSync(PW) ? fs.readdirSync(PW).filter((d) => d.startsWith('chromium_headless_shell'))
  .map((d) => path.join(PW, d, 'chrome-linux', 'headless_shell')).find((p) => fs.existsSync(p)) : null)
  || ['/snap/bin/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
const fehler = [];
const pruefe = (bed, text) => { if (!bed) fehler.push(text); console.log(`${bed ? 'OK  ' : 'FEHL'} ${text}`); return !!bed; };
const VPS = [{ width: 1280, height: 900, n: '1280' }, { width: 375, height: 812, n: '375' }];
const KAYA = 73, AYSE = 71;
// Muster-Gewerbedaten für das Foto (als Test erkennbar), danach zurück
const KAYA_MUSTER = { ticaret_sicil_no: 'TEST-123456', isletme_telefon: '+902120000000', isletme_eposta: 'kaya.elektronik@test.kapbeni.com' };

(async () => {
  fs.mkdirSync(AUS, { recursive: true });
  const ELIF = (await q("SELECT id FROM users WHERE email='elif.koc@test.kapbeni.com' AND test_verisi")).rows[0].id;
  const us = (await q('SELECT id, uuid, test_verisi FROM users WHERE id = ANY($1)', [[ELIF, AYSE, KAYA]])).rows;
  if (us.length !== 3 || !us.every((u) => u.test_verisi) || us.some((u) => u.id === 1)) throw new Error('Testkonten fehlen');
  const uuidVon = (id) => us.find((u) => u.id === id).uuid;
  const maxB = (await q('SELECT coalesce(max(id),0)::int m FROM bildirimler')).rows[0].m;
  const maxGec = (await q('SELECT coalesce(max(id),0)::int m FROM kurumsal_bilgi_gecmisi')).rows[0].m;
  const maxRisk = (await q('SELECT coalesce(max(id),0)::int m FROM risk_bayraklari')).rows[0].m;
  const kayaAlt = (await q(`SELECT ticaret_sicil_no, isletme_telefon, isletme_eposta, kayitli_satici, kayitli_satici_at FROM users WHERE id=$1`, [KAYA])).rows[0];
  const adminWar = (await q('SELECT aktif FROM admin_users WHERE id=3 AND test_verisi')).rows[0]?.aktif;
  const ilan = (await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,durum,ilan_durum,sehir,ilce,pazarlik,teklife_acik)
    VALUES($1,3,'Örnek ilan (test) – Değerlendirme E2E','Örnek veri: Stufe G E2E, wird sofort entfernt.',1250,'az_kullanilmis','aktif','İstanbul','Kadıköy',true,true)
    RETURNING id, uuid`, [ELIF])).rows[0];
  const katSlug = (await q('SELECT slug FROM kategoriler WHERE id=3')).rows[0].slug;
  // Fix 9 (G1): Kimlik-Pflicht (08.12.2026) – Chat/Teklif nur mit geprüfter Kimlik. Für den Lauf temporär
  // auf 'dogrulandi' (yontem 'test'), im finally exakt zurück.
  const kimlikZurueck = await kimlikSicher([ELIF, AYSE, KAYA]);
  const browser = await chromium.launch({ executablePath: CHROME });
  const konsole = [];
  const kontext = async (vp, token, adminTok) => {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, locale: 'tr-TR', ignoreHTTPSErrors: true });
    await ctx.addInitScript(([t, a]) => {
      try {
        if (t) localStorage.setItem('sg_token', t);
        if (a) localStorage.setItem('admin_token', a);
        localStorage.setItem('kapbeni_cookie_consent', JSON.stringify({ v: '1.0', zorunlu: true, analitik: false, pazarlama: false, zaman: new Date().toISOString() }));
      } catch {}
    }, [token || '', adminTok || '']);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => konsole.push(e.message));
    return { ctx, page };
  };
  // Die App wertet nur eigene History-Einträge aus: jede Adresse frisch laden
  const oeffne = async (page, url, warte = 3000) => { await page.goto('about:blank'); await page.goto(url, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(warte); };
  const foto = (page, name) => page.screenshot({ path: `${AUS}/09-g-${name}.jpg`, type: 'jpeg', quality: 80 });
  const ueberlauf = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  let konusmaId;
  try {
    // ── Interaktion: Chat in beide Richtungen (über die API) ──
    const tA = await tokenFuer(AYSE), tE = await tokenFuer(ELIF);
    const k = await api('POST', '/mesajlar/konusma', { token: tA, body: { ilan_uuid: ilan.uuid } });
    konusmaId = k.body?.id || k.body?.konusma_id || k.body?.konusma?.id;
    pruefe(k.status < 300 && konusmaId, `Konversation angelegt (${k.status})`);
    await api('POST', `/mesajlar/konusma/${konusmaId}/mesaj`, { token: tA, body: { metin: 'Merhaba, ürün hâlâ satılık mı? Yarın Kadıköy’de bakabilir miyim?' } });
    const warn = await api('POST', `/mesajlar/konusma/${konusmaId}/mesaj`, { token: tE, body: { metin: 'Evet duruyor. Ayırmam için önce 300 TL kapora gönderin, IBAN: TR12 0006 4000 0011 2345 6789 01 (örnek)' } });
    pruefe(warn.status < 300, `Verkäuferin antwortet (${warn.status})`);
    const tehl = (await q('SELECT tehlikeli, tehlike_turu FROM mesajlar WHERE konusma_id=$1 ORDER BY id DESC LIMIT 1', [konusmaId])).rows[0];
    pruefe(tehl?.tehlikeli && tehl.tehlike_turu === 'pesin_odeme', `Muster erkannt: ${tehl?.tehlike_turu}`);

    // ── Chat-Ansicht der Käuferin: fester Hinweis, Warnung, Menü ──
    for (const vp of VPS) {
      const { ctx, page } = await kontext(vp, tA);
      await oeffne(page, `${BASIS}/#/mesajlar/${konusmaId}`, 3000);
      pruefe(await page.locator('.kb-msg-guv').isVisible(), `${vp.n}: Chat-Hinweis „Kapora göndermeyin“ sichtbar`);
      pruefe(await page.locator('.kb-msg-warn').count() >= 1, `${vp.n}: Warnung an der IBAN-Nachricht`);
      await foto(page, `chat-uyari-${vp.n}`);
      await page.locator('button[aria-label="Diğer işlemler"]').click(); await page.waitForTimeout(300);
      pruefe(await page.locator('.kb-msg-menl button', { hasText: 'Kullanıcıyı engelle' }).isVisible(), `${vp.n}: Menü mit Engelle/Şikayet`);
      await foto(page, `chat-menu-${vp.n}`);
      await page.locator('.kb-msg-menl button', { hasText: 'Şikayet et' }).click(); await page.waitForTimeout(400);
      pruefe(await page.getByText('Dolandırıcılık şüphesi').isVisible(), `${vp.n}: Şikayet-Fenster mit „Dolandırıcılık şüphesi“`);
      await foto(page, `chat-sikayet-${vp.n}`);
      pruefe(!(await ueberlauf(page)), `${vp.n}: kein waagerechter Überlauf (Chat)`);
      await ctx.close();
    }

    // ── Değerlendirme: Käuferin bewertet über die Oberfläche (1280), Bekleyen auch auf 375 ──
    {
      const { ctx, page } = await kontext(VPS[1], tA);
      await oeffne(page, `${BASIS}/#/panel/degerlendirmeler`, 2500);
      await page.locator('button.kb-chip', { hasText: 'Bekleyen' }).click(); await page.waitForTimeout(1200);
      pruefe(await page.locator('.kb-hs-row', { hasText: 'Değerlendirme E2E' }).count() === 1, '375: Bekleyen zeigt das İlan');
      await foto(page, 'dg-bekleyen-375');
      await ctx.close();
    }
    {
      const { ctx, page } = await kontext(VPS[0], tA);
      await oeffne(page, `${BASIS}/#/panel/degerlendirmeler`, 2500);
      await page.locator('button.kb-chip', { hasText: 'Bekleyen' }).click(); await page.waitForTimeout(1200);
      const zeile = page.locator('.kb-hs-row', { hasText: 'Değerlendirme E2E' });
      pruefe(await zeile.count() === 1, '1280: Bekleyen zeigt das İlan');
      await foto(page, 'dg-bekleyen-1280');
      await zeile.locator('button', { hasText: 'Değerlendir' }).click(); await page.waitForTimeout(500);
      // Fix 9 (G1): Sheet hat inzwischen Kriterien-Sterne – Hauptbewertung gezielt (.kb-dg-sterne)
      await page.locator('.kb-dg-sterne button[aria-label="5 yıldız"]').click();
      await page.locator('.kb-sheet textarea').fill('Örnek yorum (test): Ürün anlatıldığı gibiydi, iletişim hızlıydı.');
      await foto(page, 'dg-yaz-1280');
      await page.locator('.kb-sheet button', { hasText: 'Gönder' }).click(); await page.waitForTimeout(1500);
      const d = (await q('SELECT id, puan, rol FROM degerlendirmeler WHERE ilan_id=$1 AND degerlendiren=$2', [ilan.id, AYSE])).rows[0];
      pruefe(d && d.puan === 5 && d.rol === 'satici', 'Bewertung gespeichert (5, rol satici)');
      await ctx.close();
    }
    // Gegenrichtung über die API: Verkäuferin bewertet die Käuferin (getrennte Rollen-Durchschnitte)
    const ge = await api('POST', '/degerlendirme', { token: tE, body: { ilan_uuid: ilan.uuid, degerlendirilen_id: uuidVon(AYSE), puan: 4, yorum: 'Örnek yorum (test): Zamanında geldi.' } });
    pruefe(ge.status < 300, `Verkäuferin bewertet Käuferin (${ge.status}${ge.status >= 300 ? ' ' + JSON.stringify(ge.body) : ''})`);
    // Verkäuferin: Aldıklarım + einmal antworten
    for (const vp of VPS) {
      const { ctx, page } = await kontext(vp, tE);
      await oeffne(page, `${BASIS}/#/panel/degerlendirmeler`, 2500);
      await page.locator('button.kb-chip', { hasText: 'Aldıklarım' }).click(); await page.waitForTimeout(1200);
      const zeile = page.locator('.kb-hs-row', { hasText: 'Ürün anlatıldığı gibiydi' });
      pruefe(await zeile.count() === 1, `${vp.n}: Aldıklarım zeigt die Bewertung`);
      if (vp.n === '1280') {
        await zeile.locator('button', { hasText: 'Yanıtla' }).click(); await page.waitForTimeout(400);
        await page.locator('.kb-sheet textarea').fill('Teşekkürler, tekrar bekleriz. (test)');
        await page.locator('.kb-sheet button', { hasText: 'Gönder' }).click(); await page.waitForTimeout(1200);
        await page.locator('.kb-sheet button', { hasText: 'Kapat' }).click().catch(() => {}); await page.waitForTimeout(800);
        pruefe((await q('SELECT cevap FROM degerlendirmeler WHERE ilan_id=$1 AND degerlendiren=$2', [ilan.id, AYSE])).rows[0]?.cevap, 'Antwort gespeichert');
        await page.reload(); await page.waitForTimeout(2500);
        await page.locator('button.kb-chip', { hasText: 'Aldıklarım' }).click(); await page.waitForTimeout(1200);
        pruefe(await page.locator('.kb-hs-row', { hasText: 'Ürün anlatıldığı gibiydi' }).locator('button', { hasText: 'Yanıtla' }).count() === 0, '1280: nach der Antwort kein zweites „Yanıtla“');
      }
      await foto(page, `dg-aldiklarim-${vp.n}`);
      await ctx.close();
    }
    // Profil der Verkäuferin: Rollen-Durchschnitt, Karten mit Sternen, Rozet
    for (const vp of VPS) {
      const { ctx, page } = await kontext(vp, null);
      await oeffne(page, `${BASIS}/#/satici/${uuidVon(ELIF)}`, 3000);
      // Fix 9 (G1): seit Paket B (P4) je Rolle aufklappbar (PuanAcilir, .kb-puanac) statt .kb-dg-ozet
      pruefe(await page.locator('.kb-dg-ozet, .kb-puan-rol, .kb-puanac').count() >= 1, `${vp.n}: Profil zeigt Puan je Rolle`);
      await foto(page, `profil-puan-${vp.n}`);
      pruefe(!(await ueberlauf(page)), `${vp.n}: kein Überlauf (Profil)`);
      // Karten in der Kategorie-Liste: Satıcı puanı am İlan der Verkäuferin
      await oeffne(page, `${BASIS}/#/kategori/${katSlug}`, 3500);
      const karte = page.locator('.kb-card', { hasText: 'Değerlendirme E2E' }).first();
      if (await karte.count()) await karte.scrollIntoViewIfNeeded();
      pruefe(await karte.locator('.kb-puan').count() === 1, `${vp.n}: Karte zeigt Satıcı puanı`);
      await foto(page, `kart-puan-${vp.n}`);
      await ctx.close();
    }

    // ── Kayıtlı satıcı: Konto 73 vorübergehend mit Musterdaten vervollständigen ──
    await q('UPDATE users SET ticaret_sicil_no=$2, isletme_telefon=$3, isletme_eposta=$4 WHERE id=$1 AND test_verisi',
      [KAYA, KAYA_MUSTER.ticaret_sicil_no, KAYA_MUSTER.isletme_telefon, KAYA_MUSTER.isletme_eposta]);
    const kay = await kurumsal.durumGuncelle(pool, KAYA);
    if (!kay) {
      const u = (await q('SELECT * FROM users WHERE id=$1', [KAYA])).rows[0];
      console.log('Kaya fehlt noch:', kurumsal.eksikler(u).map((e) => e.alan).join(', '));
    }
    pruefe(kay, 'Konto 73 mit Musterdaten → Kayıtlı satıcı');
    const kIlan = (await q("SELECT uuid FROM ilanlar WHERE user_id=$1 AND ilan_durum='aktif' ORDER BY id LIMIT 1", [KAYA])).rows[0];
    const eIlan = ilan;
    for (const vp of VPS) {
      const { ctx, page } = await kontext(vp, null);
      // Detail Kaya (Kayıtlı satıcı) mit offenem Tooltip
      await oeffne(page, `${BASIS}/#/ilan/${kIlan.uuid}`, 3000);
      const roz = page.locator('button.kb-rozet').first();
      pruefe(/Kayıtlı satıcı/.test(await roz.innerText()), `${vp.n}: Detail zeigt „Kayıtlı satıcı“`);
      await roz.scrollIntoViewIfNeeded(); await roz.click(); await page.waitForTimeout(400);
      const tip = roz.locator('.tip');
      pruefe(await tip.isVisible() && /Üyelik tarihi:/.test(await tip.innerText()), `${vp.n}: Tooltip „Üyelik tarihi: …“ nach Tippen`);
      await foto(page, `rozet-kayitli-${vp.n}`);
      // Profil Kaya mit Künye
      await oeffne(page, `${BASIS}/#/satici/${uuidVon(KAYA)}`, 3000);
      pruefe(await page.locator('dl.kb-kunye').isVisible(), `${vp.n}: Künye „Satıcı bilgileri“ sichtbar`);
      await page.locator('dl.kb-kunye').scrollIntoViewIfNeeded();
      await foto(page, `kunye-${vp.n}`);
      // Detail Elif (Bireysel): T.C.-Stufe, Hover auf Desktop
      await oeffne(page, `${BASIS}/#/ilan/${eIlan.uuid}`, 3000);
      const r2 = page.locator('button.kb-rozet').first();
      if (await r2.count()) {
        await r2.scrollIntoViewIfNeeded();
        if (vp.n === '1280') await r2.hover(); else await r2.click();
        await page.waitForTimeout(400);
        pruefe(await r2.locator('.tip').isVisible(), `${vp.n}: Tooltip Bireysel (${(await r2.innerText()).split('\n')[0]}) per ${vp.n === '1280' ? 'Hover' : 'Tippen'}`);
        await foto(page, `rozet-bireysel-${vp.n}`);
      } else pruefe(false, `${vp.n}: Rozet bei Bireysel fehlt`);
      pruefe(!(await ueberlauf(page)), `${vp.n}: kein Überlauf (Detail)`);
      await ctx.close();
    }

    // ── Kurumsal-Kayıt: Pflichtfelder + falsche VKN (Formular, ohne Absenden an den Server) ──
    for (const vp of VPS) {
      const { ctx, page } = await kontext(vp, null);
      await oeffne(page, `${BASIS}/#/`, 2500);
      // Desktop: „Giriş“ oben; Handy: erst das Menü öffnen
      const knopf = () => page.locator('button', { hasText: /Giriş/ }).filter({ visible: true }).first();
      if (!(await knopf().count())) { await page.locator('button[aria-label="Menü"]').click(); await page.waitForTimeout(500); }
      await knopf().click();
      await page.waitForTimeout(800);
      await page.locator('button[role="tab"]', { hasText: 'Kurumsal' }).click(); await page.waitForTimeout(400);
      let anfragen = 0; page.on('request', (r) => { if (r.url().includes('/auth/kurumsal-kayit')) anfragen++; });
      await page.locator('button.kb-au-go').click(); await page.waitForTimeout(400);
      pruefe(await page.locator('.kb-f.bad').count() >= 5, `${vp.n}: leer absenden markiert Pflichtfelder (${await page.locator('.kb-f.bad').count()})`);
      await foto(page, `kurumsal-zorunlu-${vp.n}`);
      await page.fill('#au_firma', 'Örnek Test Ticaret Ltd. Şti.');
      await page.fill('#au_vkn', '1111111111');   // Prüfziffer falsch
      await page.fill('#au_vd', 'Kadıköy');
      await page.fill('#au_adres', 'Örnek Mah. Test Sok. No:1 Kadıköy/İstanbul');
      await page.locator('button.kb-au-go').click(); await page.waitForTimeout(400);
      // Fix 9 (G1): Şirket prüft die GİB-Prüfziffer („kontrol hanesi tutmuyor“), sonst der allgemeine VKN-Text
      pruefe(/10 haneli Vergi Kimlik No|kontrol hanesi tutmuyor/i.test(await page.locator('.kb-au-hata').innerText()) && await page.locator('.kb-f.bad #au_vkn').count() === 1, `${vp.n}: falsche VKN abgewiesen`);
      await page.locator('#au_vkn').scrollIntoViewIfNeeded();
      await foto(page, `kurumsal-vkn-${vp.n}`);
      pruefe(anfragen === 0, `${vp.n}: kein Absenden an den Server`);
      await ctx.close();
    }

    // ── Admin: Değerlendirmeler, Kayıtlı Satıcılar, Riskli Hesaplar ──
    await q('UPDATE admin_users SET aktif=true WHERE id=3 AND test_verisi');
    const at = await adminGiris();
    for (const vp of VPS) {
      const { ctx, page } = await kontext(vp, null, at);
      for (const [route, name, text] of [['degerlendirmeler', 'admin-degerlendirmeler', 'Ürün anlatıldığı gibiydi'], ['kurumsalonay', 'admin-kayitli-saticilar', 'Kaya'], ['riskli', 'admin-riskli-hesaplar', null]]) {
        await oeffne(page, `${ADMIN}#/${route}`, 2500);
        const body = await page.locator('#view').innerText().catch(() => '');
        pruefe(body.length > 50 && (!text || body.includes(text)), `${vp.n}: Admin #/${route}${text ? ' zeigt „' + text + '“' : ''}`);
        await foto(page, `${name}-${vp.n}`);
      }
      await ctx.close();
    }
    if (konsole.length) console.log('Seitenfehler:', [...new Set(konsole)].slice(0, 5).join(' | '));
    pruefe(konsole.length === 0, 'keine Seitenfehler');
  } catch (e) {
    pruefe(false, 'Abbruch: ' + e.message.split(String.fromCharCode(10))[0]);
  } finally {
    await browser.close();
    await kimlikZurueck().catch((e) => console.error('Kimlik zurücksetzen:', e.message));
    // ── Aufräumen ──
    const d = (await q('SELECT id FROM degerlendirmeler WHERE ilan_id=$1', [ilan.id])).rows.map((r) => r.id);
    if (d.length) {
      await q("DELETE FROM musteri_olaylari WHERE olay='degerlendirme' AND hedef_id = ANY($1)", [d.map(String)]);
      await q("DELETE FROM audit_log WHERE hedef_tip='degerlendirme' AND hedef_id::text = ANY($1)", [d.map(String)]).catch(() => {});
      await q('DELETE FROM degerlendirmeler WHERE id = ANY($1)', [d]);
    }
    const ks = (await q('SELECT id FROM konusmalar WHERE ilan_id=$1', [ilan.id])).rows.map((r) => r.id);
    if (ks.length) {
      const m = (await q('SELECT id FROM mesajlar WHERE konusma_id = ANY($1)', [ks])).rows.map((r) => String(r.id));
      await q("DELETE FROM musteri_olaylari WHERE olay='mesaj' AND hedef_id = ANY($1)", [m]);
      await q('DELETE FROM sikayet WHERE konusma_id = ANY($1)', [ks]).catch(() => {});
      await q('DELETE FROM mesajlar WHERE konusma_id = ANY($1)', [ks]);
      await q('DELETE FROM konusmalar WHERE id = ANY($1)', [ks]);
    }
    await q('DELETE FROM risk_bayraklari WHERE id>$1 AND kullanici_id = ANY($2)', [maxRisk, [ELIF, AYSE]]).catch(() => {});
    await q('DELETE FROM bildirimler WHERE user_id = ANY($1) AND id>$2', [[ELIF, AYSE], maxB]);
    await q("DELETE FROM audit_log WHERE hedef_tip='ilan' AND hedef_id::text=$1::text", [ilan.id]).catch(() => {});
    await q('DELETE FROM ilanlar WHERE id=$1 AND user_id=$2', [ilan.id, ELIF]);
    for (const id of [ELIF, AYSE]) await dg.puanGuncelle(id).catch(() => {});
    await q('UPDATE users SET ticaret_sicil_no=$2, isletme_telefon=$3, isletme_eposta=$4, kayitli_satici=$5, kayitli_satici_at=$6 WHERE id=$1 AND test_verisi',
      [KAYA, kayaAlt.ticaret_sicil_no, kayaAlt.isletme_telefon, kayaAlt.isletme_eposta, kayaAlt.kayitli_satici, kayaAlt.kayitli_satici_at]);
    await q('DELETE FROM kurumsal_bilgi_gecmisi WHERE id>$1 AND user_id=$2', [maxGec, KAYA]);
    if (!adminWar) await q('UPDATE admin_users SET aktif=false WHERE id=3 AND test_verisi');
    await require('../../src/lib/meiliSync').deleteListing(String(ilan.uuid)).catch(() => {});
    await pool.end();
    console.log(fehler.length ? `\n${fehler.length} FEHLER:\n- ${fehler.join('\n- ')}` : '\nALLES OK');
    process.exit(fehler.length ? 1 : 0);
  }
})().catch(async (e) => { console.error('Abbruch:', e.message); process.exit(2); });
