// ════════════════════════════════════════════════════════════════════════════
//  E2E 1 – Kunde (09, 02.12.2026). Kompletter Kundenablauf auf kapbeni.com wie ein Mensch:
//  Kayıt Bireysel + Kurumsal über die Maske (auch Fehlerfälle), Login/Logout, Şifremi unuttum,
//  T.C. nachtragen (nur Negativfall), İlan ver mit Fotos (Emlak, Kiralama, Fabrika, Araba,
//  Telefon), Düzenle, Pasif/Arşiv/Yeniden, Favori, Mesaj (Warnhinweis), Teklif, Satıldı mit
//  Käufer, Değerlendirme beidseitig + Yanıt, Şikayet, Engelle, Satıcı-Profil, Hesabım-Seiten.
//    UI_BASIS=https://kapbeni.com node /opt/kapbeni/api/tests/ui/e2e1_kunde.js [schritt …]
//  Schritte: kayit giris tc ilan duzenle aktion profil hesabim sifre liste
//  Konten: K1 Bireysel + K2 Kurumsal werden über die Maske angelegt (@test.kapbeni.com ⇒
//  test_verisi), K3 (ohne T.C.) direkt in der DB, Käuferin = Elif (78, Login über die Maske).
//  Passwörter nur in /root/kp-e2e1-konten.json bzw. /root/kp-e2e-testkunde.txt (0600), werden nie
//  ausgegeben. Nie ein Token für users.id=1. Es wird NICHT aufgeräumt: E2E 2 (Admin) prüft die
//  angelegten Daten (Liste: Schritt „liste“) und räumt danach auf.
//  Zustand /tmp/kp-e2e1-state.json, Sitzungen /tmp/kp-e2e1-<wer>.json, Fotos /tmp/kp-ui/09-e2e1-*.jpg
// ════════════════════════════════════════════════════════════════════════════
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { chromium } = require('/opt/_pwtest/node_modules/playwright-core');
const sharp = require('/opt/kapbeni/api/node_modules/sharp');
const { q, pool, tokenFuer, api, testTc } = require('../_hilfe');
const { vknGecerli } = require('../../src/lib/dogrula');

const BASIS = process.env.UI_BASIS || 'https://kapbeni.com';
const AUS = '/tmp/kp-ui';
const MEDIEN = '/tmp/kp-e2e1-media';
const ZUSTAND = '/tmp/kp-e2e1-state.json';
const KONTEN = '/root/kp-e2e1-konten.json';
const CHROME = fs.readdirSync('/root/.cache/ms-playwright').filter((d) => d.startsWith('chromium_headless_shell'))
  .map((d) => path.join('/root/.cache/ms-playwright', d, 'chrome-linux', 'headless_shell')).find((p) => fs.existsSync(p));
const D = { width: 1280, height: 900, n: '1280', mobil: false };
const M = { width: 375, height: 812, n: '375', mobil: true };
const ELIF_MAIL = 'elif.koc@test.kapbeni.com';

const fehler = [];
const pruefe = (bed, text) => { if (!bed) fehler.push(text); console.log(`${bed ? 'OK  ' : 'FEHL'} ${text}`); return !!bed; };
const st = fs.existsSync(ZUSTAND) ? JSON.parse(fs.readFileSync(ZUSTAND, 'utf8')) : { start: new Date().toISOString(), ilanlar: {}, ids: {} };
const speichern = () => fs.writeFileSync(ZUSTAND, JSON.stringify(st, null, 1));
const konten = () => (fs.existsSync(KONTEN) ? JSON.parse(fs.readFileSync(KONTEN, 'utf8')) : {});
const kontenSchreiben = (k) => fs.writeFileSync(KONTEN, JSON.stringify(k), { mode: 0o600 });
const elifPw = () => fs.readFileSync('/root/kp-e2e-testkunde.txt', 'utf8').trim().split('\t')[1];
const neuesPw = () => 'Kb' + crypto.randomBytes(10).toString('base64url') + '9x';
const merke = (art, id) => { st.ids[art] = st.ids[art] || []; if (id && !st.ids[art].includes(id)) st.ids[art].push(id); speichern(); };

let browser;
const konsole = [];
async function kontext(vp, wer) {
  const sitz = wer && fs.existsSync(`/tmp/kp-e2e1-${wer}.json`) ? `/tmp/kp-e2e1-${wer}.json` : undefined;
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, locale: 'tr-TR', storageState: sitz, isMobile: vp.mobil, hasTouch: vp.mobil });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('kapbeni_cookie_consent', JSON.stringify({ v: '1.0', zorunlu: true, analitik: false, pazarlama: false, zaman: new Date().toISOString() })) } catch {}
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => konsole.push(`${vp.n} ${e.message}`));
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  return { ctx, page };
}
async function tokenKontext(vp, userId) {
  const t = await tokenFuer(userId);
  const r = await kontext(vp);
  await r.ctx.addInitScript((tok) => { try { localStorage.setItem('sg_token', tok) } catch {} }, t);
  return r;
}
const oeffne = async (page, url, warte = 2500) => { await page.goto('about:blank'); await page.goto(url, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(warte); };
const foto = (page, name) => page.screenshot({ path: `${AUS}/09-e2e1-${name}.jpg`, type: 'jpeg', quality: 78 }).catch(() => {});
const ueberlauf = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const sheetZu = async (page) => { const k = page.locator('.kb-sheet button.kb-btn-red', { hasText: 'Kapat' }); if (await k.count()) await k.first().click(); await page.waitForTimeout(400); };
const sichtbar = (loc) => loc.first().isVisible().catch(() => false);
async function textAus(page, n = 500) { return ((await page.locator('body').innerText().catch(() => '')) || '').replace(/\s+/g, ' ').slice(0, n); }
async function turnstile(page) {
  await page.waitForFunction(() => { const i = document.querySelector('input[name="cf-turnstile-response"]'); return !i || !!i.value; }, null, { timeout: 15000 }).catch(() => {});
}

// ── Anmeldefenster öffnen (Desktop: Knopf „Giriş“, Handy: Menü) ──
async function authOeffnen(page, vp) {
  if (!vp.mobil) await page.locator('button:visible', { hasText: /^Giriş$/ }).first().click();
  else { await page.locator('button[aria-label="Menü"]:visible').first().click(); await page.waitForTimeout(400); await page.locator('button:visible', { hasText: /Giriş yap/ }).first().click(); }
  await page.waitForSelector('[role="dialog"][aria-modal="true"] .kb-au', { timeout: 8000 });
}
async function einloggen(page, vp, mail, pw, wer) {
  await oeffne(page, BASIS + '/#/');
  await authOeffnen(page, vp);
  await page.fill('#au_l_mail', mail);
  await page.fill('#au_l_sifre', pw);
  await turnstile(page);
  await page.click('.kb-au-go');
  const zu = await page.waitForSelector('[data-testid="giris-karte"]', { state: 'detached', timeout: 12000 }).then(() => true).catch(() => false);
  if (zu && wer) await page.context().storageState({ path: `/tmp/kp-e2e1-${wer}.json` });
  if (zu && wer) fs.chmodSync(`/tmp/kp-e2e1-${wer}.json`, 0o600);
  return zu;
}

// ── Testfotos (selbst erzeugt, klar als Test beschriftet) ──
async function testfotos(art) {
  fs.mkdirSync(MEDIEN, { recursive: true });
  const farben = { emlak: ['#2e7d32', '#a5d6a7'], kiralama: ['#1565c0', '#90caf9'], fabrika: ['#6d4c41', '#d7ccc8'], araba: ['#37474f', '#b0bec5'], telefon: ['#4a148c', '#ce93d8'], ek: ['#bf360c', '#ffccbc'] };
  const [a, b] = farben[art] || farben.ek;
  const out = [];
  for (let n = 1; n <= 2; n++) {
    const f = `${MEDIEN}/${art}-${n}.jpg`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><defs><linearGradient id="g" x1="0" y1="0" x2="${n}" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
      <rect width="1200" height="900" fill="url(#g)"/>${Array.from({ length: 12 }, (_, i) => `<circle cx="${(i * 97 * n + 60) % 1200}" cy="${(i * 173 + n * 41) % 900}" r="${30 + ((i * 13 * n) % 70)}" fill="#fff" opacity="0.18"/>`).join('')}
      <text x="600" y="430" font-size="86" font-family="sans-serif" fill="#fff" text-anchor="middle">ÖRNEK FOTO</text>
      <text x="600" y="530" font-size="48" font-family="sans-serif" fill="#fff" text-anchor="middle">TEST E2E1 · ${art} · ${n}</text></svg>`;
    await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toFile(f);
    out.push(f);
  }
  return out;
}

// ── İlan ver: Maske Schritt für Schritt, unbekannte Pflichtfelder generisch füllen ──
async function pflichtFuellen(page, spec) {
  const liste = await page.locator('.iv-f.bad').evaluateAll((els) => els.map((e) => e.getAttribute('data-f') || ''));
  const n = liste.length;
  console.log('    Pflicht offen:', liste.join(','));
  for (const f of liste) {
    if (!f) continue;
    const b = page.locator(`.iv-f[data-f="${f}"]`).first();
    if (await b.locator('.iv-whl').count()) await b.locator('[role="option"]').nth(4).click();
    else if (await b.locator('.iv-ch').count()) await b.locator('.iv-ch').first().click();
    else if (f === 'il') { const inp = b.locator('input').first(); await inp.fill('İstanbul'); await page.waitForTimeout(500); await inp.press('ArrowDown'); await inp.press('Enter'); await page.waitForTimeout(300); }
    else if (await b.locator('textarea').count()) await b.locator('textarea').first().fill(spec.aciklama);
    else if (await b.locator('input[inputmode="numeric"]').count()) await b.locator('input').first().fill(f === 'fiyat' ? String(spec.fiyat) : '120');
    else if (await b.locator('input').count()) { const inp = b.locator('input').first(); await inp.fill(f === 'baslik' ? spec.titel : 'Diğer'); await inp.press('Tab'); }
  }
  return n;
}
async function weiter(page, spec) {
  for (let r = 0; r < 6; r++) {
    const vor = await page.locator('.iv-act small').innerText().catch(() => '');
    await page.locator('.iv-act button.kb-btn-red').click();
    await page.waitForTimeout(700);
    const nach = await page.locator('.iv-act small').innerText().catch(() => '');
    if (nach !== vor) return true;
    if (!await pflichtFuellen(page, spec)) return false;
  }
  return false;
}
async function ilanVer(page, vp, spec, name) {
  await oeffne(page, BASIS + '/#/');
  await page.locator('button:visible', { hasText: /İlan ver/ }).first().click();
  await page.waitForSelector('.kb-ivm .iv-kt button', { timeout: 10000 });
  await page.locator('.iv-kt button', { hasText: spec.kat }).first().click();
  await page.waitForTimeout(500);
  if (await page.locator('.iv-kgi > button').count()) {
    const g = spec.gruppe ? page.locator('.iv-kgi > button', { hasText: spec.gruppe }) : page.locator('.iv-kgi > button');
    await g.first().click();
  }
  await page.waitForSelector('#iv_baslik', { timeout: 8000 });
  await page.fill('#iv_baslik', spec.titel);
  await page.fill('#iv_aciklama', spec.aciklama);
  if (spec.durum) await page.locator('[aria-label="Durum"] .iv-ch', { hasText: spec.durum }).first().click().catch(() => {});
  await foto(page, `${name}-schritt2-${vp.n}`);
  if (!pruefe(await weiter(page, spec), `${vp.n}: ${spec.kat} Schritt 2 → 3`)) { console.log('   ', await textAus(page, 300)); return null; }
  await page.locator('input[type="file"][accept^="image/"]').setInputFiles(await testfotos(name));
  await page.waitForTimeout(1200);
  pruefe(await page.locator('.iv-ph img, .iv-ph').count() >= 2, `${vp.n}: ${spec.kat} 2 Fotos in der Maske`);
  if (!pruefe(await weiter(page, spec), `${vp.n}: ${spec.kat} Schritt 3 → 4`)) return null;
  if (await page.locator('#iv_fiyat').count()) await page.fill('#iv_fiyat', String(spec.fiyat));
  const seg = page.locator('[aria-label="Fiyat türü"] button', { hasText: spec.pazarlik ? 'Pazarlık payı var' : 'Sabit fiyat' });
  if (await seg.count()) await seg.click();
  const elden = page.locator('[aria-label="Teslim şekli"] button', { hasText: 'Elden teslim' });
  if (await elden.count() && (await elden.getAttribute('aria-checked')) !== 'true') await elden.click();
  await foto(page, `${name}-fiyat-${vp.n}`);
  if (!pruefe(await weiter(page, spec), `${vp.n}: ${spec.kat} Schritt 4 → 5`)) return null;
  for (const cb of await page.locator('.kb-ivm input[type="checkbox"]').all()) if (!await cb.isChecked()) await cb.check();
  await foto(page, `${name}-yayinla-${vp.n}`);
  await page.locator('.iv-act button.kb-btn-red').click();
  const ok = await page.waitForSelector('text=İlanı gör', { timeout: 30000 }).then(() => true).catch(() => false);
  await foto(page, `${name}-erfolg-${vp.n}`);
  if (!pruefe(ok, `${vp.n}: ${spec.kat} veröffentlicht (Erfolgsseite)`)) { console.log('   ', await textAus(page, 400)); return null; }
  const r = (await q('SELECT i.id, i.uuid, i.ilan_durum, i.test_verisi, i.pazarlik, i.ai_score, (SELECT count(*) FROM ilan_fotograflar f WHERE f.ilan_id=i.id)::int foto FROM ilanlar i WHERE i.baslik=$1 ORDER BY i.id DESC LIMIT 1', [spec.titel])).rows[0];
  pruefe(r && r.foto === 2 && r.test_verisi, `${spec.kat}: DB id=${r?.id} durum=${r?.ilan_durum} ki=${r?.ai_score} foto=${r?.foto} test_verisi=${r?.test_verisi}`);
  if (r) merke('ilanlar', r.id);
  return r;
}

// ════════════════════════════════════════════════════════════════════════════
const SCHRITTE = {
  // ── Kayıt Bireysel (1280) und Kurumsal (375), jeweils mit Fehlerfällen ──
  async kayit() {
    const k = konten();
    const ts = Date.now().toString().slice(-7);
    // Bireysel
    {
      const { ctx, page } = await kontext(D);
      await oeffne(page, BASIS + '/#/');
      await authOeffnen(page, D);
      await page.locator('[role="tab"]', { hasText: 'Bireysel' }).click();
      await page.click('.kb-au-go');
      await page.waitForTimeout(400);
      pruefe(await page.locator('.kb-f.bad').count() >= 5, `Bireysel leer: Pflichtfelder rot (${await page.locator('.kb-f.bad').count()})`);
      await foto(page, 'kayit-bireysel-leer-1280');
      const mail = `e2e1.bireysel.${ts}@test.kapbeni.com`, pw = neuesPw();
      await page.fill('#au_ad', 'Test E2E1'); await page.fill('#au_soyad', 'Bireysel');
      await page.fill('#au_mail', mail); await page.fill('#au_sifre', pw);
      await page.fill('#au_tc', '12345678901'); await page.selectOption('#au_yil', '1990');
      await page.locator('.kb-chk input').check();
      await page.click('.kb-au-go'); await page.waitForTimeout(400);
      const h = await page.locator('.kb-au-hata').innerText().catch(() => '');
      pruefe(/T\.C\.|kimlik/i.test(h), `Bireysel falsche T.C.-Prüfziffer abgewiesen: „${h.slice(0, 60)}“`);
      await foto(page, 'kayit-bireysel-tc-falsch-1280');
      await page.fill('#au_tc', testTc(Number(ts) + 11));
      await turnstile(page);
      await page.click('.kb-au-go');
      const zu = await page.waitForSelector('[data-testid="kayit-karte"]', { state: 'detached', timeout: 15000 }).then(() => true).catch(() => false);
      pruefe(zu, 'Bireysel: Konto angelegt, Fenster zu (angemeldet)');
      if (!zu) console.log('   ', await page.locator('.kb-au-hata').innerText().catch(() => ''));
      const u = (await q('SELECT id, uuid, test_verisi, hesap_tipi, tc_maske, tc_dogrulama_durumu FROM users WHERE email=$1', [mail])).rows[0];
      pruefe(u && u.test_verisi && u.tc_maske, `Bireysel DB: id=${u?.id} test_verisi=${u?.test_verisi} tc=${u?.tc_dogrulama_durumu}`);
      if (u) { k.k1 = { email: mail, pw }; kontenSchreiben(k); st.k1 = { id: u.id, uuid: u.uuid, email: mail }; merke('users', u.id); }
      await ctx.storageState({ path: '/tmp/kp-e2e1-k1.json' });
      await foto(page, 'kayit-bireysel-fertig-1280');
      await ctx.close();
    }
    // Kurumsal (Şirket) mit allen Kayıtlı-satıcı-Angaben
    {
      const { ctx, page } = await kontext(M);
      await oeffne(page, BASIS + '/#/');
      await authOeffnen(page, M);
      await page.locator('[role="tab"]', { hasText: 'Kurumsal' }).click();
      await page.click('.kb-au-go'); await page.waitForTimeout(400);
      pruefe(await page.locator('.kb-f.bad').count() >= 8, `Kurumsal leer: Pflichtfelder rot (${await page.locator('.kb-f.bad').count()})`);
      await foto(page, 'kayit-kurumsal-leer-375');
      const mail = `e2e1.kurumsal.${ts}@test.kapbeni.com`, pw = neuesPw();
      let vkn = ''; for (let i = 0; i < 1000 && !vkn; i++) { const b = '9' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'); for (let d = 0; d < 10; d++) if (vknGecerli(b + d)) { vkn = b + d; break; } }
      await page.selectOption('#au_tur', 'sirket');
      await page.fill('#au_firma', 'Test E2E1 Örnek Ticaret Ltd. Şti.');
      await page.fill('#au_vkn', '1234567891');
      await page.fill('#au_vd', 'Kadıköy');
      await page.fill('#au_adres', 'Test Mah. Örnek Cad. No:1 Kadıköy / İstanbul');
      await page.fill('#au_istel', `0216 ${ts.slice(0, 3)} ${ts.slice(3, 5)} ${ts.slice(5, 7)}`);
      await page.fill('#au_yetkili', 'Test Yetkili Kişi');
      await page.fill('#au_tc', testTc(Number(ts) + 22)); await page.selectOption('#au_yil', '1985');
      await page.fill('#au_mail', mail);
      await page.locator('.kb-au-ek summary').click();
      await page.fill('#au_sicil', 'TEST-E2E1-' + ts);
      await page.fill('#au_oda', 'İstanbul Ticaret Odası (test)');
      await page.fill('#au_kep', 'yanlis@ornek.com');
      await page.fill('#au_sifre', pw);
      await page.locator('.kb-chk input').check();
      await page.click('.kb-au-go'); await page.waitForTimeout(400);
      let h = await page.locator('.kb-au-hata').innerText().catch(() => '');
      pruefe(/Vergi|VKN/i.test(h), `Kurumsal falsche VKN abgewiesen: „${h.slice(0, 60)}“`);
      await foto(page, 'kayit-kurumsal-vkn-falsch-375');
      await page.fill('#au_vkn', vkn);
      await page.click('.kb-au-go'); await page.waitForTimeout(400);
      h = await page.locator('.kb-au-hata').innerText().catch(() => '');
      pruefe(/KEP/i.test(h), `Kurumsal KEP ohne .kep.tr abgewiesen: „${h.slice(0, 50)}“`);
      await page.fill('#au_kep', '');
      await turnstile(page);
      await page.click('.kb-au-go');
      const zu = await page.waitForSelector('[data-testid="kayit-karte"]', { state: 'detached', timeout: 15000 }).then(() => true).catch(() => false);
      pruefe(zu, 'Kurumsal: Konto angelegt, Fenster zu');
      if (!zu) console.log('   ', await page.locator('.kb-au-hata').innerText().catch(() => ''));
      const u = (await q('SELECT id, uuid, test_verisi, hesap_tipi, kayitli_satici, isletme_eposta, ticaret_sicil_no FROM users WHERE email=$1', [mail])).rows[0];
      pruefe(u && u.test_verisi && u.hesap_tipi === 'kurumsal', `Kurumsal DB: id=${u?.id} tip=${u?.hesap_tipi} test=${u?.test_verisi}`);
      pruefe(u && u.kayitli_satici, `Kurumsal mit allen Pflichtangaben = „Kayıtlı satıcı“ (${u?.kayitli_satici}, isletme_eposta=${u?.isletme_eposta ? 'ja' : 'nein'})`);
      if (u) { k.k2 = { email: mail, pw }; kontenSchreiben(k); st.k2 = { id: u.id, uuid: u.uuid, email: mail }; merke('users', u.id); }
      await ctx.storageState({ path: '/tmp/kp-e2e1-k2.json' });
      await foto(page, 'kayit-kurumsal-fertig-375');
      await ctx.close();
    }
    // K3: Konto ohne T.C. (nur für den Negativfall „T.C. nachtragen“), direkt in der DB
    if (!st.k3) {
      const r = (await q(`INSERT INTO users(email, password_hash, ad, soyad, test_verisi) VALUES($1,'!kein-login',$2,$3,true) RETURNING id, uuid`,
        [`e2e1.tcsiz.${ts}@test.kapbeni.com`, 'Test E2E1', 'T.C.siz'])).rows[0];
      st.k3 = { id: r.id, uuid: r.uuid }; merke('users', r.id);
    }
    speichern();
  },

  // ── Login/Logout über die Maske (falsches Passwort, Elif als Käuferin) ──
  async giris() {
    const k = konten();
    for (const vp of [M, D]) {
      const { ctx, page } = await kontext(vp);
      await oeffne(page, BASIS + '/#/');
      await authOeffnen(page, vp);
      await page.fill('#au_l_mail', k.k1.email); await page.fill('#au_l_sifre', 'falsch-' + neuesPw());
      await turnstile(page); await page.click('.kb-au-go'); await page.waitForTimeout(1500);
      const h = await page.locator('.kb-au-hata').innerText().catch(() => '');
      pruefe(h === 'E-posta veya şifre hatalı.', `${vp.n}: falsches Passwort → „${h}“`);
      await page.fill('#au_l_mail', 'gibtsnicht.' + Date.now() + '@test.kapbeni.com');
      await turnstile(page); await page.click('.kb-au-go'); await page.waitForTimeout(1500);
      const h2 = await page.locator('.kb-au-hata').innerText().catch(() => '');
      pruefe(h2 === h, `${vp.n}: unbekannte E-Mail → gleiche Meldung (keine Konto-Erkundung)`);
      await foto(page, `giris-hata-${vp.n}`);
      await ctx.close();
    }
    for (const [wer, mail, pw, vp] of [['k1', k.k1.email, k.k1.pw, M], ['k2', k.k2.email, k.k2.pw, D], ['elif', ELIF_MAIL, elifPw(), M]]) {
      const { ctx, page } = await kontext(vp);
      pruefe(await einloggen(page, vp, mail, pw, wer), `${vp.n}: Login ${wer} über die Maske`);
      await foto(page, `giris-ok-${wer}-${vp.n}`);
      await ctx.close();
    }
    // Logout (Desktop + Handy) mit eigener Sitzung von K2
    for (const vp of [D, M]) {
      const { ctx, page } = await kontext(vp, 'k2');
      await oeffne(page, BASIS + '/#/panel/genel');
      const knopf = page.locator('button:visible', { hasText: /Çıkış/ });
      if (!await knopf.count() && vp.mobil) await page.locator('button[aria-label="Menü"]:visible').first().click().catch(() => {});
      await page.waitForTimeout(400);
      const k2 = page.locator('button:visible', { hasText: /Çıkış/ });
      pruefe(await k2.count() > 0, `${vp.n}: Çıkış-Knopf vorhanden`);
      if (await k2.count()) {
        await k2.first().click(); await page.waitForTimeout(800);
        const bestaet = page.locator('[role="dialog"] button:visible', { hasText: /Çıkış/ });
        if (await bestaet.count()) await bestaet.last().click();
        await page.waitForTimeout(1500);
        pruefe(!(await page.evaluate(() => localStorage.getItem('sg_token'))), `${vp.n}: Logout entfernt den Token`);
        await foto(page, `logout-${vp.n}`);
      }
      await ctx.close();
    }
    // K2 neu anmelden (Logout hat nur den Browser-Token entfernt)
    { const { ctx, page } = await kontext(D); await einloggen(page, D, k.k2.email, k.k2.pw, 'k2'); await ctx.close(); }
  },

  // ── T.C. nachtragen: nur Negativfall (falsche Prüfziffer), Konto K3 ohne T.C. ──
  async tc() {
    for (const vp of [M, D]) {
      const { ctx, page } = await tokenKontext(vp, st.k3.id);
      await oeffne(page, BASIS + '/#/panel/kimlik', 3000);
      const ekle = page.locator('button:visible', { hasText: /^Ekle$/ });
      if (await ekle.count()) await ekle.first().click();
      await page.fill('#kk_tc', '12345678901').catch(() => {});
      const yil = page.locator('select:visible').first();
      if (await yil.count()) await yil.selectOption({ index: 10 }).catch(() => {});
      await page.locator('button:visible', { hasText: /^Kaydet$/ }).first().click().catch(() => {});
      await page.waitForTimeout(1200);
      const t = await textAus(page, 4000);
      pruefe(/geçerli değil|geçersiz|hatalı/i.test(t), `${vp.n}: falsche T.C. beim Nachtragen abgewiesen`);
      const u = (await q('SELECT tc_maske, tc_dogrulama_durumu FROM users WHERE id=$1', [st.k3.id])).rows[0];
      pruefe(!u.tc_maske, `${vp.n}: keine T.C. gespeichert (${u.tc_dogrulama_durumu})`);
      await foto(page, `tc-falsch-${vp.n}`);
      // İlan ver ohne T.C.: Schritt 5 verlangt die T.C.
      await ctx.close();
    }
  },

  // ── İlan ver mit Fotos in fünf Bereichen ──
  async ilan() {
    const SPEC = {
      emlak: { kat: 'Emlak', titel: 'Örnek: Satılık 2+1 daire Kadıköy (test E2E1)', aciklama: 'Kadıköy merkezde 2+1 daire, 95 m², doğalgaz kombi, asansörlü binada 3. kat. Metroya yürüme mesafesinde. Örnek ilan, test hesabı.', fiyat: 4750000, pazarlik: false, wer: 'k1', vp: M },
      kiralama: { kat: 'Kiralama', titel: 'Örnek: Kiralık karavan günlük (test E2E1)', aciklama: '4 kişilik çekme karavan, mutfak ve buzdolabı dahil. Hafta sonu ve tatil için günlük kiralanır. Örnek ilan, test hesabı.', fiyat: 2500, pazarlik: false, wer: 'k1', vp: D },
      telefon: { kat: /Telefon/, titel: 'Örnek: iPhone 13 128 GB temiz (test E2E1)', aciklama: 'iPhone 13, 128 GB, gece yarısı rengi. Ekranda çizik yok, pil sağlığı %88. Kutusu ve faturası mevcut. Örnek ilan, test hesabı.', fiyat: 21500, pazarlik: true, durum: 'Az', wer: 'k1', vp: M },
      fabrika: { kat: /Fabrika/, titel: 'Örnek: Pamuklu tişört toptan 100 adet (test E2E1)', aciklama: 'Kendi üretimimiz %100 pamuk tişört, S-XL beden, 100 adetlik paketler halinde. Denizli atölye çıkışı. Örnek ilan, test hesabı.', fiyat: 18000, pazarlik: true, wer: 'k2', vp: D },
      araba: { kat: 'Araba', titel: 'Örnek: Renault Clio 1.0 TCe 2019 (test E2E1)', aciklama: 'Renault Clio 1.0 TCe, 2019 model, 68.000 km, benzinli manuel. Bakımları yetkili serviste yapıldı, değişen yok. Örnek ilan, test hesabı.', fiyat: 685000, pazarlik: true, wer: 'k2', vp: M },
    };
    const wahl = (process.env.ILAN || Object.keys(SPEC).join(',')).split(',');
    for (const name of wahl) {
      if (st.ilanlar[name]) { console.log(`--  ${name} schon da (id ${st.ilanlar[name].id})`); continue; }
      const s = SPEC[name];
      const { ctx, page } = await kontext(s.vp, s.wer);
      try {
        const r = await ilanVer(page, s.vp, s, name);
        if (r) { st.ilanlar[name] = { id: r.id, uuid: r.uuid, titel: s.titel, wer: s.wer }; speichern(); }
      } catch (e) { pruefe(false, `${name}: Abbruch ${e.message.split('\n')[0]}`); await foto(page, `${name}-abbruch-${s.vp.n}`); console.log('   ', await textAus(page, 400)); }
      await ctx.close();
    }
    // Stundenbremse: K1 ist < 7 Tage alt und hat 3 İlanlar in dieser Stunde → das 4. wird abgewiesen
    if (st.ilanlar.emlak && st.ilanlar.kiralama && st.ilanlar.telefon && !st.bremseGeprueft) {
      const fd = new FormData();
      for (const [a, b] of Object.entries({ baslik: 'Örnek: Bremse (test E2E1)', aciklama: 'Darf nicht angelegt werden, Stundenbremse.', fiyat: '100', kategori_id: '3', sehir: 'İstanbul', durum: 'kullanilmis' })) fd.append(a, b);
      const r = await api('POST', '/ilanlar', { token: await tokenFuer(st.k1.id), form: fd });
      pruefe(r.status === 429, `Stundenbremse: 4. İlan von K1 in der Stunde → ${r.status} ${JSON.stringify(r.body).slice(0, 90)}`);
      st.bremseGeprueft = true; speichern();
    }
  },

  // ── Düzenle, Pasif/Yeniden, Sil→Arşiv ──
  async duzenle() {
    // Düzenle (K1, Emlak, 1280): Preis ändern
    {
      const { ctx, page } = await kontext(D, 'k1');
      await oeffne(page, BASIS + '/#/panel/ilanlarim', 3000);
      const karte = page.locator('.kb-hs-ilan', { hasText: 'Satılık 2+1 daire' });
      await karte.locator('button', { hasText: 'Düzenle' }).click();
      await page.waitForSelector('#iv_baslik', { timeout: 10000 });
      await page.fill('#iv_baslik', st.ilanlar.emlak.titel.replace('2+1 daire', '2+1 daire (fiyat güncel)'));
      await page.locator('[aria-label="Adımlar"] button').nth(3).click(); await page.waitForTimeout(500);
      await page.fill('#iv_fiyat', '4650000');
      await page.locator('[aria-label="Adımlar"] button').nth(4).click(); await page.waitForTimeout(500);
      await foto(page, 'duzenle-1280');
      await page.locator('.iv-act button.kb-btn-red', { hasText: 'Değişiklikleri kaydet' }).click();
      await page.waitForTimeout(4000);
      const r = (await q('SELECT baslik, fiyat::int f FROM ilanlar WHERE id=$1', [st.ilanlar.emlak.id])).rows[0];
      pruefe(r.f === 4650000 && /fiyat güncel/.test(r.baslik), `Düzenle gespeichert: ${r.f}, „${r.baslik}“`);
      st.ilanlar.emlak.titel = r.baslik; speichern();
      await foto(page, 'duzenle-fertig-1280');
      await ctx.close();
    }
    // Pasif → Yeniden (K2, Fabrika, 375)
    {
      const { ctx, page } = await kontext(M, 'k2');
      await oeffne(page, BASIS + '/#/panel/ilanlarim', 3000);
      let karte = page.locator('.kb-hs-ilan', { hasText: 'Pamuklu tişört' });
      await karte.locator('summary[aria-label="Diğer işlemler"]').click();
      await karte.locator('button', { hasText: 'Yayından kaldır' }).click();
      await page.waitForTimeout(500); await foto(page, 'pasif-onay-375');
      await page.locator('[role="dialog"] button:visible').last().click(); await page.waitForTimeout(2000);
      let d = (await q('SELECT ilan_durum FROM ilanlar WHERE id=$1', [st.ilanlar.fabrika.id])).rows[0].ilan_durum;
      pruefe(d === 'pasif', `Yayından kaldır → ${d}`);
      await page.locator('button', { hasText: /^Yayında değil/ }).click(); await page.waitForTimeout(800);
      karte = page.locator('.kb-hs-ilan', { hasText: 'Pamuklu tişört' });
      await foto(page, 'pasif-liste-375');
      await karte.locator('button', { hasText: 'Yeniden yayınla' }).click(); await page.waitForTimeout(500);
      await page.locator('[role="dialog"] button:visible').last().click(); await page.waitForTimeout(2500);
      d = (await q('SELECT ilan_durum FROM ilanlar WHERE id=$1', [st.ilanlar.fabrika.id])).rows[0].ilan_durum;
      pruefe(d === 'aktif', `Yeniden yayınla → ${d}`);
      await ctx.close();
    }
    // Sil → Arşiv (K1, Kiralama, 375)
    {
      const { ctx, page } = await kontext(M, 'k1');
      await oeffne(page, BASIS + '/#/panel/ilanlarim', 3000);
      const karte = page.locator('.kb-hs-ilan', { hasText: 'Kiralık karavan' });
      await karte.locator('summary[aria-label="Diğer işlemler"]').click();
      await karte.locator('button', { hasText: 'Sil' }).click(); await page.waitForTimeout(500);
      await foto(page, 'sil-onay-375');
      await page.locator('[role="dialog"] button:visible').last().click(); await page.waitForTimeout(2500);
      const weg = (await q('SELECT count(*)::int n FROM ilanlar WHERE id=$1', [st.ilanlar.kiralama.id])).rows[0].n === 0;
      const ar = (await q('SELECT id FROM ilan_arsiv WHERE baslik=$1 ORDER BY id DESC LIMIT 1', [st.ilanlar.kiralama.titel])).rows[0];
      pruefe(weg && ar, `Sil: İlan entfernt, Arşiv-Snapshot id=${ar?.id}`);
      if (ar) { st.ilanlar.kiralama.arsiv_id = ar.id; merke('ilan_arsiv', ar.id); speichern(); }
      await page.locator('button', { hasText: /^Arşiv/ }).click(); await page.waitForTimeout(1000);
      pruefe(await sichtbar(page.locator('text=Kiralık karavan')), 'Arşiv-Reiter zeigt das gelöschte İlan');
      await foto(page, 'arsiv-375');
      await ctx.close();
    }
  },

  // ── Käuferin Elif: Favori, Mesaj (Warnung), Teklif, Satıldı, Değerlendirme, Şikayet, Engelle ──
  async aktion() {
    const tel = st.ilanlar.telefon, emlak = st.ilanlar.emlak, araba = st.ilanlar.araba, fab = st.ilanlar.fabrika;
    const ELIF = (await q('SELECT id FROM users WHERE email=$1 AND test_verisi', [ELIF_MAIL])).rows[0].id;
    // Favori + Mesaj + Teklif (375)
    if (!st.konusmaTel) {
      const { ctx, page } = await kontext(M, 'elif');
      await oeffne(page, `${BASIS}/#/ilan/${emlak.uuid}`, 3500);
      pruefe(!await sichtbar(page.locator('button:visible', { hasText: 'Teklif ver' })), '375: Sabit fiyat (Emlak) → kein „Teklif ver“');
      pruefe(await sichtbar(page.locator('.kb-det-ornek')), '375: Detail zeigt „Örnek ilan“-Hinweis (test_verisi)');
      await oeffne(page, `${BASIS}/#/ilan/${tel.uuid}`, 3500);
      if (!(await q('SELECT 1 FROM favoriler WHERE user_id=$1 AND ilan_id=$2', [ELIF, tel.id])).rows[0]) { await page.locator('[aria-label="Favorilere ekle"]').first().click(); await page.waitForTimeout(1200); }
      const fav = (await q('SELECT id FROM favoriler WHERE user_id=$1 AND ilan_id=$2', [ELIF, tel.id])).rows[0];
      pruefe(!!fav, `Favori gespeichert (id ${fav?.id})`); if (fav) merke('favoriler', fav.id);
      await foto(page, 'detay-telefon-375');
      if (!st.teklifId) {
      await page.locator('button:visible', { hasText: 'Teklif ver' }).first().click(); await page.waitForTimeout(600);
      await page.fill('#teklif-tutar', '19500'); await page.fill('#teklif-mesaj', 'Merhaba, 19.500 TL olur mu? Yarın Kadıköy’de bakabilirim.');
      await foto(page, 'teklif-375');
      await page.locator('button:visible', { hasText: 'Teklifi gönder' }).click(); await page.waitForTimeout(1800);
      const tk = (await q('SELECT id, status FROM teklifler WHERE ilan_id=$1 ORDER BY id DESC LIMIT 1', [tel.id])).rows[0];
      pruefe(!!tk, `Teklif gespeichert (id ${tk?.id}, ${tk?.status})`); if (tk) { merke('teklifler', tk.id); st.teklifId = tk.id; speichern(); }
      await page.keyboard.press('Escape').catch(() => {});
      }
      await oeffne(page, `${BASIS}/#/ilan/${tel.uuid}`, 3000);
      await page.locator('button:visible', { hasText: 'Mesaj gönder' }).first().click(); await page.waitForTimeout(3000);
      const kid = Number((page.url().match(/mesajlar\/(\d+)/) || [])[1]);
      pruefe(kid > 0, `Mesaj gönder öffnet den Chat (#/mesajlar/${kid})`);
      st.konusmaTel = kid; merke('konusmalar', kid);
      pruefe(await sichtbar(page.locator('.kb-msg-guv')), '375: fester Hinweis „Kapora göndermeyin“ im Chat');
      await page.getByLabel('Mesaj').fill('Merhaba, telefon hâlâ satılık mı? Hafta içi akşam görebilir miyim?');
      await page.getByLabel('Gönder').click(); await page.waitForTimeout(1500);
      await foto(page, 'chat-elif-375');
      await ctx.close();
    }
    // K1 antwortet mit IBAN-Vorkasse (1280) → Warnung bei Elif
    if (!st.satildiOk) {
      const { ctx, page } = await kontext(D, 'k1');
      await oeffne(page, `${BASIS}/#/mesajlar/${st.konusmaTel}`, 3500);
      await page.getByLabel('Mesaj').fill('Evet duruyor. Ayırmam için önce 500 TL kapora gönderin, IBAN: TR12 0006 4000 0011 2345 6789 01 (örnek)');
      await page.getByLabel('Gönder').click(); await page.waitForTimeout(2000);
      pruefe(await sichtbar(page.locator('.kb-msg-not')), '1280: Absender sieht „mit Warnung angezeigt“');
      await foto(page, 'chat-k1-iban-1280');
      // Teklif annehmen
      await oeffne(page, `${BASIS}/#/panel/tekliflerim`, 3000);
      await page.locator('button', { hasText: 'Gelen teklifler' }).click(); await page.waitForTimeout(1200);
      await foto(page, 'teklif-gelen-1280');
      await page.locator('button:visible', { hasText: /^Kabul$/ }).first().click(); await page.waitForTimeout(1800);
      const tk = (await q('SELECT status FROM teklifler WHERE id=$1', [st.teklifId])).rows[0];
      pruefe(tk?.status === 'kabul', `Teklif angenommen (${tk?.status})`);
      // Satıldı mit Käuferin
      await oeffne(page, `${BASIS}/#/panel/ilanlarim`, 3000);
      await page.locator('.kb-hs-ilan', { hasText: 'iPhone 13' }).locator('button', { hasText: 'Satıldı' }).click(); await page.waitForTimeout(1500);
      const sel = page.locator('[role="dialog"] select');
      if (await sel.count()) { const opt = await sel.locator('option', { hasText: 'Elif' }).first().getAttribute('value'); await sel.selectOption(opt); }
      pruefe(await sel.count() > 0, 'Satıldı fragt „Kime sattın?“');
      await foto(page, 'satildi-alici-1280');
      await page.locator('[role="dialog"] button:visible', { hasText: 'Evet, satıldı' }).click(); await page.waitForTimeout(2000);
      const s = (await q('SELECT ilan_durum FROM ilanlar WHERE id=$1', [tel.id])).rows[0];
      pruefe(s.ilan_durum === 'satildi', `İlan satıldı (${s.ilan_durum})`);
      st.satildiOk = s.ilan_durum === 'satildi'; speichern();
      await ctx.close();
    }
    // Elif: Warnung sehen, Değerlendirme schreiben (375)
    {
      const { ctx, page } = await kontext(M, 'elif');
      await oeffne(page, `${BASIS}/#/mesajlar/${st.konusmaTel}`, 3500);
      pruefe(await sichtbar(page.locator('text=Dikkat:')), '375: Käuferin sieht die Betrugswarnung an der IBAN-Nachricht');
      await foto(page, 'chat-uyari-375');
      await oeffne(page, `${BASIS}/#/panel/degerlendirmeler`, 3000);
      await page.locator('button', { hasText: /^Bekleyen/ }).click(); await page.waitForTimeout(1000);
      const row = page.locator('.kb-hs-row', { hasText: 'iPhone 13' });
      if (!(await q('SELECT 1 FROM degerlendirmeler WHERE ilan_id=$1 AND degerlendiren=$2', [tel.id, ELIF])).rows[0]) {
      pruefe(await row.count() > 0, '375: Bekleyen zeigt den Kauf');
      await row.locator('button', { hasText: 'Değerlendir' }).first().click(); await page.waitForTimeout(600);
      await page.getByLabel('5 yıldız').click();
      await page.locator('.kb-sheet textarea').fill('Örnek değerlendirme (test): satıcı ilgili ve dakikti, ürün ilandaki gibiydi.');
      await foto(page, 'degerlendirme-yaz-375');
      await page.locator('.kb-sheet button', { hasText: /^Gönder$/ }).click(); await page.waitForTimeout(1500); await foto(page, 'degerlendirme-gesendet-375'); await sheetZu(page);
      }
      await ctx.close();
    }
    // K1 bewertet Elif und antwortet (1280)
    {
      const { ctx, page } = await kontext(D, 'k1');
      await oeffne(page, `${BASIS}/#/panel/degerlendirmeler`, 3000);
      if (!(await q('SELECT 1 FROM degerlendirmeler WHERE ilan_id=$1 AND degerlendiren=$2', [tel.id, st.k1.id])).rows[0]) {
      await page.locator('button', { hasText: /^Bekleyen/ }).click(); await page.waitForTimeout(1000);
      await page.locator('.kb-hs-row', { hasText: 'iPhone 13' }).locator('button', { hasText: 'Değerlendir' }).first().click(); await page.waitForTimeout(600);
      await page.getByLabel('4 yıldız').click();
      await page.locator('.kb-sheet textarea').fill('Örnek değerlendirme (test): alıcı sözünde durdu, iletişim kolaydı.');
      await page.locator('.kb-sheet button', { hasText: /^Gönder$/ }).click(); await page.waitForTimeout(1500); await sheetZu(page);
      }
      await page.locator('button', { hasText: /^Aldıklarım/ }).click(); await page.waitForTimeout(1000);
      if (!(await q('SELECT 1 FROM degerlendirmeler WHERE ilan_id=$1 AND degerlendirilen=$2 AND cevap IS NOT NULL', [tel.id, st.k1.id])).rows[0]) {
      await page.locator('button:visible', { hasText: 'Yanıtla' }).first().click(); await page.waitForTimeout(600);
      await page.locator('.kb-sheet textarea').fill('Teşekkürler, iyi kullanımlar! (test yanıtı)');
      await page.locator('.kb-sheet button', { hasText: /^Gönder$/ }).click(); await page.waitForTimeout(1500); await sheetZu(page);
      }
      await foto(page, 'degerlendirme-yanit-1280');
      const dg = (await q('SELECT id, puan, cevap IS NOT NULL AS cevapli FROM degerlendirmeler WHERE ilan_id=$1 ORDER BY id', [tel.id])).rows;
      pruefe(dg.some((x) => x.cevapli), 'Antwort auf die erhaltene Bewertung gespeichert');
      pruefe(dg.length === 2, `Değerlendirmeler beidseitig: ${JSON.stringify(dg)}`);
      dg.forEach((x) => merke('degerlendirmeler', x.id));
      await ctx.close();
    }
    // Elif: Şikayet (Araba von K2) und Engelle (K2 über den Fabrika-Chat) – 1280
    {
      const { ctx, page } = await kontext(D, 'elif');
      if (!(await q('SELECT 1 FROM sikayet WHERE ilan_uuid=$1 AND sikayet_eden=$2', [araba.uuid, ELIF])).rows[0]) {
      await oeffne(page, `${BASIS}/#/ilan/${araba.uuid}`, 3500);
      await page.locator('.kb-det-sikayet').click(); await page.waitForTimeout(500);
      await page.locator('input[name="report"]').first().check();
      await page.locator('[role="dialog"] textarea, .kb-sheet textarea').first().fill('Test şikayeti (E2E1): fiyat ilan metniyle tutarsız görünüyor.');
      await foto(page, 'sikayet-1280');
      await page.locator('button:visible', { hasText: 'Şikayeti gönder' }).click(); await page.waitForTimeout(1800);
      }
      const sk = (await q('SELECT id FROM sikayet WHERE ilan_uuid=$1 AND sikayet_eden=$2 ORDER BY id DESC LIMIT 1', [araba.uuid, ELIF])).rows[0];
      pruefe(!!sk, `Şikayet gespeichert (sikayet.id ${sk?.id})`); if (sk) merke('sikayet', sk.id);
      await oeffne(page, `${BASIS}/#/ilan/${fab.uuid}`, 3500);
      await page.locator('button:visible', { hasText: 'Mesaj gönder' }).first().click(); await page.waitForTimeout(3000);
      const kid = Number((page.url().match(/mesajlar\/(\d+)/) || [])[1]); st.konusmaFab = kid; merke('konusmalar', kid);
      await foto(page, 'chat-fabrika-1280');
      await page.getByLabel('Mesaj').fill('Merhaba, 100 adetlik paketten iki tane alırsam fiyat ne olur?');
      await page.getByLabel('Gönder').click(); await page.waitForTimeout(1500);
      await page.locator('button[aria-label="Diğer işlemler"]:visible').first().click(); await page.waitForTimeout(300);
      await foto(page, 'chat-menu-1280');
      await page.locator('[role="menuitem"]', { hasText: /engelle/i }).click(); await page.waitForTimeout(500);
      await page.locator('[role="dialog"] button:visible', { hasText: /^Engelle$/ }).click(); await page.waitForTimeout(1500);
      const en = (await q('SELECT id FROM kullanici_engeller WHERE engelleyen=$1 AND engellenen=$2', [ELIF, st.k2.id])).rows[0];
      pruefe(!!en, `Engelle gespeichert (${en ? 'id ' + en.id : 'Tabelle prüfen'})`); if (en) merke('engeller', en.id);
      await foto(page, 'engelle-1280');
      await ctx.close();
      // K2 darf Elif danach nicht mehr schreiben
      const r = await api('POST', `/mesajlar/konusma/${kid}/mesaj`, { token: await tokenFuer(st.k2.id), body: { metin: 'Test: sollte blockiert sein' } });
      pruefe(r.status >= 400, `Blockierter K2 kann nicht schreiben (${r.status})`);
    }
    const mids = (await q('SELECT id FROM mesajlar WHERE konusma_id = ANY($1)', [[st.konusmaTel, st.konusmaFab]])).rows.map((x) => x.id);
    mids.forEach((x) => merke('mesajlar', x));
    speichern();
  },

  // ── Satıcı-Profil, Künye, Rozet-Tooltip (ohne Anmeldung) ──
  async profil() {
    for (const vp of [M, D]) {
      const { ctx, page } = await kontext(vp);
      await oeffne(page, `${BASIS}/#/satici/${st.k2.uuid}`, 3500);
      pruefe(await sichtbar(page.locator('text=Satıcı bilgileri')), `${vp.n}: Künye „Satıcı bilgileri“ sichtbar`);
      pruefe(await sichtbar(page.locator('text=Kayıtlı satıcı')), `${vp.n}: Rozet „Kayıtlı satıcı“`);
      const rz = page.locator('.kb-rozet').first();
      if (await rz.count()) { if (vp.mobil) await rz.tap().catch(() => rz.click()); else await rz.hover(); await page.waitForTimeout(500); }
      pruefe(await sichtbar(page.locator('.kb-rozet .tip')), `${vp.n}: Rozet-Tooltip (Üyelik tarihi)`);
      pruefe(!await ueberlauf(page), `${vp.n}: Satıcı-Profil ohne seitliches Scrollen`);
      await foto(page, `satici-k2-${vp.n}`);
      await oeffne(page, `${BASIS}/#/satici/${st.k1.uuid}`, 3500);
      pruefe(await sichtbar(page.locator('text=Yeni üye')), `${vp.n}: K1 als „Yeni üye“`);
      await foto(page, `satici-k1-${vp.n}`);
      await ctx.close();
    }
  },

  // ── Alle Hesabım-Seiten für K1 (375 + 1280) ──
  async hesabim() {
    const seiten = ['panel/genel', 'panel/ilanlarim', 'panel/tekliflerim', 'panel/degerlendirmeler', 'panel/aramalar', 'panel/paketler', 'panel/kimlik', 'panel/sikayetlerim', 'favoriler', 'mesajlar', 'ayarlar', 'profil'];
    for (const vp of [M, D]) {
      const wer = vp.mobil ? 'k1' : 'elif';
      const { ctx, page } = await kontext(vp, wer);
      for (const s of seiten) {
        // Pause: alle Testbrowser teilen sich eine IP (Limit /api 120/min, /auth/ben 60/min)
        await page.waitForTimeout(4000);
        await oeffne(page, `${BASIS}/#/${s}`, 2200);
        const t = await textAus(page, 6000);
        const ok = !/yüklenemedi|giriş yapın|Bir hata oluştu/i.test(t) && !await ueberlauf(page);
        pruefe(ok, `${vp.n} ${wer}: #/${s} lädt sauber`);
        await foto(page, `hesabim-${s.replace('/', '-')}-${vp.n}`);
      }
      await ctx.close();
    }
  },

  // ── Şifremi unuttum (Maske), Link-Ablauf, Şifre değiştir ──
  async sifre() {
    const k = konten();
    if (st.resetOk) return SCHRITTE.sifreDegistir();
    const { ctx, page } = await kontext(M);
    await oeffne(page, BASIS + '/#/');
    await authOeffnen(page, M);
    await page.locator('button', { hasText: 'Şifremi unuttum' }).click();
    await page.fill('#au_s_mail', k.k1.email); await turnstile(page);
    await page.click('.kb-au-go'); await page.waitForTimeout(1800);
    pruefe(/kayıtlıysa/.test(await page.locator('.kb-au-bilgi').innerText().catch(() => '')), '375: Şifremi unuttum → neutrale Bestätigung');
    await foto(page, 'sifre-unuttum-375');
    const n = (await q('SELECT count(*)::int n FROM kullanici_sifre_sifirlama WHERE user_id=$1', [st.k1.id])).rows[0].n;
    pruefe(n >= 1, `Reset-Token angelegt (nur Hash), ${n}`);
    await ctx.close();
    // Link aus der Mail (ohne Mailkanal steht er nur im Log): eigenen Token wie der Server anlegen
    const t = crypto.randomBytes(32).toString('base64url');
    await q(`INSERT INTO kullanici_sifre_sifirlama(user_id, token_hash, expires_at, ip) VALUES($1,$2,NOW()+interval '30 minutes','test')`, [st.k1.id, crypto.createHash('sha256').update(t).digest('hex')]);
    const { ctx: c2, page: p2 } = await kontext(D);
    await oeffne(p2, `${BASIS}/#/yeni-sifre?t=${t}`, 3000);
    pruefe(!p2.url().includes(t), '1280: Token wird sofort aus der Adresse entfernt');
    const pw = neuesPw();
    await p2.fill('#au_y_sifre', pw); await p2.fill('#au_y_sifre2', pw);
    await foto(p2, 'sifre-yeni-1280');
    await p2.click('.kb-au-go'); await p2.waitForTimeout(2000);
    pruefe(/yenilendi/.test(await p2.locator('.kb-au-bilgi').innerText().catch(() => '')), '1280: neues Passwort gespeichert');
    k.k1.pw = pw; kontenSchreiben(k);
    const alt = JSON.parse(fs.readFileSync('/tmp/kp-e2e1-k1.json', 'utf8')).origins?.[0]?.localStorage?.find((x) => x.name === 'sg_token')?.value;
    if (alt) { const r = await fetch(BASIS + '/api/auth/ben', { headers: { Authorization: 'Bearer ' + alt } }); pruefe(r.status === 401, `Alte Sitzung nach Reset ungültig (${r.status})`); }
    const r2 = await fetch(BASIS + '/api/auth/sifre-yenile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t, password: neuesPw() }) });
    pruefe(r2.status === 400, `Reset-Link nur einmal nutzbar (${r2.status})`);
    await c2.close();
    const { ctx: c3, page: p3 } = await kontext(D);
    pruefe(await einloggen(p3, D, k.k1.email, pw, 'k1'), '1280: Login mit neuem Passwort');
    st.resetOk = true; speichern();
    await c3.close();
    return SCHRITTE.sifreDegistir();
  },
  async sifreDegistir() {
    const k = konten(); const pw = k.k1.pw;
    const { ctx: c3, page: p3 } = await kontext(D, 'k1');
    // Şifre değiştir in Ayarlar
    await oeffne(p3, `${BASIS}/#/ayarlar`, 2500);
    const nav = p3.locator('button:visible', { hasText: /Gizlilik|Güvenlik/ });
    if (await nav.count()) { await nav.first().click(); await p3.waitForTimeout(600); }
    await p3.getByRole('button', { name: 'Şifre değiştir', exact: true }).first().click();
    const pw2 = neuesPw();
    await p3.fill('#sf_eski', 'falsch-' + pw); await p3.fill('#sf_yeni', pw2); await p3.fill('#sf_yeni2', pw2);
    await p3.locator('[data-testid="sifre-degistir"] button[type="submit"]').click(); await p3.waitForTimeout(1500);
    pruefe(/Mevcut şifre hatalı/.test(await textAus(p3, 8000)), 'Şifre değiştir: falsches altes Passwort abgewiesen');
    await p3.fill('#sf_eski', pw); await p3.locator('[data-testid="sifre-degistir"] button[type="submit"]').click(); await p3.waitForTimeout(2000);
    pruefe(/değiştirildi/.test(await textAus(p3, 8000)), 'Şifre değiştir: gespeichert');
    k.k1.pw = pw2; kontenSchreiben(k);
    await foto(p3, 'sifre-degistir-1280');
    const ben = await p3.evaluate(async () => (await fetch('/api/auth/ben', { headers: { Authorization: 'Bearer ' + localStorage.getItem('sg_token') } })).status);
    pruefe(ben === 200, `Nach Şifre değiştir bleibt die eigene Sitzung gültig (${ben})`);
    await p3.context().storageState({ path: '/tmp/kp-e2e1-k1.json' });
    await c3.close();
  },

  // ── Liste aller angelegten Test-IDs (für E2E 2) ──
  async liste() {
    console.log('ZEITFENSTER', st.start, '→', new Date().toISOString());
    console.log('KONTEN', JSON.stringify({ k1: st.k1 && { id: st.k1.id, email: st.k1.email }, k2: st.k2 && { id: st.k2.id, email: st.k2.email }, k3: st.k3 && st.k3.id }));
    console.log('ILANLAR', JSON.stringify(st.ilanlar));
    console.log('IDS', JSON.stringify(st.ids));
  },
};

(async () => {
  fs.mkdirSync(AUS, { recursive: true });
  browser = await chromium.launch({ executablePath: CHROME });
  const wahl = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SCHRITTE);
  for (const s of wahl) {
    console.log(`\n== ${s} ==`);
    try { await SCHRITTE[s](); } catch (e) { pruefe(false, `${s}: Abbruch ${e.message.split('\n').slice(0, 2).join(' / ')}`); }
  }
  await browser.close();
  if (konsole.length) console.log('SEITENFEHLER', [...new Set(konsole)].slice(0, 10));
  console.log(`\nERGEBNIS: ${fehler.length ? fehler.length + ' Fehler' : 'ALLES OK'}`);
  await pool.end();
  process.exit(fehler.length ? 1 : 0);
})();
