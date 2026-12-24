// 24.12.2026: Cankartım-Werbeslider auf der Startseite (zwischen Kimlik-Band und „Taze ilanlar“), 7 Sprachen, 4 Breiten.
//   node /opt/kapbeni/api/tests/ui/cankartim.js    Fotos /tmp/kp-ui/ck-*.jpg. Ohne Anmeldung, schreibt nichts, ruft cankartim.com nicht auf.
const fs = require('fs'); const { chromium } = require('/opt/_pwtest/node_modules/playwright-core');
const BASIS = process.env.UI_BASIS || 'https://kapbeni.com', AUS = '/tmp/kp-ui'; let f = 0;
const pruefe = (b, t) => { if (!b) f++; if (!b || process.env.LAUT) console.log(`${b ? 'OK  ' : 'FEHL'} ${t}`); return !!b; };
(async () => {
  fs.mkdirSync(AUS, { recursive: true }); const b = await chromium.launch({ executablePath: '/snap/bin/chromium', args: ['--no-sandbox'] });
  const seite = async (w, dil, ruhig) => { const c = await b.newContext({ viewport: { width: w, height: w < 700 ? 844 : 900 }, isMobile: w < 700, hasTouch: w < 700, reducedMotion: ruhig ? 'reduce' : 'no-preference' });
    await c.addInitScript((d) => { localStorage.setItem('kb_dil', d); localStorage.setItem('kapbeni_cookie_consent', JSON.stringify({ v: '1.0', zorunlu: true, analitik: false, pazarlama: false, zaman: new Date().toISOString() })); }, dil);
    const bilder = []; const p = await c.newPage(); p.on('request', (r) => { if (/\/cankartim\//.test(r.url())) bilder.push(r.url().split('/').pop()); });
    p.on('response', (r) => { if (/\/cankartim\//.test(r.url())) pruefe(r.status() < 400 && /image/.test(r.headers()['content-type'] || ''), `Bild ${r.url()} ${r.status()}`); });
    p.on('pageerror', (e) => pruefe(false, `${w} ${dil} JS-Fehler ${e.message}`));
    await p.goto(BASIS + '/', { waitUntil: 'domcontentloaded' }); await p.locator('.ck').waitFor({ timeout: 20000 }); return { c, p, bilder }; };
  const hin = async (p) => { for (let i = 0; i < 3; i++) { await p.evaluate(() => document.querySelector('.ck').scrollIntoView({ block: 'center' })); await p.waitForTimeout(500); } };
  const nr = (p) => p.evaluate(() => [...document.querySelectorAll('.ck-s')].findIndex((e) => e.classList.contains('an')));
  try {
    // 1) alle Themen vermessen
    const mass = async (w, dil) => { const { c, p } = await seite(w, dil, true); await hin(p);
      const m = await p.evaluate(async () => { const k = document.querySelector('.ck'), sec = k.parentElement, aus = [], r = () => k.getBoundingClientRect();
        for (const t of k.querySelectorAll('.ck-tabs button')) { t.click(); const s = k.querySelector('.ck-s.an'), x = s.querySelector('.ck-t'), a = r(), y = x.getBoundingClientRect();
          const text = [...x.children].map((e) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); });
          const ph = s.querySelector('.ck-h').getBoundingClientRect(), lo = k.querySelector('.ck-logo').getBoundingClientRect();
          if (text.some((e) => e.left < a.left || e.right > a.right || (innerWidth >= 700 && (e.right > ph.left || e.top < lo.bottom)))) aus.push(s.querySelector('h3').textContent);
          const n = s.querySelector('.ck-n'); if (n) { const z = n.getBoundingClientRect(); if (z.right > a.right || (innerWidth < 700 && z.right > ph.left + 2)) aus.push('Meldung ' + n.textContent); } }
        const tabs = [...k.querySelectorAll('.ck-tabs button')]; const l = k.querySelector('.ck-tabs').getBoundingClientRect();
        if (tabs.some((t) => t.scrollWidth > t.clientWidth + 1 || t.getBoundingClientRect().right > l.right + 1)) aus.push('Reiter zu breit');
        return { h: Math.round(r().height), aus, platz: !!sec.previousElementSibling && /kb-sec/.test(sec.previousElementSibling.className), danach: sec.nextElementSibling.querySelector('h2')?.textContent, voll: document.documentElement.scrollWidth <= innerWidth + 1, schild: k.querySelector('.ck-r').textContent }; });
      console.log(w, dil, m.h, m.danach, m.schild);
      pruefe(!m.aus.length, `${w} ${dil} passt nicht: ${m.aus.join(' | ')}`); pruefe(m.voll && m.platz, `${w} ${dil} Platz/Breite`); pruefe(m.h <= (w < 350 ? 450 : w < 700 ? 425 : 380), `${w} ${dil} Höhe ${m.h}`);
      await p.evaluate(() => document.querySelectorAll('.ck-tabs button')[10].click()); await p.waitForTimeout(900);
      await p.locator('.ck').screenshot({ path: `${AUS}/ck-${w}-${dil}.jpg`, type: 'jpeg', quality: 80 }); await c.close(); };
    const D = ['tr', 'de', 'en', 'ar', 'ru', 'uk', 'az'];
    await Promise.all(D.map((d) => mass(390, d))); await Promise.all(D.map((d) => mass(1280, d))); await Promise.all([[320, 'de'], [320, 'ru'], [360, 'tr'], [768, 'de'], [768, 'ru'], [1024, 'uk']].map(([w, d]) => mass(w, d)));
    // 2) Bewegung, Pause, Reiter, Link, Bilder erst bei Bedarf
    await Promise.all([390, 1280].map(async (w) => { const { c, p, bilder } = await seite(w, 'tr'); await p.waitForTimeout(1500);
      pruefe(bilder.filter((x) => x !== 'logo.webp').length <= 4, `${w}: Bilder vorab ${bilder.length}`); await p.mouse.move(2, 2); await hin(p);
      pruefe(await nr(p) === 0, `${w}: beginnt mit Thema 1`); await p.screenshot({ path: `${AUS}/ck-seite-${w}.jpg`, type: 'jpeg', quality: 80 });
      await p.waitForFunction(() => document.querySelectorAll('.ck-s')[1].classList.contains('an'), null, { timeout: 9000 }).then(() => pruefe(true, 'wechselt'), () => pruefe(false, `${w}: wechselt nicht`));
      await p.locator('.ck-p').click(); const a = await nr(p); await p.mouse.move(2, 2); await p.waitForTimeout(7500); pruefe(await nr(p) === a && await p.locator('.ck-p').getAttribute('aria-label') === 'Oynat', `${w}: Pause hält`);
      await p.locator('.ck-tabs button').nth(5).click(); pruefe(await nr(p) === 5 && await p.locator('.ck-s[aria-hidden]').count() === 11, `${w}: Reiter`);
      const l = p.locator('.ck-s.an .ck-b'); pruefe(await l.getAttribute('href') === 'https://cankartim.com/' && await l.getAttribute('target') === '_blank' && /sponsored/.test(await l.getAttribute('rel')), `${w}: Link`);
      await c.close(); }));
  } catch (e) { pruefe(false, 'Abbruch ' + e.message); } finally { await b.close(); }
  console.log(f ? `${f} FEHLER` : 'ALLES OK'); process.exit(f ? 1 : 0);
})();
