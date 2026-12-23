// E2E 23.12.2026: „Alıcı vazgeçti“, Hinweisfenster und Wechsel zum Firmenkonto – im Browser, Handy und Desktop gleichzeitig.
//   node /opt/kapbeni/api/tests/ui/firma.js      (Testkonten je Breite, werden am Ende gelöscht)
//   Fotos /tmp/kp-ui/firma-*.jpg. Token stehen nur im Testbrowser. Nie ein Token für users.id=1.
const path = require('path'), fs = require('fs');
const { chromium } = require('/opt/_pwtest/node_modules/playwright-core');
const { q, pool, tokenFuer, kimlikSicher, testAdminOturum } = require('../_hilfe');
const { vknGecerli } = require('../../src/lib/dogrula');
const BASIS = process.env.UI_BASIS || 'https://kapbeni.com', AUS = '/tmp/kp-ui';
const PW = '/root/.cache/ms-playwright';   // sonst Chromium des Servers (VM 102)
const CHROME = (fs.existsSync(PW) ? fs.readdirSync(PW).filter((d) => d.startsWith('chromium_headless_shell')).map((d) => path.join(PW, d, 'chrome-linux', 'headless_shell')) : [])
  .concat('/snap/bin/chromium', '/usr/bin/chromium-browser').find((p) => fs.existsSync(p));
const BREITEN = [{ n: 'handy', width: 390, height: 844, mobil: true }, { n: 'desktop', width: 1280, height: 900, mobil: false }];
const fehler = [], ids = [];
const pruefe = (b, t) => { if (!b) fehler.push(t); console.log(`${b ? 'OK  ' : 'FEHL'} ${t}`); return !!b; };
const neueVkn = () => { for (;;) { const b = '9' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'); for (let z = 0; z < 10; z++) if (vknGecerli(b + z)) return b + z; } };

async function seite(browser, vp, uid, dil) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, locale: 'tr-TR', isMobile: vp.mobil, hasTouch: vp.mobil });
  const tok = await tokenFuer(uid);
  await ctx.addInitScript(([t, d]) => { try { localStorage.setItem('sg_token', t); if (d) localStorage.setItem('kb_dil', d);
    localStorage.setItem('kapbeni_cookie_consent', JSON.stringify({ v: '1.0', zorunlu: true, analitik: false, pazarlama: false, zaman: new Date().toISOString() })); } catch {} }, [tok, dil]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pruefe(false, `${vp.n} JS-Fehler: ${e.message}`));
  return { ctx, page };
}
const auf = async (page, hash) => { await page.goto('about:blank'); await page.goto(BASIS + hash, { waitUntil: 'domcontentloaded' }); };
const foto = (page, vp, name) => page.screenshot({ path: `${AUS}/firma-${name}-${vp.n}.jpg`, type: 'jpeg', quality: 75 }).catch(() => {});
const breit = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const da = (loc, ms = 9000) => loc.first().waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);

async function lauf(browser, vp) {
  const kat = (await q("SELECT id FROM kategoriler WHERE slug='basili-kitap'")).rows[0].id;
  const neu = async (ad) => { const id = (await q(`INSERT INTO users(email,password_hash,ad,soyad,test_verisi,hesap_tipi,created_at) VALUES($1,'!',$2,'Deneme',true,'bireysel',now()-interval '60 days') RETURNING id`,
    [`uifrm-${vp.n}-${ad.toLowerCase()}-${Date.now()}@test.kapbeni.com`, ad])).rows[0].id; ids.push(id); await kimlikSicher([id]); return id; };
  const S = await neu('Satan'), A = await neu('Alan');
  const ilan = async (ad) => { const r = (await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,sehir,ilan_durum,yayin_durum,test_verisi,durum) VALUES($1,$2,$3,'TEST firma',250,'Ankara','aktif','canli',true,'kullanilmis') RETURNING id, uuid::text uuid`, [S, kat, ad])).rows[0];
    const k = (await q('INSERT INTO konusmalar(ilan_id,alici_id,satici_id) VALUES($1,$2,$3) RETURNING id', [r.id, A, S])).rows[0].id;
    await q(`INSERT INTO mesajlar(konusma_id,gonderen_id,metin) VALUES($1,$2,'Merhaba, hâlâ satılık mı?'),($1,$3,'Evet, satılık.')`, [k, A, S]); return r; };
  const durum = async (id) => (await q('SELECT ilan_durum d FROM ilanlar WHERE id=$1', [id])).rows[0].d;
  const x = await ilan(`TEST-UIF Kitap ${vp.n}`);

  // 1) Meine Anzeigen: Satıldı → „Alıcı vazgeçti“
  const s = await seite(browser, vp, S);
  await auf(s.page, '/#/panel/ilanlarim');
  const karte = s.page.locator('button:visible', { hasText: /^\s*Satıldı\s*$/ });
  if (pruefe(await da(karte), `${vp.n}: Knopf „Satıldı“ bei der Anzeige`)) {
    await karte.first().click(); await s.page.waitForTimeout(1200);
    const sel = s.page.locator('.kb-dg-alici select:visible');
    if (await sel.count()) { const v = await sel.first().locator('option').evaluateAll((o) => o.map((e) => e.value).filter(Boolean)); if (v[0]) await sel.first().selectOption(v[0]); }
    await foto(s.page, vp, '1-satildi');
    await s.page.locator('.kb-ov button.kb-btn-red:visible').last().click(); await s.page.waitForTimeout(1500);
    pruefe(await durum(x.id) === 'satildi', `${vp.n}: Anzeige ist Satıldı`);
    pruefe((await q('SELECT count(*)::int c FROM satis_kayitlari WHERE ilan_id=$1 AND alici_id=$2', [x.id, A])).rows[0].c === 1, `${vp.n}: Käufer gewählt`);
    const vg = s.page.getByTestId('alici-vazgecti');
    if (pruefe(await da(vg), `${vp.n}: Knopf „Alıcı vazgeçti“ sichtbar`)) {
      await vg.first().click(); await s.page.waitForTimeout(1200); await foto(s.page, vp, '2-vazgecti');
      await s.page.locator('.kb-ov button.kb-btn-red:visible').last().click(); await s.page.waitForTimeout(1500);
      pruefe(await durum(x.id) === 'aktif', `${vp.n}: nach „Alıcı vazgeçti“ wieder online`); await foto(s.page, vp, '3-wieder-online');
    }
  }
  pruefe(await breit(s.page), `${vp.n}: Meine Anzeigen ohne Querrollen`);

  // 2) Käufer meldet „aldım“ → Verkäufer sieht drei Antworten und wählt „Alıcı vazgeçti“
  const y = await ilan(`TEST-UIF Defter ${vp.n}`);
  await q(`INSERT INTO teklifler(ilan_id,alici_id,satici_id,teklif_fiyat,status,guncellendi_at) VALUES($1,$2,$3,200,'kabul',now()-interval '4 days')`, [y.id, A, S]);
  const ss = require('../../src/lib/satildiSoru'); ss._baslangicSetze(new Date(Date.now() - 10 * 86400000)); await ss.lauf({ nurIlanIds: [y.id] });
  const a = await seite(browser, vp, A);
  await auf(a.page, `/#/ilan/${y.uuid}?satildi=sor`);
  const ja = a.page.locator('button:visible', { hasText: 'Evet, aldım' });
  if (pruefe(await da(ja, 12000), `${vp.n}: Käufer wird gefragt`)) { await ja.first().click(); await a.page.waitForTimeout(1500); }
  pruefe(await durum(y.id) === 'aktif', `${vp.n}: Käufer allein ändert nichts`);
  await auf(s.page, `/#/ilan/${y.uuid}?satildi=sor`);
  const v3 = s.page.getByTestId('satildi-vazgecti');
  if (pruefe(await da(v3, 12000), `${vp.n}: Verkäufer sieht „Alıcı vazgeçti“`)) {
    await foto(s.page, vp, '4-frage'); await v3.first().click(); await s.page.waitForTimeout(1500);
    pruefe(await durum(y.id) === 'aktif', `${vp.n}: Anzeige bleibt online`); await foto(s.page, vp, '5-antwort');
  }
  // 3) Käufer kann melden: neuer Grund
  await auf(a.page, `/#/ilan/${x.uuid}`); await a.page.waitForTimeout(2500);
  pruefe((await a.page.content()).length > 5000, `${vp.n}: Detailseite lädt`);

  // 4) Hinweisfenster in 7 Sprachen
  for (const d of ['de', 'en', 'ar', 'ru', 'uk', 'az']) {
    const l = await seite(browser, vp, S, d);
    await auf(l.page, '/#/panel/genel?firma=1');
    const m = l.page.getByTestId('firma-modal');
    if (pruefe(await da(m, 12000), `${vp.n} ${d}: Hinweisfenster`)) {
      await da(l.page.getByTestId('firma-hediye'), 5000); await foto(l.page, vp, `6-fenster-${d}`);
      const txt = await m.innerText();
      pruefe(!/Kurumsal hesaba geç|Şimdi değil|İşletme adınla/.test(txt), `${vp.n} ${d}: übersetzt`);
      pruefe(await m.evaluate((e) => { const k = e.querySelector('.kb-firma'); return k.scrollWidth <= k.clientWidth + 1; }), `${vp.n} ${d}: Text passt`);
    }
    await l.ctx.close();
  }
  // 5) Wechsel auf Türkisch
  await auf(s.page, '/#/ayarlar'); await s.page.waitForTimeout(2500);
  let ay = s.page.getByTestId('firma-gec-ayar');
  if (!(await ay.count())) { const p = s.page.locator('button:visible', { hasText: /Profil|Kişisel/ }); if (await p.count()) { await p.first().click(); await s.page.waitForTimeout(800); } }
  if (pruefe(await da(ay, 5000), `${vp.n}: Knopf in Ayarlar`)) { await foto(s.page, vp, '7-ayarlar'); await ay.first().click(); } else await auf(s.page, '/#/panel/genel?firma=1');
  pruefe(await da(s.page.getByTestId('firma-hediye')), `${vp.n}: Geschenk angezeigt`); await foto(s.page, vp, '8-fenster-tr');
  await s.page.getByTestId('firma-devam').click();
  await s.page.getByTestId('firma-gec').click();
  pruefe(await da(s.page.locator('.kb-firma .hata'), 3000), `${vp.n}: leere Pflichtfelder werden gemeldet`);
  const W = { firma_adi: 'TEST Ticaret Ltd. Şti.', vkn: '1111111111', vergi_dairesi: 'Kadıköy', ticaret_sicil_no: 'TEST-7', ticari_adres: 'Test Mah. Örnek Sok. No 1, Kadıköy/İstanbul', isletme_telefon: '0212 555 44 33', isletme_eposta: 'test@test.kapbeni.com', yetkili_kisi: 'Satan Deneme' };
  for (const [k, w] of Object.entries(W)) await s.page.fill('#frm-' + k, w);
  await s.page.getByTestId('firma-gec').click();
  pruefe(await s.page.locator('#frm-vkn.bad').count() === 1, `${vp.n}: falsche VKN markiert`); await s.page.waitForTimeout(500); await foto(s.page, vp, '9-vkn');
  await s.page.fill('#frm-vkn', neueVkn()); await s.page.getByTestId('firma-gec').click();
  pruefe(/geri dönülemeyeceğini/.test(await s.page.locator('.kb-firma').innerText()), `${vp.n}: ohne Häkchen kein Wechsel`); await s.page.waitForTimeout(500); await foto(s.page, vp, '10-warnung');
  await s.page.check('#frm-onay'); await s.page.getByTestId('firma-gec').click();
  pruefe(await da(s.page.getByTestId('firma-tamam')), `${vp.n}: Erfolg`); await foto(s.page, vp, '11-tamam');
  await s.page.getByTestId('firma-kapat').click(); await s.page.waitForTimeout(1500);
  const u = (await q('SELECT hesap_tipi h, kurumsal_gecis_at g FROM users WHERE id=$1', [S])).rows[0];
  pruefe(u.h === 'kurumsal' && u.g, `${vp.n}: Konto ist Firmenkonto`);
  pruefe((await q(`SELECT birim_kalan b FROM super_kontingent WHERE user_id=$1 AND kaynak='hediye'`, [S])).rows[0]?.b === 5, `${vp.n}: Geschenk gutgeschrieben`);
  await foto(s.page, vp, '12-danach');
  await auf(s.page, '/#/panel/ilanlarim'); await s.page.waitForTimeout(2500); await foto(s.page, vp, '13-panel-firma');
  pruefe(await s.page.locator('text=TEST-UIF Kitap').first().isVisible().catch(() => false), `${vp.n}: Anzeigen sind noch da`);
  await auf(s.page, '/#/panel/genel?firma=1'); await s.page.waitForTimeout(3000);
  pruefe(await s.page.getByTestId('firma-modal').count() === 0, `${vp.n}: Firmenkonto sieht das Fenster nicht mehr`);
  await s.ctx.close(); await a.ctx.close();
}
async function admin(browser) {
  const u = (await q(`SELECT id FROM users WHERE id=ANY($1) AND hesap_tipi='bireysel' LIMIT 1`, [ids])).rows[0].id; await q(`INSERT INTO ticari_inceleme(user_id,durum,isaretler,uyari_at,engel_at,itiraz_at,itiraz_metin) VALUES($1,'engelli','{"sifir":12,"adet":40}',now(),now(),now(),'Taşınıyorum, kendi eşyalarımı satıyorum.')`, [u]);
  const o = await testAdminOturum('ui-test-admin@test.kapbeni.com', { minuten: 10, ua: 'ui-test' });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript((t) => { try { localStorage.setItem('admin_token', t); localStorage.removeItem('kp_kilitli'); } catch {} }, o.token);
  const page = await ctx.newPage(); page.on('pageerror', (e) => pruefe(false, 'Admin JS-Fehler: ' + e.message));
  await page.goto((process.env.ADMIN_UI || 'http://127.0.0.1:3002/admin') + '#/riskli'); await page.waitForTimeout(3500);
  pruefe(/Ticari satış şüphesi \(bireysel hesaplar\)/i.test(await page.locator('body').innerText()), 'Admin: Kasten Händler-Verdacht');
  const kn = page.locator(`button[onclick="ticariKarar(${u},'serbest')"]`);
  if (pruefe(await da(kn), 'Admin: Knopf „Bireysel kalsın“')) {
    await page.screenshot({ path: `${AUS}/firma-admin.jpg`, type: 'jpeg', quality: 75 });
    await kn.click(); await page.waitForTimeout(500); await page.locator('textarea:visible, input[type=text]:visible').last().fill('Test: özel satış'); await page.locator('button:visible', { hasText: /^Kaydet$/ }).last().click(); await page.waitForTimeout(1500);
    pruefe((await q('SELECT durum d FROM ticari_inceleme WHERE user_id=$1', [u])).rows[0].d === 'serbest', 'Admin: Entscheidung gespeichert');
  }
  await ctx.close();
}
async function aufraeumen() {
  const il = (await q('SELECT id, uuid::text u FROM ilanlar WHERE user_id=ANY($1) AND test_verisi', [ids])).rows, i = il.map((x) => x.id);
  for (const [sql, p] of [['DELETE FROM bildirimler WHERE user_id=ANY($1)', ids], ['DELETE FROM risk_bayraklari WHERE kullanici_id=ANY($1)', ids], ['DELETE FROM kurumsal_hediye WHERE user_id=ANY($1)', ids],
    ['DELETE FROM super_kontingent WHERE user_id=ANY($1)', ids], ['DELETE FROM satis_kayitlari WHERE ilan_id=ANY($1)', i], ['DELETE FROM mesajlar WHERE konusma_id IN (SELECT id FROM konusmalar WHERE ilan_id=ANY($1))', i],
    ['DELETE FROM konusmalar WHERE ilan_id=ANY($1)', i], ['DELETE FROM teklifler WHERE ilan_id=ANY($1)', i], ['DELETE FROM ilanlar WHERE id=ANY($1) AND test_verisi', i], ['DELETE FROM users WHERE id=ANY($1) AND test_verisi', ids]]) await q(sql, [p]);
  for (const x of il) await require('../../src/lib/meiliSync').deleteListing(x.u).catch(() => {});
}
(async () => {
  fs.mkdirSync(AUS, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const r = await Promise.allSettled(BREITEN.map((vp) => lauf(browser, vp)));
    r.forEach((x, i) => { if (x.status === 'rejected') pruefe(false, `${BREITEN[i].n} abgebrochen: ${x.reason.message.split('\n')[0]}`); });
    await admin(browser).catch((e) => pruefe(false, 'Admin abgebrochen: ' + e.message.split('\n')[0]));
  } finally { await browser.close(); await aufraeumen().catch((e) => pruefe(false, 'Aufräumen: ' + e.message)); await pool.end(); await require('../../src/db/pool').pool.end().catch(() => {}); }
  console.log(fehler.length ? `\n${fehler.length} FEHLER` : '\nALLES OK'); process.exit(fehler.length ? 1 : 0);
})();
