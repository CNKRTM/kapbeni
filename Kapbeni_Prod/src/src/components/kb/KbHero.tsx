// ════════════════════════════════════════════════════════════════════════════
//  Hero-Slider der Startseite (Entwurf A): Ken Burns + Fortschrittsbalken,
//  Wischen am Handy, Pfeile ab 700 px.
//
//  Seit 03.12.2026 (Burak): je HAUPTKATEGORIE eine Folie, Reihenfolge wie die
//  Kategorieleiste (GET /api/kategoriler über useKategoriAgac). Kommt eine neue
//  Hauptkategorie dazu, bekommt sie automatisch eine Folie (Standardtext, Verlauf
//  mit Kategorie-Icon, solange kein Foto hinterlegt ist).
//  - Texte/Fotos je Slug: KAT_FOLIE unten, Fotos unter public/hero/kat/<slug>.webp
//    (Herkunft je Bild in Kapbeni_Prod/src/BILDQUELLEN.md, bewusst nicht unter public/).
//  - Pflegt der Admin unter „Vitrin / Slider“ (GET /api/slider, Tabelle hero_slider) eine
//    Folie für eine Hauptkategorie, gilt die erste davon (Titel, Text, Bild, Örnek) statt
//    des Standards. Weitere Admin-Folien derselben Kategorie entfallen (eine Folie je
//    Kategorie); Folien ohne Kategorie (z. B. „İlan ver“) stehen am Ende.
//  - „Yakında“-Kategorien (Feld yakinda, z. B. Emlak, Kiralama): eigene Texte ohne
//    Versprechen, dass es schon İlanlar gibt; Knöpfe „+ İlan ver“ und „Kategoriye göz at“.
//  - Folien mit Texten, die Buraks Regel widersprechen (güvence/güvenli, „Cüzdanım Güvende“,
//    Taksit, alte Marke „Sattım Gitti“, unbelegte Größenangaben), werden nicht gezeigt.
//  - „Hemen Al“ als Knopftext wird zu „İlanları gör“ (Hemen Al entfällt).
//  - Mini-Karte oben rechts: das neueste echte İlan der Kategorie mit Foto (GET /api/arama,
//    nachgeladen für die aktuelle und die nächste Folie). Ohne İlan keine Karte. Ist das İlan
//    ein Muster-/Testinserat (test_verisi), trägt die Karte „Örnek“ wie ProductCard.
//  - „Örnek“ an der Überschrift nur bei Admin-Folien mit ornek=true (Musterinhalte).
//  - Viele Folien: Punkte werden zum schmalen Segmentbalken mit Zähler (ab 9 Folien).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react'
import { ve, type Listing } from '../../api'
import { aramaYap } from '../../api/arama'
import { useKategoriAgac, hauptKategorie, type Category } from '../../data/kategoriAgac'
import { kleinUrl } from '../../lib/medya'
import { formatFiyat } from '../ProductCard'
import { KatEtiket } from './KatIcon'
import { t } from '../../lib/dil'

interface ApiSlide {
  id: number
  baslik: string
  alt_baslik: string | null
  cta_text: string | null
  cta_link: string | null
  bg_renk_1: string | null
  bg_renk_2: string | null
  gorsel_url: string | null
  ornek?: boolean
}

/** Standardtexte je Hauptkategorie (Slug). Fehlt ein Slug, gilt STANDARD_FOLIE. */
const KAT_FOLIE: Record<string, { baslik: string; alt: string; foto?: boolean }> = {
  'araba': { baslik: 'Sıfır mı, ikinci el mi?', alt: 'Bireysel satıcıdan veya galeriden araç ilanlarına göz at, satıcıyla doğrudan yazış.', foto: true },
  'emlak': { baslik: 'Emlak çok yakında', alt: 'Satılık ve kiralık konut, arsa, işyeri: kategori hazırlanıyor. İlk ilanı sen ver.', foto: true },
  'kiralama': { baslik: 'Kiralama çok yakında', alt: 'Ev, araç, ekipman: kiralık ilanlar için kategori hazırlanıyor. İlk ilanı sen ver.', foto: true },
  'telefon': { baslik: 'Yeni telefonun burada', alt: 'Akıllı telefon, kılıf, aksesuar: sıfır veya ikinci el, satıcıyla doğrudan yazış.', foto: true },
  'elektronik': { baslik: 'Teknolojiyi el değiştir', alt: 'Laptop, konsol, kulaklık: sıfır veya ikinci el.', foto: true },
  'ev-yasam': { baslik: 'Evine karakter kat', alt: 'Koltuk, berjer, dekorasyon: beğen, kap, senin olsun.', foto: true },
  'motosiklet': { baslik: 'İki tekerle özgürlük', alt: 'Motosiklet, scooter, kask ve ekipman: ilanlara göz at, teklif ver.', foto: true },
  'giyim-aksesuar': { baslik: 'Dolabına yeni bir soluk', alt: 'Ceket, ayakkabı, çanta, saat: beğen, kap, senin olsun.', foto: true },
  'kisisel-bakim-kozmetik': { baslik: 'Kendine iyi bak', alt: 'Bakım cihazı, parfüm, kozmetik: satıcıyla doğrudan yazış.', foto: true },
  'anne-bebek-oyuncak': { baslik: 'Minikler için her şey', alt: 'Bebek arabası, oyuncak, giyim: büyüyenlerden kalanlar yeni yuvasını bulsun.', foto: true },
  'hobi-kitap-muzik': { baslik: 'Tutkuna yer aç', alt: 'Gitar, kitap, plak, koleksiyon: hobini paylaşanlarla buluş.', foto: true },
  'ofis-kirtasiye': { baslik: 'Çalışma alanını kur', alt: 'Masa, sandalye, yazıcı, kırtasiye: ofisini ya da ev ofisini donat.', foto: true },
  'spor-outdoor': { baslik: 'Yola çıkmaya hazır', alt: 'Bisikletten fitness ekipmanına, sporun her hali.', foto: true },
  'diger-araclar': { baslik: 'Yollar seni bekliyor', alt: 'Karavan, minibüs, iş makinesi, tekne: farklı araçlar burada.', foto: true },
  'yapi-market-bahce': { baslik: 'Kendin yap, kendin kur', alt: 'Alet, hırdavat, bahçe ekipmanı: projen için ne lazımsa.', foto: true },
  'pet-shop': { baslik: 'Patili dostlar için', alt: 'Mama kabı, taşıma çantası, kafes, oyuncak: ihtiyacın olanı bul.', foto: true },
  'antika': { baslik: 'Geçmişten gelen değer', alt: 'Antika mobilya, koleksiyon, eski eşya: hikâyesi olan parçalar.', foto: true },
  'fabrika-satisi': { baslik: 'Üreticiden doğrudan', alt: 'Fabrika ve üreticilerden toptan veya parti ilanları.', foto: true },
}
const STANDARD_FOLIE = (ad: string) => ({ baslik: ad, alt: t('Bu kategorideki ilanlara göz at, satıcıyla doğrudan yazış.') })
const STANDARD_YAKINDA = (ad: string) => ({ baslik: t('{ad} çok yakında', { ad }), alt: t('Kategori hazırlanıyor. İlk ilanı sen ver.') })
const katFoto = (slug: string) => (KAT_FOLIE[slug]?.foto ? `/hero/kat/${slug}.webp` : null)

// Begriffe, die nicht auf die Startseite gehören (Burak 02.12.2026). Gleiche Liste wie
// api/src/lib/yasakliIfadeler.js — bei Änderungen beide Stellen anpassen.
const VERBOTEN = /g[üu]ven|c[üu]zdan|taksit|satt[ıi]m\s*gitti|milyon|en\s+b[üu]y[üu]k|hemen\s+al\b|[öo]deme|kargo\s+takib|treuhand|emanet\s+hesab|incelen|selfie|[öo]z[çc]ekim|en\s+iyi\s+fiyat|tasarruf/i
// Handy-Zuschnitt eines Vitrin-Bildes (nur eigene Uploads)
const sliderKlein = (u: string | null) => (u && /^\/uploads\/slider\/slider_\d+_\d+\.webp$/.test(u) ? u.replace(/\.webp$/, '_sm.webp') : null)
const slugAus = (link: string | null) => (link || '').match(/\/kategori\/([a-z0-9-]+)/)?.[1] || null

/** Eine Folie, egal ob aus der Kategorie (Standard) oder aus einer Admin-Folie. */
interface Folie {
  key: string
  baslik: string
  alt: string
  foto: string | null
  klein: string | null
  ornek: boolean
  haupt: Category | null
  /** Ziel von „İlanları gör“ (Kategorie- oder Unterkategorie-Slug) */
  hedef: string | null
  ctaText: string
  ilanVer: boolean
  yakinda: boolean
  renk: [string, string]
}

interface Props {
  listings: Listing[]
  onKategori: (slug: string) => void
  onIlanVer: () => void
  onIlan: (l: Listing) => void
  onIlanlar: () => void
}

export default function KbHero({ listings, onKategori, onIlanVer, onIlan, onIlanlar }: Props) {
  const [slides, setSlides] = useState<ApiSlide[] | null>(null)
  const [cur, setCur] = useState(0)
  const { kategoriler, loading: katLaedt } = useKategoriAgac()
  const sx = useRef<number | null>(null)
  // v1.60: Auto-Weiter pausiert, solange Maus/Fokus/Finger auf dem Slider liegt — vorher wechselte das
  // Slide mitten im Zielen, und der Klick auf „İlanları gör“ / „+ İlan ver“ ging ins Leere.
  const [pause, setPause] = useState(false)
  const touchT = useRef<number | undefined>(undefined)
  // Mini-Karte je Hauptkategorie: undefined = noch nicht geladen, null = kein İlan mit Foto
  const [popJeKat, setPopJeKat] = useState<Record<string, Listing | null>>({})
  const popLaedt = useRef(new Set<string>())

  useEffect(() => {
    ve.get<ApiSlide[]>('/slider')
      .then((d) => setSlides(Array.isArray(d) ? d : []))
      .catch(() => setSlides([]))
  }, [])

  const folien = useMemo<Folie[]>(() => {
    const sichtbar = (slides || []).filter((s) => !VERBOTEN.test(`${s.baslik} ${s.alt_baslik || ''} ${s.cta_text || ''}`))
    const adminJeKat = new Map<string, ApiSlide>()
    const ohneKat: ApiSlide[] = []
    for (const s of sichtbar) {
      const h = hauptKategorie(kategoriler, slugAus(s.cta_link))
      if (h) { if (!adminJeKat.has(h.id)) adminJeKat.set(h.id, s) }
      else ohneKat.push(s)
    }
    const ausAdmin = (s: ApiSlide, haupt: Category | null): Folie => {
      const ilanVer = /\/ilan-ver/.test(s.cta_link || '')
      const hedef = slugAus(s.cta_link)
      return {
        key: `s${s.id}`, baslik: t(s.baslik), alt: s.alt_baslik ? t(s.alt_baslik) : '', // Admin-Texte: übersetzt, wenn bekannt
        foto: s.gorsel_url || (haupt && katFoto(haupt.id)) || null, klein: sliderKlein(s.gorsel_url),
        ornek: !!s.ornek, haupt, hedef, ilanVer, yakinda: false,
        ctaText: !s.cta_text || /hemen al/i.test(s.cta_text) ? t('İlanları gör') : t(s.cta_text),
        renk: [s.bg_renk_1 || '#B61722', s.bg_renk_2 || '#E53935'],
      }
    }
    // Ohne Kategoriebaum (Fehler beim Laden) bleiben nur die Admin-Folien
    if (!kategoriler.length) return sichtbar.map((s) => ausAdmin(s, null))
    const jeKat = kategoriler.map((k): Folie => {
      const admin = adminJeKat.get(k.id)
      if (k.yakinda) {
        // „Yakında“: nie Admin-Texte wie „İlanları gör“ — die Kategorie hat noch kaum İlanlar
        const td = KAT_FOLIE[k.id] && /yakında/i.test(KAT_FOLIE[k.id].baslik) ? { baslik: t(KAT_FOLIE[k.id].baslik), alt: t(KAT_FOLIE[k.id].alt) } : STANDARD_YAKINDA(k.label)
        return {
          key: `k${k.id}`, baslik: td.baslik, alt: td.alt,
          foto: katFoto(k.id) || admin?.gorsel_url || null, klein: katFoto(k.id) ? null : sliderKlein(admin?.gorsel_url || null),
          ornek: false, haupt: k, hedef: k.id, ilanVer: false, yakinda: true, ctaText: t('Kategoriye göz at'), renk: ['#B61722', '#E53935'],
        }
      }
      if (admin) return { ...ausAdmin(admin, k), key: `k${k.id}` }
      const kf = KAT_FOLIE[k.id]
      const td = kf ? { baslik: t(kf.baslik), alt: t(kf.alt) } : STANDARD_FOLIE(k.label)
      return {
        key: `k${k.id}`, baslik: td.baslik, alt: td.alt, foto: katFoto(k.id), klein: null, ornek: false,
        haupt: k, hedef: k.id, ilanVer: false, yakinda: false, ctaText: t('İlanları gör'), renk: ['#B61722', '#E53935'],
      }
    })
    return [...jeKat, ...ohneKat.map((s) => ausAdmin(s, null))]
  }, [slides, kategoriler])
  const n = folien.length

  // Falls sich die Zahl der Folien ändert (Kategorien nachgeladen), im Bereich bleiben
  useEffect(() => { if (cur >= n && n) setCur(0) }, [n, cur])

  // Automatisch weiter alle 6 s (Balken läuft per CSS synchron)
  useEffect(() => {
    if (n < 2 || pause) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const tm = window.setTimeout(() => setCur((c) => (c + 1) % n), 6000)
    return () => window.clearTimeout(tm)
  }, [cur, n, pause])
  useEffect(() => () => window.clearTimeout(touchT.current), [])

  // Mini-Karte: neuestes İlan mit Foto der Kategorie, für die aktuelle und die nächste Folie
  useEffect(() => {
    if (!n) return
    for (const f of [folien[cur % n], folien[(cur + 1) % n]]) {
      const slug = f?.haupt?.id
      if (!slug || popLaedt.current.has(slug)) continue
      popLaedt.current.add(slug)
      // Schon in den neuesten İlanlar aus App.tsx? Dann ohne Abfrage.
      const vorhanden = listings.find((l) => l.image && hauptKategorie(kategoriler, l.categorySlug)?.id === slug)
      if (vorhanden) { setPopJeKat((p) => ({ ...p, [slug]: vorhanden })); continue }
      aramaYap('', { kategori: slug, siralama: 'en-yeni' }, 1, 6)
        .then((d) => setPopJeKat((p) => ({ ...p, [slug]: d.ilanlar.find((l) => l.image) || null })))
        .catch(() => setPopJeKat((p) => ({ ...p, [slug]: null })))
    }
  }, [cur, n, folien, listings, kategoriler])

  if (slides === null || (katLaedt && !kategoriler.length)) return <div className="kb-slider" aria-busy="true" />
  if (!n) return null

  const go = (k: number) => setCur(((k % n) + n) % n)
  const viele = n > 8

  return (
    <div
      className={`kb-slider${pause ? ' pausiert' : ''}`}
      onMouseEnter={() => setPause(true)}
      onMouseLeave={() => setPause(false)}
      onFocus={() => setPause(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPause(false) }}
      onTouchStart={(e) => { sx.current = e.touches[0].clientX; setPause(true); window.clearTimeout(touchT.current) }}
      onTouchEnd={(e) => {
        // nach dem Loslassen noch 8 s stehen lassen, dann weiter
        touchT.current = window.setTimeout(() => setPause(false), 8000)
        if (sx.current === null) return
        const dx = e.changedTouches[0].clientX - sx.current
        if (Math.abs(dx) > 40) go(cur + (dx < 0 ? 1 : -1))
        sx.current = null
      }}
    >
      {folien.map((f, k) => {
        const aktiv = k === cur
        // Bilder erst laden, wenn die Folie dran oder als Nächste dran ist (18 Folien × Foto)
        const laden = aktiv || k === (cur + 1) % n || k === (cur - 1 + n) % n
        const cta = () => (f.ilanVer ? onIlanVer() : f.hedef ? onKategori(f.hedef) : onIlanlar())
        const pop = f.haupt ? popJeKat[f.haupt.id] : undefined
        return (
          <div
            key={f.key}
            className={`kb-slide${aktiv ? ' on' : ''}${f.foto ? '' : ' verlauf'}`}
            style={f.foto ? undefined : { background: `linear-gradient(135deg, ${f.renk[0]}, ${f.renk[1]})` }}
            aria-hidden={!aktiv}
          >
            {f.foto && laden && (f.klein ? (
              <picture>
                <source media="(min-width: 700px)" srcSet={f.foto} />
                <img src={f.klein} alt="" loading={k ? 'lazy' : 'eager'} />
              </picture>
            ) : <img src={f.foto} alt="" loading={k ? 'lazy' : 'eager'} />)}
            {!f.foto && f.haupt?.icon.startsWith('ti-') && <i className={`ti ${f.haupt.icon} kb-slide-ic`} aria-hidden="true" />}
            {pop && (
              <button type="button" className="kb-price-pop" tabIndex={aktiv ? 0 : -1} onClick={() => onIlan(pop)}>
                <img src={kleinUrl(pop.image) || pop.image} alt="" />
                <span><small>{pop.title}</small><b>{formatFiyat(pop.price)}</b>{pop.ornek && <span className="kb-yeni kb-yakinda kb-pop-orn">{t('Örnek')}</span>}</span>
              </button>
            )}
            <div className="kb-cap">
              <span className="kb-eyebrow" style={{ color: '#fff' }}>
                {f.haupt?.label || 'Kap Beni'}
                {f.yakinda && <> <KatEtiket kat={f.haupt} /></>}
                {f.ornek && <span className="kb-ornek">{t('Örnek')}</span>}
              </span>
              <h1>{f.baslik}</h1>
              {f.alt ? <p>{f.alt}</p> : <p />}
              <div className="row">
                {f.yakinda ? (
                  <>
                    <button type="button" className="kb-btn kb-btn-red" tabIndex={aktiv ? 0 : -1} onClick={onIlanVer}>+ {t('İlan ver')}</button>
                    <button type="button" className="kb-btn kb-btn-white" tabIndex={aktiv ? 0 : -1} onClick={cta}>{f.ctaText}</button>
                  </>
                ) : (
                  <>
                    <button type="button" className="kb-btn kb-btn-red" tabIndex={aktiv ? 0 : -1} onClick={cta}>{f.ctaText} →</button>
                    {!f.ilanVer && (
                      <button type="button" className="kb-btn kb-btn-white" tabIndex={aktiv ? 0 : -1} onClick={onIlanVer}>+ {t('İlan ver')}</button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )
      })}
      {n > 1 && (
        <>
          <div className={`kb-dots${viele ? ' viele' : ''}`}>
            {folien.map((f, k) => (
              <button key={`${f.key}-${k === cur ? `${cur}-${pause ? 'p' : 'l'}` : 'x'}`} type="button" className={k === cur ? 'on' : ''}
                aria-label={t('Slayt {n}', { n: k + 1 }) + (f.haupt ? `: ${f.haupt.label}` : '')} aria-current={k === cur ? 'true' : undefined} onClick={() => go(k)}>
                <i />
              </button>
            ))}
          </div>
          {viele && <span className="kb-dots-zahl" aria-hidden="true">{String(cur + 1).padStart(2, '0')} / {String(n).padStart(2, '0')}</span>}
          <div className="kb-arrows">
            <button type="button" aria-label={t('Önceki')} onClick={() => go(cur - 1)}>‹</button>
            <button type="button" aria-label={t('Sonraki')} onClick={() => go(cur + 1)}>›</button>
          </div>
        </>
      )}
    </div>
  )
}
