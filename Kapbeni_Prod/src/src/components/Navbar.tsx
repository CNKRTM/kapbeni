// ════════════════════════════════════════════════════════════════════════════
//  Kopf im Stil von Entwurf A (UI A Stufe 1): Logo, Live-Suche (CanliArama),
//  Desktop: Keşfet, Favoriler, Mesajlar, Glocke, Giriş/Hesabım, „+ İlan ver“.
//  Handy: Logo, Suche, Menü (Hesabım/Giriş, Bildirimler, Keşfet, Favoriler) —
//  Mesajlar und „+“ sitzen in der unteren Leiste (BottomNav).
//  Props wie vorher, damit App.tsx (inkl. Rechtsseiten-Zweig) unverändert passt;
//  neu und optional: onSelectIlan (Vorschlag der Suche öffnen).
// ════════════════════════════════════════════════════════════════════════════
import { useRef, useState } from 'react'
import { IST_APP } from '../lib/app'
import { AnimatePresence } from 'framer-motion'
import type { User as UserType, Listing } from '../api'
import ProfileDrawer from './ProfileDrawer'
import BildirimZili from './BildirimZili'
import DilSecici from './kb/DilSecici'
import { t } from '../lib/dil'
import CanliArama from './kb/CanliArama'

interface Props {
  activeTab: string
  setActiveTab: (tab: string) => void
  searchTerm: string
  setSearchTerm: (v: string) => void
  onOpenSellModal: () => void
  unreadCount: number
  showFilters: boolean
  onToggleFilters: () => void
  onProfileClick: (action?: string) => void
  user: UserType | null
  /** Ungelesene Benachrichtigungen (v1.35, lib/bildirimOzet.ts) */
  bildirimSayisi?: number
  onBildirimDegisti?: () => void
  onBildirimGit?: (link: string) => void
  /** Vorschlag aus der Live-Suche öffnen (#/ilan/<uuid>) */
  onSelectIlan?: (l: Listing) => void
  /** Suche in einer Kategorie / Kategorie öffnen (Vorschläge der Live-Suche, Stufe B) */
  onSucheKategori?: (q: string, slug: string) => void
  onKategori?: (slug: string) => void
}

export default function Navbar({
  activeTab, setActiveTab, searchTerm, setSearchTerm,
  onOpenSellModal, unreadCount, showFilters, onToggleFilters,
  onProfileClick, user,
  bildirimSayisi = 0, onBildirimDegisti = () => {}, onBildirimGit = () => {},
  onSelectIlan, onSucheKategori, onKategori,
}: Props) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)

  // Demo-Kimlik (Burak 04.12.2026): 10× aufs Logo innerhalb kurzer Zeit → 'kb-demo-ac' (nur App)
  const tipp = useRef({ n: 0, t: 0 })
  const logoKlick = () => {
    navigate('home')
    if (!IST_APP) return
    const j = Date.now(), z = tipp.current
    if (j - z.t > 2500) z.n = 0
    z.n++; z.t = j
    if (z.n >= 10) { z.n = 0; window.dispatchEvent(new Event('kb-demo-ac')) }
  }

  const navigate = (tab: string) => {
    setActiveTab(tab)
    setMobileMenuOpen(false)
  }

  const handleDrawerNavigate = (tab: string) => {
    if (tab === 'profil') { onProfileClick('profil'); return }
    if (tab === 'gsm') { onProfileClick('gsm'); return }
    if (tab === 'kampanyalar') { onProfileClick('kampanyalar'); return }
    if (tab === 'ayarlar') { onProfileClick('ayarlar'); return }
    if (tab === 'favoriler') { setActiveTab('favorites'); return }
    if (tab === 'mesajlar') { setActiveTab('messages'); return }
    // ilanlarim, tekliflerim, degerlendirmeler, aramalar → Dashboard mit passendem Tab
    onProfileClick(tab)
  }

  const suche = (q: string) => {
    setSearchTerm(q)
    setActiveTab('discover')
    setMobileMenuOpen(false)
  }

  const hesap = () => {
    setMobileMenuOpen(false)
    if (user) setDrawerOpen(true)
    else onProfileClick('login')
  }

  const avatar = user && (
    <span className="kb-avatar">
      {user.avatar_url
        ? <img src={user.avatar_url} alt="" />
        : (user.ad || user.email || 'K')[0].toUpperCase()}
    </span>
  )

  return (
    <>
      <header className="kb-top">
        <div className="kb-wrap">
          <div className="inner">
            <button type="button" className="kb-logo" onClick={logoKlick} aria-label={t('Kap Beni ana sayfa')}>
              <img src="/logo-navbar.webp" alt="Kap Beni" />
            </button>

            <CanliArama
              suchbegriff={searchTerm}
              onSuche={suche}
              onIlan={(l) => onSelectIlan?.(l)}
              onFiltre={onToggleFilters}
              filtreAktiv={showFilters}
              onSucheKategori={onSucheKategori ? (q, s) => { setMobileMenuOpen(false); onSucheKategori(q, s) } : undefined}
              onKategori={onKategori ? (s) => { setMobileMenuOpen(false); onKategori(s) } : undefined}
            />

            {/* Desktop */}
            <nav className="kb-nav-d" aria-label={t('Ana menü')}>
              <button type="button" className={`lnk${activeTab === 'discover' ? ' on' : ''}`} onClick={() => navigate('discover')} title={t('Keşfet')}>
                <i className="ti ti-compass" /><span className="lbl">{t('Keşfet')}</span>
              </button>
              <button type="button" className={`lnk${activeTab === 'favorites' ? ' on' : ''}`} onClick={() => navigate('favorites')} title={t('Favoriler')}>
                <i className="ti ti-heart" /><span className="lbl">{t('Favoriler')}</span>
              </button>
              <button type="button" className={`lnk${activeTab === 'messages' ? ' on' : ''}`} onClick={() => navigate('messages')} title={t('Mesajlar')}>
                <i className="ti ti-message-circle" /><span className="lbl">{t('Mesajlar')}</span>
                {unreadCount > 0 && <span className="kb-cnt">{unreadCount > 9 ? '9+' : unreadCount}</span>}
              </button>
              {user && (
                <BildirimZili gorunum="masaustu" sayi={bildirimSayisi} onDegisti={onBildirimDegisti} onGit={onBildirimGit} />
              )}
              {user ? (
                <button type="button" className="lnk" onClick={hesap} title={t('Hesabım')}>
                  {avatar}<span className="lbl">{t('Hesabım')}</span>
                  {/* v1.60: Kurumsal-Konto erkennbar, auch nach normalem Login */}
                  {(user as any).hesap_tipi === 'kurumsal' && <span className="kb-kurumsal-etk" title={(user as any).firma_adi || undefined}>{t('Kurumsal')}</span>}
                </button>
              ) : (
                <button type="button" className="lnk" onClick={hesap} title={t('Giriş')} aria-label={t('Giriş')}>
                  <i className="ti ti-user" /><span className="lbl">{t('Giriş')}</span>
                </button>
              )}
              {/* Sammelliste 3, Punkt 4: Sprachwähler (Flagge + Kürzel) */}
              <DilSecici varyant="kompakt" />
              <button type="button" className="kb-btn kb-btn-red" style={{ minHeight: 40, marginLeft: 4 }} onClick={onOpenSellModal}>
                + {t('İlan ver')}
              </button>
            </nav>

            {/* Handy; in der App kein Menü (alles in der unteren Leiste), nur die Glocke */}
            {IST_APP ? (user && (
              <div className="kb-nav-m">
                <BildirimZili gorunum="masaustu" sayi={bildirimSayisi} onDegisti={onBildirimDegisti} onGit={onBildirimGit} />
              </div>
            )) : <div className="kb-nav-m">
              <button
                type="button"
                className={`kb-rund${mobileMenuOpen ? ' kb-rund-x' : ''}`}
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label={t('Menü')}
                aria-expanded={mobileMenuOpen}
              >
                <i className={`ti ${mobileMenuOpen ? 'ti-x' : 'ti-menu-2'}`} />
                {user && bildirimSayisi > 0 && !mobileMenuOpen && <span data-testid="bildirim-punkt" className="dot" />}
              </button>
            </div>}
          </div>

          {!IST_APP && mobileMenuOpen && (
            <nav className="kb-mmenu" aria-label={t('Menü')}>
              <button type="button" onClick={hesap}>
                {user ? avatar : <i className="ti ti-user" />}
                {user ? t('Hesabım') : t('Giriş yap / Üye ol')}
                {user && (user as any).hesap_tipi === 'kurumsal' && <span className="kb-kurumsal-etk">{t('Kurumsal')}</span>}
              </button>
              {user && (
                <BildirimZili gorunum="menu" sayi={bildirimSayisi} onDegisti={onBildirimDegisti} onGit={(l) => { setMobileMenuOpen(false); onBildirimGit(l) }} />
              )}
              <button type="button" className={activeTab === 'discover' ? 'on' : ''} onClick={() => navigate('discover')}>
                <i className="ti ti-compass" />{t('Keşfet')}
              </button>
              <button type="button" className={activeTab === 'favorites' ? 'on' : ''} onClick={() => navigate('favorites')}>
                <i className="ti ti-heart" />{t('Favoriler')}
              </button>
              <button type="button" className={activeTab === 'messages' ? 'on' : ''} onClick={() => navigate('messages')}>
                <i className="ti ti-message-circle" />{t('Mesajlar')}
                {unreadCount > 0 && <span className="kb-cnt">{unreadCount > 9 ? '9+' : unreadCount}</span>}
              </button>
              <div className="kb-mmenu-dil"><DilSecici /></div>
            </nav>
          )}
        </div>
      </header>

      <AnimatePresence>
        {drawerOpen && (
          <ProfileDrawer
            onClose={() => setDrawerOpen(false)}
            onNavigate={handleDrawerNavigate}
          />
        )}
      </AnimatePresence>
    </>
  )
}
