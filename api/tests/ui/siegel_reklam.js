// 24.12.2026: Siegel/Security-Slider ausgeblendet, „Reklam“ auf jeder Süper-Karte. Ohne Anmeldung, schreibt nichts. Fotos /tmp/kp-ui/rek-*.jpg
const fs = require('fs'); const { chromium } = require('/opt/_pwtest/node_modules/playwright-core');
const BASIS = process.env.UI_BASIS || 'https://kapbeni.com', AUS = '/tmp/kp-ui'; let f = 0;
const W = { tr: 'Reklam', de: 'Werbung', en: 'Ad', ar: 'إعلان', ru: 'Реклама', uk: 'Реклама', az: 'Reklam' };
const pruefe = (b, t) => { if (!b) { f++; console.log('FEHL ' + t); } };
(async () => {
  fs.mkdirSync(AUS, { recursive: true }); const b = await chromium.launch({ executablePath: '/snap/bin/chromium', args: ['--no-sandbox'] });
  const lauf = async (w, dil) => { const c = await b.newContext({ viewport: { width: w, height: 850 }, reducedMotion: 'reduce' });
    await c.addInitScript((d) => { if (location.protocol === 'about:') return; localStorage.setItem('kb_dil', d); localStorage.setItem('kapbeni_cookie_consent', JSON.stringify({ v: '1.0', zorunlu: true, analitik: false, pazarlama: false, zaman: new Date().toISOString() })); }, dil);
    const p = await c.newPage(); p.on('pageerror', (e) => pruefe(false, `${w} ${dil} JS ${e.message}`));
    p.on('request', (r) => pruefe(!/trusted-security|\/security\//.test(r.url()), `${w} ${dil} lädt ${r.url()}`));
    for (const [n, h] of [['start', '/'], ['kesfet', '/#/arama?q='], ['paketler', '/#/paketler']]) {
      await p.goto('about:blank'); await p.goto(BASIS + h); await p.locator('.kb-badge.sup').first().waitFor({ timeout: 20000 }).catch(() => {}); await p.waitForTimeout(1500);
      if (n === 'start') for (let i = 0; i < 4; i++) { await p.evaluate(() => scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(500); }
      const m = await p.evaluate((wort) => { const karten = [...document.querySelectorAll('.kb-card')], r = { sup: 0, ohne: 0, falsch: 0, enge: [] };
        for (const k of karten) { const s = k.querySelector('.kb-badge.sup'), a = k.querySelector('.kb-badge.rek'); if (!s) { if (a) r.falsch++; continue; } r.sup++;
          if (!a || a.textContent.trim() !== wort) { r.ohne++; continue; } const x = a.getBoundingClientRect(), ph = k.querySelector('.ph').getBoundingClientRect(); if (!x.width) continue;
          if (x.left < ph.left || x.right > ph.right || x.bottom > ph.bottom) r.enge.push('ragt raus');
          for (const e of k.querySelectorAll('.ph .kb-badge:not(.rek),.ph .kb-fav')) { const y = e.getBoundingClientRect(); if (x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom) r.enge.push(e.textContent || 'Herz'); } }
        return { ...r, siegel: document.querySelectorAll('[data-testid="footer-siegel"],[data-testid="siegel-lasche"],[data-testid="security-slider"]').length, breit: document.documentElement.scrollWidth - innerWidth }; }, W[dil]);
      pruefe(m.sup > 0 && !m.ohne && !m.falsch && !m.enge.length && !m.siegel && m.breit <= 0, `${w} ${dil} ${n} ${JSON.stringify(m)}`); if (dil === 'tr') console.log(w, n, m.sup, 'Süper');
      if (['tr', 'ru', 'ar'].includes(dil)) { await p.locator('.kb-card:has(.sup)').first().scrollIntoViewIfNeeded(); await p.screenshot({ path: `${AUS}/rek-${w}-${dil}-${n}.jpg`, type: 'jpeg', quality: 75 }); } }
    await c.close(); };
  try { const L = Object.keys(W); for (let i = 0; i < L.length; i += 3) await Promise.all(L.slice(i, i + 3).flatMap((d) => [lauf(375, d)])); await Promise.all([lauf(1280, 'tr'), lauf(320, 'ru'), lauf(768, 'de')]); }
  catch (e) { pruefe(false, e.message); } finally { await b.close(); }
  console.log(f ? `${f} FEHLER` : 'ALLES OK'); process.exit(f ? 1 : 0);
})();
