// ════════════════════════════════════════════════════════════════════════════
//  Preisseite #/paketler?tip=bireysel|kurumsal (Sitzung 21, 07.12.2026, GO Burak).
//  Gestaltung: uebergabe/21-gestaltung-preisseite.md (Rat „11-Cankartim UI“), Vorlage
//  Entwurf A Abschnitt #paket. Reiter in der URL (Zurück funktioniert), Preise nur aus
//  GET /api/super/fiyatlar (Preis/Tag bzw. je Süper hafta gerechnet), Umschalter
//  Genel | Vasıta & Emlak nur bei Faktor ≠ 1. Darunter kompakt die İlan-Hakkı-/Kredi-
//  Pakete (seit Fix 12 entfernt).
//  Nur Sichtbarkeit versprechen; „Önerilen“ statt Beliebtheitsangaben (keine erfundenen Zahlen).
//  Fix 12 (10.12.2026, Preisplan, Option A): nur noch Süper İlan (Bireysel) und Kurumsal-Süper-Kontingente;
//  İlan-hakkı-/Abo-Pakete (paketler) entfernt. Preise brutto (KDV dahil) aus der API. Angemeldet sieht jedes Konto
//  nur seine Art (Bireysel → Süper İlan, Kurumsal → Kontingente). Startaktion: Normalpreis + „İlk 3 ay ücretsiz“,
//  kein Streichpreis, keine Wettbewerber. Texte nach Plan §9 (27-preisplan-wettbewerb.md).
//  Fix 14 (10.12.2026, Burak): Solange die Aktion aktiv ist (Server-Flag fiyat_gizli), steht groß „Ücretsiz“
//  statt des Preises, der Normalpreis nur klein und grau als „Kampanya sonrası …“; oben der Hinweis
//  „Yeni kullanıcılar için ücretsiz“ mit Enddatum. Aktion aus → Preise normal, Hinweis weg.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { KURUMSAL_AD } from '../components/SuperKasse'
import { t } from '../lib/dil'
import { IST_APP } from '../lib/app'
import { useSuperFiyatlar, superBenim, superKasseAc, appUcretsizYol, para, faktorVasitaEmlak, bruttoMitFaktor, fiyatGizli, KDV_ORANI, SUPER_DEGISTI, type SuperKontingent } from '../lib/super'
import AcKapat from '../components/kb/AcKapat'
import KampanyaHinweis from '../components/kb/KampanyaHinweis'

export type PaketTip = 'bireysel' | 'kurumsal'

interface Props {
  tip: PaketTip
  onTip: (t: PaketTip) => void
  onBack: () => void
}

// Leistungszeilen: bei allen Stufen gleich, nur die Laufzeit unterscheidet sich (Gestaltung §2)
const LEISTUNG = [
  'Ana sayfadaki Süper İlanlar alanında dönüşümlü gösterilir',
  'Keşfet’te ve kategorinde üst sıralarda',
  '“Süper” etiketiyle işaretlenir',   // Fix 13: türkische Anführungszeichen (vorher deutsche ‚…‘)
]

const SSS: [string, string][] = [
  ['İlanım nerede görünür?', 'Ana sayfadaki Süper İlanlar alanında diğer Süper ilanlarla dönüşümlü, Keşfet’te ve kategorinde üst sıralarda.'],
  ['Daha çok satar mıyım?', 'Süper İlan yalnızca görünürlüğü artırır; satış, mesaj veya görüntülenme sayısı için bir söz verilmez.'],
  ['Süreyi uzatabilir miyim?', 'Evet, süre bitmeden yeni bir Süper paketi alırsan kalan süreye eklenir.'],
  // Text zur Erstattung liefert der Anwalt bzw. Burak (offen) – bis dahin neutral
  ['İlanım kaldırılırsa ne olur?', 'Süper süresi ilana bağlıdır. İlan yayından kalkarsa Süper gösterim de durur. Ayrıntılar Mesafeli Satış Sözleşmesi’nde yer alır.'],
  ['Nasıl ödeme yaparım?', 'Kredi veya banka kartıyla, iyzico altyapısı üzerinden.'],
]

export default function Paketler({ tip: tipUrl, onTip, onBack }: Props) {
  const { isLoggedIn, user } = useAuth()
  // Fix 12: angemeldet zählt die Kontoart, nicht der Reiter in der Adresse
  const kontoTip: PaketTip | null = isLoggedIn ? ((user as any)?.hesap_tipi === 'kurumsal' ? 'kurumsal' : 'bireysel') : null
  const tip: PaketTip = kontoTip || tipUrl
  // Fix 13: frisch beim Öffnen und nach App-Resume (Kampagne an/aus ohne Neustart sichtbar)
  const { fiyat, hata } = useSuperFiyatlar()
  const [vasitaEmlak, setVasitaEmlak] = useState(false)
  const [kontingent, setKontingent] = useState<SuperKontingent | null>(null)
  // Handy: empfohlene Karte offen, die anderen kompakt (Tippen klappt auf)
  const [offen, setOffen] = useState<Set<string>>(new Set())
  const reiterRef = useRef<HTMLDivElement>(null)

  useEffect(() => { window.scrollTo({ top: 0 }) }, [])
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
  const kampanya = fiyat?.kampanya?.aktif ? fiyat.kampanya : null
  // Fix 14: Preise in der Aktion ausgegraut (Normalpreis klein „Kampanya sonrası …“)
  const gizli = fiyatGizli(kampanya)
  // Fix 13: App – Kaufknopf nur, wenn kein Geld fließt (Startaktion 0 TL); Kontingent einlösen immer
  const knopfZeigen = !IST_APP || appUcretsizYol(0, !!kampanya)

  const umschalten = (k: string) => setOffen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })

  // Fix 12: preis = brutto (groß, „KDV dahil“); in der Startaktion darunter „İlk 3 ay ücretsiz“ (Normalpreis bleibt stehen)
  const karte = (o: { kod: string; name: string; preis: number; grau: string; acik?: string; knopf: string; hl: boolean; rib?: string; onKnopf: () => void; extra?: React.ReactNode }) => {
    const zu = !o.hl && !offen.has(o.kod)
    return (
      <div key={o.kod} className={`kb-spr-kart${o.hl ? ' hl' : ''}${zu ? ' zu' : ''}`}>
        <button type="button" className="kb-spr-kz" aria-expanded={!zu} onClick={() => umschalten(o.kod)}>
          <b>{o.name}</b>{gizli ? <span className="kb-kamp-frei">{t('Ücretsiz')}</span> : <span>{para(o.preis)}</span>}<AcKapat acik={!zu} />
        </button>
        <div className="voll kb-spr-voll">
          {o.hl && <span className="rib">{o.rib || t('Önerilen')}</span>}
          <h3>{o.name}</h3>
          {gizli ? (<>
            {/* Fix 14: groß „Ücretsiz“, Normalpreis klein und grau (Preistransparenz, kein Streichpreis) */}
            <div className="fy kb-kamp-frei" data-testid="kampanya-fiyat">{t('Ücretsiz')}</div>
            <div className="kdv kb-kamp-grau" data-testid="kampanya-normalpreis">{t('Kampanya sonrası: {tutar}', { tutar: para(o.preis) })} · {t('KDV dahil')}</div>
            <div style={{ height: 12 }} />
          </>) : (<>
            <div className="fy">{para(o.preis)}</div>
            <div className="kdv">{t('KDV dahil')}</div>
            <div><span className="gri">{o.grau}</span></div>
          </>)}
          {o.acik && <p className="acik">{o.acik}</p>}
          <ul>{LEISTUNG.map((x) => <li key={x}><i className="ti ti-check" aria-hidden="true" />{t(x)}</li>)}</ul>
          {o.extra}
          {/* App (Google Play, 07.12.2026): kein Kaufknopf; Fix 13: in der Startaktion (0 TL) erlaubt */}
          {knopfZeigen && <button type="button" className={`kb-btn ${o.hl ? 'kb-btn-red' : 'kb-btn-ghost'}`} onClick={o.onKnopf}>{o.knopf}</button>}
        </div>
      </div>
    )
  }

  const bireysel = () => {
    const liste = fiyat?.bireysel || []
    // Plan §9: längste Laufzeit = „En avantajlı“ (günstigster Tagespreis)
    const enUzun = liste.reduce((m, s, k) => (s.gun > (liste[m]?.gun || 0) ? k : m), 0)
    return (
      <>
        <div className="kb-spr-block" style={{ marginTop: 0 }}>
          <h2>{t('Bireysel – Süper İlan')}</h2>
          <p className="alt">{t('Fiyatlara KDV dahildir.')}</p>
        </div>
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
            const preis = bruttoMitFaktor(s.fiyat, f)
            return karte({
              kod: s.kod, name: t('Süper {n} gün', { n: s.gun }), preis, hl: k === enUzun, rib: t('En avantajlı'),
              grau: t('günlük {tutar}', { tutar: para(preis / s.gun) }),
              knopf: t('Süper yap'),
              onKnopf: () => superKasseAc({ mod: 'bireysel', kod: s.kod, vasitaEmlak, ucretsiz: !!kampanya }),
            })
          })}
        </div>
        <p className="kb-spr-hinweis">{t('İlanın, seçtiğin süre boyunca ana sayfadaki ve kategorindeki Süper İlan alanında diğer Süper İlanlarla dönüşümlü gösterilir. Süper İlan satışı garanti etmez, yalnızca görünürlüğü artırır.')}</p>
        {/* Fix 6: Mehrwert-Hinweis (keine Garantie, keine Zahlen) */}
        <p className="kb-spr-hinweis"><i className="ti ti-bell" aria-hidden="true" /> {t('Süper İlanın, benzer ilanları favorilerine ekleyen veya yakın zamanda arayan ve bu bildirimlere izin veren kullanıcılara bildirimle önerilebilir.')}</p>
        {/* Fix 13: Kontingent einlösen kostet nichts → auch in der App */}
        {kontingent && kontingent.birim_kalan > 0 && (
          <p className="kb-spr-hinweis"><span className="kb-spr-etiket">★ {t('Süper hakkı kullan ({n} kaldı)', { n: kontingent.birim_kalan })}</span>{' '}
            <button type="button" className="kb-lnk" data-testid="hak-ilan-sec" onClick={() => superKasseAc({ mod: 'bireysel', ucretsiz: true })}>{t('İlan seç')} <i className="ti ti-chevron-right" /></button></p>
        )}
      </>
    )
  }

  const kurumsal = () => {
    const liste = fiyat?.kurumsal || []
    const mitte = liste.length >= 3 ? 1 : liste.length - 1
    return (
      <>
        <div className="kb-spr-block" style={{ marginTop: 0 }}>
          <h2>{t('Kurumsal – Süper Paketleri')}</h2>
          <p className="alt">{t('30 gün geçerli, fiyatlara KDV dahildir.')}</p>
        </div>
        <div className="kb-spr-pk">
          {liste.map((p, k) => karte({
            kod: p.kod, name: t(KURUMSAL_AD[k] || 'Kurumsal'), preis: p.fiyat, hl: k === mitte,
            grau: t('Süper hafta başına {tutar}', { tutar: para(p.fiyat / p.birim) }),
            acik: t('{n} Süper hafta', { n: p.birim }),
            knopf: t('Paketi seç'),
            onKnopf: () => superKasseAc({ mod: 'kurumsal', kod: p.kod, ucretsiz: !!kampanya }),
          }))}
        </div>
        <p className="kb-spr-hinweis">{t('1 Süper hafta, bir ilanının 7 gün Süper İlan olarak gösterilmesidir. Haftaları ilanların arasında dilediğin gibi dağıtabilirsin. Kullanılmayan haftalar 30 gün sonunda sona erer. Otomatik yenileme yoktur.')}</p>
        <p className="kb-spr-hinweis"><i className="ti ti-bell" aria-hidden="true" /> {t('Süper İlanın, benzer ilanları favorilerine ekleyen veya yakın zamanda arayan ve bu bildirimlere izin veren kullanıcılara bildirimle önerilebilir.')}</p>
        {!isLoggedIn && <p className="kb-spr-hinweis">{t('Kurumsal paketler yalnız kurumsal hesaplar içindir.')}</p>}
        {/* Fix 13: Kontingent einlösen kostet nichts → auch in der App */}
        {kontingent && kontingent.birim_kalan > 0 && (
          <p className="kb-spr-hinweis"><span className="kb-spr-etiket">★ {t('Süper hakkı kullan ({n} kaldı)', { n: kontingent.birim_kalan })}</span>{' '}
            <button type="button" className="kb-lnk" data-testid="hak-ilan-sec" onClick={() => superKasseAc({ mod: 'bireysel', ucretsiz: true })}>{t('İlan seç')} <i className="ti ti-chevron-right" /></button></p>
        )}
        {liste.length > 0 && (
          <details className="kb-spr-block kb-spr-tablo">
            <summary><i className="ti ti-table" /> {t('Paketleri karşılaştır')}<AcKapat /></summary>
            <table>
              <thead><tr><th />{liste.map((p, k) => <th key={p.kod}>{t(KURUMSAL_AD[k] || 'Kurumsal')}</th>)}</tr></thead>
              <tbody>
                <tr><td>{t('Süper hafta / ay')}</td>{liste.map((p) => <td key={p.kod}>{p.birim}</td>)}</tr>
                {/* Fix 14: in der Aktion grau, Hinweis steht oben */}
                <tr className={gizli ? 'kb-kamp-grau' : undefined}><td>{t('Fiyat / ay')}</td>{liste.map((p) => <td key={p.kod}>{para(p.fiyat)}<br /><small>{gizli ? t('Kampanya sonrası') : t('KDV dahil')}</small></td>)}</tr>
                <tr className={gizli ? 'kb-kamp-grau' : undefined}><td>{t('Süper hafta başına')}</td>{liste.map((p) => <td key={p.kod}>{para(p.fiyat / p.birim)}</td>)}</tr>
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
        <h1>{t('İlan vermek ücretsiz. Öne çıkmak uygun fiyatlı.')}</h1>
        <p>{t('Kap Beni’de ilan sayısı sınırı yok. İstersen ilanını Süper İlan ile ana sayfada ve kategorinde öne çıkan alanda gösterebilirsin.')}</p>
        {/* Fix 14: Hinweis der Startaktion (nur solange aktiv) */}
        <KampanyaHinweis kampanya={kampanya} />
      </header>

      {/* Fix 12: Reiter nur ohne Anmeldung (angemeldet zeigt die Seite die Pakete der eigenen Kontoart) */}
      <div className="kb-spr-reiter" ref={reiterRef} style={kontoTip ? { display: 'none' } : undefined}>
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

      {/* Süper İlan nasıl görünür? – Beispielkarte mit Etikett, ausdrücklich als Örnek gekennzeichnet */}
      <section className="kb-spr-block">
        <h2>{t('Süper İlan nasıl görünür?')}</h2>
        <div className="kb-spr-nasil">
          <article className="kb-card super kb-super-rahmen" aria-hidden="true">
            {/* Fix 27 (Variante A, Burak 20.12.2026): echtes Foto (Unsplash, BILDQUELLEN.md) statt grauer Fläche,
                Preis/Titel/Ort als Beispiel – alles sichtbar als „Örnek“ gekennzeichnet, keine Zahlen als Fakten */}
            <div className="ph"><img src="/super/ornek-super-kart.webp" alt="" loading="lazy" width={480} height={480} className="kb-spr-ornek-ph" /><span className="kb-badge sup">★ {t('Süper')}</span><span className="kb-badge rek">{t('Reklam')}</span><span className="kb-badge orn">{t('Örnek')}</span></div>
            <div className="bd">
              <div className="pr">{para(1250)} <small className="kb-spr-ornek-fy">{t('Örnek fiyat')}</small></div>
              <div className="tt">{t('Kablosuz kulaklık, az kullanılmış')}</div>
              <div className="lo"><i className="ti ti-map-pin" /><span>Kadıköy, İstanbul</span></div>
              <p className="kb-spr-ornek-not">{t('Örnek görünüm. Gerçek bir ilan değildir.')}</p>
            </div>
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

      <p className="kb-spr-fuss">{t('Kap Beni yalnızca ilan platformudur, alım satımın tarafı değildir. Satıcılar T.C. kimlik numarası ile doğrulanır. Fiyatlara %{n} KDV dahildir; faturanız e-posta ile gönderilir.', { n: KDV_ORANI })}</p>
    </div>
  )
}
