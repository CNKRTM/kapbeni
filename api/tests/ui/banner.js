// 24.12.2026: animierter Banner für gewerbliche Verkäufer (Startseite unter „Trend Kategoriler“), 7 Sprachen, 3 Breiten.
//   node /opt/kapbeni/api/tests/ui/banner.js    Fotos /tmp/kp-ui/banner-*.jpg. Eigene Testkonten, werden am Ende gelöscht.
//   Die Aktion wird nur in der Antwort von /super/fiyatlar vorgegeben; Einstellungen in der DB bleiben unberührt.
const path = require('path'), fs = require('fs');
const { chromium } = require('/opt/_pwtest/node_modules/playwright-core');
const { q, pool, tokenFuer } = require('../_hilfe');
const BASIS = process.env.UI_BASIS || 'https://kapbeni.com', AUS = '/tmp/kp-ui', PW = '/root/.cache/ms-playwright';
const CHROME = (fs.existsSync(PW) ? fs.readdirSync(PW).filter((d) => d.startsWith('chromium_headless_shell')).map((d) => path.join(PW, d, 'chrome-linux', 'headless_shell')) : [])
  .concat('/snap/bin/chromium', '/usr/bin/chromium-browser').find((p) => fs.existsSync(p));
const fehler = [], ids = []; const pruefe = (b, t) => { if (!b) fehler.push(t); console.log(`${b ? 'OK  ' : 'FEHL'} ${t}`); return !!b; };
const AKTION = { ilan: 5000, gun: 300, sonra: 1000, sure: 14 };

async function seite(browser, { w, dil = 'tr', tok, aktion = AKTION, ruhig }) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w < 700 ? 844 : 900 }, locale: 'tr-TR', isMobile: w < 700, hasTouch: w < 700, reducedMotion: ruhig ? 'reduce' : 'no-preference' });
  await ctx.addInitScript(([t, d]) => { try { if (t) localStorage.setItem('sg_token', t); localStorage.setItem('kb_dil', d);
    localStorage.setItem('kapbeni_cookie_consent', JSON.stringify({ v: '1.0', zorunlu: true, analitik: false, pazarlama: false, zaman: new Date().toISOString() })); } catch {} }, [tok, dil]);
  await ctx.route('**/api/super/fiyatlar*', async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...(await a.json()), firma_aktion: aktion } }); });
  const page = await ctx.newPage(); page.on('pageerror', (e) => pruefe(false, `${w} ${dil} JS-Fehler: ${e.message}`));
  await page.goto(BASIS + '/', { waitUntil: 'domcontentloaded' }); await page.locator('.kb-trend-sec').waitFor({ timeout: 15000 }); return { ctx, page };
}
const B = (p) => p.locator('[data-testid=kurumsal-banner]');
const da = (l, ms = 9000) => l.first().waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);

(async () => {
  fs.mkdirSync(AUS, { recursive: true }); const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    // 1) Maße in allen Sprachen
    const mass = async (w, dil) => { const { ctx, page } = await seite(browser, { w, dil, ruhig: true }); const ok = await da(B(page)); if (!pruefe(ok, `${w} ${dil}: Banner da`)) return ctx.close();
      await page.waitForTimeout(500);
      const m = await page.evaluate(() => { const b = document.querySelector('[data-testid=kurumsal-banner]'), k = b.querySelector('.kbk'), r = k.getBoundingClientRect();
        const s = b.querySelector('.sahne').getBoundingClientRect(), mob = innerWidth < 700;
        const raus = [...k.querySelectorAll('.metin *')].filter((e) => { const x = e.getBoundingClientRect(); return x.width && (x.left < r.left - 1 || x.right > r.right + 1); }).length;
        const rang = document.createRange(); rang.selectNodeContents(k.querySelector('h2')); const h = [...rang.getClientRects()];
        const deckt = h.some((x) => x.right > s.left + 1 && x.left < s.right - 1 && x.top < s.bottom && x.bottom > s.top && !mob);
        return { h: Math.round(r.height), unterTrend: b.previousElementSibling?.classList.contains('kb-trend-sec'), breit: document.documentElement.scrollWidth <= innerWidth + 1, raus, deckt, zahl: k.querySelector('.sayi').textContent }; });
      pruefe(m.unterTrend && m.breit && !m.raus && !m.deckt, `${w} ${dil}: direkt unter Trend Kategoriler, nichts läuft über (${JSON.stringify(m)})`);
      pruefe(m.h <= (w < 350 ? 335 : w < 700 ? 312 : 300), `${w} ${dil}: Höhe ${m.h}`); pruefe(m.zahl.replace(/\D/g, '') === '5000', `${w} ${dil}: Endzahl ${m.zahl}`);
      await B(page).screenshot({ path: `${AUS}/banner-${w}-${dil}.jpg`, type: 'jpeg', quality: 82 }); await ctx.close(); };
    for (const w of [390, 1280]) await Promise.all(['tr', 'de', 'en', 'ar', 'ru', 'uk', 'az'].map((d) => mass(w, d)));
    await mass(320, 'tr');
    // 2) Bewegung und Knöpfe als Besucher
    await Promise.all([390, 1280].map(async (w) => { const { ctx, page } = await seite(browser, { w }); await da(B(page));
      const z = () => page.evaluate(() => Number(document.querySelector('.kbk .sayi').textContent.replace(/\D/g, '')));
      const kl = () => page.evaluate(() => document.querySelector('.kbk').className);
      await B(page).scrollIntoViewIfNeeded(); await page.evaluate(() => document.querySelector('.kbk').scrollIntoView({ block: 'center' }));
      const reihe = []; for (let i = 0; i < 12; i++) { reihe.push(await z()); if ([1, 4, 7, 11].includes(i)) await B(page).screenshot({ path: `${AUS}/banner-lauf-${w}-${i}.jpg`, type: 'jpeg', quality: 75 }); await page.waitForTimeout(400); }
      pruefe(reihe.some((n) => n > 0 && n < 5000) && reihe.every((n, i) => !i || n >= reihe[i - 1]), `${w}: Zahl läuft hoch (${reihe.join(' ')})`);
      await page.waitForTimeout(2500); pruefe(await z() === 5000 && !/oyna|dur/.test(await kl()), `${w}: steht danach still bei 5.000`);
      await B(page).locator('button', { hasText: 'Nasıl çalışır?' }).click(); const f = page.locator('[data-testid=kurumsal-nasil]');
      pruefe(await da(f) && /300/.test(await f.innerText()) && /1\.000/.test(await f.innerText()), `${w}: Erklärung öffnet mit Tagesgrenze und Grenze danach`); await page.waitForTimeout(400);
      await page.screenshot({ path: `${AUS}/banner-nasil-${w}.jpg`, type: 'jpeg', quality: 78 });
      await page.goBack(); pruefe(await f.waitFor({ state: 'detached', timeout: 4000 }).then(() => true, () => false), `${w}: Zurück schließt die Erklärung`);
      await B(page).locator('button', { hasText: 'Nasıl çalışır?' }).click(); await da(f); await f.locator('.kb-btn-red').click();
      const firmaTab = page.locator('[role=tab][aria-selected=true]', { hasText: 'Kurumsal' }); pruefe(await da(firmaTab), `${w}: Knopf in der Erklärung öffnet Kayıt › Kurumsal`);
      await page.keyboard.press('Escape'); await firmaTab.waitFor({ state: 'detached', timeout: 4000 }).catch(() => {}); await page.waitForTimeout(300);
      await B(page).locator('.kb-btn-white').click(); pruefe(await da(firmaTab), `${w}: „Kurumsal hesap aç“ öffnet Kayıt › Kurumsal`); await ctx.close(); }));
    // 3) Konten: Privat nie, Firma mit Enddatum und Weg zum Sammel-Upload, Aktion aus = kein Banner
    const konto = async (tip) => { const { rows: [u] } = await q(`INSERT INTO users(email,password_hash,ad,soyad,test_verisi,hesap_tipi,firma_adi) VALUES($1,'!','Test','Banner',true,$2,$3) RETURNING id`, [`banner-${tip}-${Date.now()}@test.kapbeni.com`, tip, tip === 'kurumsal' ? 'TEST Banner' : null]); ids.push(u.id); return u.id; };
    const p = await konto('bireysel'), k = await konto('kurumsal'); await q("INSERT INTO firma_aktion(user_id,ilan,baslangic,bitis) VALUES($1,5000,now(),now()+interval '3 months')", [k]);
    { const { ctx, page } = await seite(browser, { w: 390, tok: await tokenFuer(p) }); await page.waitForTimeout(2500); pruefe(await B(page).count() === 0, 'Privatkonto sieht keinen Banner'); await ctx.close(); }
    { const { ctx, page } = await seite(browser, { w: 390, aktion: null }); await page.waitForTimeout(2500); pruefe(await B(page).count() === 0, 'Aktion aus: kein Banner'); await ctx.close(); }
    { const { ctx, page } = await seite(browser, { w: 390, tok: await tokenFuer(k) }); pruefe(await da(B(page)) && /tarihine kadar sürer/.test(await B(page).innerText()), 'Firma sieht ihr Enddatum');
      await page.waitForTimeout(300); await page.keyboard.press('Escape'); await page.waitForTimeout(400);
      await B(page).locator('.kb-btn-white').click(); pruefe(await da(page.locator('.kb-mgz-tabs [aria-selected=true], .kb-mgz-tabs .on', { hasText: 'Toplu yükleme' })), '„Toplu yükle“ öffnet Mağazam › Toplu yükleme');
      await page.screenshot({ path: `${AUS}/banner-yukle.jpg`, type: 'jpeg', quality: 78 });
      await page.locator('.kb-mgz-tabs button').first().click(); pruefe(await da(page.locator('[data-testid=mgz-aktion]')), 'Mağazam nennt den kostenlosen Zeitraum');
      await page.screenshot({ path: `${AUS}/banner-magazam.jpg`, type: 'jpeg', quality: 78 }); await ctx.close();
      await q("UPDATE firma_aktion SET bitis=now()-interval '1 day' WHERE user_id=$1", [k]); const z = await seite(browser, { w: 390, tok: await tokenFuer(k) }); await z.page.waitForTimeout(2500); pruefe(await B(z.page).count() === 0, 'Firma nach Ablauf: kein Banner'); await z.ctx.close(); }
  } catch (e) { pruefe(false, 'Abbruch: ' + e.message); }
  finally { await browser.close(); for (const i of ids) await q('DELETE FROM users WHERE id=$1 AND test_verisi', [i]).catch((e) => pruefe(false, 'Aufräumen: ' + e.message)); await pool.end().catch(() => {}); }
  console.log(fehler.length ? `\n${fehler.length} FEHLER` : '\nALLES OK'); process.exit(fehler.length ? 1 : 0);
})();
