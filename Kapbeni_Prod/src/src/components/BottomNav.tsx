// Untere Handyleiste im Stil von Entwurf A (.kb-bnav): Ana Sayfa, Keşfet, „+“ (İlan ver),
// Mesajlar mit Zähler, Favoriler. Ab 900 px ausgeblendet (dann trägt der Kopf die Navigation).
interface Props {
  activeTab: string
  setActiveTab: (tab: string) => void
  onOpenSellModal: () => void
  unreadCount: number
}

export default function BottomNav({ activeTab, setActiveTab, onOpenSellModal, unreadCount }: Props) {
  const knopf = (tab: string, icon: string, label: string, extra?: React.ReactNode) => (
    <button
      type="button"
      className={activeTab === tab ? 'on' : ''}
      aria-current={activeTab === tab ? 'page' : undefined}
      onClick={() => setActiveTab(tab)}
    >
      <i className={`ti ${icon}`} />
      {label}
      {extra}
    </button>
  )
  return (
    <nav className="kb-bnav" aria-label="Alt menü">
      {knopf('home', 'ti-home', 'Ana Sayfa')}
      {knopf('discover', 'ti-compass', 'Keşfet')}
      <button type="button" className="plus" onClick={onOpenSellModal} aria-label="İlan ver">
        <i className="ti ti-plus" />
      </button>
      {knopf('messages', 'ti-message-circle', 'Mesajlar', unreadCount > 0 ? <span className="kb-cnt">{unreadCount}</span> : null)}
      {knopf('favorites', 'ti-heart', 'Favoriler')}
    </nav>
  )
}
