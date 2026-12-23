// Footer.tsx — UI A Stufe 1 (02.12.2026): Optik nach Entwurf A (.kb-ft, hell), Inhalte und
// Links wie vorher; „Güvenli Alışveriş“ entfernt (Kap Beni ist nur Plattform, Burak 02.12.2026).
// Spalten: Logo | Kurumsal | Yasal | Paketler (Links → #/paketler?tip=bireysel|kurumsal, Preisseite) | Yardım | İletişim
// Arbeitspaket D: Rechtsseiten in Gruppen Kurumsal / Yasal / Yardım, „Çerez Tercihleri“
// öffnet den Cookie-Banner erneut, ETBİS nur noch als Platzhalter bis zur eigenen Kayit.
import SurumEtiketi from './kb/SurumEtiketi'
import { useEffect, useState } from 'react'
import { ve } from '../api'
import { SIRKET, tamAdres, sirketYukle, useSirketSurum, siteMetni } from '../data/sirket'
import { cerezTercihleriniAc } from '../lib/cerezOnay'
import { IST_APP } from '../lib/app'
import DilSecici from './kb/DilSecici'
import { t, aktifDil, DIL_DEGISTI } from '../lib/dil'
import AcKapat from './kb/AcKapat'

const KURUMSAL_LINKS = [
  { label: 'Hakkımızda', href: '/#/hakkimizda' },
  { label: 'Künye ve İletişim', href: '/#/kunye' },
  { label: 'Kurumsal Üyelik Sözleşmesi', href: '/#/kurumsal-uyelik-sozlesmesi' },
  { label: 'Hak İhlali Bildirimi', href: '/#/hak-ihlali-bildirimi' },
]

const YASAL_LINKS = [
  { label: 'KVKK Aydınlatma Metni', href: '/#/kvkk' },
  { label: 'Açık Rıza Metni', href: '/#/acik-riza' },
  { label: 'Gizlilik Politikası', href: '/#/gizlilik-politikasi' },
  { label: 'Çerez Politikası', href: '/#/cerez-politikasi' },
  { label: 'Kullanım Koşulları', href: '/#/kullanim-kosullari' },
  { label: 'Üyelik Sözleşmesi', href: '/#/uyelik-sozlesmesi' },
  { label: 'Mesafeli Satış Sözleşmesi', href: '/#/mesafeli-satis' },
  { label: 'Ön Bilgilendirme Formu', href: '/#/on-bilgilendirme' },
  { label: 'İade ve Cayma Koşulları', href: '/#/iade-ve-cayma' },
]

const YARDIM_LINKS = [
  { label: 'Nasıl Çalışır?', href: '/#/nasil-calisir' },
  { label: 'Kimlik Doğrulama', href: '/#/kimlik-dogrulama' },
  { label: 'Alışveriş İpuçları', href: '/#/alisveris-ipuclari' },
  { label: 'İlan Verme Kuralları', href: '/#/ilan-verme-kurallari' },
  { label: 'Yasaklı Ürünler', href: '/#/yasakli-urunler' },
]


// Social-Media-Symbole (Reihenfolge wie cankartim.com). NSosyal hat kein Tabler-Symbol: eigenes „N“.
const SOSYAL: [string, string, JSX.Element][] = [
  ['instagram', 'Instagram', <i className="ti ti-brand-instagram" />],
  ['tiktok', 'TikTok', <i className="ti ti-brand-tiktok" />],
  ['facebook', 'Facebook', <i className="ti ti-brand-facebook" />],
  ['youtube', 'YouTube', <i className="ti ti-brand-youtube" />],
  ['x', 'X', <i className="ti ti-brand-x" />],
  ['nsosyal', 'NSosyal', <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"><path fill="currentColor" d="M4 3h4.2l7.3 11.2V3H20v18h-4.2L8.5 9.8V21H4z" /></svg>],
]
// P8: Seitentitel und Meta-Beschreibung aus Admin › Sistem Ayarları (je Sprache), sonst Standardtext.
// Nur ueberschreiben, wenn der Titel noch der Standard bzw. unser letzter Wert ist (Rechtsseiten setzen eigene Titel).
const STANDART_BASLIK = 'Kap Beni – Sıfır ve İkinci El İlanlar'
const STANDART_ACIKLAMA = "Kap Beni – Sıfır ve ikinci el ürünler için ilan platformu"
let sonBaslik = ''
function seoUygula() {
  try {
    const dil = aktifDil()
    const baslik = siteMetni('seoBaslik', dil) || t(STANDART_BASLIK)
    if (!sonBaslik || document.title === sonBaslik || document.title === STANDART_BASLIK) { document.title = baslik; sonBaslik = baslik }
    const m = document.querySelector('meta[name="description"]')
    if (m) m.setAttribute('content', siteMetni('seoAciklama', dil) || t(STANDART_ACIKLAMA))
  } catch { /* nie stoeren */ }
}

const BANKALAR: [string, string][] = [
  ['Akbank', 'Akbank'], ['Albaraka', 'Albaraka Türk'], ['DenizBank', 'DenizBank'], ['Garanti', 'Garanti BBVA'],
  ['Halkbank', 'Halkbank'], ['IsBankasi', 'İş Bankası'], ['Kuveyt', 'Kuveyt Türk'], ['Qnb', 'QNB Finansbank'],
  ['TEB', 'TEB'], ['Vakifbank', 'VakıfBank'], ['Yapi', 'Yapı Kredi'], ['Ziraat', 'Ziraat Bankası'],
]

export default function Footer() {
  const [contactOpen, setContactOpen] = useState(false)
  // Sammelliste 2, Punkt 16: Zahlungsleiste erst, wenn iyzico (aus Cankartim umgeleitet) live ist
  const [odemeLogolar, setOdemeLogolar] = useState(false)
  const [sosyal, setSosyal] = useState<Record<string, string>>({})
  // Compendus-Siegel (Spur B, 23.12.2026): publicId für die Siegel-iframes (security.compendus.com).
  // Leer => kein Siegel. Website und App (Burak 23.12.2026; die Bewertungslasche bleibt nur auf der Website), Admin bleibt frei.
  const [siegelId, setSiegelId] = useState('')
  // App ohne Netz: Der Rahmen zeigte sonst die Fehlerseite der WebView → Siegel ausblenden, bis das Netz wieder da ist
  const [netz, setNetz] = useState(() => navigator.onLine !== false)
  useEffect(() => {
    if (!IST_APP) return
    const pruefen = () => setNetz(navigator.onLine !== false)
    window.addEventListener('online', pruefen); window.addEventListener('offline', pruefen)
    return () => { window.removeEventListener('online', pruefen); window.removeEventListener('offline', pruefen) }
  }, [])
  // P8: Firmendaten/Footer-Text aus dem Admin; rendert neu, sobald sie da sind (Rueckfall data/sirket.ts)
  const surum = useSirketSurum()
  useEffect(() => { sirketYukle() }, [])
  useEffect(() => {
    seoUygula()
    window.addEventListener(DIL_DEGISTI, seoUygula)
    return () => window.removeEventListener(DIL_DEGISTI, seoUygula)
  }, [surum])
  useEffect(() => {
    ve.get<{ odeme?: { logolar?: boolean }; sosyal?: Record<string, string>; siegel?: { publicId?: string } }>('/auth/yapilandirma')
      .then((d) => { setOdemeLogolar(!!d?.odeme?.logolar); setSosyal(d?.sosyal || {}); setSiegelId(d?.siegel?.publicId || '') }).catch(() => {})
  }, [])
  // Siegel als eigener iframe statt über seal.js (Burak 23.12.2026: Siegel stand doppelt). seal.js hängt den iframe ans
  // Ende von <body>, wenn sein <script> vor der Ausführung entfernt wurde – das passiert hier bei jedem Seiten- oder
  // Sprachwechsel, der den Footer neu aufbaut. So gibt es das Siegel immer genau einmal. Sprachen des Siegels: TR/DE/EN.
  const siegelDil = ['de', 'en'].includes(aktifDil()) ? aktifDil() : 'tr'

  const siegel = (art: 'security' | 'trusted') => siegelId && (
    <iframe scrolling="no" data-testid={`footer-siegel-${art}`} loading="lazy" dir="ltr"
      title={art === 'security' ? 'Compendus Security' : 'Compendus Trusted'} referrerPolicy="strict-origin-when-cross-origin"
      src={`https://security.compendus.com/trusted-security/${encodeURIComponent(siegelId)}/widget?kind=${art}&size=140&theme=light&anim=1&lang=${siegelDil}`} />
  )

  const linkListe = (liste: { label: string; href: string }[]) => (
    <ul>
      {liste.map((l) => <li key={l.href}><a href={l.href}>{t(l.label)}</a></li>)}
    </ul>
  )
  // In der App (Burak 04.12.2026): kurze Liste zum Aufklappen statt sechs Spalten
  if (IST_APP) {
    const gruppe = (baslik: string, liste: { label: string; href: string }[]) => (
      <details key={baslik}><summary>{t(baslik)}<AcKapat rund /></summary>{linkListe(liste)}</details>
    )
    return (
      <footer className="kb-ft kb-ft-app">
        <div className="kb-wrap">
          {gruppe('Kurumsal', KURUMSAL_LINKS)}
          {gruppe('Yasal', [...YASAL_LINKS, { label: 'Açık Kaynak Lisansları', href: '/#/acik-kaynak-lisanslari' }])}
          {gruppe('Yardım', [...YARDIM_LINKS, { label: 'Paketler', href: '/#/paketler' }])}
          <details>
            <summary>{t('İletişim')}<AcKapat rund /></summary>
            <ul>
              <li><a href={`mailto:${SIRKET.destekEposta}`}>{SIRKET.destekEposta}</a></li>
              <li><a href={SIRKET.telefonHref}><bdi dir="ltr">{SIRKET.telefon}</bdi></a></li>
              <li><button type="button" onClick={cerezTercihleriniAc}>{t('Çerez Tercihleri')}</button></li>
            </ul>
            <address className="not-italic text-sm space-y-1 text-kb-ink2 pb-3">
              <p className="text-kb-ink font-semibold">{SIRKET.unvan}</p>
              <p>{tamAdres()}</p>
              {/* Fix 26 (Handy-Test 0.27): Firmendaten wie im Web-Footer (Fix 21) – VKN, Vergi dairesi, MERSİS,
                  Ticaret sicil no, KEP und info@compendus.com. Oda unbekannt → Zeile fehlt (nichts erfinden). */}
              {SIRKET.vkn && <p className="pt-1">VKN: <bdi dir="ltr">{SIRKET.vkn}</bdi></p>}
              {SIRKET.vergiDairesi && <p>{t('Vergi dairesi')}: {SIRKET.vergiDairesi}</p>}
              {SIRKET.mersis && <p>MERSİS: <bdi dir="ltr">{SIRKET.mersis}</bdi></p>}
              {SIRKET.ticaretSicilNo && <p>{t('Ticaret sicil no')}: <bdi dir="ltr">{SIRKET.ticaretSicilNo}</bdi></p>}
              {SIRKET.odaAdi && <p>{SIRKET.odaAdi}</p>}
              {SIRKET.kep && <p>KEP: <a href={`mailto:${SIRKET.kep}`} className="break-all"><bdi dir="ltr">{SIRKET.kep}</bdi></a></p>}
              {SIRKET.eposta && <p className="pt-1"><a href={`mailto:${SIRKET.eposta}`}><bdi dir="ltr">{SIRKET.eposta}</bdi></a></p>}
            </address>
          </details>
          {siegelId && netz && <div className="kb-ft-siegel" data-testid="footer-siegel">{siegel('security')}{siegel('trusted')}</div>}
          <div className="bot">
            {/* Fix 26: Copyright und Version in eigenen Zeilen, ohne „·“ dazwischen. In AR stand der Trenner sonst
                allein am Zeilenende (Umbruch mitten in der Versionszeile). Die Versionszeile bricht nicht um. */}
            <span className="block">© {new Date().getFullYear()} {t('{marka} – bir Compendus ürünüdür', { marka: SIRKET.marka })}</span>
            <SurumEtiketi className="block whitespace-nowrap mt-1" />
            <DilSecici yukari />
          </div>
        </div>
      </footer>
    )
  }
  return (
    <>
      <footer className="kb-ft">
        <div className="kb-wrap">
          <div className="cols">
            <div className="brand">
              <img src="/logo-navbar.webp" alt="Kap Beni" />
              <p>{siteMetni('slogan', aktifDil()) || t("Sıfır ve ikinci el ürünler için ilan platformu. Beğen, kap, senin olsun.")}</p>
              {/* Betreiber: Compendus */}
              <a href={SIRKET.web} target="_blank" rel="noopener noreferrer" className="inline-flex flex-col gap-1.5" title={SIRKET.unvan}>
                <span className="text-xs text-kb-mute">{t('{marka} bir Compendus ürünüdür', { marka: SIRKET.marka })}</span>
                <img src="/compendus-logo.webp" alt="Compendus" className="h-7 w-auto object-contain self-start" />
              </a>
              {/* Sammelliste 2, Punkt 15: Store-Block unter dem Compendus-Logo (nur Website). Original-Badges ohne
                  Link bis zur Veröffentlichung; der QR führt zu #/uygulama („Yakında“) und wird danach ersetzt. */}
              <div className="kb-ft-store" data-testid="footer-store">
                <div className="bdg">
                  <span><img src="/badge/google-play-tr-k.png" alt={t('Google Play’den alın')} /><b>{t('Yakında')}</b></span>
                  <span><img src="/badge/app-store-tr.svg" alt={t('App Store’dan indirin')} /><b>{t('Yakında')}</b></span>
                </div>
                <a href="/#/uygulama" className="qr" title={t('Kap Beni uygulaması (yakında)')}>
                  <img src="/uygulama/qr.svg" alt={t('Kap Beni uygulaması QR kodu')} />
                </a>
              </div>
              {/* Social-Media-Symbole wie cankartim.com; Links pflegt der Admin (Sosyal Medya & Ödeme).
                  Ohne Link bleibt das Symbol grau und nicht klickbar. */}
              <div className="kb-ft-sosyal" data-testid="footer-sosyal">
                {SOSYAL.map(([k, ad, ikon]) => sosyal[k]
                  ? <a key={k} href={sosyal[k]} target="_blank" rel="noopener noreferrer" aria-label={ad} title={ad}>{ikon}</a>
                  : <span key={k} aria-label={t('{ad} (yakında)', { ad })} title={t('{ad} (yakında)', { ad })}>{ikon}</span>)}
              </div>
            </div>

            <div>
              <h5>{t('Kurumsal')}</h5>
              {linkListe(KURUMSAL_LINKS)}
            </div>

            <div>
              <h5>{t('Yasal')}</h5>
              {linkListe(YASAL_LINKS)}
            </div>

            <div>
              <h5>{t('Paketler')}</h5>
              {/* UI A Stufe 4: keine fest eingebauten Preise/Versprechen mehr („3× … garantisi“) –
                  Sitzung 21: Links springen direkt in den Reiter der Preisseite (#/paketler?tip=…). */}
              <ul>
                <li><a href="/#/paketler?tip=bireysel">{t('Bireysel paketler')}</a></li>
                <li><a href="/#/paketler?tip=kurumsal">{t('Kurumsal paketler')}</a></li>
              </ul>
            </div>

            <div>
              <h5>{t('Yardım')}</h5>
              <ul>
                {YARDIM_LINKS.map((l) => <li key={l.href}><a href={l.href}>{t(l.label)}</a></li>)}
                <li><button type="button" onClick={cerezTercihleriniAc}>{t('Çerez Tercihleri')}</button></li>
                <li><a href={`mailto:${SIRKET.destekEposta}`}>{SIRKET.destekEposta}</a></li>
                <li><a href={SIRKET.telefonHref}><bdi dir="ltr">{SIRKET.telefon}</bdi></a></li>
              </ul>
            </div>

            {/* Compendus-Siegel gleich groß nebeneinander: links Security, rechts Trusted (Burak 23.12.2026) */}
            {siegelId && <div className="kb-ft-siegel" data-testid="footer-siegel">{siegel('security')}{siegel('trusted')}</div>}

            {/* İletişim + ETBİS */}
            <div className="ilet">
              <h5>{t('İletişim')}</h5>
              <ul>
                <li>
                  <button type="button" onClick={() => setContactOpen((v) => !v)} aria-expanded={contactOpen}>
                    {t('İletişim Bilgileri')}
                    <AcKapat acik={contactOpen} rund />
                  </button>
                </li>
              </ul>
              {contactOpen && (
                <address className="not-italic text-sm space-y-1 text-kb-ink2 mt-2">
                  <p className="text-kb-ink font-semibold">{SIRKET.unvan}</p>
                  <p>{tamAdres()}</p>
                  {/* Fix 21: Firmendaten (Burak 12./13.12.2026). Oda unbekannt → Zeile fehlt (nichts erfinden). */}
                  {SIRKET.vkn && <p className="pt-1">VKN: <bdi dir="ltr">{SIRKET.vkn}</bdi></p>}
                  {SIRKET.vergiDairesi && <p>{t('Vergi dairesi')}: {SIRKET.vergiDairesi}</p>}
                  {SIRKET.mersis && <p>MERSİS: <bdi dir="ltr">{SIRKET.mersis}</bdi></p>}
                  {SIRKET.ticaretSicilNo && <p>{t('Ticaret sicil no')}: <bdi dir="ltr">{SIRKET.ticaretSicilNo}</bdi></p>}
                  {SIRKET.odaAdi && <p>{SIRKET.odaAdi}</p>}
                  {SIRKET.kep && <p>KEP: <a href={`mailto:${SIRKET.kep}`} className="hover:text-kb-red break-all"><bdi dir="ltr">{SIRKET.kep}</bdi></a></p>}
                  <p className="pt-1"><a href={`mailto:${SIRKET.eposta}`} className="hover:text-kb-red">{SIRKET.eposta}</a></p>
                  <p><a href={SIRKET.telefonHref} className="hover:text-kb-red"><bdi dir="ltr">{SIRKET.telefon}</bdi></a></p>
                </address>
              )}
              {/* ETBİS-Siegel 1:1 wie auf cankartim.com: Logo, QR (zeigt auf die ETBİS-Seite von kapbeni.com),
                  roter Text. Eingetragen 06.12.2026. Ohne eigene Kayıt bliebe der Platzhalter. */}
              <div className="mt-3">
                {SIRKET.etbisKayitNo ? (
                  <div className="kb-ft-etbis2" data-etbis="true" data-testid="footer-etbis">
                    <a href={SIRKET.etbisDogrulamaUrl} target="_blank" rel="noopener noreferrer"><img src="/etbis/logo-etbis.webp" alt={t("ETBİS'e Kayıtlıdır")} width={132} /></a>
                    <a href={SIRKET.etbisDogrulamaUrl} target="_blank" rel="noopener noreferrer" aria-label="ETBİS QR" title="ETBİS"><img src="/etbis/etbis-qr-kapbeni.png" alt="ETBİS QR" width={140} height={140} loading="lazy" className="qr" /></a>
                    <p>{t("ETBİS'e Kayıtlıdır.")}</p>
                  </div>
                ) : (
                  /* Sammelliste 2, Punkt 14: Platz für das ETBİS-Siegel (QR + Logo wie bei Cankartim), bis zur
                     eigenen Kayıt von kapbeni.com nur Platzhalter – kein fremder QR. */
                  <a href="/#/kunye" className="kb-ft-etbis" title={t('ETBİS kaydı yapılıyor')} data-testid="footer-etbis">
                    <span className="qrb"><i className="ti ti-qrcode" /></span>
                    <span><b>ETBİS</b><small>{t('Kayıt işlemi sürüyor')}</small></span>
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* Zahlungsleiste 1:1 nach cankartim.com (06.12.2026), Schalter im Admin. Logos von cankartim übernommen.
              Text bewusst ohne „güvence“ (Kap Beni ist nicht am Verkauf beteiligt, nur Paketzahlungen laufen über iyzico). */}
          {odemeLogolar && (
            <div className="kb-ft-pay" data-testid="footer-odeme">
              <div className="logos">
                <img src="/odeme/iyzico-logo.webp" alt="iyzico" style={{ height: 48 }} />
                <img src="/odeme/ssl.webp" alt="SSL" width={120} height={48} loading="lazy" />
                <img src="/odeme/visa.webp" alt="Visa" width={75} height={48} loading="lazy" />
                <img src="/odeme/mastercard.webp" alt="Mastercard" width={75} height={48} loading="lazy" />
                <img src="/odeme/troy.webp" alt="Troy" width={75} height={48} loading="lazy" />
              </div>
              <p><i className="ti ti-shield" /> {t('Paket ödemeleri iyzico altyapısıyla alınır.')}</p>
              <div className="banks">
                {BANKALAR.map(([d, ad]) => <img key={d} src={`/odeme/${d}.webp`} alt={ad} title={ad} loading="lazy" />)}
              </div>
            </div>
          )}
          <div className="bot">
            {/* Version aus /opt/kapbeni/VERSION, zur Bauzeit eingesetzt (vite.config.ts). */}
            <span>
              © {new Date().getFullYear()} {SIRKET.marka} – {SIRKET.unvan.replace(/\.$/, '')}. {t('Tüm hakları saklıdır.')}
              <span className="ml-2">v{__APP_VERSION__}</span>
            </span>
            <span>
              {SIRKET.naceKodu && <>{t('Faaliyet Kodu')}: {SIRKET.naceKodu} – {SIRKET.naceAciklama} ·{' '}</>}
              <a href="/#/kvkk">KVKK</a> ·{' '}
              <a href="/#/kunye">{t('Künye')}</a>
            </span>
            {/* Sammelliste 3, Punkt 4: Sprachwähler unten rechts */}
            <DilSecici yukari />
          </div>
        </div>
      </footer>
    </>
  )
}
