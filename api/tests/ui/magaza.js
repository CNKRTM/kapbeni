// E2E 24.12.2026: Mağazam (Händler-Dashboard) im Browser – Übersicht, Sammel-Import mit ZIP, API-Schlüssel, Hilfe, Admin.
//   UI_BASIS=http://127.0.0.1:3906 ADMIN_UI=http://127.0.0.1:3922/admin node tests/ui/magaza.js   (eigene Testkonten, werden gelöscht)
//   Fotos /tmp/kp-ui/magaza-*.jpg. Schlüssel werden nie ausgegeben. Nie ein Token für users.id=1.
const path = require('path'), fs = require('fs'), sharp = require('sharp');
const { chromium } = require('/opt/_pwtest/node_modules/playwright-core');
const { q, pool, tokenFuer, kimlikSicher, testAdminOturum, testAdminAufraeumen } = require('../_hilfe');
const BASIS = process.env.UI_BASIS || 'https://kapbeni.com', AUS = '/tmp/kp-ui', PW = '/root/.cache/ms-playwright';
const CHROME = (fs.existsSync(PW) ? fs.readdirSync(PW).filter((d) => d.startsWith('chromium_headless_shell')).map((d) => path.join(PW, d, 'chrome-linux', 'headless_shell')) : []).concat('/snap/bin/chromium', '/usr/bin/chromium-browser').find((p) => fs.existsSync(p));
const BREITEN = [{ n: 'handy', width: 390, height: 844, mobil: true }, { n: 'desktop', width: 1280, height: 900, mobil: false }];
const fehler = [], ids = []; let zurueck = [];
const pruefe = (b, t) => { if (!b) fehler.push(t); console.log(`${b ? 'OK  ' : 'FEHL'} ${t}`); return !!b; };
const foto = (p, vp, n) => p.screenshot({ path: `${AUS}/magaza-${n}-${vp.n}.jpg`, type: 'jpeg', quality: 72, fullPage: true }).catch(() => {});
const breit = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const da = (l, ms = 9000) => l.first().waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);
const bild = () => sharp(Buffer.from(Array.from({ length: 192 }, () => Math.floor(Math.random() * 256))), { raw: { width: 8, height: 8, channels: 3 } }).resize(800, 600, { kernel: 'cubic' }).jpeg().toBuffer();

async function seite(browser, vp, uid, dil) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, locale: 'tr-TR', isMobile: vp.mobil, hasTouch: vp.mobil }); const tok = await tokenFuer(uid);
  await ctx.addInitScript(([t, d, u]) => { try { localStorage.setItem('sg_token', t); sessionStorage.setItem('kb_isletme_ertele_' + u, '1'); if (d) localStorage.setItem('kb_dil', d); localStorage.setItem('kapbeni_cookie_consent', JSON.stringify({ v: '1.0', zorunlu: true, analitik: false, pazarlama: false, zaman: new Date().toISOString() })); } catch {} }, [tok, dil, uid]);
  const page = await ctx.newPage(); page.setDefaultTimeout(8000); page.on('pageerror', (e) => pruefe(false, `${vp.n} JS-Fehler: ${e.message}`)); return { ctx, page };
}
const reiter = (p, ic) => p.locator(`.kb-mgz-tabs [role=tab]:has(.${ic})`).click();

async function lauf(browser, vp) {
  const neu = async (ad, tip) => { const id = (await q(`INSERT INTO users(email,password_hash,ad,soyad,phone,test_verisi,hesap_tipi,firma_adi,created_at) VALUES($1,'!',$2,'Deneme',$3,true,$4,$5,now()-interval '60 days') RETURNING id`,
    [`uimgz-${vp.n}-${tip}-${Date.now()}@test.kapbeni.com`, ad, '+90555' + String(Date.now() + ids.length).slice(-7), tip, tip === 'kurumsal' ? 'TEST Mağaza ' + vp.n : null])).rows[0].id; ids.push(id); zurueck.push(await kimlikSicher([id])); return id; };
  const F = await neu('Firma', 'kurumsal'), P = await neu('Privat', 'bireysel');
  const p = await seite(browser, vp, P); await p.page.goto(BASIS + '/#/panel/genel'); await p.page.waitForTimeout(2500);
  pruefe(await p.page.locator('text=Mağazam').count() === 0, `${vp.n}: Privatkonto sieht „Mağazam“ nicht`); await p.ctx.close();

  const { ctx, page } = await seite(browser, vp, F); await page.goto(BASIS + '/#/panel/genel');
  pruefe(await da(page.locator('text=Mağazam >> visible=true')), `${vp.n}: Firmenkonto sieht „Mağazam“`);
  await page.goto('about:blank'); await page.goto(BASIS + '/#/panel/magaza');
  pruefe(await da(page.locator('.kb-mgz-kacheln b', { hasText: /^0$/ })), `${vp.n}: Kennzahlen geladen`); pruefe(await da(page.locator('[data-testid=mgz-paket]', { hasText: '0 / 1.000 ilan yayında' })), `${vp.n}: Paket-Karte zeigt belegt/erlaubt`); await foto(page, vp, '1-ozet'); pruefe(await breit(page), `${vp.n}: Übersicht ohne Querrollen`);

  // Import: falsche Datei, dann ZIP mit CSV + Bildern
  await reiter(page, 'ti-upload'); await page.setInputFiles('#mgz-dosya', { name: 'yanlis.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 x') });
  pruefe(await da(page.locator('.kb-hs-hata', { hasText: 'CSV, XLSX, XML veya ZIP' })), `${vp.n}: falsche Datei wird verständlich gemeldet`); await foto(page, vp, '2-yukle');
  const csv = '\ufeffBaşlık;Açıklama;Fiyat;Stok;SKU;Kategori;Görsel\r\n' + [['Deneme kitap bir', 'a.jpg', '149,90', 3], ['Deneme kitap iki', 'b.jpg', '1.250,00', 1], ['Deneme kitap üç', 'yok.jpg', '80', 2], ['Deneme kitap dört', 'c.jpg', '', 2]]
    .map(([t, g, f, s], i) => [t + ' ' + vp.n, 'TEST ürün açıklaması, temiz ve eksiksiz.', f, s, `UI-${vp.n}-${i + 1}`, 'Kitap', g].join(';')).join('\r\n');
  const dir = fs.mkdtempSync('/tmp/mgzui-'); fs.writeFileSync(dir + '/urunler.csv', csv); for (const n of 'abc') fs.writeFileSync(`${dir}/${n}.jpg`, await bild());
  require('child_process').execFileSync('python3', ['-c', 'import zipfile,sys,os\nz=zipfile.ZipFile(sys.argv[1]+"/u.zip","w",zipfile.ZIP_DEFLATED)\nfor n in ["urunler.csv","a.jpg","b.jpg","c.jpg"]: z.write(sys.argv[1]+"/"+n,n)\nz.close()', dir]);
  const zipDatei = fs.readFileSync(dir + '/u.zip'); fs.rmSync(dir, { recursive: true }); await page.setInputFiles('#mgz-dosya', { name: 'u.zip', mimeType: 'application/zip', buffer: zipDatei });
  if (!pruefe(await da(page.locator('text=4 ürün bulundu.'), 20000), `${vp.n}: 4 Artikel erkannt`)) { await foto(page, vp, 'x-vorschau'); return ctx.close(); }
  pruefe(await page.locator('#mgz-s-baslik').inputValue() === 'Başlık' && await page.locator('#mgz-s-gorsel').inputValue() === 'Görsel', `${vp.n}: Spalten erkannt`);
  pruefe(await page.locator('.kb-mgz-uyari', { hasText: '1 fiyatsız' }).count() === 1, `${vp.n}: fehlender Preis gezeigt`);
  const los = page.locator('button', { hasText: 'yayına gönder' }); await page.check('#mgz-onay'); pruefe(await los.isDisabled(), `${vp.n}: Start gesperrt, solange Zustand und Ort fehlen`); await foto(page, vp, '3-hazirla');
  await page.selectOption('#mgz-durum', 'kullanilmis');
  const il = page.locator('.kb-mgz-grid input').first(); await il.click(); await il.fill('Ankara'); await page.waitForTimeout(500); await il.press('Enter'); await page.waitForTimeout(400); await il.press('Tab');
  const kat = page.locator('.kb-mgz-kat input').first(); await kat.click(); await kat.fill('Basılı'); await page.waitForTimeout(600); await foto(page, vp, '4-kategori'); await kat.press('ArrowDown'); await kat.press('Enter');
  await page.waitForTimeout(2500); pruefe((await kat.inputValue()).length > 6, `${vp.n}: Kategorie gewählt`); pruefe(await breit(page), `${vp.n}: Vorbereitung ohne Querrollen`); await foto(page, vp, '5-fertig');
  pruefe(await los.isEnabled(), `${vp.n}: Start freigegeben`); await los.click({ timeout: 5000 }).catch(() => {});
  if (pruefe(await da(page.locator('.kb-hs-tag', { hasText: 'Bitti' }), 60000), `${vp.n}: Import fertig`)) {
    await page.waitForTimeout(1200); await foto(page, vp, '6-sonuc');
    const z = (await q(`SELECT s.sira, s.durum, s.kod, s.uyari, s.ilan_id FROM ice_aktarim_satir s JOIN ice_aktarim a ON a.id=s.aktarim_id WHERE a.user_id=$1 ORDER BY s.sira`, [F])).rows;
    pruefe(z.filter((x) => x.ilan_id).length === 2 && z.some((x) => x.kod === 'FIYAT'), `${vp.n}: 2 Anzeigen angelegt, Zeile ohne Preis und ohne Foto gemeldet (${z.map((x) => x.kod || x.durum).join(',')})`);
    pruefe(await page.locator('text=Fiyat eksik veya okunamadı.').count() === 1, `${vp.n}: Fehlertext bei der Zeile`);
    await page.locator('.kb-chip', { hasText: 'Yayınlanan' }).click(); pruefe(await da(page.locator('a.kb-mgz-row')), `${vp.n}: Links zu den Anzeigen`);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }).catch(() => null), page.locator('button', { hasText: 'Sonuç dosyası' }).click()]); pruefe(!!dl, `${vp.n}: Ergebnisdatei lädt`);
    // Hilfe mit Importprotokoll
    await page.locator('button', { hasText: 'Yardım iste' }).last().click(); pruefe(await da(page.locator('text=Yükleme raporun')), `${vp.n}: Hilfe mit Bericht`);
    await page.locator('button', { hasText: 'Gönder' }).click(); pruefe(await da(page.locator('.kb-hs-hata', { hasText: 'Sorunu kısaca yaz.' }), 3000), `${vp.n}: leere Hilfe wird gemeldet`);
    await page.fill('#mgz-konu', 'TEST ' + vp.n); await page.fill('#mgz-mesaj', 'TEST: bir satır yüklenmedi.'); await page.fill('#mgz-tel', '0555 111 22 33'); await page.fill('#mgz-zaman', 'Yarın 10:00'); await foto(page, vp, '7-yardim'); await page.locator('button', { hasText: 'Gönder' }).click();
    pruefe(await da(page.locator('text=Talebin bize ulaştı')), `${vp.n}: Ticket gesendet`); await foto(page, vp, '8-talep');
    const t = (await q('SELECT telefon, ek FROM support_tickets WHERE user_id=$1', [F])).rows[0]; pruefe(t && /5551112233$/.test(t.telefon) && t.ek.aktarim.hatalar.length === 2, `${vp.n}: Ticket mit Telefon und Fehlerliste`);
  } else await foto(page, vp, 'x-lauf');
  // Schlüssel
  await reiter(page, 'ti-robot'); await page.fill('input[aria-label="Anahtarın adı"]', 'TEST ajan'); await page.locator('button', { hasText: 'Anahtar oluştur' }).click();
  pruefe(await da(page.locator('text=Bir daha gösterilmez')), `${vp.n}: Schlüssel einmal sichtbar`); await page.locator('.kb-hs-row button', { hasText: 'İptal et' }).click(); await page.locator('button', { hasText: 'Evet, iptal et' }).click(); await page.waitForTimeout(1500);
  pruefe(await page.locator('.kb-hs-row', { hasText: 'TEST ajan' }).count() === 0 && await page.locator('text=Bir daha gösterilmez').count() === 0, `${vp.n}: Schlüssel widerrufen`); await foto(page, vp, '9-api'); pruefe(await breit(page), `${vp.n}: API-Seite ohne Querrollen`); await ctx.close();
  // Arabisch und Deutsch
  for (const d of ['ar', 'de']) { const a = await seite(browser, vp, F, d); await a.page.goto(BASIS + '/#/panel/magaza'); await da(a.page.locator('.kb-mgz-kacheln')); await a.page.waitForTimeout(1500);
    for (const [n, ic] of [['ozet', null], ['yukle', 'ti-upload'], ['api', 'ti-robot'], ['yardim', 'ti-headset']]) { if (ic) await reiter(a.page, ic); await a.page.waitForTimeout(700); await foto(a.page, vp, `${d}-${n}`); pruefe(await breit(a.page), `${vp.n} ${d}: ${n} ohne Querrollen`);
      const tx = await a.page.locator('.kb-mgz').innerText(); const tr = tx.split('\n').filter((l) => /[ğışİĞŞ]/.test(l) && !/TEST/.test(l)); pruefe(!tr.length, `${vp.n} ${d}: ${n} übersetzt${tr.length ? ' – ' + tr.slice(0, 3).join(' | ') : ''}`); } await a.ctx.close(); }
}
async function admin(browser) {
  const o = await testAdminOturum('ui-test-admin@test.kapbeni.com', { minuten: 10, ua: 'ui-test' }); const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript((t) => { try { localStorage.setItem('admin_token', t); localStorage.removeItem('kp_kilitli'); } catch {} }, o.token); const page = await ctx.newPage(); page.on('pageerror', (e) => pruefe(false, 'Admin JS-Fehler: ' + e.message));
  const A = process.env.ADMIN_UI || 'http://127.0.0.1:3002/admin'; await page.goto(A + '#/destektickets'); await page.waitForTimeout(3000); const k = page.locator('.card', { hasText: 'TEST: bir satır yüklenmedi.' }).last();
  const t = await k.innerText().catch(() => ''); pruefe(/5551112233/.test(t) && /Yarın 10:00/.test(t) && /Tamamlanamayan satırlar \(2\)/.test(t), 'Admin: Ticket mit Telefon, Rückruf, Protokoll'); await k.screenshot({ path: AUS + '/magaza-admin-ticket.jpg', type: 'jpeg' }).catch(() => {});
  await page.goto('about:blank'); await page.goto(A + '#/yzoneriler?kaynak=aktarim'); await page.waitForTimeout(3000); pruefe(await page.locator('#yo-kaynak').inputValue().catch(() => '') === 'aktarim', 'Admin: Filter „Toplu yükleme / API“'); await ctx.close();
}
async function aufraeumen() {
  const il = (await q('SELECT id, uuid::text u FROM ilanlar WHERE user_id=ANY($1)', [ids])).rows, D = '/var/www/kapbeni/uploads/ilanlar/';
  for (const { id } of (await q('SELECT id FROM ice_aktarim WHERE user_id=ANY($1)', [ids])).rows) fs.rmSync('/var/lib/kapbeni/aktarim/' + id, { recursive: true, force: true });
  for (const x of il) { for (const f of fs.readdirSync(D).filter((n) => n.startsWith(x.u))) fs.rmSync(D + f, { force: true }); await require('../../src/lib/meiliSync').deleteListing(x.u).catch(() => {}); }
  for (const s of ['DELETE FROM bildirimler WHERE user_id=ANY($1)', 'DELETE FROM risk_bayraklari WHERE kullanici_id=ANY($1)', 'DELETE FROM support_tickets WHERE user_id=ANY($1)', 'DELETE FROM ilanlar WHERE user_id=ANY($1)']) await q(s, [ids]);
  for (const z of zurueck) if (z) await z(); await q('DELETE FROM users WHERE id=ANY($1) AND test_verisi', [ids]); await testAdminAufraeumen();
}
(async () => {
  fs.mkdirSync(AUS, { recursive: true }); const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try { const r = await Promise.allSettled(BREITEN.map((v) => lauf(browser, v))); r.forEach((x, i) => x.status === 'rejected' && pruefe(false, `${BREITEN[i].n} abgebrochen: ${x.reason.message.split('\n').slice(0, 3).join(' ')}`)); await admin(browser).catch((e) => pruefe(false, 'Admin abgebrochen: ' + e.message.split('\n')[0])); }
  finally { await browser.close(); await aufraeumen().catch((e) => pruefe(false, 'Aufräumen: ' + e.message)); await pool.end(); await require('../../src/db/pool').pool.end().catch(() => {}); }
  console.log(fehler.length ? `\n${fehler.length} FEHLER` : '\nALLES OK'); process.exit(fehler.length ? 1 : 0);
})();
