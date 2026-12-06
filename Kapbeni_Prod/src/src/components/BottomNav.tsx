// Untere Handyleiste im Stil von Entwurf A (.kb-bnav): Ana Sayfa, Keşfet, „+“ (İlan ver),
// Mesajlar mit Zähler, Favoriler, Hesabım und – nur in der App, solange das Konto nicht geprüft
// ist – „Kimlik“ (Burak 04.12.2026). Sammelliste 4 (P7, 07.12.2026): alle Knöpfe passen immer ganz
// in die Leiste (gleich breit, Beschriftung notfalls mit „…“ statt rechts abgeschnitten, auch bei
// großer Systemschrift). Ab 900 px ausgeblendet (dann trägt der Kopf die Navigation).
import { t } from '../lib/dil'

interface Props {
  activeTab: string
  setActiveTab: (tab: string) => void
  onOpenSellModal: () => void
  unreadCount: number
  onHesabim: () => void
  /** Kimlik-Knopf zeigen (App, Konto nicht geprüft oder nicht angemeldet) */
  kimlikGoster?: boolean
  onKimlik?: () => void
}

const HESAP_TABS = ['dashboard', 'profile', 'ayarlar']

export default function BottomNav({ activeTab, setActiveTab, onOpenSellModal, unreadCount, onHesabim, kimlikGoster, onKimlik }: Props) {
  const knopf = (tab: string, icon: string, label: string, extra?: React.ReactNode) => (
    <button
      type="button"
      className={activeTab === tab ? 'on' : ''}
      aria-current={activeTab === tab ? 'page' : undefined}
      onClick={() => setActiveTab(tab)}
    >
      <i className={`ti ${icon}`} />
      <span className="lbl">{t(label)}</span>
      {extra}
    </button>
  )
  const hesapAktiv = HESAP_TABS.includes(activeTab)
  return (
    <nav className="kb-bnav kaydir" aria-label={t('Alt menü')}>
      <div className="ray">
        {knopf('home', 'ti-home', 'Ana Sayfa')}
        {/* Burak 06.12.2026: Solange die Kimlik offen ist, steht „Kimlik“ auf dem Platz von Keşfet;
            nach der Prüfung kehrt Keşfet an dieselbe Stelle zurück. */}
        {kimlikGoster && onKimlik ? (
          <button type="button" className="kimlik" onClick={onKimlik} data-testid="bnav-kimlik">
            <i className="ti ti-id" />
            <span className="lbl">{t('Kimlik')}</span>
            <span className="dot" aria-hidden="true" />
          </button>
        ) : knopf('discover', 'ti-compass', 'Keşfet')}
        <button type="button" className="plus" onClick={onOpenSellModal} aria-label={t('İlan ver')}>
          <i className="ti ti-plus" />
        </button>
        {knopf('messages', 'ti-message-circle', 'Mesajlar', unreadCount > 0 ? <span className="kb-cnt">{unreadCount > 9 ? '9+' : unreadCount}</span> : null)}
        {knopf('favorites', 'ti-heart', 'Favoriler')}
        <button type="button" className={hesapAktiv ? 'on' : ''} aria-current={hesapAktiv ? 'page' : undefined} onClick={onHesabim}>
          <i className="ti ti-user-circle" />
          <span className="lbl">{t('Hesabım')}</span>
        </button>
      </div>
    </nav>
  )
}
