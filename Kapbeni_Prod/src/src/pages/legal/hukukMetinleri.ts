// ════════════════════════════════════════════════════════════════════════════
//  Rechtsseiten (Arbeitspaket D, 08.11.2026; Stand der Texte siehe surumler.json).
//
//  Die 15 Texte liegen als reine HTML-Fragmente unter ./metinler/<slug>.html
//  (aufbereitet aus kapbeni/legal-entwurf: interne Prüfmarken entfernt,
//  Firmendaten als {{token}}). Firmendaten werden zur Laufzeit ausschließlich
//  aus SIRKET gefüllt — nie von Hand in einen Text schreiben. Leere SIRKET-
//  Felder erscheinen dezent als „(eklenecek)“, nie als rohe Klammer.
//
//  Die Fragmente werden erst beim Öffnen einer Rechtsseite nachgeladen
//  (import.meta.glob, je Text ein eigener Chunk) — das Hauptbundle bleibt klein.
// ════════════════════════════════════════════════════════════════════════════
import { SIRKET, sirketYukle, tamAdres } from '../../data/sirket'

export interface HukukMetni {
  slug: string
  baslik: string      // kurzer Titel für Footer, Seitentitel, Links
}

// Reihenfolge = Reihenfolge im Block „İlgili Metinler“ der Texte
export const HUKUK_METINLERI: HukukMetni[] = [
  // Stufe D2 (02.12.2026): Texte v2.0 — neue Slugs iade-ve-cayma,
  // kurumsal-uyelik-sozlesmesi; alte Adressen über HUKUK_ALIAS.
  { slug: 'kvkk', baslik: 'KVKK Aydınlatma Metni' },
  { slug: 'acik-riza', baslik: 'Açık Rıza Metni' },
  { slug: 'cerez-politikasi', baslik: 'Çerez Politikası' },
  { slug: 'gizlilik-politikasi', baslik: 'Gizlilik Politikası' },
  { slug: 'kullanim-kosullari', baslik: 'Kullanım Koşulları' },
  { slug: 'uyelik-sozlesmesi', baslik: 'Üyelik Sözleşmesi' },
  { slug: 'ilan-verme-kurallari', baslik: 'İlan Verme Kuralları' },
  { slug: 'yasakli-urunler', baslik: 'Yasaklı Ürünler ve İçerikler' },
  // UI A Stufe 4: frueher guvenli-alisveris („Güvenli Alışveriş Rehberi“), neutral umbenannt
  { slug: 'alisveris-ipuclari', baslik: 'Alışveriş İpuçları' },
  { slug: 'hak-ihlali-bildirimi', baslik: 'Hak İhlali Bildirimi' },
  { slug: 'kurumsal-uyelik-sozlesmesi', baslik: 'Kurumsal Üyelik Sözleşmesi' },
  { slug: 'mesafeli-satis', baslik: 'Mesafeli Satış Sözleşmesi (Paketler)' },
  { slug: 'on-bilgilendirme', baslik: 'Ön Bilgilendirme Formu (Paketler)' },
  { slug: 'iade-ve-cayma', baslik: 'İade ve Cayma Koşulları' },
  { slug: 'kunye', baslik: 'Künye ve İletişim' },
]

export const HUKUK_SLUGS = HUKUK_METINLERI.map((m) => m.slug)

// Ältere oder naheliegende Adressen → neue Route (location.replace, kein toter Eintrag)
export const HUKUK_ALIAS: Record<string, string> = {
  'kvkk-aydinlatma-metni': 'kvkk',
  'kvkk-aydinlatma': 'kvkk',
  'gizlilik': 'gizlilik-politikasi',
  'cerez': 'cerez-politikasi',
  'cerezler': 'cerez-politikasi',
  'kullanim-sartlari': 'kullanim-kosullari',
  'mesafeli-satis-sozlesmesi': 'mesafeli-satis',
  'on-bilgilendirme-formu': 'on-bilgilendirme',
  'iade': 'iade-ve-cayma',
  'iade-iptal-politikasi': 'iade-ve-cayma',
  'iade-politikasi': 'iade-ve-cayma',
  'cayma': 'iade-ve-cayma',
  'kurumsal-satici-sozlesmesi': 'kurumsal-uyelik-sozlesmesi',
  'kurumsal-sozlesme': 'kurumsal-uyelik-sozlesmesi',
  'impressum': 'kunye',
  'yasakli-ve-kisitli-urunler': 'yasakli-urunler',
  'yasakli-urunler-ve-icerikler': 'yasakli-urunler',
  'guvenli-alisveris': 'alisveris-ipuclari',
}

// Inkrafttreten: wird mit dem Start von Prod gesetzt (Burak). Leer → die Angabe „Yürürlük“ entfällt ganz
// (Fix 23: kein „(eklenecek)“ in der Kopfzeile der Texte).
const YURURLUK_TARIHI = ''

const EKLENECEK = '<span class="hukuk-eksik">(eklenecek)</span>'

const kacir = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const mail = (a: string) => `<a href="mailto:${kacir(a)}">${kacir(a)}</a>`

/** {{token}} → Wert aus SIRKET (HTML-sicher). Leere Werte → „(eklenecek)“. */
function tokenWert(t: string): string {
  const roh: Record<string, string> = {
    unvan: SIRKET.unvan,
    adres: tamAdres(),
    telefon: SIRKET.telefon,
    vkn: SIRKET.vkn,
    vergiDairesi: SIRKET.vergiDairesi,
    mersis: SIRKET.mersis,
    kep: SIRKET.kep,
    ticaretSicilNo: SIRKET.ticaretSicilNo,
    odaAdi: SIRKET.odaAdi,
    yururluk: YURURLUK_TARIHI,
    // Fix 23 (13.12.2026): nur tatsächlich genutzte Anbieter (Stand Staging, entegrasyon_ayarlari).
    // Unbekanntes (VERBİS-Nr., Gerichtsstand, Teil-Erstattung) steht nicht mehr in den Texten.
    odemeKurulusu: 'iyzi Ödeme ve Elektronik Para Hizmetleri A.Ş. (iyzico)',
    barindirmaSaglayici: 'Platform sunucuları Hollanda’da bulunan bir veri merkezinde çalışır ve yalnızca Şirket tarafından yönetilir',
    epostaSaglayici: 'Resend (ABD)',
    smsSaglayici: 'Netgsm İletişim ve Bilgi Teknolojileri A.Ş. (Türkiye)',
    konumServisi: 'OpenStreetMap Nominatim (OpenStreetMap Foundation, Birleşik Krallık); sorgu Kap Beni sunucusu üzerinden yapılır, IP adresiniz iletilmez ve koordinat saklanmaz',
  }
  // KVKK-Anträge und Hak ihlali: info@compendus.com (KEP steht in den Texten getrennt über {{kep}})
  if (t === 'eposta' || t === 'kvkkEposta' || t === 'hakIhlaliEposta') return mail(SIRKET.eposta)
  if (t === 'destekEposta') return mail(SIRKET.destekEposta)
  if (t === 'web') return `<a href="${kacir(SIRKET.web)}" target="_blank" rel="noopener noreferrer">${kacir(SIRKET.web)}</a>`
  if (t === 'etbis') {
    return SIRKET.etbisKayitNo
      ? `ETBİS'e kayıtlıdır (<a href="${kacir(SIRKET.etbisDogrulamaUrl)}" target="_blank" rel="noopener noreferrer">kayıt bilgisi</a>).`
      : 'ETBİS kaydı yapılmaktadır; kayıt tamamlandığında kayıt bilgileri bu sayfada yayımlanacaktır.'
  }
  if (!(t in roh)) return EKLENECEK
  const v = roh[t]
  return v ? kacir(v) : EKLENECEK
}

/** Fragment → anzeigefertiges HTML (Token gefüllt, Tabellen scrollbar umhüllt). */
export function metniHazirla(html: string): string {
  // Fix 21: Unbekannte Kammer (Oda) nicht als „(eklenecek)“ zeigen, sondern die Tabellenzeile weglassen
  // (Burak 13.12.2026: „Feld leer lassen bzw. weglassen, nichts erfinden“).
  // Fix 23: ohne Datum keine Angabe „Yürürlük“ (statt „(eklenecek)“)
  if (!YURURLUK_TARIHI) html = html.replace(/ · Yürürlük: \{\{yururluk\}\}/g, '').replace(/Yürürlük: \{\{yururluk\}\} · /g, '')
  if (!SIRKET.odaAdi) html = html.replace(/<tr><th>[^<]*<\/th><td>\{\{odaAdi\}\}<\/td><\/tr>\s*/g, '')
  return html
    .replace(/\{\{([a-zA-Z]+)\}\}/g, (_, t: string) => tokenWert(t))
    // breite Tabellen scrollen innerhalb der Karte statt die Seite zu verbreitern
    .replace(/<table>/g, '<div class="hukuk-tablo"><table>')
    .replace(/<\/table>/g, '</table></div>')
    // Inhaltsverzeichnis als eigener Block (Gestaltung in index.css)
    .replace(
      /<p><strong>İçindekiler<\/strong><\/p>\s*<ul>([\s\S]*?)<\/ul>/,
      '<nav class="hukuk-icindekiler" aria-label="İçindekiler"><p><strong>İçindekiler</strong></p><ul>$1</ul></nav>',
    )
}

const YUKLEYICILER = import.meta.glob('./metinler/*.html', { query: '?raw', import: 'default' }) as Record<
  string,
  () => Promise<string>
>

export async function metniYukle(slug: string): Promise<string> {
  const f = YUKLEYICILER[`./metinler/${slug}.html`]
  if (!f) throw new Error('metin yok: ' + slug)
  // Firmendaten aus dem Admin abwarten (höchstens 2,5 s), sonst stünde in der Künye der eingebaute Rückfall
  const [ham] = await Promise.all([f(), Promise.race([sirketYukle(), new Promise<void>((ok) => setTimeout(ok, 2500))])])
  return metniHazirla(ham)
}
