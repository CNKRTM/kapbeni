// ════════════════════════════════════════════════════════════════════════════
//  Paketler (UI A Stufe 4, Optik „Entwurf A Pazar“).
//
//  Pakete kommen weiter aus GET /abonelik/paketler, Kupon-Prüfung über
//  GET /abonelik/kupon-kontrol (nur lesend).
//
//  Kaufen ist bewusst abgeschaltet: POST /abonelik/satin-al legte bisher ohne
//  jede Zahlung sofort ein aktives Abonnement an (mit odeme_tutari, zählte den
//  Kupon hoch) und die Maske meldete „Satın Alma Başarılı!“. Eine Zahlungs-
//  anbindung (iyzico) ist nicht eingerichtet. Bis dahin: Knopf „Yakında“,
//  deaktiviert, mit neutralem Hinweis. Keine Wirkungs- oder Garantieversprechen,
//  angezeigt wird nur, was die API je Paket liefert (Name, Preis, İlan hakkı, Süre).
// ════════════════════════════════════════════════════════════════════════════
import { createPortal } from 'react-dom'
import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext'
import { ve } from '../api'

interface Props {
  onClose: () => void
}

export default function PackagesModal({ onClose }: Props) {
  const { isLoggedIn } = useAuth()
  const [packages, setPackages] = useState<any[]>([])
  const [yukleniyor, setYukleniyor] = useState(false)
  const [couponCode, setCouponCode] = useState('')
  const [coupon, setCoupon] = useState<any>(null)
  const [checkingCoupon, setCheckingCoupon] = useState(false)
  const [selected, setSelected] = useState<any>(null)

  useEffect(() => {
    if (isLoggedIn) {
      setYukleniyor(true)
      ve.get('/abonelik/paketler')
        .then((d: any) => setPackages(Array.isArray(d) ? d : []))
        .catch(() => {})
        .finally(() => setYukleniyor(false))
    }
  }, [isLoggedIn])

  const checkCoupon = async () => {
    if (!couponCode.trim()) return
    setCheckingCoupon(true)
    try {
      const res: any = await ve.get(`/abonelik/kupon-kontrol?kod=${encodeURIComponent(couponCode.trim())}`)
      setCoupon(
        res?.gecerli
          ? res
          : { gecerli: false, mesaj: res?.mesaj || 'Geçersiz veya süresi dolmuş kupon.' }
      )
    } catch {
      setCoupon({ gecerli: false, mesaj: 'Bir hata oluştu.' })
    } finally {
      setCheckingCoupon(false)
    }
  }

  const calcPrice = (pkg: any) => {
    if (!coupon?.gecerli || coupon.indirim_degeri == null) return pkg.fiyat
    if (coupon.indirim_tipi === 'yuzde') return Math.round(pkg.fiyat * (1 - coupon.indirim_degeri / 100))
    return Math.max(0, pkg.fiyat - coupon.indirim_degeri)
  }

  const bireysel = packages.filter((p) => p.hesap_tipi === 'bireysel')
  const kurumsal = packages.filter((p) => p.hesap_tipi === 'kurumsal')

  const PackageCard = (pkg: any) => {
    const isSelected = selected?.id === pkg.id
    return (
      <button
        key={pkg.id}
        type="button"
        onClick={() => setSelected(pkg)}
        aria-pressed={isSelected}
        className="text-left p-4 rounded-[var(--r)] bg-white transition-shadow min-w-0"
        style={{ boxShadow: isSelected ? 'inset 0 0 0 2px var(--red)' : 'inset 0 0 0 1.5px var(--line)' }}
      >
        <div className="flex items-start justify-between gap-2 mb-1">
          <p className="font-extrabold text-[var(--ink)] m-0 min-w-0 break-words">{pkg.isim}</p>
          {isSelected && <i className="ti ti-circle-check-filled text-xl text-[var(--red)] flex-none" />}
        </div>
        <p className="font-extrabold text-lg text-[var(--ink)] m-0">
          {calcPrice(pkg)}₺{' '}
          {coupon?.gecerli && (
            <span className="text-sm font-semibold line-through text-[var(--mute)]">{pkg.fiyat}₺</span>
          )}
        </p>
        <p className="text-xs text-[var(--ink2)] mt-1 mb-0">
          {pkg.ilan_hakki} ilan hakkı · {pkg.sure_gun} gün
        </p>
      </button>
    )
  }

  return createPortal(
    <div className="kb-ov" onClick={onClose}>
      <div
        className="kb-sheet"
        style={{ maxWidth: 640 }}
        role="dialog"
        aria-modal="true"
        aria-label="Paketler"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="grab" />
        <button type="button" className="kb-x" aria-label="Kapat" onClick={onClose}><i className="ti ti-x" /></button>
        <h3 className="pr-11">Paketler</h3>
        <p className="text-sm text-[var(--ink2)] mt-1 mb-0">İlan hakkı ve süresi pakete göre değişir.</p>

        {!isLoggedIn ? (
          <div className="kb-bos mt-4" style={{ boxShadow: 'none', background: 'var(--bg)' }}>
            <span className="kb-bos-ic"><i className="ti ti-login-2" /></span>
            <p className="font-extrabold text-[var(--ink)] mt-3 mb-1">Giriş yapın</p>
            <p className="m-0">Paketleri görmek için lütfen önce giriş yapın.</p>
          </div>
        ) : (
          <>
            {yukleniyor && <p className="text-sm text-[var(--mute)] mt-4">Paketler yükleniyor…</p>}
            {!yukleniyor && packages.length === 0 && (
              <div className="kb-bos mt-4" style={{ boxShadow: 'none', background: 'var(--bg)' }}>
                Şu anda gösterilecek paket yok.
              </div>
            )}

            {bireysel.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--mute)] mb-2">Bireysel</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {bireysel.map(PackageCard)}
                </div>
              </div>
            )}

            {kurumsal.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--mute)] mb-2">Kurumsal</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {kurumsal.map(PackageCard)}
                </div>
              </div>
            )}

            {packages.length > 0 && (
              <div className="kb-f">
                <label htmlFor="paket-kupon">Kupon kodu <span className="opt">isteğe bağlı</span></label>
                <div className="flex gap-2">
                  <input
                    id="paket-kupon"
                    className="kb-inp flex-1 min-w-0"
                    style={{ minHeight: 44 }}
                    value={couponCode}
                    onChange={(e) => { setCouponCode(e.target.value.toUpperCase()); setCoupon(null) }}
                    placeholder="Kupon kodu"
                  />
                  <button
                    type="button"
                    onClick={checkCoupon}
                    disabled={checkingCoupon || !couponCode.trim()}
                    className="kb-btn kb-btn-ghost disabled:opacity-50"
                  >
                    {checkingCoupon ? '…' : 'Uygula'}
                  </button>
                </div>
                {coupon && (
                  <p className="text-xs font-semibold mt-1.5 mb-0" style={{ color: coupon.gecerli ? 'var(--green)' : 'var(--red2)' }}>
                    {coupon.gecerli
                      ? `${coupon.indirim_tipi === 'yuzde' ? `%${coupon.indirim_degeri}` : `${coupon.indirim_degeri}₺`} indirim uygulanır`
                      : coupon.mesaj}
                  </p>
                )}
              </div>
            )}

            {/* Kaufen: Zahlungsanbindung fehlt → deaktiviert (siehe Kopfkommentar) */}
            <div className="mt-5 pt-4 border-t border-[var(--line)]">
              <button type="button" disabled className="kb-btn kb-btn-red w-full opacity-60 cursor-not-allowed">
                {selected ? `${calcPrice(selected)}₺ · Yakında` : 'Yakında'}
              </button>
              <p className="kb-f-hint text-center" style={{ fontSize: 12.5 }}>Ödeme altyapısı henüz aktif değil.</p>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  )
}
