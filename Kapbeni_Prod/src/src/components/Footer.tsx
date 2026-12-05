// Footer.tsx — UI A Stufe 1 (02.12.2026): Optik nach Entwurf A (.kb-ft, hell), Inhalte und
// Links wie vorher; „Güvenli Alışveriş“ entfernt (Kap Beni ist nur Plattform, Burak 02.12.2026).
// Spalten: Logo | Kurumsal | Yasal | Paketler (Links → #/paketler, Daten aus der API) | Yardım | İletişim
// Arbeitspaket D: Rechtsseiten in Gruppen Kurumsal / Yasal / Yardım, „Çerez Tercihleri“
// öffnet den Cookie-Banner erneut, ETBİS nur noch als Platzhalter bis zur eigenen Kayit.
import { useEffect, useState } from 'react'
import { ve } from '../api'
import { SIRKET, tamAdres } from '../data/sirket'
import { cerezTercihleriniAc } from '../lib/cerezOnay'
import { IST_APP } from '../lib/app'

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

export default function Footer() {
  const [contactOpen, setContactOpen] = useState(false)
  // Sammelliste 2, Punkt 16: Zahlungsleiste erst, wenn iyzico (aus Cankartim umgeleitet) live ist
  const [odemeLogolar, setOdemeLogolar] = useState(false)
  useEffect(() => {
    if (IST_APP) return
    ve.get<{ odeme?: { logolar?: boolean } }>('/auth/yapilandirma').then((d) => setOdemeLogolar(!!d?.odeme?.logolar)).catch(() => {})
  }, [])

  const linkListe = (liste: { label: string; href: string }[]) => (
    <ul>
      {liste.map((l) => <li key={l.href}><a href={l.href}>{l.label}</a></li>)}
    </ul>
  )
  // In der App (Burak 04.12.2026): kurze Liste zum Aufklappen statt sechs Spalten
  if (IST_APP) {
    const gruppe = (t: string, liste: { label: string; href: string }[]) => (
      <details key={t}><summary>{t}<i className="ti ti-chevron-down" /></summary>{linkListe(liste)}</details>
    )
    return (
      <footer className="kb-ft kb-ft-app">
        <div className="kb-wrap">
          {gruppe('Kurumsal', KURUMSAL_LINKS)}
          {gruppe('Yasal', [...YASAL_LINKS, { label: 'Açık Kaynak Lisansları', href: '/#/acik-kaynak-lisanslari' }])}
          {gruppe('Yardım', [...YARDIM_LINKS, { label: 'Paketler', href: '/#/paketler' }])}
          <details>
            <summary>İletişim<i className="ti ti-chevron-down" /></summary>
            <ul>
              <li><a href={`mailto:${SIRKET.destekEposta}`}>{SIRKET.destekEposta}</a></li>
              <li><a href={SIRKET.telefonHref}>{SIRKET.telefon}</a></li>
              <li><button type="button" onClick={cerezTercihleriniAc}>Çerez Tercihleri</button></li>
            </ul>
            <address className="not-italic text-sm space-y-1 text-kb-ink2 pb-3">
              <p className="text-kb-ink font-semibold">{SIRKET.unvan}</p>
              <p>{tamAdres()}</p>
            </address>
          </details>
          <div className="bot">
            <span>© {new Date().getFullYear()} {SIRKET.marka} – bir Compendus ürünüdür · v{__APP_VERSION__}</span>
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
              <p>Türkiye'nin ikinci el alışveriş platformu. Beğen, kap, senin olsun.</p>
              {/* Betreiber: Compendus */}
              <a href={SIRKET.web} target="_blank" rel="noopener noreferrer" className="inline-flex flex-col gap-1.5" title={SIRKET.unvan}>
                <span className="text-xs text-kb-mute">{SIRKET.marka} bir Compendus ürünüdür</span>
                <img src="/compendus-logo.webp" alt="Compendus" className="h-7 w-auto object-contain self-start" />
              </a>
              {/* Sammelliste 2, Punkt 15: Store-Block unter dem Compendus-Logo (nur Website). Original-Badges ohne
                  Link bis zur Veröffentlichung; der QR führt zu #/uygulama („Yakında“) und wird danach ersetzt. */}
              <div className="kb-ft-store" data-testid="footer-store">
                <div className="bdg">
                  <span><img src="/badge/google-play-tr-k.png" alt="Google Play’den alın" /><b>Yakında</b></span>
                  <span><img src="/badge/app-store-tr.svg" alt="App Store’dan indirin" /><b>Yakında</b></span>
                </div>
                <a href="/#/uygulama" className="qr" title="Kap Beni uygulaması (yakında)">
                  <img src="/uygulama/qr.svg" alt="Kap Beni uygulaması QR kodu" />
                </a>
              </div>
            </div>

            <div>
              <h5>Kurumsal</h5>
              {linkListe(KURUMSAL_LINKS)}
            </div>

            <div>
              <h5>Yasal</h5>
              {linkListe(YASAL_LINKS)}
            </div>

            <div>
              <h5>Paketler</h5>
              {/* UI A Stufe 4: keine fest eingebauten Preise/Versprechen mehr („3× … garantisi“) –
                  die Pakete kommen nur noch aus der API (#/paketler → PackagesModal). */}
              <ul>
                <li><a href="/#/paketler">Bireysel paketler</a></li>
                <li><a href="/#/paketler">Kurumsal paketler</a></li>
              </ul>
            </div>

            <div>
              <h5>Yardım</h5>
              <ul>
                {YARDIM_LINKS.map((l) => <li key={l.href}><a href={l.href}>{l.label}</a></li>)}
                <li><button type="button" onClick={cerezTercihleriniAc}>Çerez Tercihleri</button></li>
                <li><a href={`mailto:${SIRKET.destekEposta}`}>{SIRKET.destekEposta}</a></li>
                <li><a href={SIRKET.telefonHref}>{SIRKET.telefon}</a></li>
              </ul>
            </div>

            {/* İletişim + ETBİS */}
            <div>
              <h5>İletişim</h5>
              <ul>
                <li>
                  <button type="button" onClick={() => setContactOpen((v) => !v)} aria-expanded={contactOpen}>
                    İletişim Bilgileri
                    <i className={`ti ti-chevron-down transition-transform ${contactOpen ? 'rotate-180' : ''}`} />
                  </button>
                </li>
              </ul>
              {contactOpen && (
                <address className="not-italic text-sm space-y-1 text-kb-ink2 mt-2">
                  <p className="text-kb-ink font-semibold">{SIRKET.unvan}</p>
                  <p>{tamAdres()}</p>
                  {SIRKET.vkn && <p className="pt-1">VKN: {SIRKET.vkn}</p>}
                  {SIRKET.vergiDairesi && <p>{SIRKET.vergiDairesi}</p>}
                  {SIRKET.mersis && <p>MERSİS: {SIRKET.mersis}</p>}
                  <p className="pt-1"><a href={`mailto:${SIRKET.eposta}`} className="hover:text-kb-red">{SIRKET.eposta}</a></p>
                  <p><a href={SIRKET.telefonHref} className="hover:text-kb-red">{SIRKET.telefon}</a></p>
                </address>
              )}
              {/* ETBİS-Siegel 1:1 wie auf cankartim.com: Logo, QR (zeigt auf die ETBİS-Seite von kapbeni.com),
                  roter Text. Eingetragen 06.12.2026. Ohne eigene Kayıt bliebe der Platzhalter. */}
              <div className="mt-3">
                {SIRKET.etbisKayitNo ? (
                  <div className="kb-ft-etbis2" data-etbis="true" data-testid="footer-etbis">
                    <a href={SIRKET.etbisDogrulamaUrl} target="_blank" rel="noopener noreferrer"><img src="/etbis/logo-etbis.webp" alt="ETBİS'e Kayıtlıdır" width={132} /></a>
                    <a href={SIRKET.etbisDogrulamaUrl} target="_blank" rel="noopener noreferrer" aria-label="ETBİS QR" title="ETBİS"><img src="/etbis/etbis-qr-kapbeni.png" alt="ETBİS QR" width={140} height={140} loading="lazy" className="qr" /></a>
                    <p>ETBİS'e Kayıtlıdır.</p>
                  </div>
                ) : (
                  /* Sammelliste 2, Punkt 14: Platz für das ETBİS-Siegel (QR + Logo wie bei Cankartim), bis zur
                     eigenen Kayıt von kapbeni.com nur Platzhalter – kein fremder QR. */
                  <a href="/#/kunye" className="kb-ft-etbis" title="ETBİS kaydı yapılıyor" data-testid="footer-etbis">
                    <span className="qrb"><i className="ti ti-qrcode" /></span>
                    <span><b>ETBİS</b><small>Kayıt işlemi sürüyor</small></span>
                  </a>
                )}
              </div>
            </div>
          </div>

          <div className="bot">
            {/* Version aus /opt/kapbeni/VERSION, zur Bauzeit eingesetzt (vite.config.ts). */}
            <span>
              © {new Date().getFullYear()} {SIRKET.marka} – {SIRKET.unvan.replace(/\.$/, '')}. Tüm hakları saklıdır.
              <span className="ml-2">v{__APP_VERSION__}</span>
            </span>
            <span>
              {SIRKET.naceKodu && <>Faaliyet Kodu: {SIRKET.naceKodu} – {SIRKET.naceAciklama} ·{' '}</>}
              <a href="/#/kvkk">KVKK</a> ·{' '}
              <a href="/#/kunye">Künye</a>
            </span>
          </div>
          {/* Sammelliste 2, Punkt 16: Zahlungsleiste unter der Linie, nur Website und erst mit live iyzico.
              Logos dann aus dem offiziellen iyzico-Markenpaket (public/odeme/iyzico-logo-band.svg). */}
          {odemeLogolar && (
            <div className="kb-ft-pay" data-testid="footer-odeme">
              <img src="/odeme/iyzico-logo-band.svg" alt="iyzico ile öde, Visa, Mastercard, American Express, Troy" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} />
              <span>Paket ödemeleri iyzico altyapısıyla alınır.</span>
            </div>
          )}
        </div>
      </footer>
    </>
  )
}
