// Discover.tsx — Ergebnisseite im Stil „Entwurf A Pazar“ (UI A Stufe 2; Stufe B 02.12.2026: serverseitig)
// Routen #/kesfet, #/kategori/<slug>[?q=], #/arama?q= (Routing in App.tsx/navigation.ts).
// Aufbau: Brotkrumen → Titel + Anzahl → Unterkategorien mit Zählern → Werkzeugleiste (Filtre am Handy,
// Sıralama, Raster/Liste) → aktive Filter als Chips → Karten → „Daha fazla yükle“.
// Stufe B: Suchen, Filtern, Zählen und Sortieren macht der Server (GET /api/arama, Meilisearch, Rückfall
// Postgres). Facetten zeigen Zähler (Kategorie, İl/İlçe, Fiyat-Spanne, Durum, özellikler der Kategorie);
// Zähler einer Gruppe mit aktivem Filter zählen ohne diesen Filter (Mehrfachauswahl wie bei eBay).
// Kein festes Limit mehr: 24 je Seite, weitere über „Daha fazla yükle“.

import { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import { Listing, ve, DURUM_SECENEKLERI } from '../api'
import { aramaYap, oneriGetir, SIRALAMALAR, type AramaFiltre, type AramaSonuc, type AramaAlan, type Siralama } from '../api/arama'
import ProductCard from '../components/ProductCard'
import KbSlider from '../components/kb/KbSlider'
import { KatEtiket } from '../components/kb/KatIcon'
import { KbMehrHinweis } from '../components/kb/KbScrollHint'
import { useKategoriAgac, type Category } from '../data/kategoriAgac'
import IlIlceAlanlari from '../components/IlIlceAlanlari'
import { useAuth } from '../context/AuthContext'
import { useGeriKapat } from '../lib/geriTusu'
import { ilanZuListing } from '../api'

interface Props {
  /** Favoriten-Kennungen (Herz-Zustand der Karten) */
  favIds?: Set<string>
  selectedCategory: string | null
  onSelectCategory: (cat: string | null) => void
  onSelectProduct: (listing: Listing) => void
  onToggleFavorite: (id: string, e: React.MouseEvent) => void
  searchTerm: string
  /** Suchbegriff entfernen (Chip „Arama“) — setzt den Zustand in App.tsx zurück */
  onClearSearch?: () => void
  /** Gespeicherte Suche öffnen: Filter übernehmen (n wechselt je Aufruf) */
  vorgabe?: { filtreler: AramaFiltre | null; n: number } | null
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

const LIMIT = 24
const zahl = (v: string) => { const n = Number(String(v).replace(/\D/g, '')); return v && Number.isFinite(n) ? n : null }
const fmtN = (n: number) => n.toLocaleString('tr-TR')
const fmt = (v: string) => { const n = zahl(v); return n != null ? fmtN(n) : v }

export default function Discover({
  favIds, selectedCategory, onSelectCategory, onSelectProduct, onToggleFavorite, searchTerm, onClearSearch, vorgabe,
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
  const [durum, setDurum] = useState<string[]>([])
  const [videolu, setVideolu] = useState(false)
  const [sort, setSort] = useState<Siralama>('onerilen')
  const [ozSecim, setOzSecim] = useState<Record<string, string[]>>({})
  const [ozAralik, setOzAralik] = useState<Record<string, { min: string; max: string }>>({})
  const [geoLoading, setGeoLoading] = useState(false)
  const [sheet, setSheet] = useState(false)
  const sheetZu = useGeriKapat(sheet, () => setSheet(false), { escape: true })
  const sheetRef = useRef<HTMLDivElement>(null)

  // Fachfilter gehören zur Kategorie: beim Wechsel zurücksetzen
  useEffect(() => { setOzSecim({}); setOzAralik({}) }, [selectedCategory])

  // Gespeicherte Suche: Filter übernehmen (nach dem Zurücksetzen oben, deshalb hier deklariert)
  useEffect(() => {
    if (!vorgabe) return
    const f = vorgabe.filtreler || {}
    setIl(f.il || ''); setIlce(f.ilce || '')
    setMinPrice(f.min != null ? String(f.min) : ''); setMaxPrice(f.max != null ? String(f.max) : '')
    setDurum(f.durum || []); setVideolu(!!f.videolu); setSort(f.siralama || 'onerilen')
    setOzSecim(f.oz || {})
    setOzAralik(Object.fromEntries(Object.entries(f.ozAralik || {}).map(([k, r]) => [k, { min: r.min != null ? String(r.min) : '', max: r.max != null ? String(r.max) : '' }])))
  }, [vorgabe?.n]) // eslint-disable-line react-hooks/exhaustive-deps

  // Aktueller Filter als ein Objekt (für die Abfrage und „Aramayı kaydet“)
  const filtre: AramaFiltre = useMemo(() => ({
    kategori: selectedCategory, il, ilce, min: zahl(minPrice), max: zahl(maxPrice), durum, videolu, siralama: sort,
    oz: Object.fromEntries(Object.entries(ozSecim).filter(([, w]) => w.length)),
    ozAralik: Object.fromEntries(Object.entries(ozAralik).map(([k, r]) => [k, { min: zahl(r.min), max: zahl(r.max) }])
      .filter(([, r]) => (r as any).min != null || (r as any).max != null)),
  }), [selectedCategory, il, ilce, minPrice, maxPrice, durum, videolu, sort, ozSecim, ozAralik])

  // ── Abfrage gegen den Server ──────────────────────────────────
  const [sonuc, setSonuc] = useState<AramaSonuc | null>(null)
  const [ilanlar, setIlanlar] = useState<Listing[]>([])
  const [sayfa, setSayfa] = useState(1)
  const [laedt, setLaedt] = useState(true)
  const [mehrLaedt, setMehrLaedt] = useState(false)
  const [fehler, setFehler] = useState(false)
  const [alanlar, setAlanlar] = useState<AramaAlan[]>([])
  const anfrageNr = useRef(0)
  const geloggt = useRef('')
  const schluessel = JSON.stringify([searchTerm, filtre])

  useEffect(() => {
    const nr = ++anfrageNr.current
    setLaedt(true); setFehler(false)
    const t = window.setTimeout(() => {
      // Begriff nur einmal je neuem Suchbegriff protokollieren (nicht bei jedem Filterklick)
      const log = !!searchTerm.trim() && geloggt.current !== searchTerm.trim()
      if (log) geloggt.current = searchTerm.trim()
      aramaYap(searchTerm, filtre, 1, LIMIT, log)
        .then((d) => {
          if (nr !== anfrageNr.current) return
          setSonuc(d); setIlanlar(d.ilanlar); setSayfa(1)
          if (d.alanlar) setAlanlar(d.alanlar)
        })
        .catch(() => { if (nr === anfrageNr.current) { setFehler(true); setIlanlar([]); setSonuc(null) } })
        .finally(() => { if (nr === anfrageNr.current) setLaedt(false) })
    }, 220)
    return () => window.clearTimeout(t)
  }, [schluessel]) // eslint-disable-line react-hooks/exhaustive-deps

  const mehrLaden = () => {
    if (mehrLaedt || !sonuc) return
    const nr = anfrageNr.current
    setMehrLaedt(true)
    aramaYap(searchTerm, filtre, sayfa + 1, LIMIT)
      .then((d) => {
        if (nr !== anfrageNr.current) return
        setIlanlar((alt) => [...alt, ...d.ilanlar.filter((x) => !alt.some((a) => a.id === x.id))])
        setSayfa(d.sayfa || sayfa + 1)
      })
      .catch(() => {})
      .finally(() => setMehrLaedt(false))
  }

  const toplam = sonuc?.toplam ?? 0
  const fc = sonuc?.facetler
  const mitFav = (l: Listing) => (favIds?.has(l.id) ? { ...l, isFavorite: true } : l)

  // Bei 0 Treffern: passende Kategorien vorschlagen (z. B. „kiralik daire“ → Kiralık Daire)
  const [katVorschlag, setKatVorschlag] = useState<{ slug: string; ad: string; yol: string }[]>([])
  useEffect(() => {
    setKatVorschlag([])
    if (laedt || toplam > 0 || searchTerm.trim().length < 2) return
    let ok = true
    oneriGetir(searchTerm).then((o) => { if (ok) setKatVorschlag(o.kategoriAdlari) }).catch(() => {})
    return () => { ok = false }
  }, [laedt, toplam, searchTerm])

  // ── Süper/Öne çıkan İlanlar (bezahlte Hervorhebung) ───────────
  const [superIlanlar, setSuperIlanlar] = useState<Listing[]>([])
  // Stufe E: auf Kategorieseiten nur Süper-İlanlar dieser Kategorie (Server filtert über ?kategori=)
  useEffect(() => {
    let ok = true
    setSuperIlanlar([])
    ve.get<any[]>(`/ilanlar/boosted${selectedCategory ? `?kategori=${encodeURIComponent(selectedCategory)}` : ''}`)
      .then((d) => { if (ok) setSuperIlanlar(Array.isArray(d) ? d.slice(0, 10).map(ilanZuListing) : []) })
      .catch(() => {})
    return () => { ok = false }
  }, [selectedCategory])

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

  // ── Aramayı kaydet: alle Filter (POST /kayitli-aramalar, nur angemeldet) ──
  const [kayit, setKayit] = useState<'' | 'laeuft' | 'ok' | 'hata'>('')
  const aramayiKaydet = useCallback(async () => {
    if (!isLoggedIn || kayit === 'laeuft') return
    setKayit('laeuft')
    try {
      const kat = blatt || gruppe || haupt
      await ve.post('/kayitli-aramalar', {
        arama_terimi: searchTerm || null,
        kategori_id: kat ? kat.dbId : null,
        fiyat_min: filtre.min ?? null,
        fiyat_max: filtre.max ?? null,
        filtreler: filtre,
      })
      setKayit('ok')
    } catch { setKayit('hata') }
    setTimeout(() => setKayit(''), 3000)
  }, [isLoggedIn, kayit, searchTerm, filtre, haupt, gruppe, blatt])

  // ── Aktive Filter als entfernbare Chips ───────────────────────
  const tanimEtiket = (alan: string) => alanlar.find((t) => t.alan_adi === alan)?.etiket || alan
  const aktive: { k: string; l: string; weg: () => void }[] = []
  if (searchTerm) aktive.push({ k: 'q', l: `“${searchTerm}”`, weg: () => onClearSearch?.() })
  if (il.trim()) aktive.push({ k: 'il', l: il.trim(), weg: () => { setIl(''); setIlce('') } })
  if (ilce) aktive.push({ k: 'ilce', l: ilce, weg: () => setIlce('') })
  if (minPrice || maxPrice) aktive.push({ k: 'fiyat', l: `${minPrice ? fmt(minPrice) : '0'} – ${maxPrice ? fmt(maxPrice) : '∞'} ₺`, weg: () => { setMinPrice(''); setMaxPrice('') } })
  for (const d of durum) aktive.push({ k: 'durum-' + d, l: DURUM_SECENEKLERI.find((x) => x.kod === d)?.etiket || d, weg: () => setDurum((p) => p.filter((x) => x !== d)) })
  if (videolu) aktive.push({ k: 'video', l: 'Videolu', weg: () => setVideolu(false) })
  for (const [alan, werte] of Object.entries(ozSecim)) for (const w of werte)
    aktive.push({ k: `oz-${alan}-${w}`, l: `${tanimEtiket(alan)}: ${w}`, weg: () => setOzSecim((p) => ({ ...p, [alan]: (p[alan] || []).filter((x) => x !== w) })) })
  for (const [alan, r] of Object.entries(ozAralik)) if (r.min || r.max)
    aktive.push({ k: `ozr-${alan}`, l: `${tanimEtiket(alan)}: ${r.min ? fmt(r.min) : '…'} – ${r.max ? fmt(r.max) : '…'}`, weg: () => setOzAralik((p) => { const n = { ...p }; delete n[alan]; return n }) })
  const filtreSayisi = aktive.filter((a) => a.k !== 'q').length

  const filtreTemizle = () => {
    setIl(''); setIlce(''); setMinPrice(''); setMaxPrice(''); setDurum([]); setVideolu(false)
    setOzSecim({}); setOzAralik({})
  }

  const ozToggle = (alan: string, w: string) => setOzSecim((p) => {
    const a = p[alan] || []
    return { ...p, [alan]: a.includes(w) ? a.filter((x) => x !== w) : [...a, w] }
  })

  // ── Unterkategorien der aktuellen Ebene (Zähler aus der Suche) ──
  type Chip = { id: string; label: string; adet: number; yeni?: boolean; yakinda?: boolean; icon?: string; on?: boolean }
  const zaehler = (id: string, standard: number) => (fc ? fc.kat[id] || 0 : standard)
  let ebene: Chip[] = []
  let tuemue: { label: string; ziel: string | null } | null = null
  if (!haupt) ebene = kategoriler.map((m) => ({ id: m.id, label: m.label, adet: zaehler(m.id, m.adet), yeni: m.yeni, yakinda: m.yakinda, icon: m.icon }))
  else if (!gruppe) { ebene = haupt.gruppen.map((g) => ({ id: g.id, label: g.label, adet: zaehler(g.id, g.adet) })); tuemue = { label: 'Tüm kategoriler', ziel: null } }
  else if (!blatt) { ebene = gruppe.sub.map((s) => ({ id: s.id, label: s.label, adet: zaehler(s.id, s.adet) })); tuemue = { label: `Tüm ${haupt.label}`, ziel: haupt.id } }
  else { ebene = gruppe.sub.map((s) => ({ id: s.id, label: s.label, adet: zaehler(s.id, s.adet), on: s.id === blatt.id })); tuemue = { label: `Tüm ${gruppe.label}`, ziel: gruppe.id } }
  // Bei einer Suche nur Kategorien mit Treffern; sonst nach Zahl, bekannte Reihenfolge bei Gleichstand
  if (searchTerm || filtreSayisi) ebene = ebene.filter((c) => c.adet > 0 || c.on)

  const titel = blatt?.label || gruppe?.label || haupt?.label || (searchTerm ? `“${searchTerm}” için sonuçlar` : 'Tüm ilanlar')
  const sehirListe = fc ? Object.entries(fc.sehir).sort((a, b) => b[1] - a[1]).slice(0, 10) : []
  const ilceListe = fc && il ? Object.entries(fc.ilce).sort((a, b) => b[1] - a[1]).slice(0, 14) : []
  const fiyatSpanne = sonuc?.istatistik?.fiyat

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
        {!il && sehirListe.length > 1 && (
          <div className="kb-fchips" style={{ marginTop: 8 }}>
            {sehirListe.map(([s, n]) => (
              <button key={s} type="button" className="kb-fchip" onClick={() => { setIl(s); setIlce('') }}>{s} <span className="kb-fn">{n}</span></button>
            ))}
          </div>
        )}
        {il && ilceListe.length > 0 && (
          <div className="kb-fchips" style={{ marginTop: 8 }}>
            {ilceListe.map(([s, n]) => {
              const on = ilce === s
              return <button key={s} type="button" className={`kb-fchip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setIlce(on ? '' : s)}>{s} <span className="kb-fn">{n}</span></button>
            })}
          </div>
        )}
      </div>

      <div className="kb-fg">
        <h4>Fiyat (₺)</h4>
        <div className="kb-row2">
          <input className="kb-inp" inputMode="numeric" placeholder="En az" aria-label="En az fiyat" value={minPrice} onChange={(e) => setMinPrice(e.target.value.replace(/\D/g, ''))} />
          <input className="kb-inp" inputMode="numeric" placeholder="En çok" aria-label="En çok fiyat" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value.replace(/\D/g, ''))} />
        </div>
        {/* Stufe E: Spanne als Hinweis statt im Platzhalter (dort am Desktop abgeschnitten) */}
        {fiyatSpanne && <small className="kb-fspan">Bu sonuçlarda {fmtN(Math.floor(fiyatSpanne.min))} – {fmtN(Math.ceil(fiyatSpanne.max))} ₺</small>}
      </div>

      {/* Stufe E: leere Facette ausblenden statt „Bu sonuçlarda durum bilgisi yok“ */}
      {!(fc && !DURUM_SECENEKLERI.some((d) => fc.durum[d.kod] || durum.includes(d.kod))) && <div className="kb-fg">
        <h4>Durum</h4>
        <div className="kb-fchips">
          {DURUM_SECENEKLERI.map((d) => {
            const on = durum.includes(d.kod)
            const n = fc?.durum[d.kod] || 0
            if (fc && !n && !on) return null
            return (
              <button key={d.kod} type="button" className={`kb-fchip${on ? ' on' : ''}`} aria-pressed={on}
                onClick={() => setDurum((p) => (on ? p.filter((x) => x !== d.kod) : [...p, d.kod]))}>
                {d.etiket}{fc && <span className="kb-fn">{n}</span>}
              </button>
            )
          })}
        </div>
      </div>}

      {alanlar.map((t) => {
        if (t.tip === 'secim') {
          const z = fc?.oz[t.alan_adi] || {}
          const secili = ozSecim[t.alan_adi] || []
          const opts = t.secenekler.filter((s) => (z[s] || 0) > 0 || secili.includes(s))
          // Werte, die im Bestand vorkommen, aber nicht (mehr) in der Liste stehen (z. B. freie Marke)
          for (const s of Object.keys(z)) if (!opts.includes(s)) opts.push(s)
          if (!opts.length) return null
          return (
            <div className="kb-fg" key={t.alan_adi}>
              <h4>{t.etiket}</h4>
              <div className={`kb-fchips${opts.length > 12 ? ' lang' : ''}`}>
                {opts.map((s) => {
                  const on = secili.includes(s)
                  return <button key={s} type="button" className={`kb-fchip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => ozToggle(t.alan_adi, s)}>{s} <span className="kb-fn">{z[s] || 0}</span></button>
                })}
              </div>
            </div>
          )
        }
        const st = sonuc?.istatistik?.oz?.[t.alan_adi]
        const r = ozAralik[t.alan_adi]
        if (!st && !(r && (r.min || r.max))) return null
        return (
          <div className="kb-fg" key={t.alan_adi}>
            <h4>{t.etiket}</h4>
            <div className="kb-row2">
              {(['min', 'max'] as const).map((k) => (
                <input key={k} className="kb-inp" inputMode="numeric"
                  placeholder={k === 'min' ? 'En az' : 'En çok'}
                  aria-label={`${t.etiket} ${k === 'min' ? 'en az' : 'en çok'}`}
                  value={r?.[k] || ''}
                  onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setOzAralik((p) => ({ ...p, [t.alan_adi]: { min: p[t.alan_adi]?.min || '', max: p[t.alan_adi]?.max || '', [k]: v } })) }} />
              ))}
            </div>
            {st && <small className="kb-fspan">Bu sonuçlarda {fmtN(Math.floor(st.min))} – {fmtN(Math.ceil(st.max))}</small>}
          </div>
        )
      })}

      {/* E-Fix #15: leere Facette „Videolu 0“ ausblenden (außer sie ist gerade gewählt) */}
      {(videolu || !fc || fc.videolu > 0) && (
      <div className="kb-fg">
        <h4>Diğer</h4>
        <div className="kb-fchips">
          <button type="button" className={`kb-fchip${videolu ? ' on' : ''}`} aria-pressed={videolu} onClick={() => setVideolu(!videolu)}>
            <i className="ti ti-video" /> Videolu{fc && <span className="kb-fn">{fc.videolu}</span>}
          </button>
        </div>
      </div>
      )}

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
          <h1>{titel} {!gruppe && <KatEtiket kat={haupt} />}</h1>
          <p>{laedt && !sonuc ? 'Yükleniyor…' : `${fmtN(toplam)} ilan`}{searchTerm && (haupt) ? ` · “${searchTerm}”` : ''}</p>
        </div>

        {/* Unterkategorien der aktuellen Ebene */}
        {(ebene.length > 0 || tuemue) && (
          <KbSlider chips gap={8} className="kb-subcats" label="Alt kategoriler">
            {tuemue && (
              <button type="button" className="kb-chip" onClick={() => onSelectCategory(tuemue!.ziel)}>
                <i className="ti ti-arrow-left" /> {tuemue.label}
              </button>
            )}
            {ebene.map((c) => (
              <button key={c.id} type="button" className={`kb-chip${c.on ? ' on' : ''}`} aria-pressed={!!c.on}
                onClick={() => onSelectCategory(c.on ? (gruppe?.id ?? null) : c.id)}>
                {c.icon && c.icon.startsWith('ti-') && <i className={`ti ${c.icon}`} />}
                {c.label}
                {c.adet > 0 && <span className="kb-sub-n">{c.adet}</span>}
                <KatEtiket kat={c} />
              </button>
            ))}
          </KbSlider>
        )}

        {/* Werkzeugleiste */}
        <div className="kb-tool">
          <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm kb-fbtn" onClick={() => setSheet(true)}>
            <i className="ti ti-adjustments-horizontal" /> Filtrele{filtreSayisi > 0 && <span className="kb-cnt">{filtreSayisi}</span>}
          </button>
          <div className="kb-tool-r">
            <label className="kb-selw">
              <span className="kb-sr">Sıralama</span>
              <select value={sort} onChange={(e) => setSort(e.target.value as Siralama)} aria-label="Sıralama">
                {SIRALAMALAR.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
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
                <button type="button" className="kb-x kb-x-xs" aria-label={`${a.l} filtresini kaldır`} onClick={a.weg}><i className="ti ti-x" /></button>
              </span>
            ))}
            {filtreSayisi > 1 && <button type="button" className="kb-link-sm" onClick={filtreTemizle}>Tümünü temizle</button>}
          </div>
        )}

        {sonuc?.gevsek && (
          <p className="kb-disc-not"><i className="ti ti-info-circle" /> Tüm kelimeleri içeren ilan bulunamadı, benzer sonuçlar gösteriliyor.</p>
        )}

        {/* Süper İlanlar (bezahlte Hervorhebung) */}
        {superIlanlar.length > 0 && filtreSayisi === 0 && !searchTerm && (
          <div className="kb-disc-sup">
            <div className="kb-disc-st"><span className="kb-eyebrow">Süper ilanlar</span></div>
            <KbSlider min={[150, 220]} label="Süper ilanlar">
              {superIlanlar.map((l) => (
                <ProductCard key={l.id} listing={mitFav(l)} isGridView super onSelect={() => onSelectProduct(l)} onToggleFavorite={onToggleFavorite} />
              ))}
            </KbSlider>
          </div>
        )}

        {ilanlar.length > 0 ? (
          <>
            {/* Stufe E: Süper zählt nicht mit – Ergebnisse klar getrennt beschriften */}
            {superIlanlar.length > 0 && filtreSayisi === 0 && !searchTerm && (
              <div className="kb-disc-st"><span className="kb-eyebrow" style={{ color: 'var(--ink2)' }}>Tüm ilanlar · {fmtN(toplam)}</span></div>
            )}
            <div className={`kb-grid kb-disc-grid${isGridView ? '' : ' list'}`} style={laedt ? { opacity: 0.55, transition: 'opacity .2s' } : undefined} aria-busy={laedt}>
              {ilanlar.map((l) => (
                <ProductCard key={l.id} listing={mitFav(l)} isGridView={isGridView} onSelect={() => onSelectProduct(l)} onToggleFavorite={onToggleFavorite} />
              ))}
            </div>
            <div className="kb-mehr">
              <small>{fmtN(ilanlar.length)} / {fmtN(toplam)} ilan gösteriliyor</small>
              {ilanlar.length < toplam && (
                <button type="button" className="kb-btn kb-btn-ghost" onClick={mehrLaden} disabled={mehrLaedt}>
                  {mehrLaedt ? 'Yükleniyor…' : 'Daha fazla yükle'}
                </button>
              )}
            </div>
          </>
        ) : laedt ? (
          <div className="kb-bos">İlanlar yükleniyor…</div>
        ) : fehler ? (
          <div className="kb-bos">Arama şu anda yapılamadı. Lütfen biraz sonra tekrar deneyin.</div>
        ) : (
          <div className="kb-bos kb-disc-bos">
            <span className="kb-bos-ic"><i className="ti ti-search-off" /></span>
            <h3>{searchTerm ? `“${searchTerm}” için ilan bulunamadı` : 'Bu filtrelerle ilan bulunamadı'}</h3>
            <p>{searchTerm ? 'Yazımı kontrol et, daha genel bir kelime dene ya da filtreleri azalt.' : 'Filtreleri azaltmayı ya da üst kategoriye geçmeyi dene.'}{isLoggedIn ? ' Aramayı kaydedersen yeni ilanları panelinden takip edebilirsin.' : ''}</p>
            {katVorschlag.length > 0 && (
              <div className="kb-bos-row">
                {katVorschlag.map((k) => (
                  <button key={k.slug} type="button" className="kb-chip" onClick={() => { onClearSearch?.(); onSelectCategory(k.slug) }}>
                    <i className="ti ti-folder" /> {k.ad}{k.yol && <span className="kb-sub-n">{k.yol}</span>}
                  </button>
                ))}
              </div>
            )}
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
          <div ref={sheetRef} className="kb-sheet kb-fsheet" role="dialog" aria-modal="true" aria-label="Filtreler" onClick={(e) => e.stopPropagation()}>
            <div className="grab" />
            <button type="button" className="kb-x" aria-label="Kapat" onClick={sheetZu}><i className="ti ti-x" /></button>
            <h3>Filtreler</h3>
            {filterInhalt}
            <KbMehrHinweis ziel={sheetRef} unten={84} />
            <div className="kb-fsheet-f">
              <button type="button" className="kb-btn kb-btn-ghost" onClick={filtreTemizle}>Temizle</button>
              <button type="button" className="kb-btn kb-btn-red" style={{ flex: 1 }} onClick={sheetZu}>{laedt ? 'Yükleniyor…' : `${fmtN(toplam)} ilanı göster`}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
