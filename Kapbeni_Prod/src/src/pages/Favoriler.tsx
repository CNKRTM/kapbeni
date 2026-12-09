// ════════════════════════════════════════════════════════════════════════════
//  Favoriler – UI A Stufe 4 (Entwurf A „Pazar“), Route #/favoriler.
//  Vorher filterte App.tsx die 48 geladenen İlanlar nach einem lokalen Flag –
//  Favoriten außerhalb dieser Liste fehlten, „Tümünü temizle“ löschte nur lokal.
//  Jetzt direkt aus GET /api/favoriler, Entfernen über DELETE /api/favoriler/:uuid.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react'
import { favorilerApi, type Listing } from '../api'
import ProductCard from '../components/ProductCard'
import { t } from '../lib/dil'

interface Props {
  onSelectProduct: (l: Listing) => void
  /** meldet ein entferntes Favorit an App.tsx (Herz-Zustand der übrigen Listen) */
  onEntfernt?: (id: string) => void
  /** Fix 3: geladene Favoriten-IDs an App.tsx melden (Herz-Zustand auf Karten/Detail aus derselben Quelle) */
  onGeladen?: (ids: string[]) => void
  onKesfet: () => void
  onGiris?: () => void
  angemeldet: boolean
}

export default function Favoriler({ onSelectProduct, onEntfernt, onGeladen, onKesfet, onGiris, angemeldet }: Props) {
  const [liste, setListe] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)
  const [hata, setHata] = useState<string | null>(null)

  useEffect(() => {
    if (!angemeldet) { setLoading(false); return }
    setLoading(true)
    favorilerApi.getAll()
      .then((d) => {
        const l2 = (Array.isArray(d) ? d : []).map((l) => ({ ...l, isFavorite: true }))
        setListe(l2)
        onGeladen?.(l2.map((l) => l.id))
      })
      .catch(() => setHata(t('Favoriler yüklenemedi.')))
      .finally(() => setLoading(false))
  }, [angemeldet])

  const entferne = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const vorher = liste
    setListe((l) => l.filter((x) => x.id !== id))
    try { await favorilerApi.remove(id); onEntfernt?.(id) }
    catch { setListe(vorher); setHata(t('Favori kaldırılamadı. Lütfen tekrar deneyin.')) }
  }

  return (
    <div style={{ paddingBlock: '18px 32px' }}>
      <div className="kb-hs-h">
        <div>
          <h1>{t('Favorilerim')}</h1>
          {angemeldet && !loading && <p>{t('{n} kayıtlı ilan', { n: liste.length })}</p>}
        </div>
      </div>
      {hata && <div className="kb-hs-hata" role="alert" style={{ marginBottom: 10 }}>{hata}</div>}
      {!angemeldet ? (
        <div className="kb-bos" style={{ padding: 36 }}>
          <i className="ti ti-heart" style={{ fontSize: 40, display: 'block', marginBottom: 8, color: 'var(--red)' }} />
          <p>{t('Favorilerinizi görmek için giriş yapın.')}</p>
          {onGiris && <button className="kb-btn kb-btn-red kb-btn-sm" onClick={onGiris}>{t('Giriş yap')}</button>}
        </div>
      ) : loading ? (
        <div className="kb-bos">{t('Yükleniyor…')}</div>
      ) : liste.length === 0 ? (
        <div className="kb-bos" style={{ padding: 36 }}>
          <i className="ti ti-heart" style={{ fontSize: 40, display: 'block', marginBottom: 8, color: 'var(--red)' }} />
          <p style={{ fontWeight: 800, color: 'var(--ink)', margin: '0 0 4px' }}>{t('Henüz favori ilanınız yok')}</p>
          <p style={{ margin: '0 0 14px' }}>{t('Beğendiğiniz ilanlardaki kalbe dokunarak buraya ekleyebilirsiniz.')}</p>
          <button className="kb-btn kb-btn-red kb-btn-sm" onClick={onKesfet}>{t('İlanları keşfet')}</button>
        </div>
      ) : (
        <div className="kb-grid">
          {liste.map((l) => (
            <ProductCard key={l.id} listing={l} isGridView onSelect={() => onSelectProduct(l)} onToggleFavorite={entferne} />
          ))}
        </div>
      )}
    </div>
  )
}
