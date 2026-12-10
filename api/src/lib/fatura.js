// ════════════════════════════════════════════════════════════════════════════
//  Automatischer Rechnungsweg nach bezahlter Paket-/Kredi-Bestellung (Etappe 2, 08.12.2026).
//  Vorlage: Cankartim lib/kolaybi/shop-invoice.ts (createShopOrderInvoice + issueEFaturaDocument).
//
//  Auslöser: paketSiparis.odendiIsaretle() setzt fatura_durum='bekliyor' und stößt isle() entkoppelt
//  an (setImmediate); dazu Cron „fatura_kuyruk“ alle 10 min mit Backoff. Zahlung wird nie blockiert.
//
//  Statusübergänge (paket_siparisleri.fatura_durum):
//    bekliyor  → olusturuldu  (e-Beleg bei GİB, uuid + Nummer gespeichert)
//              → gonderildi   (PDF lokal gespeichert und per Mail an den Kunden)
//    bekliyor/hata → hata     (fatura_hata, fatura_deneme, fatura_sonraki_deneme)
//    → iptal (İade: e-Arşiv storniert bzw. Rechnung entfällt)
//  Ohne KolayBi-Schlüssel: bleibt 'bekliyor' mit fatura_hata „KolayBi bağlı değil“, kein Versuch gezählt.
//
//  Idempotent (Cankartim REGEL „efaturaNo ist die Sperre“): mit fatura_uuid wird nichts neu erzeugt;
//  mit kolaybi_belge_id (Entwurf da, e-Beleg fehlte) wird nur der e-Beleg nachgeholt. Advisory-Lock
//  je Bestellung gegen Doppelläufe (API-Hook, Cron, Admin-Knopf).
//
//  Schutz vor echten Belegen für Testzahlungen: KolayBi „live“ schreibt nur auf Prod
//  (KAPBENI_ORTAM=prod) UND nur für Bestellungen mit echter iyzico-Zahlung (saglayici_mod='live').
//  Umgekehrt bekommt eine echte Zahlung keinen Beleg aus dem KolayBi-Testkonto.
//
//  Szenario wie Cankartim (509 GT IV.1.4: allein die e-Fatura-Registrierung des Empfängers):
//    Bireysel → EARSIVFATURA · Kurumsal mit users.efatura_mukellef=true → TEMELFATURA (e-Fatura)
//    Kurumsal mit false → EARSIVFATURA · Kurumsal nicht erhoben → kein Beleg, Hinweis im Admin.
// ════════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');
const { pool } = require('../db/pool');
const entegrasyon = require('./entegrasyon');

const PDF_KOK = process.env.FATURA_PDF_KOK || '/var/lib/kapbeni/fatura';
const BEKLEME_DK = [5, 30, 120, 360, 1440, 1440];   // Backoff je Versuch
const AZAMI_DENEME = BEKLEME_DK.length;

// Austauschbar für Tests (gemockter KolayBi-Client, Mail-Attrappe)
const B = { kolaybi: require('./kolaybi'), mail: (...a) => require('../utils/mailer').sendMail(...a), ortam: () => entegrasyon.ORTAM };

async function olay(siparisId, ad, detay = {}) {
  try { await pool.query('INSERT INTO siparis_olaylari (siparis_id, olay, detay) VALUES ($1,$2,$3)', [siparisId, ad, detay]); }
  catch (e) { console.error('[fatura] olay', e.message); }
}

const istanbulTarih = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(d ? new Date(d) : new Date());
// Katalog je Kalem-Typ (Sitzung 21: Süper İlan aus super_fiyatlar)
const katalog = (s) => (s.kalem_tipi === 'kredi' ? { tablo: 'kredi_paketleri', id: s.kredi_paket_id, kod: `KB-KREDI-${s.kredi_paket_id}` }
  : ['super', 'super_kurumsal'].includes(s.kalem_tipi) ? { tablo: 'super_fiyatlar', id: s.super_fiyat_id, kod: `KB-SUPER-${s.super_fiyat_id}` }
  : { tablo: 'paketler', id: s.paket_id, kod: `KB-PAKET-${s.paket_id}` });
const urunKodu = (s) => katalog(s).kod;

/** KolayBi-Artikel-ID je Katalogzeile (gefundene ID am Katalog merken, nur live). */
async function urunIdAl(cfg, K, s, { tablo, id, kod, ad, netFiyat, kdv }) {
  const kat = id ? (await pool.query(`SELECT kolaybi_urun_id FROM ${tablo} WHERE id=$1`, [id])).rows[0] : null;
  let urunId = kat?.kolaybi_urun_id || null;
  if (!urunId) {
    urunId = await K.urunHazirla(cfg, { kod, ad, kdv, netFiyat }, { siparisId: s.id });
    if (cfg.mod === 'live' && id) await pool.query(`UPDATE ${tablo} SET kolaybi_urun_id=$2 WHERE id=$1 AND kolaybi_urun_id IS NULL`, [id, urunId]);
  }
  return urunId;
}

/**
 * Rechnungszeilen (netto, vor Kupon). Sammelkasse: je İlan eine Zeile aus siparis_kalemleri (Artikel je Süper-Stufe).
 * Sonst eine Zeile mit netto_toplam (= Netto-Listenpreis; ältere Bestellungen ohne netto_toplam: ara_toplam).
 * Probe: Σ Zeilen − indirim_netto = matrah, sonst Abbruch (lieber keine Rechnung als eine falsche).
 */
async function faturaKalemleri(s, cfg, K) {
  const kdv = Number(s.kdv_orani);
  let zeilen;
  if (s.kalem_tipi === 'super_sepet') {
    const { rows } = await pool.query('SELECT * FROM siparis_kalemleri WHERE siparis_id=$1 ORDER BY sira', [s.id]);
    if (!rows.length) throw new Error('Sipariş kalemleri yok');
    zeilen = [];
    for (const k of rows) {
      const urunId = await urunIdAl(cfg, K, s, { tablo: 'super_fiyatlar', id: k.super_fiyat_id, kod: `KB-SUPER-${k.super_fiyat_id}`, ad: k.ad, netFiyat: k.netto_kurus / 100, kdv: Number(k.kdv_orani) });
      zeilen.push({ urunId, ad: `${k.ad}${k.aciklama ? ' (' + k.aciklama + ')' : ''}`.slice(0, 200), netFiyat: k.netto_kurus / 100, kdv: Number(k.kdv_orani), kurus: k.netto_kurus });
    }
  } else {
    const kat = katalog(s);
    const netto = Number(s.netto_toplam ?? s.ara_toplam);
    const urunId = await urunIdAl(cfg, K, s, { tablo: kat.tablo, id: kat.id, kod: kat.kod, ad: s.urun_adi, netFiyat: netto, kdv });
    zeilen = [{ urunId, ad: s.urun_adi, netFiyat: netto, kdv, kurus: Math.round(netto * 100) }];
  }
  const ind = Math.round(Number(s.indirim_netto || 0) * 100);
  const matrah = Math.round(Number(s.matrah ?? s.ara_toplam) * 100);
  const sum = zeilen.reduce((a, z) => a + z.kurus, 0);
  if (sum - ind !== matrah) throw new Error(`Fatura tutarı tutmuyor (kalemler ${sum / 100} − iskonto ${ind / 100} ≠ matrah ${matrah / 100})`);
  // Fix 15: Direktweg KolayBi rechnet die KDV je Zeile aus netFiyat. Angeglichene Sammelzeilen (KDV.belgeAusgleich) ergäben dort
  // 1 Kuruş weniger als bezahlt → lieber keine Rechnung als eine falsche (Gateway-Bestellungen laufen über lib/gateway.js).
  if (s.kalem_tipi === 'super_sepet' && ind === 0) {
    const kdvMod = require('./kdv');
    const brutto = zeilen.reduce((a, z) => a + kdvMod.bruttoKurus(z.kurus, z.kdv), 0);
    const toplam = Math.round(Number(s.toplam) * 100);
    if (brutto !== toplam) throw new Error(`Fatura tutarı tutmuyor (satır KDV'si ile ${brutto / 100} ≠ ödenen ${toplam / 100}; toplu satır gerekir)`);
  }
  return zeilen.map(({ kurus, ...z }) => z);
}

/** Szenario bestimmen. → { ok, senaryo, tip, grund } */
function senaryoBelirle(s, user) {
  if (s.tur !== 'kurumsal') return { ok: true, senaryo: 'EARSIVFATURA', tip: 'e_arsiv', grund: 'bireysel alıcı' };
  const m = user?.efatura_mukellef;
  if (m === true) return { ok: true, senaryo: 'TEMELFATURA', tip: 'e_fatura', grund: 'e-Fatura mükellefi (elle kaydedildi)' };
  if (m === false) return { ok: true, senaryo: 'EARSIVFATURA', tip: 'e_arsiv', grund: 'e-Fatura mükellefi değil (elle kaydedildi)' };
  return { ok: false, grund: `e-Fatura mükellefiyeti belirlenmedi (VKN ${s.fatura_vkn || '—'}). Admin › Faturalar’da “Mükellef: evet/hayır” seçin; sorgu: GİB e-Fatura kayıtlı kullanıcılar listesi.` };
}

/** Schreiben in die Bestellung (nur benannte Felder). */
async function guncelle(id, alanlar) {
  const k = Object.keys(alanlar); if (!k.length) return;
  await pool.query(`UPDATE paket_siparisleri SET ${k.map((x, i) => `${x}=$${i + 2}`).join(', ')}, updated_at=now() WHERE id=$1`, [id, ...k.map((x) => alanlar[x])]);
}

async function hataYaz(s, mesaj, { deneme = true } = {}) {
  const n = (s.fatura_deneme || 0) + (deneme ? 1 : 0);
  const bekle = deneme ? (n < AZAMI_DENEME ? BEKLEME_DK[Math.min(n - 1, BEKLEME_DK.length - 1)] : null) : 60;
  await guncelle(s.id, { fatura_durum: deneme ? 'hata' : s.fatura_durum, fatura_hata: String(mesaj).slice(0, 1000), fatura_deneme: n,
    fatura_sonraki_deneme: bekle == null ? null : new Date(Date.now() + bekle * 60000) });
  await olay(s.id, deneme ? 'fatura_hata' : 'fatura_bekliyor', { mesaj: String(mesaj).slice(0, 300), deneme: n });
}

/** PDF lokal ablegen: /var/lib/kapbeni/fatura/JJJJ-MM/KB-000001.pdf (0640). */
function pdfKaydet(s, buf) {
  const ay = istanbulTarih(s.fatura_tarihi || new Date()).slice(0, 7);
  const dir = path.join(PDF_KOK, ay); fs.mkdirSync(dir, { recursive: true, mode: 0o750 });
  const yol = path.join(dir, `${s.siparis_no}.pdf`);
  fs.writeFileSync(yol + '.teil', buf, { mode: 0o640 }); fs.renameSync(yol + '.teil', yol);
  return yol;
}

function mailHtml(s) {
  const kac = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return `<div style="font-family:Arial,sans-serif;color:#111;line-height:1.6">
    <p>Merhaba,</p>
    <p><strong>${kac(s.siparis_no)}</strong> numaralı siparişiniz (${kac(s.urun_adi)}) için ${s.fatura_tipi === 'e_fatura' ? 'e-Faturanız' : 'e-Arşiv faturanız'} düzenlenmiştir.
    Fatura bu e-postanın ekinde PDF olarak yer almaktadır.</p>
    <p>Fatura no: <strong>${kac(s.fatura_no || '—')}</strong></p>
    <p>Faturanıza dilediğiniz zaman kapbeni.com › Hesabım › Paketler › Siparişlerim bölümünden de ulaşabilirsiniz.</p>
    <p style="font-size:12px;color:#666">Faturayı düzenleyen: Compendus Bilişim Teknolojileri İthalat ve İhracat Ltd. Şti. · Kap Beni yalnızca ilan platformudur.</p></div>`;
}

/**
 * Rechnung für eine Bestellung erzeugen bzw. fortsetzen. Wirft nie.
 * opts.zorla: auch außerhalb des Backoff-Fensters (Admin „Yeniden dene“) und ohne automatischen Schalter.
 * Rückgabe: { sonuc: 'olusturuldu'|'gonderildi'|'bekliyor'|'hata'|'atlandi'|'kilitli', mesaj }
 */
async function isle(siparisId, { zorla = false } = {}) {
  const c = await pool.connect().catch(() => null);
  if (!c) return { sonuc: 'hata', mesaj: 'veritabanı bağlantısı yok' };
  try {
    const l = await c.query('SELECT pg_try_advisory_lock(hashtext($1)) AS ok', ['kapbeni_fatura_' + siparisId]);
    if (!l.rows[0].ok) return { sonuc: 'kilitli', mesaj: 'Bu sipariş için fatura işlemi zaten sürüyor' };
    try { return await isleIc(siparisId, { zorla }); }
    finally { await c.query('SELECT pg_advisory_unlock(hashtext($1))', ['kapbeni_fatura_' + siparisId]).catch(() => {}); }
  } catch (e) {
    console.error('[fatura] isle', siparisId, e.message);
    return { sonuc: 'hata', mesaj: e.message };
  } finally { c.release(); }
}

async function isleIc(siparisId, { zorla }) {
  const yukle = async () => (await pool.query('SELECT * FROM paket_siparisleri WHERE id=$1', [siparisId])).rows[0];
  let s = await yukle();
  if (!s) return { sonuc: 'atlandi', mesaj: 'sipariş yok' };
  if (s.durum !== 'odendi') return { sonuc: 'atlandi', mesaj: 'sipariş ödenmiş değil (' + s.durum + ')' };
  // Paket 26-G: Rechnung kommt vom Gateway (fatura.hazir) – hier nur PDF/Mail nachholen bzw. Stand abfragen
  if (s.saglayici === 'cankartim_gateway') return require('./gateway').faturaTakip(s.id);
  if (s.fatura_durum === 'gonderildi' || s.fatura_durum === 'iptal' || s.fatura_durum === 'yok') return { sonuc: 'atlandi', mesaj: 'fatura durumu ' + s.fatura_durum };

  const a = await B.kolaybi.ayar();
  if (a.durum !== 'hazir') {
    const m = a.durum === 'kapali' ? 'KolayBi bağlı değil (Admin › Entegrasyonlar › KolayBi)' : 'KolayBi eksik: ' + a.eksik.join(', ');
    if (s.fatura_hata !== m) await guncelle(s.id, { fatura_hata: m });
    return { sonuc: 'bekliyor', mesaj: m };
  }
  if (!a.otomatik && !zorla) return { sonuc: 'bekliyor', mesaj: 'Otomatik fatura kapalı (Entegrasyonlar › KolayBi)' };
  const cfg = a.cfg;
  // Kein echter Beleg für Testzahlungen, kein Testbeleg für echte Zahlungen
  if (cfg.mod === 'live' && (B.ortam() !== 'prod' || s.saglayici_mod !== 'live')) {
    const m = 'Staging/Sandbox ödemesi: canlı KolayBi hesabında yasal belge kesilmez (yalnız Prod ve gerçek ödeme). Test için KolayBi modunu “test” yapın.';
    if (s.fatura_hata !== m) { await guncelle(s.id, { fatura_hata: m, fatura_sonraki_deneme: new Date(Date.now() + 864e5) }); await olay(s.id, 'fatura_bekliyor', { mesaj: m }); }
    return { sonuc: 'bekliyor', mesaj: m };
  }
  if (cfg.mod !== 'live' && s.saglayici_mod === 'live') {
    const m = 'Gerçek ödeme: KolayBi test modunda fatura kesilmez. KolayBi’yi canlı moda alın.';
    if (s.fatura_hata !== m) await guncelle(s.id, { fatura_hata: m });
    return { sonuc: 'bekliyor', mesaj: m };
  }
  if (!zorla && s.fatura_durum === 'hata' && s.fatura_sonraki_deneme && new Date(s.fatura_sonraki_deneme) > new Date()) return { sonuc: 'atlandi', mesaj: 'bekleme süresi' };
  if (!zorla && s.fatura_durum === 'hata' && (s.fatura_deneme || 0) >= AZAMI_DENEME) return { sonuc: 'atlandi', mesaj: 'azami deneme — elle “Yeniden dene”' };

  const user = s.user_id ? (await pool.query('SELECT id, email, efatura_mukellef FROM users WHERE id=$1', [s.user_id])).rows[0] : null;
  const K = B.kolaybi;
  try {
    // ── 1. Entwurf (nur wenn noch keiner existiert) ─────────────────────────
    if (!s.fatura_uuid && !s.kolaybi_belge_id) {
      const sz = senaryoBelirle(s, user);
      if (!sz.ok) { await hataYaz(s, sz.grund, { deneme: false }); await guncelle(s.id, { fatura_durum: 'hata' }); return { sonuc: 'hata', mesaj: sz.grund }; }
      const kurumsal = s.tur === 'kurumsal';
      const alici = { kurumsal, unvan: s.fatura_unvan, ad_soyad: s.fatura_ad_soyad, vkn: s.fatura_vkn, vergi_dairesi: s.fatura_vergi_dairesi, email: s.fatura_eposta, telefon: s.fatura_telefon };
      // Cari immer aus dem Rechnungs-Schnappschuss der Bestellung (VKN kann sich je Bestellung ändern);
      // ein bestehender Cari wird über „Kayıt zaten mevcut“ + Suche mit derselben Kennnummer gefunden.
      const cariId = await K.cariHazirla(cfg, alici, { siparisId: s.id });
      const adresId = await K.adresHazirla(cfg, cariId, { adres: s.fatura_adres, il: s.fatura_il, ilce: s.fatura_ilce }, { siparisId: s.id });
      // Kupon (08.12.2026): Positionen zum vollen Netto-Listenpreis, Rabatt als Belegrabatt (indirim_netto).
      const kalemler = await faturaKalemleri(s, cfg, K);
      const indirimNetto = Number(s.indirim_netto || 0);
      const f = await K.faturaOlustur(cfg, {
        cariId, adresId, tarih: istanbulTarih(), senaryo: sz.senaryo, email: s.fatura_eposta,
        aciklama: `Kap Beni sipariş ${s.siparis_no}${s.kupon_kodu ? ' · kupon ' + s.kupon_kodu : ''}`,
        odemeTarihi: s.odendi_at ? istanbulTarih(s.odendi_at) : null,
        kalemler, indirimNetto,
      }, { siparisId: s.id });
      await guncelle(s.id, { kolaybi_belge_id: f.belgeId, kolaybi_cari_id: cariId, fatura_senaryo: sz.senaryo, fatura_tipi: sz.tip });
      if (kurumsal && s.user_id && cfg.mod === 'live') await pool.query('UPDATE users SET kolaybi_cari_id=$2 WHERE id=$1', [s.user_id, cariId]);
      await olay(s.id, 'fatura_taslak', { belge_id: f.belgeId, senaryo: sz.senaryo, mod: cfg.mod });
      s = await yukle();
    }
    // ── 2. e-Beleg (GİB) ────────────────────────────────────────────────────
    if (!s.fatura_uuid) {
      const e = await K.eBelgeOlustur(cfg, s.kolaybi_belge_id, { siparisId: s.id });
      await guncelle(s.id, { fatura_uuid: e.uuid, fatura_no: e.no || s.fatura_no, fatura_tarihi: new Date(), fatura_durum: 'olusturuldu', fatura_hata: null,
        fatura_sonraki_deneme: null, fatura_url: `/api/odeme/siparis/${s.siparis_no}/fatura` });
      await olay(s.id, 'fatura_olusturuldu', { no: e.no, uuid: e.uuid, senaryo: s.fatura_senaryo, mod: cfg.mod });
      s = await yukle();
    }
    // ── 3. PDF + Mail (nicht fatal: Beleg existiert, Warteschlange holt nach) ─
    if (!s.fatura_pdf_yol || !fs.existsSync(s.fatura_pdf_yol)) {
      try { const buf = await K.pdfAl(cfg, s.fatura_uuid); await guncelle(s.id, { fatura_pdf_yol: pdfKaydet(s, buf) }); s = await yukle(); }
      catch (e) { await guncelle(s.id, { fatura_hata: 'PDF alınamadı: ' + e.message, fatura_sonraki_deneme: new Date(Date.now() + 30 * 60000) });
        await olay(s.id, 'fatura_pdf_hata', { mesaj: e.message }); return { sonuc: 'olusturuldu', mesaj: 'Belge oluşturuldu, PDF sonra alınacak' }; }
    }
    // Fix-Paket 2: wie Gateway-Weg nie an Testkonten/Testadressen (bilgiMail.mailErlaubt), protokolliert
    if (!s.fatura_mail_at && s.fatura_eposta) {
      const BM = require('./bilgiMail');
      const u = await BM.alici(s.user_id).catch(() => null);
      if (!BM.mailErlaubt(s.fatura_eposta, u ? u.test_verisi : s.test_verisi)) {
        if (!s.fatura_mail_atlandi_at) {
          await guncelle(s.id, { fatura_hata: null, fatura_sonraki_deneme: null, fatura_mail_atlandi_at: new Date() });
          await olay(s.id, 'fatura_mail_atlandi', { sebep: 'test_hesabi_veya_adres_yok' });
        }
        return { sonuc: 'olusturuldu', mesaj: 'Test hesabı: e-posta gönderilmedi' };
      }
    }
    if (!s.fatura_mail_at && s.fatura_eposta) {
      const r = await B.mail({ to: s.fatura_eposta, subject: `Faturanız — ${s.siparis_no} · Kap Beni`, html: mailHtml(s),
        attachments: [{ filename: `fatura-${s.siparis_no}.pdf`, content: fs.readFileSync(s.fatura_pdf_yol).toString('base64') }] });
      if (r && r.gonderildi) {
        await guncelle(s.id, { fatura_mail_at: new Date(), fatura_durum: 'gonderildi', fatura_hata: null, fatura_sonraki_deneme: null });
        await olay(s.id, 'fatura_gonderildi', { kanal: r.kanal });
        return { sonuc: 'gonderildi', mesaj: 'Fatura oluşturuldu ve müşteriye gönderildi' };
      }
      await guncelle(s.id, { fatura_hata: 'E-posta gönderilemedi (' + (r?.kanal || '?') + (r?.hata ? ': ' + r.hata : '') + ')', fatura_sonraki_deneme: new Date(Date.now() + 60 * 60000) });
      await olay(s.id, 'fatura_mail_hata', { kanal: r?.kanal || null, hata: r?.hata || null });
      return { sonuc: 'olusturuldu', mesaj: 'Belge oluşturuldu, e-posta gönderilemedi' };
    }
    return { sonuc: s.fatura_durum, mesaj: 'tamam' };
  } catch (e) {
    const fresh = await yukle();
    await hataYaz(fresh, e.message || String(e));
    return { sonuc: 'hata', mesaj: e.message || String(e) };
  }
}

/** Entkoppelt anstoßen (nach Verbuchung). Wirft nie, blockiert die Zahlung nie. */
function kuyrugaAl(siparisId) {
  setImmediate(() => { isle(siparisId).catch((e) => console.error('[fatura] kuyruk', e.message)); });
}

/** Cron: fällige Bestellungen abarbeiten (max. 20 je Lauf, nacheinander – kein Sturm auf KolayBi). */
async function kuyruk() {
  const a = await B.kolaybi.ayar();
  if (a.durum !== 'hazir' || !a.otomatik) return { islenen: 0, durum: a.durum };
  const { rows } = await pool.query(`SELECT id FROM paket_siparisleri
     WHERE durum='odendi' AND COALESCE(saglayici,'iyzico') <> 'cankartim_gateway' AND (
       (fatura_durum='bekliyor' AND (fatura_sonraki_deneme IS NULL OR fatura_sonraki_deneme <= now()))
       OR (fatura_durum='hata' AND fatura_deneme < $1 AND (fatura_sonraki_deneme IS NULL OR fatura_sonraki_deneme <= now()))
       OR (fatura_durum='olusturuldu' AND fatura_mail_atlandi_at IS NULL AND (fatura_sonraki_deneme IS NULL OR fatura_sonraki_deneme <= now())))
     ORDER BY odendi_at LIMIT 20`, [AZAMI_DENEME]);
  let n = 0;
  for (const r of rows) { await isle(r.id); n++; }
  return { islenen: n, durum: a.durum };
}

module.exports = { pdfKaydet, isle, kuyrugaAl, kuyruk, senaryoBelirle, B, PDF_KOK, AZAMI_DENEME, istanbulTarih };
