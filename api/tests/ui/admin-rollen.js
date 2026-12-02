// ════════════════════════════════════════════════════════════════════════════
//  Oberflächen-Prüfung Stufe C (07, 02.12.2026): Rollen-Sicht, Personel, Log,
//  Dashboard, Riskli İlanlar, Vitrin. Playwright headless auf dem Server.
//    node /opt/kapbeni/api/tests/ui/admin-rollen.js [szenario ...]
//  Anmeldung OHNE Passwort: kurze Sitzung direkt in admin_oturumlar für die
//  Test-Admins (test_verisi) — Token geht nur in localStorage des Testbrowsers.
//  Fotos: /tmp/kp-ui/07-c-<name>-<breite>.jpg
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { chromium } = require('/opt/_pwtest/node_modules/playwright-core');
const { q, pool } = require('../_hilfe');

const BASIS = process.env.ADMIN_BASIS || 'http://127.0.0.1:3002/admin';
const AUS = '/tmp/kp-ui';
const CHROME = fs.readdirSync('/root/.cache/ms-playwright').filter((d) => d.startsWith('chromium_headless_shell'))
  .map((d) => path.join('/root/.cache/ms-playwright', d, 'chrome-linux', 'headless_shell')).find((p) => fs.existsSync(p));
const BREITEN = [{ name: '375', width: 375, height: 812 }, { name: '1280', width: 1280, height: 900 }];
const fehler = [];
const pruefe = (bed, text) => { if (!bed) fehler.push(text); console.log(`${bed ? 'OK  ' : 'FEHL'} ${text}`); };
const EMAIL = { super: 'ui-test-admin@test.kapbeni.com', destek: 'destek-test@test.kapbeni.com', muhasebe: 'muhasebe-test@test.kapbeni.com' };

async function token(rolle) {
  const a = (await q('SELECT * FROM admin_users WHERE lower(email)=$1 AND test_verisi', [EMAIL[rolle]])).rows[0];
  await q('UPDATE admin_users SET aktif=true WHERE id=$1 AND test_verisi', [a.id]);
  const sid = crypto.randomUUID();
  await q(`INSERT INTO admin_oturumlar(id,admin_id,ip,user_agent,bitis) VALUES($1,$2,'127.0.0.1','ui-test',NOW()+interval '15 minutes')`, [sid, a.id]);
  return jwt.sign({ id: a.id, email: a.email, rol: a.rol, kaynak: 'admin', sid }, process.env.JWT_SECRET, { expiresIn: '15m' });
}
async function seite(browser, b, rolle) {
  const ctx = await browser.newContext({ viewport: { width: b.width, height: b.height } });
  const t = await token(rolle);
  await ctx.addInitScript((tk) => { try { localStorage.setItem('admin_token', tk); localStorage.removeItem('kp_kilitli'); } catch {} }, t);
  const page = await ctx.newPage();
  const konsole = [];
  page.on('pageerror', (e) => konsole.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) konsole.push(m.text()); });
  return { ctx, page, konsole };
}
async function oeffne(page, hash) {
  await page.goto(BASIS + hash); await page.waitForSelector('#sidebar', { timeout: 8000 });
  await page.waitForFunction(() => document.querySelectorAll('#sidebar .nav-item[href]').length > 0, null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(900);
}
const menue = (page) => page.$$eval('#sidebar a.nav-item[href]', (a) => a.map((x) => x.getAttribute('href').replace('#/', '')));
const kein_ueberlauf = async (page) => { const r = await page.evaluate(() => { if (document.documentElement.scrollWidth <= window.innerWidth + 1) return null; return [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && !e.closest('[style*=overflow]')).slice(0, 4).map((e) => e.tagName + '.' + e.className + '#' + e.id + ' ' + Math.round(e.getBoundingClientRect().right)).join(' | '); }); if (r) console.log('   Überlauf:', r); return !r; };
const foto = (page, name, b) => page.screenshot({ path: `${AUS}/07-c-${name}-${b.name}.jpg`, type: 'jpeg', quality: 70, fullPage: false });

const SZENARIEN = {
  // Menüs je Rolle (Destek/Muhasebe sehen nur ihre Bereiche)
  async rollen(browser, b) {
    const erwartet = {
      super: { ja: ['dashboard', 'personel', 'log', 'paketler', 'entegrasyonlar', 'kategoriler'], nein: [] },
      destek: { ja: ['dashboard', 'musteriler', 'destektickets', 'riskmesaj', 'riskliilan', 'kimlik'], nein: ['personel', 'log', 'paketler', 'entegrasyonlar', 'kategoriler', 'slider', 'vitrin'] },
      muhasebe: { ja: ['dashboard', 'paketler', 'kuponlar', 'abonelikler', 'log'], nein: ['personel', 'destektickets', 'riskmesaj', 'riskliilan', 'kimlik', 'entegrasyonlar', 'kategoriler'] },
    };
    for (const rolle of Object.keys(erwartet)) {
      const { ctx, page, konsole } = await seite(browser, b, rolle);
      await oeffne(page, '#/dashboard');
      if (b.width < 768) { await page.click('.sb-hamburger'); await page.waitForTimeout(400); }
      const m = await menue(page);
      for (const x of erwartet[rolle].ja) pruefe(m.includes(x), `${b.name} ${rolle}: Menü ${x} sichtbar`);
      for (const x of erwartet[rolle].nein) pruefe(!m.includes(x), `${b.name} ${rolle}: Menü ${x} ausgeblendet`);
      await foto(page, 'sidebar-' + rolle, b);
      if (rolle !== 'super') {
        await page.goto(BASIS + '#/personel'); await page.waitForTimeout(900);
        pruefe(/Yetkiniz yok/.test(await page.locator('#view').innerText()), `${b.name} ${rolle}: #/personel → „Yetkiniz yok“`);
      }
      pruefe(await kein_ueberlauf(page), `${b.name} ${rolle}: kein seitliches Scrollen`);
      pruefe(!konsole.length, `${b.name} ${rolle}: Konsole sauber ${konsole.slice(0, 2).join(' | ')}`);
      await ctx.close();
    }
  },
  async personel(browser, b) {
    const { ctx, page, konsole } = await seite(browser, b, 'super');
    await oeffne(page, '#/personel');
    const t = await page.locator('#view').innerText();
    pruefe(/destek-test@test\.kapbeni\.com/.test(t) && /Yeni personel/.test(t), `${b.name}: Personel-Liste + Formular`);
    await foto(page, 'personel', b);
    await page.goto(BASIS + '#/roller'); await page.waitForTimeout(1000);
    pruefe(await page.locator('table.rol-matris input[type=checkbox]').count() > 100, `${b.name}: Rollen-Matrix mit Häkchen`);
    pruefe(await page.locator('table.rol-matris input[data-rol][disabled]').count() >= 45, `${b.name}: Süper-Admin-Spalte gesperrt`);
    await foto(page, 'roller', b);
    await page.goto(BASIS + '#/log'); await page.waitForTimeout(1200);
    pruefe(await page.locator('#lg-modul').count() === 1 && await page.locator('#view table tbody tr').count() > 0, `${b.name}: İşlem Günlüğü mit Filtern und Einträgen`);
    await page.selectOption('#lg-modul', 'personel'); await page.click('text=Filtrele'); await page.waitForTimeout(1000);
    pruefe(/modul=personel/.test(page.url()), `${b.name}: Filter in der Adresse`);
    await foto(page, 'log', b);
    pruefe(await kein_ueberlauf(page) || b.width < 768, `${b.name}: Seite ohne waagerechtes Scrollen (Tabelle scrollt in der Karte)`);
    pruefe(!konsole.length, `${b.name}: Konsole sauber ${konsole.slice(0, 2).join(' | ')}`);
    await ctx.close();
  },
  // Stufe C2: KPI-Dashboard, Riskli İlanlar, Kimlik, Akte-Hinweise
  async kontrol(browser, b) {
    for (const rolle of ['super', 'muhasebe']) {
      const { ctx, page, konsole } = await seite(browser, b, rolle);
      await oeffne(page, '#/dashboard?gun=30');
      await page.waitForSelector('.kpi-grid', { timeout: 8000 }).catch(() => {});
      const t = await page.locator('#view').innerText();
      pruefe(await page.locator('.kpi-grid .stat-card').count() >= (rolle === 'super' ? 6 : 2), `${b.name} ${rolle}: KPI-Kacheln`);
      if (rolle === 'super') pruefe(/En çok aranan/.test(t) && /Sonuçsuz aramalar/.test(t), `${b.name}: Suchbegriffe im Dashboard`);
      else pruefe(!/En çok aranan/.test(t) && !/Riskli ilan/.test(t), `${b.name} muhasebe: keine İlan-/Suchkacheln`);
      await foto(page, 'dashboard-' + rolle, b);
      pruefe(await kein_ueberlauf(page), `${b.name} ${rolle}: Dashboard ohne seitliches Scrollen`);
      pruefe(!konsole.length, `${b.name} ${rolle}: Konsole sauber ${konsole.slice(0, 2).join(' | ')}`);
      await ctx.close();
    }
    const { ctx, page, konsole } = await seite(browser, b, 'destek');
    await oeffne(page, '#/ilanonay');
    await page.waitForTimeout(600);
    pruefe(page.url().includes('#/riskliilan'), `${b.name}: #/ilanonay → #/riskliilan`);
    const t = await page.locator('#view').innerText();
    pruefe(/İşaretli ilanlar/.test(t) && /ön onay olmadan/.test(t), `${b.name}: Riskli İlanlar mit Erklärung`);
    await foto(page, 'riskli', b);
    pruefe(await kein_ueberlauf(page), `${b.name}: Riskli ohne seitliches Scrollen`);
    await page.goto(BASIS + '#/kimlik'); await page.waitForTimeout(1000);
    const k = await page.locator('#view').innerText();
    pruefe(/T.C. kayıtlı/.test(k) && /NVİ sorgusu henüz bağlı değil/.test(k) && !/[0-9a-f]{64}/.test(k), `${b.name}: Kimlik-Übersicht nur Maske`);
    await foto(page, 'kimlik', b);
    await page.goto(BASIS + '#/musteri/KP-2026-0000065/notlar'); await page.waitForTimeout(1400);
    const a = await page.locator('#view').innerText();
    pruefe(/T.C.:/.test(a) && /Müşteriye giden bildirimler/.test(a), `${b.name}: Akte mit T.C.-Maske und Bildirim-Verlauf`);
    pruefe(await page.locator('#akte-uyari').count() === 0, `${b.name}: Destek ohne „Bildirim gönder“ (nur oku)`);
    await foto(page, 'akte', b);
    pruefe(!konsole.length, `${b.name} destek: Konsole sauber ${konsole.slice(0, 2).join(' | ')}`);
    await ctx.close();
  },
  // Stufe C3: Vitrin/Slider-Seite (Beschreibung, Liste, Formular mit Vorschau, Begriffswarnung), Yeni-Schalter
  async vitrin(browser, b) {
    const { ctx, page, konsole } = await seite(browser, b, 'super');
    await oeffne(page, '#/slider');
    await page.waitForTimeout(800);
    pruefe(page.url().includes('#/vitrin'), `${b.name}: #/slider → #/vitrin`);
    const t = await page.locator('#view').innerText();
    pruefe(/Vitrin nedir?/.test(t) && /ana sayfanın en üstündeki/i.test(t), `${b.name}: Beschreibung sichtbar`);
    pruefe(await page.locator('.vt-zeile').count() >= 8 && (t.match(/ÖRNEK/g) || []).length >= 5, `${b.name}: Slides inkl. 5 Örnek`);
    pruefe(/Yasaklı ifade/.test(t) && /Kapalı/.test(t), `${b.name}: abgeschaltete Regelverstöße markiert`);
    await foto(page, 'vitrin-liste', b);
    await page.click('#vt-yeni'); await page.waitForTimeout(400);
    await page.fill('#vt-baslik', 'Taksitle güvenli alışveriş'); await page.waitForTimeout(200);
    pruefe(/kullanılamaz/.test(await page.locator('#vt-uyari').innerText()), `${b.name}: Warnung bei verbotenem Begriff`);
    await page.fill('#vt-baslik', 'Bahar temizliği: fazlalıkları ilana koy'); await page.fill('#vt-alt', 'Kullanmadığın eşyalar başkasının işine yarar.');
    await page.selectOption('#vt-link', '/kategori/ev-yasam'); await page.waitForTimeout(300);
    pruefe(await page.locator('#vt-canli .vt-on.d').count() === 1 && await page.locator('#vt-canli .vt-on.m').count() === 1, `${b.name}: Vorschau Desktop + Handy`);
    pruefe(/Bahar temizliği/.test(await page.locator('#vt-canli').innerText()) && !(await page.locator('#vt-uyari').innerText()), `${b.name}: Live-Vorschau ohne Warnung`);
    await page.locator('#vt-form').scrollIntoViewIfNeeded();
    await foto(page, 'vitrin-form', b);
    pruefe(await kein_ueberlauf(page), `${b.name}: Vitrin ohne seitliches Scrollen`);
    await page.goto(BASIS + '#/kategoriler'); await page.waitForTimeout(1200);
    pruefe(await page.locator('.kat-yeni').count() >= 15 && await page.locator('.kat-yeni:checked').count() >= 3, `${b.name}: Yeni-Schalter in Kategoriler`);
    await foto(page, 'kategoriler-yeni', b);
    pruefe(!konsole.length, `${b.name}: Konsole sauber ${konsole.slice(0, 2).join(' | ')}`);
    await ctx.close();
    const m = await seite(browser, b, 'muhasebe');
    await oeffne(m.page, '#/vitrin'); await m.page.waitForTimeout(600);
    pruefe(/Yetkiniz yok/.test(await m.page.locator('#view').innerText()), `${b.name} muhasebe: #/vitrin → „Yetkiniz yok“`);
    await m.ctx.close();
  },
};

(async () => {
  fs.mkdirSync(AUS, { recursive: true });
  const wahl = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SZENARIEN);
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    for (const s of wahl) for (const b of BREITEN) { console.log(`── ${s} @ ${b.name}`); await SZENARIEN[s](browser, b); }
  } catch (e) { fehler.push('Abbruch: ' + e.message); console.log('FEHL Abbruch', e.message); }
  finally {
    await browser.close();
    await q(`UPDATE admin_oturumlar SET kapandi_at=NOW() WHERE kapandi_at IS NULL AND user_agent='ui-test'`);
    await q('UPDATE admin_users SET aktif=false WHERE test_verisi');
    await pool.end();
  }
  console.log(fehler.length ? `\n${fehler.length} FEHLER` : '\nALLES OK');
  process.exitCode = fehler.length ? 1 : 0;
})();
module.exports = { SZENARIEN, seite, oeffne, foto, pruefe, kein_ueberlauf };
