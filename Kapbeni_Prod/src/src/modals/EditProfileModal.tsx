import { createPortal } from 'react-dom'
import { useState, useRef, useCallback } from 'react'
import { X, User, Camera, Check, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { profileApi } from '../api'
import IlIlceAlanlari from '../components/IlIlceAlanlari'
import TelefonInput from '../components/TelefonInput'
import { telefonNormalize, TELEFON_HATA } from '../lib/dogrula'
import { useGeriKapat } from '../lib/geriTusu'
import { t } from '../lib/dil'

const CROP_SIZE = 280
const OUTPUT_SIZE = 400

function AvatarCropper({ file, onCancel, onCropped }: { file: File; onCancel: () => void; onCropped: (b: Blob) => void }) {
  const imgRef = useRef<HTMLImageElement>(null)
  const [src, setSrc] = useState(() => URL.createObjectURL(file))
  const [imgSize, setImgSize] = useState({ w: 0, h: 0 })
  const [baseScale, setBaseScale] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)

  const isRotated = rotation === 90 || rotation === 270
  const displayW = isRotated ? imgSize.h : imgSize.w
  const displayH = isRotated ? imgSize.w : imgSize.h
  const scaledW = displayW * baseScale
  const scaledH = displayH * baseScale

  const clampOffset = useCallback((o: { x: number; y: number }, z: number) => {
    const cx = Math.max(0, (scaledW * z - CROP_SIZE) / 2)
    const cy = Math.max(0, (scaledH * z - CROP_SIZE) / 2)
    return { x: Math.max(-cx, Math.min(cx, o.x)), y: Math.max(-cy, Math.min(cy, o.y)) }
  }, [scaledW, scaledH])

  const onLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget
    const { naturalWidth: w, naturalHeight: h } = img
    setImgSize({ w, h })
    const ns = Math.max(CROP_SIZE / w, CROP_SIZE / h)
    setBaseScale(ns)
    setZoom(1)
    setOffset({ x: 0, y: 0 })
    setRotation(0)
  }

  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return
    setOffset(clampOffset({
      x: dragRef.current.ox + (e.clientX - dragRef.current.x),
      y: dragRef.current.oy + (e.clientY - dragRef.current.y),
    }, zoom))
  }
  const onPointerUp = () => { dragRef.current = null }
  const onWheel = (e: React.WheelEvent) => {
    const nz = Math.max(1, Math.min(4, zoom + (e.deltaY < 0 ? 0.12 : -0.12)))
    setZoom(nz)
    setOffset((o) => clampOffset(o, nz))
  }
  const rotate = () => {
    const nr = (rotation + 90) % 360
    const nIsRot = nr === 90 || nr === 270
    const nW = nIsRot ? imgSize.h : imgSize.w
    const nH = nIsRot ? imgSize.w : imgSize.h
    setBaseScale(Math.max(CROP_SIZE / nW, CROP_SIZE / nH))
    setRotation(nr)
    setZoom(1)
    setOffset({ x: 0, y: 0 })
  }
  const changeZoom = (nz: number) => {
    const cz = Math.max(1, Math.min(4, nz))
    setZoom(cz)
    setOffset((o) => clampOffset(o, cz))
  }

  const crop = () => {
    const img = imgRef.current
    if (!img) return
    const canvas = document.createElement('canvas')
    canvas.width = OUTPUT_SIZE
    canvas.height = OUTPUT_SIZE
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    const totalScale = baseScale * zoom
    const sw = scaledW * zoom
    const sh = scaledH * zoom
    const imgX = CROP_SIZE / 2 + offset.x - sw / 2
    const imgY = CROP_SIZE / 2 + offset.y - sh / 2
    const srcX = (0 - imgX) / totalScale
    const srcY = (0 - imgY) / totalScale
    const srcS = CROP_SIZE / totalScale
    const dstS = OUTPUT_SIZE / srcS
    ctx.save()
    ctx.translate(-srcX * dstS, -srcY * dstS)
    ctx.scale(dstS, dstS)
    ctx.translate(displayW / 2, displayH / 2)
    ctx.rotate((rotation * Math.PI) / 180)
    ctx.drawImage(img, -imgSize.w / 2, -imgSize.h / 2, imgSize.w, imgSize.h)
    ctx.restore()
    canvas.toBlob((b) => { if (b) onCropped(b) }, 'image/webp', 0.92)
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-[var(--ink2)] text-center m-0">{t('Kaydırarak konumlandırın, yakınlaştırın veya döndürün.')}</p>
      <div
        className="relative mx-auto rounded-full overflow-hidden bg-[var(--bg)] cursor-move select-none touch-none"
        style={{ width: CROP_SIZE, height: CROP_SIZE }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
      >
        {src && (
          <img
            ref={imgRef}
            src={src}
            alt=""
            onLoad={onLoad}
            draggable={false}
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              width: imgSize.w * baseScale,
              height: imgSize.h * baseScale,
              transform: `translate(-50%,-50%) translate(${offset.x}px,${offset.y}px) scale(${zoom}) rotate(${rotation}deg)`,
              transformOrigin: 'center center',
              maxWidth: 'none',
            }}
          />
        )}
        <div className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-black/10 shadow-[inset_0_0_0_9999px_rgba(0,0,0,0.04)]" />
      </div>
      <div className="flex items-center gap-3 px-2">
        <ZoomOut className="h-4 w-4 text-[var(--mute)] flex-shrink-0" />
        <input
          type="range"
          min={1}
          max={4}
          step={0.01}
          value={zoom}
          onChange={(e) => changeZoom(parseFloat(e.target.value))}
          className="flex-1 min-w-0 accent-[var(--red)]"
        />
        <ZoomIn className="h-4 w-4 text-[var(--mute)] flex-shrink-0" />
        <button
          type="button"
          onClick={rotate}
          title={t('Döndür')}
          aria-label={t('Döndür')}
          className="kb-iconbtn flex-shrink-0"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="kb-btn kb-btn-ghost flex-1"
        >
          <X className="h-4 w-4" /> {t('Vazgeç')}
        </button>
        <button
          type="button"
          onClick={crop}
          className="kb-btn kb-btn-red flex-1"
        >
          <Check className="h-4 w-4" /> {t('Kırp & Kullan')}
        </button>
      </div>
    </div>
  )
}

interface Props {
  onClose: () => void
  /** Öffnet die (optionale) GSM-Bestätigung. Fehlt der Wert, gibt es keinen Knopf. */
  onOpenGsm?: () => void
}

// Felder im Stil „Entwurf A Pazar“ (kb-inp aus styles/kb.css)
const INPUT_CLS = 'kb-inp'
const LABEL_CLS = 'block text-[13px] font-extrabold mb-1.5 text-[var(--ink)]'

export default function EditProfileModal({ onClose: onCloseProp, onOpenGsm }: Props) {
  // Browser-Zurück schließt das Fenster; X/Escape gehen per history.back() (K, v1.30)
  const onClose = useGeriKapat(true, onCloseProp, { escape: true })
  const { user, refreshUser } = useAuth()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveErr, setSaveErr] = useState('')
  const [saved, setSaved] = useState(false)

  const [ad, setAd] = useState(user?.ad || '')
  const [soyad, setSoyad] = useState(user?.soyad || '')
  const [takmaAd, setTakmaAd] = useState(user?.takma_ad || '')
  const [takmaAdAktif, setTakmaAdAktif] = useState(user?.takma_ad_aktif === true)
  const [sehir, setSehir] = useState(user?.sehir || '')
  const [ilce, setIlce] = useState(user?.ilce || '')
  const [phone, setPhone] = useState(user?.phone || '')
  const [hakkinda, setHakkinda] = useState(user?.hakkinda || '')

  const isPhone = user?.phone_verified === true
  const avatarUrl = user?.avatar_url

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (e.target) e.target.value = ''
    if (f && f.type.startsWith('image/')) setCropFile(f)
  }

  const handleCropped = async (blob: Blob) => {
    setCropFile(null)
    setUploading(true)
    setSaveErr('')
    try {
      await profileApi.uploadAvatar(blob)
      await refreshUser()
    } catch {
      setSaveErr(t('Fotoğraf yüklenemedi.'))
    } finally {
      setUploading(false)
    }
  }

  const handleSave = async () => {
    setSaveErr('')
    if (phone.trim() && !telefonNormalize(phone)) { setSaveErr(t(TELEFON_HATA)); return }
    setSaving(true)
    try {
      await profileApi.updateProfile({
        ad: ad.trim(),
        soyad: soyad.trim(),
        takma_ad: takmaAd.trim(),
        takma_ad_aktif: takmaAdAktif,
        sehir,
        ilce,
        phone: telefonNormalize(phone) || '',
        hakkinda: hakkinda.trim(),
      })
      await refreshUser()
      setSaved(true)
      setTimeout(onClose, 900)
    } catch (e: any) {
      setSaveErr(
        e?.message?.includes('kullanılıyor')
          ? t('Bu telefon numarası zaten kullanılıyor.')
          // P6: Servermeldungen (türkisch) über t(), damit sie in der gewählten Sprache erscheinen
          : (e?.message && e.message !== 'Unauthorized' ? t(e.message) : t('Kaydedilemedi. Lütfen tekrar deneyin.'))
      )
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div className="kb-ov" onClick={onClose}>
      <div
        className="kb-sheet"
        style={{ paddingBottom: 0 }}
        role="dialog"
        aria-modal="true"
        aria-label={t('Profili düzenle')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={onClose}><X className="h-5 w-5" /></button>
        <h3 className="pr-11">{t('Profili düzenle')}</h3>

        <div className="mt-4 space-y-4">
          {cropFile ? (
            <div className="pb-5">
              <AvatarCropper file={cropFile} onCancel={() => setCropFile(null)} onCropped={handleCropped} />
            </div>
          ) : (
            <>
              {/* Profilfoto */}
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label={avatarUrl ? t('Fotoğrafı değiştir') : t('Profil fotoğrafı ekle')}
                  className="relative w-20 h-20 rounded-full overflow-hidden flex-none grid place-items-center group bg-[var(--redsoft)]"
                >
                  {avatarUrl ? (
                    <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <User className="h-9 w-9 text-[var(--red2)]" />
                  )}
                  <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    <Camera className="h-6 w-6 text-white" />
                  </span>
                  {uploading && (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/50">
                      <span className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    </span>
                  )}
                </button>
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="kb-btn kb-btn-ghost kb-btn-sm"
                    style={{ minHeight: 40 }}
                  >
                    <Camera className="h-4 w-4" />
                    {avatarUrl ? t('Fotoğrafı değiştir') : t('Fotoğraf ekle')}
                  </button>
                  <p className="kb-f-hint">{t('Kırpabilir, yakınlaştırabilir ve döndürebilirsiniz.')}</p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleFileChange}
                />
              </div>

              {/* Ad / Soyad */}
              <div className="kb-row2" style={{ gap: 12 }}>
                <div className="min-w-0">
                  <label className={LABEL_CLS} htmlFor="ep-ad">{t('Ad')}</label>
                  <input id="ep-ad" value={ad} onChange={(e) => setAd(e.target.value)} maxLength={100} className={INPUT_CLS} placeholder={t('Adınız')} />
                </div>
                <div className="min-w-0">
                  <label className={LABEL_CLS} htmlFor="ep-soyad">{t('Soyad')}</label>
                  <input id="ep-soyad" value={soyad} onChange={(e) => setSoyad(e.target.value)} maxLength={100} className={INPUT_CLS} placeholder={t('Soyadınız')} />
                </div>
              </div>

              {/* Takma ad */}
              <div>
                <label className={LABEL_CLS} htmlFor="ep-takma">
                  {t('Takma ad')} <span className="text-[var(--mute)] font-semibold text-[11.5px] ml-1">{t('isteğe bağlı')}</span>
                </label>
                <input id="ep-takma" value={takmaAd} onChange={(e) => setTakmaAd(e.target.value)} maxLength={60} className={INPUT_CLS} placeholder={t('Örn: burako_34')} />
                <label className="kb-chk" style={{ marginTop: 10 }}>
                  <input
                    type="checkbox"
                    checked={takmaAdAktif}
                    onChange={(e) => setTakmaAdAktif(e.target.checked)}
                  />
                  <span>
                    <b className="text-[var(--ink)]">{t('Takma adım herkese görünsün')}</b>{' '}
                    — {t('İlanlarınızda ve profilinizde ad-soyad yerine takma adınız gösterilir. Kapalıysa adınız ve soyadınız görünür.')}
                  </span>
                </label>
              </div>

              {/* İl / İlçe */}
              <div className="kb-row2" style={{ gap: 12 }}>
                <IlIlceAlanlari
                  il={sehir}
                  ilce={ilce}
                  onIl={setSehir}
                  onIlce={setIlce}
                  inputCls={INPUT_CLS}
                  labelCls={LABEL_CLS}
                  inputStyle={{ paddingRight: 36 }}
                />
              </div>

              {/* Telefon; Bestätigung nur als Angebot, nie Pflicht */}
              <div>
                <label className={LABEL_CLS} htmlFor="ep-tel">{t('GSM numarası')}</label>
                <TelefonInput id="ep-tel" value={phone} onChange={setPhone} className={INPUT_CLS} />
                <p className="kb-f-hint">
                  {t('0532…, 532… veya +90 532… yazabilirsiniz; {x} olarak kaydedilir.').split('{x}')[0]}<b>+90 5XX XXX XX XX</b>{t('0532…, 532… veya +90 532… yazabilirsiniz; {x} olarak kaydedilir.').split('{x}')[1]}
                </p>
                {isPhone ? (
                  <p className="flex items-center gap-1.5 text-[13px] font-bold mt-2 mb-0" style={{ color: 'var(--green)' }}>
                    <i className="ti ti-circle-check" /> {t('Telefon doğrulandı')}
                  </p>
                ) : onOpenGsm ? (
                  <button
                    type="button"
                    onClick={onOpenGsm}
                    className="kb-btn kb-btn-ghost kb-btn-sm mt-2"
                    style={{ minHeight: 40 }}
                  >
                    <i className="ti ti-device-mobile" /> {t('Telefonu doğrula (isteğe bağlı)')}
                  </button>
                ) : null}
              </div>

              {/* Hakkında */}
              <div>
                <label className={LABEL_CLS} htmlFor="ep-hakkinda">
                  {t('Hakkında')} <span className="text-[var(--mute)] font-semibold text-[11.5px] ml-1">{t('isteğe bağlı')}</span>
                </label>
                <textarea
                  id="ep-hakkinda"
                  rows={3}
                  value={hakkinda}
                  onChange={(e) => setHakkinda(e.target.value.slice(0, 200))}
                  maxLength={200}
                  className="kb-inp kb-ta"
                  placeholder={t('Kendinizden kısaca bahsedin...')}
                />
                <p className="kb-f-hint text-right">{hakkinda.length}/200</p>
              </div>

              {/* Kimlik: einzige Prüfung, per Chip in der App (Paket A P14), Anzeige im Panel „Kimlik“ */}
              <div className="kb-det-not">
                <i className="ti ti-id" />
                <p>{t('Kimliğini Kap Beni uygulamasında doğrularsın; durumu ve adının nasıl görüneceğini panelde “Kimlik” bölümünde görebilirsin.')}</p>
              </div>

              {saveErr && <div className="kb-au-hata" role="alert">{saveErr}</div>}
            </>
          )}
        </div>

        {/* Fuß bleibt beim Scrollen unten sichtbar */}
        {!cropFile && (
          <div
            className="sticky bottom-0 flex gap-2 bg-white mt-4 pt-3 border-t border-[var(--line)]"
            style={{ paddingBottom: 'calc(16px + env(safe-area-inset-bottom, 0px))' }}
          >
            <button type="button" onClick={onClose} className="kb-btn kb-btn-ghost">
              {t('Vazgeç')}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="kb-btn kb-btn-red flex-1 disabled:opacity-50"
            >
              {saved ? (
                <><Check className="h-4 w-4" /> {t('Kaydedildi')}</>
              ) : saving ? t('Kaydediliyor...') : t('Kaydet')}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}
