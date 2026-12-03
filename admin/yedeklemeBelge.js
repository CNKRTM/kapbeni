// Druckvorlagen der Yedekleme-Seite (Kılavuz = Felaket kurtarma kılavuzu, Rapor).
// Eine Quelle für Bildschirm und PDF: die Oberfläche zeigt dieselben Abschnitte, die PDF-Engine
// rendert sie. Nur eigene Texte und HTML-escapte DB-Werte; keine externen Ressourcen.
const { kac } = require('../api/src/lib/pdfMotoru');

const TZ = 'Europe/Istanbul';
const zaman = (d) => d ? new Date(d).toLocaleString('tr-TR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const DURUM = { basarili: 'Başarılı', hata: 'Hata', calisiyor: 'Çalışıyor', bekliyor: 'Bekliyor' };

/** Abschnitte des Notfall-/Bedienhandbuchs (statisch). */
const KILAVUZ = [
  ['Ne yedeklenir?', `<ul><li><b>Gece yedeği</b>: veritabanı (pg_dump), ayarlar ve kurulum dosyaları; şifreli tek arşiv, kendini doğrular.</li>
    <li><b>Yüklemeler</b>: ilan fotoğrafları ve belgeler; değişiklik yoksa atlanır.</li>
    <li><b>PITR</b> (isteğe bağlı): temel yedek + sürekli WAL arşivi; herhangi bir dakikaya dönüş.</li>
    <li><b>Dondurma</b>: elle müdahaleden önce anlık şifreli kopya.</li></ul>
    <p>Her dosya önce yerelde (<code>/var/backups/kapbeni</code>) oluşur, sonra NAS ve/veya R2'ye gönderilir ve geri okunarak sha256 ile doğrulanır.
    Yerel kopya ancak doğrulanmış harici kopya varsa silinir. Harici silmeler yalnız onaylı planla (onay kelimesi SİL) yapılır.</p>`],
  ['Etkinleştirme (sırayla, sunucuda root)', `<ol><li><code>/opt/kapbeni/ops/yedekleme/aktiflestir.sh --anahtar</code> → anahtarı kâğıda / parola yöneticisine yazın.</li>
    <li>Entegrasyonlar: <b>r2_yedek</b> (bucket <code>kapbeni-yedek</code>, ayrı token) ve/veya <b>nas_yedek</b>
      (öneri: Tailscale <code>cankartim-nas</code>, yalnız Kap Beni’ye ait ayrı klasör ör. <code>/mnt/…/kapbeni-yedek</code> — Burak açar;
      NAS'ta rrsync ile bu klasöre sınırlı anahtar; Cankartim verilerine erişim yok). Bağlantı testi yeşil olmalı.</li>
    <li>Yapılandırma: hedefleri işaretleyin, alıcı e-posta girin, test e-postası gönderin.</li>
    <li><code>aktiflestir.sh --temel</code> (zamanlayıcıları kurar), sonra panelde <b>Aktif yap</b> ve <b>Şimdi yedekle</b>. Geçmişte “Başarılı”, hedeflerde “Doğrulandı” görünmeli.</li>
    <li>Geri yükleme → <b>Aylık testi şimdi çalıştır</b>; Rapor yeşil olmalı.</li>
    <li>PITR (isteğe bağlı): <code>aktiflestir.sh --pitr</code>, gösterilen adımlarla Postgres'i <b>bir kez</b> yeniden başlatın (04:15–05:45 dışında), temel yedeği alın, <code>aktiflestir.sh --pitr-timer</code>. Sonra PITR testi.</li></ol>`],
  ['Acil durum: veritabanı bozuldu', `<ol><li>Önce dondurun (Dondur düğmesi) veya <code>ops/yedekleme/dondur.sh acil</code>.</li>
    <li>Geri yükleme → kuru çalışma ile hedef zamanı kontrol edin.</li>
    <li>Tam veya PITR geri yükleme → <code>sattigitti_geri</code>. Verileri kontrol edin.</li>
    <li>Canlıya geçiş elle ve bilinçli yapılır (panel canlı veritabanının üzerine yazmaz): <code>ops/yedekleme/NOTFALL-BLATT.md</code>, bölüm 4.</li>
    <li>Tek müşteri silindiyse: Seçici geri yükleme (yalnız ekler; KVKK ile silinmiş hesaplar geri getirilmez).</li></ol>`],
  ['Sunucu tamamen kayıp', `<p>Yeni sunucu kurulur, anahtar dosyası geri konur, son gece yedeği NAS veya R2'den indirilir:</p>
    <pre>openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:yedek.anahtar -in X.tar.zst.enc | zstd -d | tar x</pre>
    <p>Arşivdeki MANIFEST.json ve <code>NOTFALL-BLATT.md</code> adımları izlenir. Dondurma arşivi <code>/etc/kapbeni.env</code> içerir: yalnız şifreli paylaşın.</p>`],
  ['Kapatma', `<p>Panelde <b>Pasif yap</b>; sunucuda <code>ops/yedekleme/devre-disi.sh --evet</code> zamanlayıcıları, WAL arşivini ve slotu kapatır.
    Mevcut yedekler silinmez. <code>ops/yedekleme/denetim.sh</code> durumu salt okunur gösterir.</p>`],
];

const CSS = `@page{size:A4;margin:16mm 14mm 18mm}*{box-sizing:border-box}body{font-family:"Noto Sans","DejaVu Sans",sans-serif;color:#1e293b;font-size:10.5pt;line-height:1.55;margin:0}
h1{font-size:17pt;margin:0 0 2mm;color:#1a2e4a}h2{font-size:12pt;margin:7mm 0 2mm;color:#1a2e4a;border-bottom:1px solid #e2e8f0;padding-bottom:1mm;page-break-after:avoid}
.alt{color:#64748b;font-size:9pt;margin-bottom:5mm}code,pre{font-family:"Noto Sans Mono","DejaVu Sans Mono",monospace;font-size:9pt;background:#f1f5f9;border-radius:3px;padding:0 2px}
pre{padding:2mm 3mm;white-space:pre-wrap;word-break:break-all}table{width:100%;border-collapse:collapse;font-size:9pt;margin-top:2mm}th,td{text-align:left;border-bottom:1px solid #e2e8f0;padding:1.5mm 2mm;vertical-align:top}
th{color:#64748b;font-size:8pt;text-transform:uppercase}.kart{display:inline-block;width:48%;border:1px solid #e2e8f0;border-radius:3mm;padding:3mm;margin:0 1% 3mm 0;vertical-align:top}
.kart b{display:block;font-size:13pt}.ok{color:#15803d}.kotu{color:#b91c1c}.gri{color:#64748b}section{page-break-inside:avoid}.ayak{margin-top:8mm;color:#94a3b8;font-size:8pt}`;

function sayfa(baslik, alt, govde) {
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>${kac(baslik)}</title><style>${CSS}</style></head><body>
<h1>${kac(baslik)}</h1><div class="alt">${alt}</div>${govde}
<div class="ayak">Kap Beni yönetim paneli · oluşturma ${kac(zaman(new Date()))} (İstanbul) · yerel PDF motoru</div></body></html>`;
}

function kilavuzHtml() {
  return sayfa('Felaket kurtarma kılavuzu — Yedekleme', 'Kap Beni (kapbeni.com) · sunucu yedekleri, geri yükleme ve acil durum adımları',
    KILAVUZ.map(([b, h]) => `<section><h2>${kac(b)}</h2>${h}</section>`).join(''));
}

/** r: Antwort von /yedekleme/rapor, durum: { aktif, son_yedek } (optional) */
function raporHtml(r, durum = {}) {
  const kart = (t, x, gun) => { const iyi = x && x.durum === 'basarili' && gun != null && gun <= 35;
    return `<div class="kart">${kac(t)}<b class="${iyi ? 'ok' : 'kotu'}">${x ? (gun === 0 ? 'Bugün' : kac(gun) + ' gün önce') : 'Hiç yapılmadı'}</b>
      <span class="gri">${x ? kac(zaman(x.bitis)) + ' · ' + kac(DURUM[x.durum] || x.durum) : 'aylık test zorunlu'}</span></div>`; };
  const satir = (x) => `<tr><td>${kac(x.id)}</td><td>${kac(x.tur)}</td><td>${kac(DURUM[x.durum] || x.durum)}</td><td>${kac(zaman(x.baslangic))}</td><td>${kac(zaman(x.bitis))}</td>
    <td>${kac(x.ozet ? JSON.stringify(x.ozet).slice(0, 200) : '')}</td></tr>`;
  const ust = `Durum: <b>${durum.aktif ? 'aktif' : 'pasif'}</b> · son başarılı gece yedeği: ${kac(durum.son_yedek ? zaman(durum.son_yedek.bitis) : 'yok')}`;
  return sayfa('Yedekleme raporu — geri yükleme testleri', ust,
    `<section>${kart('Son aylık geri yükleme testi', r.aylik, r.aylik_gun)}${kart('Son PITR testi', r.pitr, r.pitr_gun)}</section>
     <section><h2>Geri yükleme ve test geçmişi</h2>${r.gecmis.length ? `<table><thead><tr><th>#</th><th>Tür</th><th>Durum</th><th>Başlangıç</th><th>Bitiş</th><th>Özet</th></tr></thead><tbody>${r.gecmis.map(satir).join('')}</tbody></table>` : '<p class="gri">Kayıt yok.</p>'}</section>`);
}

module.exports = { KILAVUZ, kilavuzHtml, raporHtml };
