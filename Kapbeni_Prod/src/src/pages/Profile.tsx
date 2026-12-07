// ════════════════════════════════════════════════════════════════════════════
//  Profilim – UI A Stufe 4, Route #/profil.
//  Eigener Profilkopf (wie andere ihn sehen), Kontaktdaten, Kimlik (T.C.) und die
//  eigenen Yayında-İlanlar. Verwaltung (Pasif, Arşiv, Satıldı) liegt im Panel.
//  Entfernt: Selfie-KYC, GSM als Pflicht, „Onaylı Satıcı“.
// ════════════════════════════════════════════════════════════════════════════
import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext'
import { ilanlarApi, ilanZuListing, type Listing } from '../api'
import ProductCard from '../components/ProductCard'
import { UyelikChip } from '../components/UyeRozeti'
import KimlikKart from '../components/kb/KimlikKart'
import { telefonGoster } from '../lib/dogrula'
import { t } from '../lib/dil'

interface Props {
  onOpenGsm?: () => void
  onEditProfile: () => void
  onSelectProduct: (l: Listing) => void
  onPanel: (tab?: string) => void
  onAyarlar: () => void
  /** öffentliches Profil (#/satici/<uuid>) */
  onSatici: (id: string) => void
  onOpenSell?: () => void
  /** Paket P3: ohne Anmeldung Login-Knopf wie bei Panel/Mesajlar/Favoriler */
  onGiris?: () => void
}

export default function Profile({ onOpenGsm, onEditProfile, onSelectProduct, onPanel, onAyarlar, onSatici, onOpenSell, onGiris }: Props) {
  const { user, oturumYukleniyor } = useAuth()
  const u = user as any
  const [ilanlar, setIlanlar] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!user) return
    ilanlarApi.getMine()
      .then((d: any) => {
        const arr: any[] = Array.isArray(d?.ilanlar) ? d.ilanlar : []
        // P3-Folgefix: „Yayında“ wie die öffentliche Sichtbarkeit (api/src/lib/oeffentlich.js) – vom Admin
        // ausgeblendete, abgelaufene oder geparkte İlanlar sind trotz ilan_durum 'aktif' nicht online
        const online = (l: any) => l.ilan_durum === 'aktif' && !l.parked
          && !['askida', 'sona_erdi', 'kaldirildi'].includes(l.yayin_durum || 'canli')
        setIlanlar(arr.filter(online).map(ilanZuListing))
      })
      .catch(() => setIlanlar([]))
      .finally(() => setLoading(false))
  }, [user])

  if (!user && oturumYukleniyor) return <div className="kb-bos" style={{ marginBlock: 24, padding: 36 }}>{t('Yükleniyor…')}</div>
  if (!user) return (
    <div className="kb-bos" style={{ marginBlock: 24, padding: 36 }}>
      <i className="ti ti-user-circle" style={{ fontSize: 40, display: 'block', marginBottom: 8, color: 'var(--red)' }} />
      <p>{t('Profilinizi görmek için giriş yapın.')}</p>
      {onGiris && <button className="kb-btn kb-btn-red kb-btn-sm" onClick={onGiris}>{t('Giriş yap')}</button>}
    </div>
  )

  const kurumsal = u.hesap_tipi === 'kurumsal'
  const ad = u.takma_ad_aktif && u.takma_ad ? u.takma_ad : [u.ad, u.soyad].filter(Boolean).join(' ') || t('Kullanıcı')
  const tel = u.phone || u.telefon

  return (
    <div style={{ paddingBlock: '16px 32px' }}>
      <div className="kb-hs-kart">
        <div className="kb-sp-kopf">
          <span className="kb-hs-av lg">{u.avatar_url ? <img src={u.avatar_url} alt="" /> : (ad[0] || '?').toUpperCase()}</span>
          <div>
            <h1>{kurumsal && u.firma_adi ? u.firma_adi : ad}</h1>
            <div className="tags">
              {kurumsal && <span className="kb-hs-tag"><i className="ti ti-building-store" /> {t('Kurumsal')}</span>}
              {u.created_at && <UyelikChip tarih={u.created_at} />}
              {u.musteri_no && <span className="kb-hs-tag">{t('Müşteri no {no}', { no: u.musteri_no })}</span>}
            </div>
          </div>
        </div>
        {u.hakkinda && <p style={{ fontSize: 14, color: 'var(--ink2)', margin: '12px 0 0', overflowWrap: 'anywhere' }}>{u.hakkinda}</p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
          <button className="kb-btn kb-btn-red kb-btn-sm" onClick={onEditProfile}><i className="ti ti-pencil" /> {t('Profili düzenle')}</button>
          {u.uuid && <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => onSatici(String(u.uuid))}><i className="ti ti-eye" /> {t('Herkese açık profilim')}</button>}
          <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={onAyarlar}><i className="ti ti-settings" /> {t('Ayarlar')}</button>
        </div>
      </div>

      <div className="kb-hs-kart">
        <h2>{t('İletişim bilgileri')}</h2>
        <div className="kb-hs-row"><span className="ic"><i className="ti ti-mail" /></span><div className="tx"><b>{u.email || '—'}</b><small>{t('E-posta')}</small></div></div>
        <div className="kb-hs-row"><span className="ic"><i className="ti ti-phone" /></span><div className="tx"><b>{tel ? telefonGoster(tel) : t('Eklenmedi')}</b><small>{t('Telefon (isteğe bağlı)')}</small></div></div>
        <div className="kb-hs-row"><span className="ic"><i className="ti ti-map-pin" /></span><div className="tx"><b>{[u.ilce, u.sehir].filter(Boolean).join(', ') || t('Eklenmedi')}</b><small>{t('Konum')}</small></div></div>
      </div>

      <div style={{ marginTop: 12 }}><KimlikKart onGsm={onOpenGsm} /></div>

      <div className="kb-hs-h" style={{ marginTop: 22 }}>
        <div><h1 style={{ fontSize: 20 }}>{t('Yayındaki ilanlarım')}</h1></div>
        <span style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          {/* Sitzung 21 (Gestaltung §4): im Profil kein eigener Süper-Knopf, nur der Link zur Preisseite */}
          <button className="kb-lnk" onClick={() => window.dispatchEvent(new CustomEvent('kapbeni:git', { detail: '#/paketler' }))}><i className="ti ti-star" /> {t('Paketler')}</button>
          <button className="kb-lnk" onClick={() => onPanel('ilanlarim')}>{t('Tümünü yönet')} →</button>
        </span>
      </div>
      {loading ? <div className="kb-bos">{t('Yükleniyor…')}</div> : ilanlar.length === 0 ? (
        <div className="kb-bos" style={{ padding: 30 }}>
          <p>{t('Yayında ilanınız yok.')}</p>
          {onOpenSell && <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => onOpenSell()}>+ {t('İlan ver')}</button>}
        </div>
      ) : (
        <div className="kb-grid">
          {ilanlar.map((l) => <ProductCard key={l.id} listing={l} isGridView onSelect={() => onSelectProduct(l)} onToggleFavorite={() => {}} favGizle />)}
        </div>
      )}
    </div>
  )
}
