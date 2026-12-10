// ════════════════════════════════════════════════════════════════════════════
//  Preisseite #/paketler?tip=bireysel|kurumsal (Sitzung 21, 07.12.2026, GO Burak).
//  Gestaltung: uebergabe/21-gestaltung-preisseite.md (Rat „11-Cankartim UI“), Vorlage
//  Entwurf A Abschnitt #paket. Reiter in der URL (Zurück funktioniert), Preise nur aus
//  GET /api/super/fiyatlar (Preis/Tag bzw. je Süper hafta gerechnet), Umschalter
//  Genel | Vasıta & Emlak nur bei Faktor ≠ 1. Darunter kompakt die İlan-Hakkı-/Kredi-
//  Pakete (GET /abonelik/paketler, Kauf weiter über PackagesModal).
//  Nur Sichtbarkeit versprechen; „Önerilen“ statt Beliebtheitsangaben (keine erfundenen Zahlen).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ve } from '../api'
import { useAuth } from '../context/AuthContext'
import { formatFiyat } from '../components/ProductCard'
import { KURUMSAL_AD } from '../components/SuperKasse'
import { t } from '../lib/dil'
import { paketAdi } from '../lib/paket'
import { IST_APP } from '../lib/app'
import { superFiyatlar, superBenim, superKasseAc, para, faktorVasitaEmlak, bruttoAusNetto, nettoMitFaktor, SUPER_DEGISTI, type SuperFiyatlar, type SuperKontingent } from '../lib/super'
import AcKapat from '../components/kb/AcKapat'

export type PaketTip = 'bireysel' | 'kurumsal'

interface Props {
  tip: PaketTip
  onTip: (t: PaketTip) => void
  onBack: () => void
  /** İlan-Hakkı-/Kredi-Pakete kaufen (vorhandenes PackagesModal) */
  onIlanHakki: () => void
}

// Leistungszeilen: bei allen Stufen gleich, nur die Laufzeit unterscheidet sich (Gestaltung §2)
const LEISTUNG = [
  'Ana sayfadaki Süper İlanlar alanında dönüşümlü gösterilir',
  'Keşfet’te ve kategorinde üst sıralarda',
  '‚Süper‘ etiketiyle işaretlenir',
]

const SSS: [string, string][] = [
  ['İlanım nerede görünür?', 'Ana sayfadaki Süper İlanlar alanında diğer Süper ilanlarla dönüşümlü, Keşfet’te ve kategorinde üst sıralarda.'],
  ['Daha çok satar mıyım?', 'Süper İlan yalnızca görünürlüğü artırır; satış, mesaj veya görüntülenme sayısı için bir söz verilmez.'],
  ['Süreyi uzatabilir miyim?', 'Evet, süre bitmeden yeni bir Süper paketi alırsan kalan süreye eklenir.'],
  // Text zur Erstattung liefert der Anwalt bzw. Burak (offen) – bis dahin neutral
  ['İlanım kaldırılırsa ne olur?', 'Süper süresi ilana bağlıdır. İlan yayından kalkarsa Süper gösterim de durur. Ayrıntılar Mesafeli Satış Sözleşmesi’nde yer alır.'],
  ['Nasıl ödeme yaparım?', 'Kredi veya banka kartıyla, iyzico altyapısı üzerinden.'],
]

export default function Paketler({ tip, onTip, onBack, onIlanHakki }: Props) {
  const { isLoggedIn, user } = useAuth()
  const [fiyat, setFiyat] = useState<SuperFiyatlar | null>(null)
  const [hata, setHata] = useState(false)
  const [paketler, setPaketler] = useState<any[] | null>(null)
  const [vasitaEmlak, setVasitaEmlak] = useState(false)
  const [kontingent, setKontingent] = useState<SuperKontingent | null>(null)
  // Handy: empfohlene Karte offen, die anderen kompakt (Tippen klappt auf)
  const [offen, setOffen] = useState<Set<string>>(new Set())
  const reiterRef = useRef<HTMLDivElement>(null)

  useEffect(() => { window.scrollTo({ top: 0 }) }, [])
  useEffect(() => { superFiyatlar().then(setFiyat).catch(() => setHata(true)) }, [])
  useEffect(() => {
    ve.get<any[]>('/abonelik/paketler').then((d) => setPaketler(Array.isArray(d) ? d : [])).catch(() => setPaketler([]))
  }, [])
  // Kontingent (Kurumsal mit Abo) – nach Kauf/Einlösung neu laden
  useEffect(() => {
    if (!isLoggedIn) { setKontingent(null); return }
    const laden = () => superBenim().then((b) => setKontingent(b.kontingent)).catch(() => {})
    laden()
    window.addEventListener(SUPER_DEGISTI, laden)
    return () => window.removeEventListener(SUPER_DEGISTI, laden)
  }, [isLoggedIn])
  // Reiter sticky direkt unter dem Header (Höhe schwankt: Handy mit Suchzeile, App mit Statusleiste)
  useLayoutEffect(() => {
    const setzen = () => {
      const h = (document.querySelector('.kb-top') as HTMLElement | null)?.offsetHeight || 64
      if (reiterRef.current) reiterRef.current.style.top = `${h}px`
    }
    setzen()
    window.addEventListener('resize', setzen)
    return () => window.removeEventListener('resize', setzen)
  }, [])

  const faktor = fiyat ? faktorVasitaEmlak(fiyat.kategori_faktor) : 1
  const f = vasitaEmlak ? faktor : 1
  const ilanHakki = (paketler || []).filter((p) => (p.hesap_tipi || 'bireysel') === tip)
  const kurumsalKonto = (user as any)?.hesap_tipi === 'kurumsal'

  const umschalten = (k: string) => setOffen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })

  // Sitzung 24: preis = brutto (groß, „KDV dahil“), netto klein „349 TL + %20 KDV“
  const karte = (o: { kod: string; name: string; preis: number; netto: number; grau: string; acik?: string; knopf: string; hl: boolean; onKnopf: () => void; extra?: React.ReactNode }) => {
    const zu = !o.hl && !offen.has(o.kod)
    return (
      <div key={o.kod} className={`kb-spr-kart${o.hl ? ' hl' : ''}${zu ? ' zu' : ''}`}>
        <button type="button" className="kb-spr-kz" aria-expanded={!zu} onClick={() => umschalten(o.kod)}>
          <b>{o.name}</b><span>{para(o.preis)}</span><AcKapat acik={!zu} />
        </button>
        <div className="voll kb-spr-voll">
          {o.hl && <span className="rib">{t('Önerilen')}</span>}
          <h3>{o.name}</h3>
          <div className="fy">{para(o.preis)}</div>
          <div className="kdv">{t('KDV dahil')}</div>
          <div className="kdv" style={{ opacity: 0.8 }}>{t('{netto} + %20 KDV', { netto: para(o.netto) })}</div>
          <div><span className="gri">{o.grau}</span></div>
          {o.acik && <p className="acik">{o.acik}</p>}
          <ul>{LEISTUNG.map((x) => <li key={x}><i className="ti ti-check" aria-hidden="true" />{t(x)}</li>)}</ul>
          {o.extra}
          {/* App (Google Play, 07.12.2026): kein Kaufknopf */}
          {!IST_APP && <button type="button" className={`kb-btn ${o.hl ? 'kb-btn-red' : 'kb-btn-ghost'}`} onClick={o.onKnopf}>{o.knopf}</button>}
        </div>
      </div>
    )
  }

  const bireysel = () => {
    const liste = fiyat?.bireysel || []
    const mitte = liste.length >= 3 ? 1 : liste.length - 1
    return (
      <>
        {faktor !== 1 && (
          <div className="kb-spr-ust">
            <div className="kb-spr-seg" role="group" aria-label={t('Kategori')}>
              <button type="button" aria-pressed={!vasitaEmlak} onClick={() => setVasitaEmlak(false)}>{t('Genel')}</button>
              <button type="button" aria-pressed={vasitaEmlak} onClick={() => setVasitaEmlak(true)}>{t('Vasıta & Emlak')}</button>
            </div>
          </div>
        )}
        <div className="kb-spr-pk">
          {liste.map((s, k) => {
            const netto = nettoMitFaktor(s.fiyat, f)
            const preis = bruttoAusNetto(netto)
            return karte({
              kod: s.kod, name: t('Süper {n} gün', { n: s.gun }), preis, netto, hl: k === mitte,
              grau: t('günlük {tutar}', { tutar: para(preis / s.gun) }),
              knopf: t('Süper yap'),
              onKnopf: () => superKasseAc({ mod: 'bireysel', kod: s.kod, vasitaEmlak }),
            })
          })}
        </div>
        {/* Fix 6: Mehrwert-Hinweis (keine Garantie, keine Zahlen) */}
        <p className="kb-spr-hinweis"><i className="ti ti-bell" aria-hidden="true" /> {t('Süper İlanın, benzer ilanları favorilerine ekleyen veya yakın zamanda arayan ve bu bildirimlere izin veren kullanıcılara bildirimle önerilebilir.')}</p>
        {!IST_APP && kontingent && kontingent.birim_kalan > 0 && (
          <p className="kb-spr-hinweis"><span className="kb-spr-etiket">★ {t('Süper hakkı kullan ({n} kaldı)', { n: kontingent.birim_kalan })}</span>{' '}
            <button type="button" className="kb-lnk" onClick={() => superKasseAc({ mod: 'bireysel' })}>{t('İlan seç')} <i className="ti ti-chevron-right" /></button></p>
        )}
      </>
    )
  }

  const kurumsal = () => {
    const liste = fiyat?.kurumsal || []
    const mitte = liste.length >= 3 ? 1 : liste.length - 1
    return (
      <>
        <div className="kb-spr-pk">
          {liste.map((p, k) => karte({
            kod: p.kod, name: t(KURUMSAL_AD[k] || 'Kurumsal'), preis: bruttoAusNetto(p.fiyat), netto: p.fiyat, hl: k === mitte,
            grau: t('Süper hafta başına {tutar}', { tutar: para(bruttoAusNetto(p.fiyat) / p.birim) }),
            acik: t('Ayda {n} Süper hafta', { n: p.birim }),
            knopf: t('Paketi seç'),
            onKnopf: () => superKasseAc({ mod: 'kurumsal', kod: p.kod }),
          }))}
        </div>
        <p className="kb-spr-hinweis">{t('1 Süper hafta = 1 ilanın 7 gün Süper gösterilmesi. Kullanılmayan haklar ay sonunda sona erer.')}</p>
        <p className="kb-spr-hinweis"><i className="ti ti-bell" aria-hidden="true" /> {t('Süper İlanın, benzer ilanları favorilerine ekleyen veya yakın zamanda arayan ve bu bildirimlere izin veren kullanıcılara bildirimle önerilebilir.')}</p>
        {isLoggedIn && !kurumsalKonto && <p className="kb-spr-hinweis">{t('Kurumsal paketler yalnız kurumsal hesaplar içindir.')}</p>}
        {!IST_APP && kontingent && kontingent.birim_kalan > 0 && (
          <p className="kb-spr-hinweis"><span className="kb-spr-etiket">★ {t('Süper hakkı kullan ({n} kaldı)', { n: kontingent.birim_kalan })}</span>{' '}
            <button type="button" className="kb-lnk" onClick={() => superKasseAc({ mod: 'bireysel' })}>{t('İlan seç')} <i className="ti ti-chevron-right" /></button></p>
        )}
        {liste.length > 0 && (
          <details className="kb-spr-block kb-spr-tablo">
            <summary><i className="ti ti-table" /> {t('Paketleri karşılaştır')}<AcKapat /></summary>
            <table>
              <thead><tr><th />{liste.map((p, k) => <th key={p.kod}>{t(KURUMSAL_AD[k] || 'Kurumsal')}</th>)}</tr></thead>
              <tbody>
                <tr><td>{t('Süper hafta / ay')}</td>{liste.map((p) => <td key={p.kod}>{p.birim}</td>)}</tr>
                <tr><td>{t('Fiyat / ay')}</td>{liste.map((p) => <td key={p.kod}>{para(bruttoAusNetto(p.fiyat))}<br /><small>{t('{netto} + %20 KDV', { netto: para(p.fiyat) })}</small></td>)}</tr>
                <tr><td>{t('Süper hafta başına')}</td>{liste.map((p) => <td key={p.kod}>{para(bruttoAusNetto(p.fiyat) / p.birim)}</td>)}</tr>
              </tbody>
            </table>
          </details>
        )}
      </>
    )
  }

  return (
    <div className="kb-spr kb-anim">
      <div className="kb-spr-zurueck">
        <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={onBack}><i className="ti ti-chevron-left" /> {t('Geri')}</button>
      </div>
      <header className="kb-spr-kopf">
        <span className="kb-eyebrow">{t('Paketler')}</span>
        <h1>{t('İlanını öne çıkar')}</h1>
        <p>{t('Süper İlan, ilanını ana sayfada, Keşfet’te ve kategorinde öne çıkan alanda gösterir.')}</p>
      </header>

      <div className="kb-spr-reiter" ref={reiterRef}>
        <div className="kb-spr-seg" role="tablist" aria-label={t('Paket türü')}>
          <button type="button" role="tab" aria-selected={tip === 'bireysel'} aria-pressed={tip === 'bireysel'} onClick={() => onTip('bireysel')}>{t('Bireysel')}</button>
          <button type="button" role="tab" aria-selected={tip === 'kurumsal'} aria-pressed={tip === 'kurumsal'} onClick={() => onTip('kurumsal')}>{t('Kurumsal')}</button>
        </div>
      </div>

      {hata ? (
        <div className="kb-bos" style={{ maxWidth: 1000, margin: '0 auto' }}>{t('Fiyatlar şu an yüklenemedi. Lütfen biraz sonra tekrar deneyin.')}</div>
      ) : !fiyat ? (
        <div className="kb-bos" style={{ maxWidth: 1000, margin: '0 auto' }}>{t('Yükleniyor…')}</div>
      ) : tip === 'kurumsal' ? kurumsal() : bireysel()}

      {/* İlan-Hakkı-/Kredi-Pakete: kleiner und abgesetzt, damit sie nicht mit Süper konkurrieren */}
      {paketler && ilanHakki.length > 0 && (
        <section className="kb-spr-block">
          <h2>{t('İlan hakkı paketleri')}</h2>
          <p className="alt">{t('İlan hakkı ve süresi pakete göre değişir.')}</p>
          <div className="kb-spr-liste">
            {ilanHakki.map((p) => (
              <button key={p.id} type="button" className="kb-spr-mini" style={{ textAlign: 'start' }} onClick={onIlanHakki}>
                <span className="ic"><i className="ti ti-box" /></span>
                <span className="tx"><b>{paketAdi(p)}</b><small>{t('{n} ilan hakkı · {g} gün', { n: p.ilan_hakki, g: p.sure_gun })}</small></span>
                <span className="fy">{Number(p.fiyat) ? formatFiyat(Number(p.fiyat)) : t('Ücretsiz')}</span>
              </button>
            ))}
          </div>
          <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" style={{ marginTop: 12 }} onClick={onIlanHakki}>{t('İlan hakkı paketlerini gör')} <i className="ti ti-chevron-right" /></button>
        </section>
      )}

      {/* Süper İlan nasıl görünür? – Beispielkarte mit Etikett, ausdrücklich als Örnek gekennzeichnet */}
      <section className="kb-spr-block">
        <h2>{t('Süper İlan nasıl görünür?')}</h2>
        <div className="kb-spr-nasil">
          <article className="kb-card" aria-hidden="true">
            <div className="ph"><div className="kb-spr-ornek-ph"><i className="ti ti-photo" /></div><span className="kb-badge sup">★ {t('Süper')}</span><span className="kb-badge orn">{t('Örnek')}</span></div>
            <div className="bd"><div className="pr">{t('Fiyat')}</div><div className="tt">{t('İlan başlığı')}</div><div className="lo"><i className="ti ti-map-pin" /><span>{t('Konum')}</span></div></div>
          </article>
          <div className="kb-spr-yer">
            <div><span className="ic"><i className="ti ti-home" /></span><span><b>{t('Ana sayfa')}</b><small>{t('Süper İlanlar alanında diğer Süper ilanlarla dönüşümlü gösterilir.')}</small></span></div>
            <div><span className="ic"><i className="ti ti-compass" /></span><span><b>{t('Keşfet')}</b><small>{t('Sonuçların üstündeki Süper ilanlar alanında yer alır.')}</small></span></div>
            <div><span className="ic"><i className="ti ti-category" /></span><span><b>{t('Kategori')}</b><small>{t('Kendi kategorisinin Süper ilanlar alanında gösterilir.')}</small></span></div>
          </div>
        </div>
      </section>

      <section className="kb-spr-block kb-spr-sss">
        <h2 style={{ marginBottom: 12 }}>{t('Sıkça sorulan sorular')}</h2>
        {SSS.map(([s, c]) => (
          <details key={s}><summary>{t(s)}<AcKapat /></summary><p>{t(c)}</p></details>
        ))}
      </section>

      <p className="kb-spr-fuss">{t('Fiyatlar KDV hariç belirlenir; büyük gösterilen tutarlara %20 KDV dahildir.')}<br />{t('Kap Beni yalnızca görünürlük sağlar; alım-satımın tarafı değildir.')}</p>
    </div>
  )
}
