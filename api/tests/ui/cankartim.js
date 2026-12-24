// 24.12.2026: Cankartım-Werbeslider auf der Startseite (zwischen Kimlik-Band und „Taze ilanlar“), 7 Sprachen, 4 Breiten.
//   node /opt/kapbeni/api/tests/ui/cankartim.js    Fotos /tmp/kp-ui/ck-*.jpg. Ohne Anmeldung, schreibt nichts, ruft cankartim.com nicht auf.
const fs = require('fs'); const { chromium } = require('/opt/_pwtest/node_modules/playwright-core');
const BASIS = process.env.UI_BASIS || 'https://kapbeni.com', AUS = '/tmp/kp-ui'; let f = 0;
// SLIDER=cg prüft stattdessen den Compendus-Security-Slider (unter „Taze ilanlar“)
const K = process.env.SLIDER === 'cg' ? 'cg' : 'ck', CG = K === 'cg', ORT = CG ? '/security/' : '/cankartim/', N = CG ? 6 : 12;
const pruefe = (b, t) => { if (!b) f++; if (!b || process.env.LAUT) console.log(`${b ? 'OK  ' : 'FEHL'} ${t}`); return !!b; };
(async () => {
  fs.mkdirSync(AUS, { recursive: true }); const b = await chromium.launch({ executablePath: '/snap/bin/chromium', args: ['--no-sandbox'] });
  const seite = async (w, dil, ruhig) => { const c = await b.newContext({ viewport: { width: w, height: w < 700 ? 844 : 900 }, isMobile: w < 700, hasTouch: w < 700, reducedMotion: ruhig ? 'reduce' : 'no-preference' });
    await c.addInitScript((d) => { localStorage.setItem('kb_dil', d); localStorage.setItem('kapbeni_cookie_consent', JSON.stringify({ v: '1.0', zorunlu: true, analitik: false, pazarlama: false, zaman: new Date().toISOString() })); }, dil);
    const bilder = []; const p = await c.newPage(); p.on('request', (r) => { if (r.url().includes(ORT)) bilder.push(r.url().split('/').pop()); });
    p.on('response', (r) => { if (r.url().includes(ORT)) pruefe(r.status() < 400 && /image/.test(r.headers()['content-type'] || ''), `Bild ${r.url()} ${r.status()}`); });
    p.on('pageerror', (e) => pruefe(false, `${w} ${dil} JS-Fehler ${e.message}`));
    // Die Security-Werbung hängt am Siegel-Schalter: für die Messung nur in der Antwort einschalten
    if (CG) await c.route('**/api/auth/yapilandirma*', async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...(await a.json()), siegel: { publicId: 'TEST' } } }); });
    await p.goto(BASIS + '/', { waitUntil: 'domcontentloaded' }); await p.locator(`.${K}`).waitFor({ timeout: 20000 }); return { c, p, bilder }; };
  const hin = async (p) => { for (let i = 0; i < (CG ? 7 : 3); i++) { await p.evaluate((K) => document.querySelector('.' + K).scrollIntoView({ block: 'center' }), K); await p.waitForTimeout(500); } };
  const nr = (p) => p.evaluate((K) => [...document.querySelectorAll(`.${K}-s`)].findIndex((e) => e.classList.contains('an')), K);
  try {
    // 1) alle Themen vermessen
    const mass = async (w, dil) => { const { c, p } = await seite(w, dil, true); await hin(p);
      const m = await p.evaluate(async (K) => { const k = document.querySelector('.' + K), sec = k.parentElement, aus = [], r = () => k.getBoundingClientRect();
        for (const t of k.querySelectorAll(`.${K}-tabs button`)) { t.click(); const s = k.querySelector(`.${K}-s.an`), x = s.querySelector(`.${K}-t`), a = r(), y = x.getBoundingClientRect();
          const text = [...x.children].map((e) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); });
          const ph = s.querySelector(K === 'cg' ? '.cg-m' : '.ck-h').getBoundingClientRect(), lo = k.querySelector(`.${K}-logo`).getBoundingClientRect();
          if (text.some((e) => e.left < a.left || e.right > a.right || (innerWidth >= 700 && (e.right > ph.left || e.top < lo.bottom)))) aus.push(s.querySelector('h3').textContent);
          const mr = s.querySelector(`.${K}-m`).getBoundingClientRect(), ch = [...s.querySelectorAll('.cg-chip,.cg-kreis,.cg-orn,.cg-ka')].map((e) => [e, e.getBoundingClientRect()]);
          ch.forEach(([e, z], i) => { if (z.left < mr.left || z.right > mr.right + 1 || e.scrollWidth > e.clientWidth + 1) aus.push('ragt raus ' + e.textContent);
            if (e.className !== 'cg-ka cg-yo') ch.slice(i + 1).forEach(([g, y]) => { if (/chip|kreis|orn/.test(e.className) && z.left < y.right && y.left < z.right && z.top < y.bottom && y.top < z.bottom) aus.push(e.textContent + ' × ' + g.textContent); }); });
          const n = s.querySelector(`.${K}-n`); if (n) { const z = n.getBoundingClientRect(); if (z.right > a.right || (innerWidth < 700 && z.right > ph.left + 2)) aus.push('Meldung ' + n.textContent); } }
        const tabs = [...k.querySelectorAll(`.${K}-tabs button`)]; const l = k.querySelector(`.${K}-tabs`).getBoundingClientRect();
        if (tabs.some((t) => t.scrollWidth > t.clientWidth + 1 || t.getBoundingClientRect().right > l.right + 1)) aus.push('Reiter zu breit');
        return { h: Math.round(r().height), aus, platz: !!sec.previousElementSibling && /kb-sec/.test(sec.previousElementSibling.className), danach: sec.nextElementSibling.querySelector('h2')?.textContent, voll: document.documentElement.scrollWidth <= innerWidth + 1, schild: k.querySelector(`.${K}-r`).textContent }; }, K);
      console.log(w, dil, m.h, m.danach, m.schild);
      pruefe(!m.aus.length, `${w} ${dil} passt nicht: ${m.aus.join(' | ')}`); pruefe(m.voll && m.platz, `${w} ${dil} Platz/Breite`); pruefe(m.h <= (w < 350 ? 450 : w < 700 ? 425 : 380), `${w} ${dil} Höhe ${m.h}`);
      await p.evaluate(([K, i]) => document.querySelectorAll(`.${K}-tabs button`)[i].click(), [K, CG ? 5 : 10]); await p.waitForTimeout(900);
      await p.locator(`.${K}`).screenshot({ path: `${AUS}/${K}-${w}-${dil}.jpg`, type: 'jpeg', quality: 80 }); await c.close(); };
    const D = ['tr', 'de', 'en', 'ar', 'ru', 'uk', 'az'];
    await Promise.all(D.map((d) => mass(390, d))); await Promise.all(D.map((d) => mass(1280, d))); await Promise.all([[320, 'de'], [320, 'ru'], [360, 'tr'], [768, 'de'], [768, 'ru'], [1024, 'uk']].map(([w, d]) => mass(w, d)));
    // 2) Bewegung, Pause, Reiter, Link, Bilder erst bei Bedarf
    await Promise.all([390, 1280].map(async (w) => { const { c, p, bilder } = await seite(w, 'tr'); await p.waitForTimeout(1500);
      pruefe(bilder.filter((x) => x !== 'logo.webp').length <= 4, `${w}: Bilder vorab ${bilder.length}`); await p.mouse.move(2, 2); await hin(p);
      pruefe(await nr(p) === 0, `${w}: beginnt mit Thema 1`); await p.screenshot({ path: `${AUS}/${K}-seite-${w}.jpg`, type: 'jpeg', quality: 80 });
      await p.waitForFunction((K) => document.querySelectorAll(`.${K}-s`)[1].classList.contains('an'), K, { timeout: 9000 }).then(() => pruefe(true, 'wechselt'), () => pruefe(false, `${w}: wechselt nicht`));
      await p.locator(`.${K}-p`).click(); const a = await nr(p); await p.mouse.move(2, 2); await p.waitForTimeout(7500); pruefe(await nr(p) === a && await p.locator(`.${K}-p`).getAttribute('aria-label') === 'Oynat', `${w}: Pause hält`);
      await p.locator(`.${K}-tabs button`).nth(5).click(); pruefe(await nr(p) === 5 && await p.locator(`.${K}-s[aria-hidden]`).count() === N - 1, `${w}: Reiter`);
      const l = p.locator(`.${K}-s.an .${K}-b`); pruefe(await l.getAttribute('href') === (CG ? 'https://security.compendus.com/schnelltest.html?lang=tr' : 'https://cankartim.com/') && await l.getAttribute('target') === '_blank' && /sponsored/.test(await l.getAttribute('rel')), `${w}: Link`);
      await c.close(); }));
  } catch (e) { pruefe(false, 'Abbruch ' + e.message); } finally { await b.close(); }
  console.log(f ? `${f} FEHLER` : 'ALLES OK'); process.exit(f ? 1 : 0);
})();
