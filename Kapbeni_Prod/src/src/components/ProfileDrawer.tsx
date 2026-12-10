// ════════════════════════════════════════════════════════════════════════════
//  Profil-Menü (Schublade rechts) – UI A Stufe 4, Entwurf A „Pazar“.
//  Entfernt: Aldıklarım & Sattıklarım, Satıcı Doğrulama (Selfie-KYC/GSM-Pflicht),
//  „Onaylı Satıcı“. Neu: „Kimlik“ (nur Anzeige, ob geprüft).
//  Die Einträge melden einen Aktionsnamen an Navbar → App.handleProfileClick.
// ════════════════════════════════════════════════════════════════════════════
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import DilSecici from './kb/DilSecici'
import { t } from '../lib/dil'
import { kimlikTamamMi } from '../lib/tcDurum'
import { useAuth } from '../context/AuthContext'
import { profileApi } from '../api'
import { useGeriKapat } from '../lib/geriTusu'

const MENU: { icon: string; label: string; tab: string }[] = [
  { icon: 'ti-layout-dashboard', label: 'Hesabım', tab: 'hesabim' },
  { icon: 'ti-package', label: 'İlanlarım', tab: 'ilanlarim' },
  { icon: 'ti-message-circle', label: 'Mesajlarım', tab: 'mesajlar' },
  { icon: 'ti-heart', label: 'Favorilerim', tab: 'favoriler' },
  { icon: 'ti-tag', label: 'Tekliflerim', tab: 'tekliflerim' },
  { icon: 'ti-star', label: 'Değerlendirmelerim', tab: 'degerlendirmeler' },
  { icon: 'ti-bookmark', label: 'Kayıtlı aramalar', tab: 'aramalar' },
  { icon: 'ti-gift', label: 'Kampanyalar & Paketler', tab: 'kampanyalar' },
  { icon: 'ti-id', label: 'Kimlik bilgisi', tab: 'kimlik' },
  { icon: 'ti-settings', label: 'Ayarlar', tab: 'ayarlar' },
  { icon: 'ti-help-circle', label: 'Yardım ve destek', tab: 'yardim' },
]

interface Props {
  onClose: () => void
  onNavigate: (tab: string) => void
}

export default function ProfileDrawer({ onClose: onCloseProp, onNavigate }: Props) {
  // Browser-Zurück schließt das Fenster; X/Escape gehen per history.back() (K, v1.30)
  const onClose = useGeriKapat(true, onCloseProp, { escape: true })
  const { user, logout, refreshUser } = useAuth()
  const fileRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [fotoHata, setFotoHata] = useState<string | null>(null)

  if (!user) return null
  const u = user as any
  // Paket A (P14): nur die geprüfte Kimlik zählt
  const tcKayitli = kimlikTamamMi(u)
  const istAdmin = u.rol === 'admin' || u.is_admin

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (e.target) e.target.value = ''
    if (!file || !file.type.startsWith('image/')) return
    setUploading(true); setFotoHata(null)
    try { await profileApi.uploadAvatar(await (await import('../lib/bildVerkleinern')).bildVerkleinern(file, { kante: 1200 })); await refreshUser() }
    catch { setFotoHata(t('Fotoğraf yüklenemedi. Lütfen tekrar deneyin.')) }
    finally { setUploading(false) }
  }

  // Fix 11 (N10): Kurumsal-Konten zeigen den Firmennamen statt des Yetkili
  const displayName = u.takma_ad_aktif && u.takma_ad ? u.takma_ad : (u.hesap_tipi === 'kurumsal' && u.firma_adi) || [u.ad, u.soyad].filter(Boolean).join(' ') || t('Kullanıcı')
  const git = (tab: string) => { onNavigate(tab); onClose() }

  return createPortal(
    <>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="fixed inset-0 z-[60]" style={{ background: 'rgba(15,17,23,.45)' }} onClick={onClose} />
      <motion.div
        initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }}
        transition={{ type: 'tween', duration: 0.28, ease: [0.4, 0, 0.2, 1] }}
        className="kb-drw" role="dialog" aria-modal="true" aria-label={t('Hesap menüsü')}
      >
        <div className="kb-drw-kopf">
          <button className="kb-hs-av" style={{ position: 'relative' }} onClick={() => fileRef.current?.click()} title={t('Profil fotoğrafını değiştir')} aria-label={t('Profil fotoğrafını değiştir')}>
            {u.avatar_url ? <img src={u.avatar_url} alt="" /> : (displayName[0] || '?').toUpperCase()}
            {uploading && <span className="absolute inset-0 grid place-items-center rounded-full" style={{ background: 'rgba(0,0,0,.45)' }}>
              <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /></span>}
          </button>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleAvatarChange} />
          <div className="tx">
            <b><bdi dir="auto">{displayName}</bdi></b>
            <small>{u.email}</small>
            <button className="kb-lnk" onClick={() => git('profilim')}>{t('Profilim')} →</button>
          </div>
          <button className="kb-x" aria-label={t('Kapat')} onClick={onClose}><i className="ti ti-x" /></button>
        </div>
        {fotoHata && <div className="kb-hs-hata" role="alert" style={{ margin: '8px 16px 0' }}>{fotoHata}</div>}

        {!tcKayitli && (
          <button className="kb-drw-it" style={{ background: 'var(--redsoft)' }} onClick={() => git('kimlik')}>
            <span className="kb-ki"><i className="ti ti-id" /></span>
            <span style={{ minWidth: 0 }}>{t('Kimliğini doğrula')}<small style={{ display: 'block', fontSize: 12, color: 'var(--ink2)', fontWeight: 500 }}>{t('İlan vermek için gerekli')}</small></span>
            <i className="ti ti-chevron-right ch" />
          </button>
        )}

        <nav style={{ flex: 1, padding: '6px 0' }}>
          {[...MENU, ...(istAdmin ? [{ icon: 'ti-shield', label: 'Admin paneli', tab: 'admin' }] : [])].map((m) => (
            <button key={m.tab} className="kb-drw-it" onClick={() => git(m.tab)}>
              <span className="kb-ki"><i className={`ti ${m.icon}`} /></span>
              <span>{t(m.label)}</span>
              {m.tab === 'kimlik' && tcKayitli
                ? <span className="kb-hs-tag ok" style={{ marginLeft: 'auto' }}><i className="ti ti-check" /> {t('Doğrulandı')}</span>
                : <i className="ti ti-chevron-right ch" />}
            </button>
          ))}
        </nav>

        {/* Sammelliste 3, Punkt 4: Sprache auch in Hesabım (App) erreichbar */}
        <div style={{ padding: '4px 16px 10px' }}><DilSecici yukari /></div>
        <div style={{ borderTop: '1px solid var(--line)', padding: '6px 0 calc(16px + env(safe-area-inset-bottom,0px))' }}>
          <button className="kb-drw-it cik" onClick={() => { logout(); onClose() }}>
            <span className="kb-ki"><i className="ti ti-logout" style={{ color: 'var(--red2)' }} /></span>
            <span>{t('Çıkış yap')}</span>
          </button>
        </div>
      </motion.div>
    </>,
    document.body,
  )
}
