// ════════════════════════════════════════════════════════════════════════════
//  Fix 35 (Burak 22.12.2026): Stückzahl, Doppelt-Sperre, dauerhafte Einstell-Grenzen, Auto-Pause.
//  - stokOku(): „Adet“ prüfen (privat höchstens stok_max_bireysel, Gewerbliche stok_max_kurumsal).
//  - rezerve(): zählt JEDEN Einstell-Vorgang in ilan_verme_kaydi unter einer Sperre je Konto. Dadurch
//    greifen die Grenzen auch bei gleichzeitigen Anfragen und nach „löschen + neu einstellen“.
//    Reihenfolge: laufende Pause → Tempo (Pause + risk_bayraklari 'hizli_ilan') → Stunde → Händler-Sperre → Stunde → Tag → Obergrenze → 12 Monate (nur privat; der Zähler bleibt deshalb 12 Monate).
//  - tekrarBul(): gleiches Foto oder gleicher Titel im EIGENEN Konto → Hinweis „Stückzahl erhöhen“.
//    Foto UND Titel gleich = fest gesperrt; nur eines gleich = Kunde darf „Farklı ürün“ bestätigen.
//  Grenzen für neue Konten (< 7 Tage) bleiben zusätzlich in lib/dolandiricilik.js. Zahlen: Sistem Ayarları.
//  Testinstanz (KAPBENI_TEST_INSTANZ=1): Grenzen aus, außer Header X-Kapbeni-Sinir-Test: 1.
// ════════════════════════════════════════════════════════════════════════════
const { falten } = require('./dolandiricilik');

const kurumsalMi = (u) => u?.hesap_tipi === 'kurumsal';
const ayar = (query) => require('./siteAyar').ilanSinirAyar(query);
const etkin = (req) => process.env.KAPBENI_TEST_INSTANZ !== '1' || req?.headers?.['x-kapbeni-sinir-test'] === '1';

/** Stückzahl lesen: { adet } oder { hata, govde }. Fehlt das Feld (alte App), gilt der Standard. */
async function stokOku(query, user, wert, standart = 1) {
  if (wert === undefined || wert === null || wert === '') return { adet: standart };
  const s = String(wert).trim();
  const a = await ayar(query);
  const max = kurumsalMi(user) ? a.stokKurumsal : a.stokBireysel;
  if (!/^\d{1,6}$/.test(s) || Number(s) < 1) return { hata: true, govde: { hata: 'Adet en az 1 olmalı.', alan: 'stok_adet', kod: 'STOK_GECERSIZ' } };
  if (Number(s) > max) return { hata: true, govde: { hata: `En fazla ${max} adet girebilirsin.`, alan: 'stok_adet', kod: 'STOK_COK', max, ...firmaEk(user) } };
  return { adet: Number(s) };
}

// Privatkonto an einer Grenze → SPA zeigt das Hinweisfenster zum Firmenkonto (components/kb/FirmaModal.tsx)
const firmaEk = (user) => (kurumsalMi(user) ? {} : { firma_oneri: true });
const red = (kod, hata, ek = {}) => ({ status: 429, govde: { hata, kod, ...ek } });

/** Obergrenze gleichzeitig: Firmen je Paket (lib/firmaPaket.js), Privatkonten fest */
const aktifMax = async (q, user, a) => (kurumsalMi(user) ? (await require('./firmaPaket').sinir(q, user.id, a)).max : a.aktifBireysel);
const aktifRed = (user, max) => red('ILAN_AKTIF_SINIRI', kurumsalMi(user) ? `Aynı anda en fazla ${max} ilanın yayında olabilir. Daha fazlası için bir paket seçebilirsin.`
  : `Aynı anda en fazla ${max} ücretsiz ilanın yayında olabilir. Aynı üründen birden fazla varsa ilanda adet gir.`, { sinir: max, ...(kurumsalMi(user) ? { firma: true } : firmaEk(user)) });

/** Vorgang buchen. → { id } oder { red: {status, govde} }. Schlägt das Einstellen fehl: serbest(id). */
async function rezerve(pool, req, { tekrarOnay = false } = {}) {
  const user = req.user;
  if (!etkin(req)) return { id: null };
  const a = await ayar((s, p) => pool.query(s, p));
  const k = kurumsalMi(user);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(35, $1)', [user.id]);
    const { rows: [z] } = await c.query(`SELECT
        (SELECT ilan_durak_bitis FROM users WHERE id=$1 AND ilan_durak_bitis > now()) AS durak,
        count(*) FILTER (WHERE NOT toplu AND olusturma > now() - $2 * interval '1 minute')::int AS hiz,
        count(*) FILTER (WHERE olusturma > now() - interval '1 hour')::int AS saat,
        count(*) FILTER (WHERE olusturma > now() - interval '24 hours')::int AS gun,
        count(*)::int AS yil,
        (SELECT durum FROM ticari_inceleme WHERE user_id=$1 AND (durum='engelli' OR serbest_bitis > now())) AS ticari,
        count(*) FILTER (WHERE tekrar_onay AND olusturma > now() - interval '24 hours')::int AS onay,
        (SELECT count(*)::int FROM ilanlar WHERE user_id=$1 AND ilan_durum IN ('aktif','kimlik_bekliyor','moderasyonda')) AS aktif
      FROM ilan_verme_kaydi WHERE user_id=$1 AND olusturma > now() - interval '12 months'`, [user.id, a.hizDakika]);
    const bitti = async (r) => { await c.query('COMMIT'); return { red: r }; };
    if (z.durak) return await bitti(red('ILAN_DURAKLATILDI', 'Hesabında alışılmadık hızda ilan girişi fark ettik. İlan verme geçici olarak durduruldu; ekibimiz inceliyor.', { bitis: z.durak }));
    const toplu = k && req.toplu === true;   // Händler-Import: keine Tempo-Bremse, Stunde/Tag/aktiv gelten
    if (!toplu && z.hiz >= (k ? a.hizKurumsal : a.hizBireysel)) {
      await c.query(`UPDATE users SET ilan_durak_bitis = now() + $2 * interval '1 hour' WHERE id=$1`, [user.id, a.durakSaat]);
      await c.query(`INSERT INTO risk_bayraklari(kullanici_id, tip, aciklama, kaynak) VALUES($1,'hizli_ilan',$2,'ilan')`,
        [user.id, `${a.hizDakika} dakikada ${z.hiz} ilan girişi: ilan verme ${a.durakSaat} saat durduruldu (bot/yapay zekâ şüphesi).`]);
      return await bitti(red('ILAN_DURAKLATILDI', 'Hesabında alışılmadık hızda ilan girişi fark ettik. İlan verme geçici olarak durduruldu; ekibimiz inceliyor.'));
    }
    if (!k && a.ticariAcik && z.ticari === 'engelli') return await bitti(red('TICARI_ENGEL', 'Hesabın ticari satış yapıyor gibi göründüğü için yeni ilan verme durduruldu. Kurumsal hesaba geçebilir veya inceleme isteyebilirsin. Mevcut ilanların yayında kalır.', { firma_oneri: true }));
    const saat = k ? a.saatKurumsal : a.saatBireysel, gun = k ? a.gunKurumsal : a.gunBireysel, max = await aktifMax((s, p) => c.query(s, p), user, a);
    if (z.saat >= saat) return await bitti(red('ILAN_SAAT_SINIRI', `Saatte en fazla ${saat} ilan verebilirsin. Lütfen biraz sonra tekrar dene.`, { sinir: saat }));
    if (z.gun >= gun) return await bitti(red('ILAN_GUN_SINIRI', `Günde en fazla ${gun} ilan verebilirsin. Lütfen yarın tekrar dene.`, { sinir: gun }));
    if (z.aktif >= max) return await bitti(aktifRed(user, max));
    if (!k && z.ticari !== 'serbest' && z.yil >= a.yilBireysel) return await bitti(red('ILAN_YIL_SINIRI', `Son 12 ayda ${a.yilBireysel} ilan verdin. Daha fazlası için kurumsal hesaba geçebilir veya inceleme isteyebilirsin.`, { sinir: a.yilBireysel, firma_oneri: true }));
    if (tekrarOnay && z.onay >= a.tekrarGun) return await bitti(red('TEKRAR_SINIRI', 'Bugün çok fazla benzer ilan verdin. Aynı üründen birden fazla varsa ilanda adet gir.'));
    await c.query("DELETE FROM ilan_verme_kaydi WHERE user_id=$1 AND olusturma < now() - interval '12 months'", [user.id]);   // nur so lange wie nötig
    const { rows: [r] } = await c.query('INSERT INTO ilan_verme_kaydi(user_id, tekrar_onay, toplu) VALUES($1,$2,$3) RETURNING id', [user.id, !!tekrarOnay, toplu]);
    await c.query('COMMIT');
    return { id: r.id };
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
}
const serbest = (query, id) => (id ? query('DELETE FROM ilan_verme_kaydi WHERE id=$1', [id]).catch(() => {}) : null);

/** Obergrenze auch beim Wieder-Veröffentlichen. → null oder { status, govde } */
async function aktifSinir(query, req) {
  if (!etkin(req)) return null;
  const a = await ayar(query); const max = await aktifMax(query, req.user, a);
  const { rows: [z] } = await query(`SELECT count(*)::int c FROM ilanlar WHERE user_id=$1 AND ilan_durum IN ('aktif','kimlik_bekliyor','moderasyonda')`, [req.user.id]);
  return z.c >= max ? aktifRed(req.user, max) : null;
}

const sade = (s) => falten(s).replace(/[^\p{L}\p{N}]/gu, '');
const LEER = new Set(['0000000000000000', 'ffffffffffffffff']);   // einfarbige Fotos sagen nichts aus

/** Gleicher Artikel im eigenen Konto? → null oder { ilan:{uuid,baslik,stok_adet}, foto, baslik, kesin } */
async function tekrarBul(query, req, { baslik, kategoriId, izler = [] }) {
  if (!etkin(req)) return null;
  const sha = izler.map((i) => i?.sha256).filter(Boolean);
  const dh = izler.map((i) => i?.dhash).filter((d) => d && !LEER.has(d));
  const { rows } = await query(`SELECT i.uuid, i.baslik, i.stok_adet, i.kategori_id,
      EXISTS (SELECT 1 FROM ilan_fotograflar f WHERE f.ilan_id=i.id AND (f.sha256 = ANY($2) OR (f.dhash = ANY($3) AND i.kategori_id=$4))) AS foto
    FROM ilanlar i WHERE i.user_id=$1 AND i.ilan_durum IN ('aktif','kimlik_bekliyor','moderasyonda') ORDER BY i.id DESC LIMIT 2000`,
    [req.user.id, sha, dh, Number(kategoriId) || 0]);
  const t = sade(baslik); let best = null;
  for (const r of rows) {
    const gleich = !!t && sade(r.baslik) === t && Number(r.kategori_id) === Number(kategoriId);
    if (!r.foto && !gleich) continue;
    const f = { ilan: { uuid: r.uuid, baslik: r.baslik, stok_adet: r.stok_adet }, foto: r.foto, baslik: gleich, kesin: r.foto && gleich };
    if (f.kesin) return f;
    best = best || f;
  }
  return best;
}

module.exports = { stokOku, rezerve, serbest, aktifSinir, tekrarBul, kurumsalMi, etkin };
