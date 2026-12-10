// ════════════════════════════════════════════════════════════════════════════
//  HTML-Vorlagen für die lokale PDF-Engine (kapbeni-pdf, lib/pdfMotoru.js) — Etappe 2, 08.12.2026.
//  Vorlage: Cankartim 08-bauplan-pdf-engine + 05 (onsite-payment-receipt/iade-belgesi-html.ts).
//
//  Belege, die KolayBi NICHT liefert. Keiner davon ist eine Rechnung: die rechtlich maßgebliche
//  Rechnung ist der GİB-Beleg (e-Fatura/e-Arşiv) aus KolayBi. Jede Vorlage sagt das sichtbar.
//   - siparis_ozeti   Sipariş özeti (Kunde, Hesabım)
//   - odeme_makbuzu   Ödeme makbuzu (Zahlungsbestätigung)
//   - iade_belgesi    İade bilgi belgesi
//   - finans_raporu   Aylık finans raporu (Admin)
//  Alles eingebettet (Logo als data:-URI, keine Netzanfragen – die Engine blockiert sie ohnehin).
//  Firmendaten nur aus Kapbeni_Prod/src/src/data/sirket.ts (eine Quelle, nichts erfunden; leere Felder entfallen).
// ════════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const { kac } = require('./pdfMotoru');

const SIRKET_TS = '/opt/kapbeni/Kapbeni_Prod/src/src/data/sirket.ts';
const LOGO = '/opt/kapbeni/admin/public/img/kapbeni-logo.webp';
let _sirket = null; let _logo = null;
function sirket() {
  if (_sirket) return _sirket;
  const o = {};
  try {
    const t = fs.readFileSync(SIRKET_TS, 'utf8');
    const blok = t.slice(t.indexOf('export const SIRKET'), t.indexOf('}', t.indexOf('export const SIRKET')));
    for (const m of blok.matchAll(/^\s*(\w+):\s*'([^']*)'/gm)) o[m[1]] = m[2];
  } catch { /* leer lassen */ }
  return (_sirket = o);
}
function logo() {
  if (_logo !== null) return _logo;
  try { _logo = 'data:image/webp;base64,' + fs.readFileSync(LOGO).toString('base64'); } catch { _logo = ''; }
  return _logo;
}

const tl = (n) => (n == null ? '—' : Number(n).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TL');
const tarih = (d) => (d ? new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const gun = (d) => (d ? new Date(d).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');

const CSS = `@page{size:A4;margin:16mm 15mm 18mm}*{box-sizing:border-box}body{font-family:"Noto Sans","DejaVu Sans",sans-serif;color:#1e293b;font-size:10pt;line-height:1.5;margin:0}
.kopf{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #b61722;padding-bottom:4mm;margin-bottom:5mm}
.kopf img{height:13mm}.kopf .sag{text-align:right;font-size:8.5pt;color:#475569}
h1{font-size:16pt;margin:0 0 1mm;color:#1a2e4a}.alt{color:#64748b;font-size:9pt;margin-bottom:5mm}
.uyari{border:1px solid #fde68a;background:#fffbeb;color:#92400e;border-radius:2mm;padding:2.5mm 3mm;font-size:8.5pt;margin:4mm 0}
table{width:100%;border-collapse:collapse;font-size:9.5pt;margin-top:2mm}th,td{text-align:left;border-bottom:1px solid #e2e8f0;padding:1.8mm 2mm;vertical-align:top}
th{color:#64748b;font-size:8pt;text-transform:uppercase;font-weight:600}td.r,th.r{text-align:right}tr.top td{font-weight:700;border-top:1.5px solid #1a2e4a;border-bottom:none}
.iki{display:flex;gap:6mm}.iki>div{flex:1;border:1px solid #e2e8f0;border-radius:2.5mm;padding:3mm}.iki b{display:block;color:#1a2e4a;margin-bottom:1mm}
.ayak{margin-top:10mm;color:#94a3b8;font-size:7.5pt;border-top:1px solid #e2e8f0;padding-top:2mm}.kart{display:inline-block;width:23.5%;border:1px solid #e2e8f0;border-radius:2.5mm;padding:2.5mm;margin:0 1% 2mm 0;vertical-align:top}
.kart small{color:#64748b;font-size:8pt}.kart b{display:block;font-size:12pt;color:#1a2e4a}`;

function kopf(baslik, alt) {
  const s = sirket();
  return `<div class="kopf"><div>${logo() ? `<img src="${logo()}" alt="Kap Beni">` : '<b>Kap Beni</b>'}</div>
    <div class="sag"><b>${kac(s.unvan || 'Compendus Bilişim Teknolojileri İthalat ve İhracat Ltd. Şti.')}</b><br>
    ${kac([s.adres, s.ilce, s.il, s.postaKodu].filter(Boolean).join(', '))}${s.vkn ? `<br>VKN ${kac(s.vkn)}${s.vergiDairesi ? ' · ' + kac(s.vergiDairesi) : ''}` : ''}<br>${kac(s.alanAdi || 'kapbeni.com')} · ${kac(s.destekEposta || '')}</div></div>
    <h1>${kac(baslik)}</h1><div class="alt">${alt}</div>`;
}
const sayfa = (govde, baslik) => `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>${kac(baslik)}</title><style>${CSS}</style></head><body>${govde}
  <div class="ayak">Bu belge Kap Beni sisteminden ${kac(tarih(new Date()))} tarihinde oluşturulmuştur. Kap Beni yalnızca ilan platformudur; kullanıcılar arasındaki alım satıma taraf değildir.</div></body></html>`;

const FATURA_DEGIL = 'Bu belge fatura değildir. Yasal fatura, Compendus tarafından KolayBi üzerinden düzenlenen e-Fatura / e-Arşiv faturadır.';
const alici = (s) => `<div><b>Müşteri</b>${s.tur === 'kurumsal'
  ? `${kac(s.fatura_unvan)}<br>VKN ${kac(s.fatura_vkn || '—')} · ${kac(s.fatura_vergi_dairesi || '—')}`
  : kac(s.fatura_ad_soyad)}<br>${kac([s.fatura_adres, s.fatura_ilce, s.fatura_il, s.fatura_posta_kodu].filter(Boolean).join(', '))}<br>${kac(s.fatura_eposta || '')}${s.musteri_no ? `<br>Müşteri no ${kac(s.musteri_no)}` : ''}</div>`;
// Kupon (08.12.2026): Netto-Sicht wie auf der Rechnung – Listenpreis netto, İskonto netto (Belegrabatt), Matrah, KDV, Toplam
const tutarTablosu = (s) => `<table><thead><tr><th>Hizmet</th><th class="r">Liste fiyatı (KDV hariç)</th><th class="r">İskonto (KDV hariç)</th><th class="r">Matrah</th><th class="r">KDV %${Number(s.kdv_orani)}</th><th class="r">Toplam</th></tr></thead>
  <tbody><tr><td>${kac(s.urun_adi)}${s.kupon_kodu ? `<br><small>Kupon ${kac(s.kupon_kodu)}</small>` : ''}</td><td class="r">${tl(s.netto_toplam ?? s.ara_toplam)}</td><td class="r">${tl(s.indirim_netto || 0)}</td>
  <td class="r">${tl(s.matrah ?? s.ara_toplam)}</td><td class="r">${tl(s.kdv_tutari)}</td><td class="r"><b>${tl(s.toplam)}</b></td></tr></tbody></table>`;
const DURUM = { beklemede: 'Ödeme bekleniyor', odendi: 'Ödendi', basarisiz: 'Başarısız', iptal: 'İptal', iade: 'İade edildi' };
const FATURA = { yok: '—', bekliyor: 'Fatura bekliyor', olusturuldu: 'Fatura düzenlendi', gonderildi: 'Fatura düzenlendi ve gönderildi', hata: 'Fatura bekliyor', iptal: 'İptal' };

/** Sipariş özeti */
function siparisOzetiHtml(s) {
  return sayfa(`${kopf('Sipariş Özeti', `Sipariş ${kac(s.siparis_no)} · ${kac(tarih(s.created_at))}`)}
    <div class="iki">${alici(s)}<div><b>Sipariş</b>Durum: ${kac(DURUM[s.durum] || s.durum)}<br>Ödeme: ${kac(tarih(s.odendi_at))}${s.saglayici === 'kampanya' ? ' <i>(kampanya, ödeme yok)</i>' : s.saglayici_mod !== 'live' ? ' <i>(test/sandbox)</i>' : ''}<br>
      Fatura: ${kac(FATURA[s.fatura_durum] || s.fatura_durum)}${s.fatura_no ? ' · No ' + kac(s.fatura_no) : ''}</div></div>
    ${tutarTablosu(s)}<div class="uyari">${FATURA_DEGIL}</div>`, 'Sipariş Özeti ' + s.siparis_no);
}

/** Ödeme makbuzu (nur für bezahlte Bestellungen) */
function odemeMakbuzuHtml(s) {
  return sayfa(`${kopf('Ödeme Makbuzu', `Sipariş ${kac(s.siparis_no)} · ödeme ${kac(tarih(s.odendi_at))}`)}
    <div class="iki">${alici(s)}<div><b>Ödeme</b>Ödeme kuruluşu: ${s.saglayici === 'kampanya' ? 'yok (kampanya, 0 TL)' : 'iyzico' + (s.saglayici_mod !== 'live' ? ' (test/sandbox)' : '')}<br>Tutar: <b>${tl(s.odenen_tutar ?? s.toplam)}</b><br>
      Taksit: ${s.taksit ? kac(String(s.taksit)) : 'Tek çekim'}<br>İşlem no: ${kac(s.iyzico_payment_id || '—')}</div></div>
    ${tutarTablosu(s)}<div class="uyari">${FATURA_DEGIL} Kart bilgileri Kap Beni’de saklanmaz.</div>`, 'Ödeme Makbuzu ' + s.siparis_no);
}

const SEBEP_AD = { double_payment: 'Mükerrer ödeme', buyer_request: 'Müşteri talebi', fraud: 'Dolandırıcılık şüphesi', other: 'Diğer' };
const TEIL = { bekliyor: 'Bekliyor', basarili: 'Tamamlandı', hata: 'Hata', manuel: 'Elle işlem gerekli', gerekmez: 'Gerekmiyor' };

/** İade bilgi belgesi */
function iadeBelgesiHtml(s, i) {
  return sayfa(`${kopf('İade Bilgi Belgesi', `Sipariş ${kac(s.siparis_no)} · iade ${kac(tarih(i.created_at))}`)}
    <div class="iki">${alici(s)}<div><b>İade</b>Tutar: <b>${tl(i.tutar)}</b><br>Sebep: ${kac(SEBEP_AD[i.sebep] || i.sebep)}<br>
      Ödeme işlemi: ${i.odeme_aksiyon === 'cancel' ? 'İptal (aynı gün)' : 'İade'} · ${kac(TEIL[i.odeme_durum])}${i.odeme_ref ? '<br>Referans ' + kac(i.odeme_ref) : ''}</div></div>
    <table><thead><tr><th>Adım</th><th>Durum</th><th>Not</th></tr></thead><tbody>
      <tr><td>Ödemenin iadesi (iyzico)</td><td>${kac(TEIL[i.odeme_durum])}</td><td>${kac(i.odeme_hata || '')}</td></tr>
      <tr><td>Paket / kredi geri alındı</td><td>${kac(TEIL[i.hak_durum])}</td><td>${i.hak_detay?.kullanilmis ? kac(`${i.hak_detay.kullanilmis} TL kredi önceden kullanılmış`) : ''}</td></tr>
      <tr><td>Fatura (e-Arşiv iptal / e-Fatura)</td><td>${kac(TEIL[i.belge_durum])}</td><td>${kac(i.belge_hata || (s.fatura_no ? 'Fatura no ' + s.fatura_no : ''))}</td></tr>
    </tbody></table>
    ${tutarTablosu(s)}<div class="uyari">Bu belge iade faturası değildir; iade işleminin bilgi dökümüdür. Tutarın karta yansıma süresi bankaya bağlıdır.</div>`, 'İade ' + s.siparis_no);
}

/** Aylık finans raporu. v = { ay, ozet, satirlar, iadeler } aus echten DB-Werten */
function finansRaporHtml(v) {
  const o = v.ozet || {};
  const k = (l, w, a = '') => `<div class="kart"><small>${kac(l)}</small><b>${w}</b><small>${kac(a)}</small></div>`;
  return sayfa(`${kopf('Aylık Finans Raporu', `Dönem ${kac(v.ay)} · yalnız ödenmiş ilan paketi / kredi siparişleri${v.test ? ' · test verileri dahil' : ''}`)}
    ${k('Brüt (KDV dahil)', tl(o.brutto), `${o.adet || 0} ödeme`)}${k('Net', tl(o.netto))}${k('KDV', tl(o.kdv))}${k('İade', tl(o.iade_tutar), `${o.iade_adet || 0} iade`)}
    ${k('Faturası bekleyen', String(o.belgesiz || 0), 'ödenmiş, belgesiz')}${k('Fatura kesilen', String(o.faturali || 0))}
    <table><thead><tr><th>Tarih</th><th>Sipariş</th><th>Müşteri</th><th>Hizmet</th><th class="r">Net</th><th class="r">KDV</th><th class="r">Toplam</th><th>Fatura</th></tr></thead><tbody>
    ${(v.satirlar || []).map((s) => `<tr><td>${kac(gun(s.odendi_at))}</td><td>${kac(s.siparis_no)}${s.durum === 'iade' ? ' (iade)' : ''}</td><td>${kac(s.musteri || '')}</td><td>${kac(s.urun_adi)}</td>
      <td class="r">${tl(s.ara_toplam)}</td><td class="r">${tl(s.kdv_tutari)}</td><td class="r">${tl(s.toplam)}</td><td>${kac(s.fatura_no || FATURA[s.fatura_durum] || '')}</td></tr>`).join('')
      || '<tr><td colspan="8" style="text-align:center;color:#94a3b8">Bu dönemde ödeme yok</td></tr>'}
    <tr class="top"><td colspan="4">Toplam</td><td class="r">${tl(o.netto)}</td><td class="r">${tl(o.kdv)}</td><td class="r">${tl(o.brutto)}</td><td></td></tr></tbody></table>
    <div class="uyari">Rapor yalnız Kap Beni veritabanındaki kayıtlardan oluşur. Yasal defter kayıtları KolayBi / mali müşavirde tutulur.</div>`, 'Finans ' + v.ay);
}

/** Testdruck der Engine (keine Kundendaten) */
function testSayfasiHtml() {
  return sayfa(`${kopf('PDF Motoru Test Sayfası', 'Türkçe karakter testi: ğüşıöç ĞÜŞİÖÇ · ₺ · “tırnak”')}
    <table><thead><tr><th>Alan</th><th>Değer</th></tr></thead><tbody><tr><td>Örnek satır</td><td>ÖRNEK — gerçek veri değildir</td></tr></tbody></table>
    <div class="uyari">Test baskısı. Gerçek müşteri veya tutar içermez.</div>`, 'PDF Test');
}

const VORLAGEN = [
  { kod: 'siparis_ozeti', ad: 'Sipariş özeti', kullanim: 'Müşteri (Hesabım › Siparişlerim), Admin sipariş detayı', fatura: false },
  { kod: 'odeme_makbuzu', ad: 'Ödeme makbuzu', kullanim: 'Ödenmiş siparişler (müşteri ve admin)', fatura: false },
  { kod: 'iade_belgesi', ad: 'İade bilgi belgesi', kullanim: 'Admin › İadeler', fatura: false },
  { kod: 'finans_raporu', ad: 'Aylık finans raporu', kullanim: 'Admin › Finans Özeti', fatura: false },
  { kod: 'test', ad: 'Test sayfası', kullanim: 'Admin › PDF Motoru (Test baskısı)', fatura: false },
];

module.exports = { siparisOzetiHtml, odemeMakbuzuHtml, iadeBelgesiHtml, finansRaporHtml, testSayfasiHtml, VORLAGEN, sirket };
