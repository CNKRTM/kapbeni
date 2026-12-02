// Discover.tsx — Ergebnisseite im Stil „Entwurf A Pazar“ (UI A Stufe 2, 02.12.2026)
// Routen #/kesfet, #/kategori/<slug>, #/arama?q= (Routing in App.tsx/navigation.ts).
// Aufbau: Brotkrumen → Titel + Anzahl → Unterkategorien der aktuellen Ebene als Chips →
// Werkzeugleiste (Filtre-Knopf am Handy, Sıralama, Raster/Liste) → aktive Filter als Chips → Karten.
// Filter: Desktop linke Spalte, Handy Bottom-Sheet (eigener History-Eintrag, Zurück schließt).
// Fachfilter kommen aus den özellikler der gewählten Kategorie (GET /ilanlar/ozellikler/:id):
// secim → Mehrfachauswahl-Chips, sayi → von–bis. Gefiltert wird im Browser über
// Listing.ozellik (GET /ilanlar liefert ozellik_degerleri je İlan mit).
// Bewusst nicht mehr da: Elden/Kargo-Schalter (keine Daten, klang nach Versand über Kap Beni),
// Satıcı puanı und „Süper İlanlar“-Schalter (wirkten nie).

import { useState, useMemo, useEffect, useCallback } from 'react'
import { Listing, ve, DURUM_SECENEKLERI, ilanZuListing } from '../api'
import ProductCard from '../components/ProductCard'
import { useKategoriAgac, type Category } from '../data/kategoriAgac'
import IlIlceAlanlari from '../components/IlIlceAlanlari'
import { tuerkischFalten } from '../data/iller'
import { useAuth } from '../context/AuthContext'
import { useGeriKapat } from '../lib/geriTusu'

interface Props {
  listings: Listing[]
  selectedCategory: string | null
  onSelectCategory: (cat: string | null) => void
  onSelectProduct: (listing: Listing) => void
  onToggleFavorite: (id: string, e: React.MouseEvent) => void
  searchTerm: string
  /** Suchbegriff entfernen (Chip „Arama“) — setzt den Zustand in App.tsx zurück */
  onClearSearch?: () => void
}

// ── Kategoriebaum: Pfad zur gewählten Kategorie (Haupt › Gruppe › Unterpunkt) ──
interface Knoten { id: string; dbId: number; label: string; adet: number }
interface Pfad { haupt: Category | null; gruppe: Category['gruppen'][number] | null; blatt: Knoten | null }

function pfadVon(kats: Category[], slug: string | null): Pfad {
  const leer: Pfad = { haupt: null, gruppe: null, blatt: null }
  if (!slug) return leer
  for (const m of kats) {
    if (m.id === slug) return { haupt: m, gruppe: null, blatt: null }
    for (const g of m.gruppen) {
      if (g.id === slug) return { haupt: m, gruppe: g, blatt: null }
      const s = g.sub.find((x) => x.id === slug)
      if (s) return { haupt: m, gruppe: g, blatt: s }
    }
  }
  return leer
}

// ── Fachfilter-Definitionen (özellikler) mit Modul-Cache ─────────────────────
interface OzTanim { id: number; alan_adi: string; etiket: string; tip: 'secim' | 'sayi' | 'metin'; secenekler: string[] }
const ozCache = new Map<number, Promise<OzTanim[]>>()
function ozLaden(id: number): Promise<OzTanim[]> {
  if (!ozCache.has(id)) {
    ozCache.set(id, ve.get<OzTanim[]>(`/ilanlar/ozellikler/${id}`)
      .then((d) => (Array.isArray(d) ? d : []))
      .catch(() => { ozCache.delete(id); return [] }))
  }
  return ozCache.get(id)!
}
/** Felder mehrerer Kategorien zusammenführen (Hauptkategorie: Felder hängen oft an den Gruppen). */
function ozVereinen(listen: OzTanim[][]): OzTanim[] {
  const m = new Map<string, OzTanim>()
  for (const l of listen) for (const t of l) {
    if (t.tip === 'metin') continue           // Freitext (Ada no, Parsel …) eignet sich nicht als Filter
    const da = m.get(t.alan_adi)
    if (!da) m.set(t.alan_adi, { ...t, secenekler: [...(t.secenekler || [])] })
    else if (da.tip === 'secim') for (const s of t.secenekler || []) if (!da.secenekler.includes(s)) da.secenekler.push(s)
  }
  return [...m.values()]
}

const SORTLAR = [
  { v: 'latest', l: 'En yeni' },
  { v: 'priceAsc', l: 'Fiyat: artan' },
  { v: 'priceDesc', l: 'Fiyat: azalan' },
]
const sayiVon = (v: string) => { const n = Number(String(v).replace(/[.\s]/g, '').replace(',', '.')); return Number.isFinite(n) ? n : NaN }
const fmt = (v: string) => { const n = sayiVon(v); return Number.isFinite(n) ? n.toLocaleString('tr-TR') : v }

export default function Discover({
  listings, selectedCategory, onSelectCategory, onSelectProduct, onToggleFavorite, searchTerm, onClearSearch,
}: Props) {
  const { isLoggedIn } = useAuth()
  const { kategoriler } = useKategoriAgac()
  const pfad = useMemo(() => pfadVon(kategoriler, selectedCategory), [kategoriler, selectedCategory])
  const { haupt, gruppe, blatt } = pfad

  // ── Filter-Zustand ────────────────────────────────────────────
  const [isGridView, setIsGridView] = useState(true)
  const [il, setIl] = useState('')
  const [ilce, setIlce] = useState('')
  const [minPrice, setMinPrice] = useState('')
  const [maxPrice, setMaxPrice] = useState('')
  const [durum, setDurum] = useState('')
  const [kelime, setKelime] = useState('')
  const [videolu, setVideolu] = useState(false)
  const [sort, setSort] = useState('latest')
  const [ozSecim, setOzSecim] = useState<Record<string, string[]>>({})
  const [ozAralik, setOzAralik] = useState<Record<string, { min: string; max: string }>>({})
  const [geoLoading, setGeoLoading] = useState(false)
  const [sheet, setSheet] = useState(false)
  const sheetZu = useGeriKapat(sheet, () => setSheet(false), { escape: true })

  // Fachfilter gehören zur Kategorie: beim Wechsel zurücksetzen
  useEffect(() => { setOzSecim({}); setOzAralik({}) }, [selectedCategory])

  // ── Fachfilter-Definitionen der gewählten Kategorie ───────────
  const [tanimlar, setTanimlar] = useState<OzTanim[]>([])
  useEffect(() => {
    let aktiv = true
    const knoten = blatt || gruppe || haupt
    if (!knoten) { setTanimlar([]); return }
    // Hauptkategorie: eigene Felder + die der Gruppen (Emlak, Kiralama, Telefon, Araba …)
    const ids = [knoten.dbId, ...(!gruppe && haupt ? haupt.gruppen.slice(0, 16).map((g) => g.dbId) : [])].filter(Boolean)
    Promise.all(ids.map(ozLaden)).then((l) => { if (aktiv) setTanimlar(ozVereinen(l)) })
    return () => { aktiv = false }
  }, [haupt, gruppe, blatt])

  // ── Süper/Öne çıkan İlanlar (bezahlte Hervorhebung) ───────────
  const [superIlanlar, setSuperIlanlar] = useState<Listing[]>([])
  useEffect(() => {
    ve.get<any[]>('/ilanlar/boosted')
      .then((d) => setSuperIlanlar(Array.isArray(d) ? d.slice(0, 10).map(ilanZuListing) : []))
      .catch(() => {})
  }, [])

  // „Konumumu kullan“ über den eigenen Server (GET /api/iller/konum), nicht direkt an Dritte
  const konumuKullan = () => {
    if (!navigator.geolocation) return
    setGeoLoading(true)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const d = await ve.get<{ il: string; ilce: string | null }>(`/iller/konum?lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`)
          if (d?.il) setIl(d.il)
          setIlce(d?.ilce || '')
        } catch { /* Auswahl von Hand bleibt möglich */ }
        setGeoLoading(false)
      },
      () => setGeoLoading(false),
      { timeout: 10000, maximumAge: 5 * 60 * 1000 },
    )
  }

  // ── Aramayı kaydet (wie bisher: POST /kayitli-aramalar) ───────
  const [kayit, setKayit] = useState<'' | 'laeuft' | 'ok' | 'hata'>('')
  const aramayiKaydet = useCallback(async () => {
    if (!isLoggedIn || kayit === 'laeuft') return
    setKayit('laeuft')
    try {
      const kat = blatt || gruppe || haupt
      await ve.post('/kayitli-aramalar', {
        arama_terimi: searchTerm || kelime || null,
        kategori_id: kat ? kat.dbId : null,
        fiyat_min: minPrice ? Number(minPrice) : null,
        fiyat_max: maxPrice ? Number(maxPrice) : null,
      })
      setKayit('ok')
    } catch { setKayit('hata') }
    setTimeout(() => setKayit(''), 3000)
  }, [isLoggedIn, kayit, searchTerm, kelime, minPrice, maxPrice, haupt, gruppe, blatt])

  // ── Filtern (im Browser; die App hält alle aktiven İlanlar, max. 48) ──
  const filtered = useMemo(() => {
    let arr = [...listings]
    if (searchTerm.trim()) {
      const q = tuerkischFalten(searchTerm)
      arr = arr.filter((l) => tuerkischFalten(`${l.title} ${l.description} ${l.category}`).includes(q))
    }
    if (kelime.trim()) {
      const k = tuerkischFalten(kelime)
      arr = arr.filter((l) => tuerkischFalten(`${l.title} ${l.sellerName}`).includes(k))
    }
    if (selectedCategory) {
      // Kategorie samt allen Unterkategorien (Vergleich über den DB-Slug)
      let erlaubt: Set<string>
      if (blatt) erlaubt = new Set([blatt.id])
      else if (gruppe) erlaubt = new Set([gruppe.id, ...gruppe.sub.map((s) => s.id)])
      else if (haupt) erlaubt = new Set([haupt.id, ...haupt.sub.map((s) => s.id)])
      else erlaubt = new Set([selectedCategory])
      arr = arr.filter((l) => erlaubt.has(l.categorySlug || ''))
    }
    if (il.trim()) arr = arr.filter((l) => tuerkischFalten(l.location).includes(tuerkischFalten(il)))
    if (ilce.trim()) arr = arr.filter((l) => tuerkischFalten(l.location).includes(tuerkischFalten(ilce)))
    if (durum) arr = arr.filter((l) => l.durumKod === durum)
    if (minPrice) arr = arr.filter((l) => l.price >= parseFloat(minPrice))
    if (maxPrice) arr = arr.filter((l) => l.price <= parseFloat(maxPrice))
    if (videolu) arr = arr.filter((l) => l.hasVideo)
    // Fachfilter: İlanlar ohne Wert für ein aktives Feld fallen heraus
    for (const [alan, werte] of Object.entries(ozSecim)) {
      if (!werte.length) continue
      arr = arr.filter((l) => { const v = l.ozellik?.[alan]; return v != null && werte.includes(String(v)) })
    }
    for (const [alan, r] of Object.entries(ozAralik)) {
      const mn = r.min ? sayiVon(r.min) : NaN, mx = r.max ? sayiVon(r.max) : NaN
      if (!Number.isFinite(mn) && !Number.isFinite(mx)) continue
      arr = arr.filter((l) => {
        const v = sayiVon(l.ozellik?.[alan] ?? '')
        if (!Number.isFinite(v)) return false
        return (!Number.isFinite(mn) || v >= mn) && (!Number.isFinite(mx) || v <= mx)
      })
    }
    if (sort === 'priceAsc') arr.sort((a, b) => a.price - b.price)
    else if (sort === 'priceDesc') arr.sort((a, b) => b.price - a.price)
    else arr.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    return arr
  }, [listings, searchTerm, kelime, selectedCategory, haupt, gruppe, blatt, il, ilce, durum, minPrice, maxPrice, videolu, ozSecim, ozAralik, sort])

  // ── Aktive Filter als entfernbare Chips ───────────────────────
  const tanimEtiket = (alan: string) => tanimlar.find((t) => t.alan_adi === alan)?.etiket || alan
  const aktive: { k: string; l: string; weg: () => void }[] = []
  if (searchTerm) aktive.push({ k: 'q', l: `“${searchTerm}”`, weg: () => onClearSearch?.() })
  if (il.trim()) aktive.push({ k: 'il', l: il.trim(), weg: () => { setIl(''); setIlce('') } })
  if (ilce) aktive.push({ k: 'ilce', l: ilce, weg: () => setIlce('') })
  if (minPrice || maxPrice) aktive.push({ k: 'fiyat', l: `${minPrice ? fmt(minPrice) : '0'} – ${maxPrice ? fmt(maxPrice) : '∞'} ₺`, weg: () => { setMinPrice(''); setMaxPrice('') } })
  if (durum) aktive.push({ k: 'durum', l: DURUM_SECENEKLERI.find((d) => d.kod === durum)?.etiket || durum, weg: () => setDurum('') })
  if (kelime) aktive.push({ k: 'kelime', l: `Kelime: ${kelime}`, weg: () => setKelime('') })
  if (videolu) aktive.push({ k: 'video', l: 'Videolu', weg: () => setVideolu(false) })
  for (const [alan, werte] of Object.entries(ozSecim)) for (const w of werte)
    aktive.push({ k: `oz-${alan}-${w}`, l: `${tanimEtiket(alan)}: ${w}`, weg: () => setOzSecim((p) => ({ ...p, [alan]: (p[alan] || []).filter((x) => x !== w) })) })
  for (const [alan, r] of Object.entries(ozAralik)) if (r.min || r.max)
    aktive.push({ k: `ozr-${alan}`, l: `${tanimEtiket(alan)}: ${r.min ? fmt(r.min) : '…'} – ${r.max ? fmt(r.max) : '…'}`, weg: () => setOzAralik((p) => { const n = { ...p }; delete n[alan]; return n }) })
  const filtreSayisi = aktive.filter((a) => a.k !== 'q').length

  const filtreTemizle = () => {
    setIl(''); setIlce(''); setMinPrice(''); setMaxPrice(''); setDurum(''); setKelime(''); setVideolu(false)
    setOzSecim({}); setOzAralik({})
  }

  const ozToggle = (alan: string, w: string) => setOzSecim((p) => {
    const a = p[alan] || []
    return { ...p, [alan]: a.includes(w) ? a.filter((x) => x !== w) : [...a, w] }
  })

  // ── Unterkategorien der aktuellen Ebene ───────────────────────
  type Chip = { id: string; label: string; adet: number; yeni?: boolean; icon?: string; on?: boolean }
  let ebene: Chip[] = []
  let tuemue: { label: string; ziel: string | null } | null = null
  if (!haupt) ebene = kategoriler.map((m) => ({ id: m.id, label: m.label, adet: m.adet, yeni: m.yeni, icon: m.icon }))
  else if (!gruppe) { ebene = haupt.gruppen.map((g) => ({ id: g.id, label: g.label, adet: g.adet })); tuemue = { label: 'Tüm kategoriler', ziel: null } }
  else if (!blatt) { ebene = gruppe.sub.map((s) => ({ id: s.id, label: s.label, adet: s.adet })); tuemue = { label: `Tüm ${haupt.label}`, ziel: haupt.id } }
  else { ebene = gruppe.sub.map((s) => ({ id: s.id, label: s.label, adet: s.adet, on: s.id === blatt.id })); tuemue = { label: `Tüm ${gruppe.label}`, ziel: gruppe.id } }

  const titel = blatt?.label || gruppe?.label || haupt?.label || (searchTerm ? `“${searchTerm}” için sonuçlar` : 'Tüm ilanlar')

  // ── Filter-Inhalt (Desktop-Spalte und Handy-Sheet) ────────────
  const filterInhalt = (
    <div className="kb-filtre">
      <div className="kb-fg">
        <h4>Konum
          <button type="button" className="kb-link-sm" onClick={konumuKullan} disabled={geoLoading}>
            <i className="ti ti-current-location" /> {geoLoading ? 'Alınıyor…' : 'Konumumu kullan'}
          </button>
        </h4>
        <div style={{ display: 'grid', gap: 6 }}>
          <IlIlceAlanlari ohneLabel il={il} ilce={ilce} onIl={(v) => { setIl(v); if (!v.trim()) setIlce('') }} onIlce={setIlce}
            inputCls="kb-inp" inputStyle={{ paddingRight: 30 }} />
        </div>
      </div>

      <div className="kb-fg">
        <h4>Fiyat (₺)</h4>
        <div className="kb-row2">
          <input className="kb-inp" inputMode="numeric" placeholder="En az" aria-label="En az fiyat" value={minPrice} onChange={(e) => setMinPrice(e.target.value.replace(/\D/g, ''))} />
          <input className="kb-inp" inputMode="numeric" placeholder="En çok" aria-label="En çok fiyat" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value.replace(/\D/g, ''))} />
        </div>
      </div>

      <div className="kb-fg">
        <h4>Durum</h4>
        <div className="kb-fchips">
          {DURUM_SECENEKLERI.map((d) => (
            <button key={d.kod} type="button" className={`kb-fchip${durum === d.kod ? ' on' : ''}`} aria-pressed={durum === d.kod}
              onClick={() => setDurum(durum === d.kod ? '' : d.kod)}>{d.etiket}</button>
          ))}
        </div>
      </div>

      {tanimlar.map((t) => (
        <div className="kb-fg" key={t.alan_adi}>
          <h4>{t.etiket}</h4>
          {t.tip === 'secim' ? (
            <div className={`kb-fchips${t.secenekler.length > 12 ? ' lang' : ''}`}>
              {t.secenekler.map((s) => {
                const on = (ozSecim[t.alan_adi] || []).includes(s)
                return <button key={s} type="button" className={`kb-fchip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => ozToggle(t.alan_adi, s)}>{s}</button>
              })}
            </div>
          ) : (
            <div className="kb-row2">
              {(['min', 'max'] as const).map((k) => (
                <input key={k} className="kb-inp" inputMode="numeric" placeholder={k === 'min' ? 'En az' : 'En çok'} aria-label={`${t.etiket} ${k === 'min' ? 'en az' : 'en çok'}`}
                  value={ozAralik[t.alan_adi]?.[k] || ''}
                  onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setOzAralik((p) => ({ ...p, [t.alan_adi]: { min: p[t.alan_adi]?.min || '', max: p[t.alan_adi]?.max || '', [k]: v } })) }} />
              ))}
            </div>
          )}
        </div>
      ))}

      <div className="kb-fg">
        <h4>Kelime</h4>
        <input className="kb-inp" placeholder="Başlık veya satıcı adı" aria-label="Kelime ile filtrele" value={kelime} onChange={(e) => setKelime(e.target.value)} />
      </div>

      <div className="kb-fg">
        <h4>Diğer</h4>
        <div className="kb-fchips">
          <button type="button" className={`kb-fchip${videolu ? ' on' : ''}`} aria-pressed={videolu} onClick={() => setVideolu(!videolu)}>
            <i className="ti ti-video" /> Videolu
          </button>
        </div>
      </div>

      <div className="kb-fg kb-faktion">
        {isLoggedIn && (
          <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={aramayiKaydet} disabled={kayit === 'laeuft'}>
            <i className={`ti ${kayit === 'ok' ? 'ti-bookmark-filled' : 'ti-bookmark'}`} />
            {kayit === 'ok' ? 'Arama kaydedildi' : kayit === 'hata' ? 'Kaydedilemedi' : 'Aramayı kaydet'}
          </button>
        )}
        {filtreSayisi > 0 && <button type="button" className="kb-link-sm" onClick={filtreTemizle}>Filtreleri temizle</button>}
      </div>
    </div>
  )

  return (
    <section className="kb-disc">
      <aside className="kb-fcol" aria-label="Filtreler">
        <div className="kb-fcol-h"><b>Filtreler</b>{filtreSayisi > 0 && <span className="kb-cnt">{filtreSayisi}</span>}</div>
        {filterInhalt}
      </aside>

      <div style={{ minWidth: 0 }}>
        {/* Brotkrumen */}
        <nav className="kb-crumb" aria-label="Konum">
          <button type="button" onClick={() => { onSelectCategory(null); onClearSearch?.() }}>Tüm ilanlar</button>
          {haupt && <><i className="ti ti-chevron-right" /><button type="button" className={!gruppe ? 'on' : ''} onClick={() => onSelectCategory(haupt.id)}>{haupt.label}</button></>}
          {gruppe && <><i className="ti ti-chevron-right" /><button type="button" className={!blatt ? 'on' : ''} onClick={() => onSelectCategory(gruppe.id)}>{gruppe.label}</button></>}
          {blatt && <><i className="ti ti-chevron-right" /><span className="on">{blatt.label}</span></>}
          {searchTerm && <><i className="ti ti-chevron-right" /><span className="on">Arama</span></>}
        </nav>

        <div className="kb-disc-h">
          <h1>{titel} {haupt?.yeni && !gruppe && <span className="kb-yeni">Yeni</span>}</h1>
          <p>{filtered.length} ilan</p>
        </div>

        {/* Unterkategorien der aktuellen Ebene */}
        {(ebene.length > 0 || tuemue) && (
          <div className="kb-hscroll kb-subcats" role="list">
            {tuemue && (
              <button type="button" role="listitem" className="kb-chip" onClick={() => onSelectCategory(tuemue!.ziel)}>
                <i className="ti ti-arrow-left" /> {tuemue.label}
              </button>
            )}
            {ebene.map((c) => (
              <button key={c.id} type="button" role="listitem" className={`kb-chip${c.on ? ' on' : ''}`} aria-pressed={!!c.on}
                onClick={() => onSelectCategory(c.on ? (gruppe?.id ?? null) : c.id)}>
                {c.icon && c.icon.startsWith('ti-') && <i className={`ti ${c.icon}`} />}
                {c.label}
                {c.adet > 0 && <span className="kb-sub-n">{c.adet}</span>}
                {c.yeni && <span className="kb-yeni">Yeni</span>}
              </button>
            ))}
          </div>
        )}

        {/* Werkzeugleiste */}
        <div className="kb-tool">
          <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm kb-fbtn" onClick={() => setSheet(true)}>
            <i className="ti ti-adjustments-horizontal" /> Filtrele{filtreSayisi > 0 && <span className="kb-cnt">{filtreSayisi}</span>}
          </button>
          <div className="kb-tool-r">
            <label className="kb-selw">
              <span className="kb-sr">Sıralama</span>
              <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sıralama">
                {SORTLAR.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
              </select>
              <i className="ti ti-chevron-down" />
            </label>
            <div className="kb-view-t" role="group" aria-label="Görünüm">
              <button type="button" className={isGridView ? 'on' : ''} aria-pressed={isGridView} aria-label="Izgara" onClick={() => setIsGridView(true)}><i className="ti ti-layout-grid" /></button>
              <button type="button" className={!isGridView ? 'on' : ''} aria-pressed={!isGridView} aria-label="Liste" onClick={() => setIsGridView(false)}><i className="ti ti-list" /></button>
            </div>
          </div>
        </div>

        {/* Aktive Filter */}
        {aktive.length > 0 && (
          <div className="kb-achips">
            {aktive.map((a) => (
              <span key={a.k} className="kb-achip">{a.l}
                <button type="button" aria-label={`${a.l} filtresini kaldır`} onClick={a.weg}><i className="ti ti-x" /></button>
              </span>
            ))}
            {filtreSayisi > 1 && <button type="button" className="kb-link-sm" onClick={filtreTemizle}>Tümünü temizle</button>}
          </div>
        )}

        {/* Süper İlanlar (bezahlte Hervorhebung) */}
        {superIlanlar.length > 0 && filtreSayisi === 0 && !searchTerm && (
          <div className="kb-disc-sup">
            <div className="kb-disc-st"><span className="kb-eyebrow">Süper ilanlar</span></div>
            <div className="kb-hscroll kb-sup-row">
              {superIlanlar.map((l) => (
                <ProductCard key={l.id} listing={l} isGridView super onSelect={() => onSelectProduct(l)} onToggleFavorite={onToggleFavorite} />
              ))}
            </div>
          </div>
        )}

        {filtered.length > 0 ? (
          <div className={`kb-grid kb-disc-grid${isGridView ? '' : ' list'}`}>
            {filtered.map((l) => (
              <ProductCard key={l.id} listing={l} isGridView={isGridView} onSelect={() => onSelectProduct(l)} onToggleFavorite={onToggleFavorite} />
            ))}
          </div>
        ) : (
          <div className="kb-bos kb-disc-bos">
            <span className="kb-bos-ic"><i className="ti ti-search-off" /></span>
            <h3>Bu filtrelerle ilan bulunamadı</h3>
            <p>Filtreleri azaltmayı ya da üst kategoriye geçmeyi dene.{isLoggedIn ? ' Aramayı kaydedersen yeni ilanları panelinden takip edebilirsin.' : ''}</p>
            <div className="kb-bos-row">
              {filtreSayisi > 0 && <button type="button" className="kb-btn kb-btn-red kb-btn-sm" onClick={filtreTemizle}>Filtreleri temizle</button>}
              {(haupt || searchTerm) && <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => { onSelectCategory(gruppe ? haupt!.id : null); if (!gruppe) onClearSearch?.() }}>{gruppe ? `Tüm ${haupt!.label}` : 'Tüm ilanlar'}</button>}
              {isLoggedIn && <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={aramayiKaydet}>{kayit === 'ok' ? 'Arama kaydedildi' : 'Aramayı kaydet'}</button>}
            </div>
          </div>
        )}
      </div>

      {/* Handy: Filter als Bottom-Sheet */}
      {sheet && (
        <div className="kb-ov" onClick={sheetZu}>
          <div className="kb-sheet kb-fsheet" role="dialog" aria-modal="true" aria-label="Filtreler" onClick={(e) => e.stopPropagation()}>
            <div className="grab" />
            <button type="button" className="kb-x" aria-label="Kapat" onClick={sheetZu}><i className="ti ti-x" /></button>
            <h3>Filtreler</h3>
            {filterInhalt}
            <div className="kb-fsheet-f">
              <button type="button" className="kb-btn kb-btn-ghost" onClick={filtreTemizle}>Temizle</button>
              <button type="button" className="kb-btn kb-btn-red" style={{ flex: 1 }} onClick={sheetZu}>{filtered.length} ilanı göster</button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
