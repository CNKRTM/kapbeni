// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 8b (K8, 10.12.2026): „Arka planı kaldır“ für ein Bestandsfoto (nur Süper İlan).
//  Vollbild wie FotoKirp (kb-kirp-*). Ablauf: Foto laden → Motor (App: ML Kit, sonst Web-Modell, lib/arkaPlan)
//  → Nutzer tippt die Objekte an, die bleiben sollen (erneutes Tippen hebt die Auswahl auf) → Vorher/Nachher
//  → „Kaydet“ lädt das Bild mit weißem Hintergrund hoch (POST /ilanlar/:uuid/fotograflar/:id/arka-plan).
//  Das Original bleibt auf dem Server und lässt sich in der Maske zurückholen.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../../lib/dil'
import { useGeriKapat } from '../../lib/geriTusu'
import { ve } from '../../api'
import {
  canvasLaden, motorHazirla, vereinigen, ergebnisZeichnen, auswahlZeichnen, canvasZuBlob,
  type Maske, type Motor,
} from '../../lib/arkaPlan'

export interface ArkaPlanFoto { id: number; url: string; orijinal_url?: string | null }

interface Props {
  ilanUuid?: string
  foto?: ArkaPlanFoto
  /** Anzeige-URL des Fotos (in der App absolut) */
  bildUrl?: string
  /** Fix 17: lokales Foto (noch nicht gespeichert, z. B. beim Einstellen) statt URL */
  datei?: Blob
  onAbbruch: () => void
  onFertig?: (neu: ArkaPlanFoto) => void
  /** Fix 17: lokaler Modus – nichts hochladen, die weiße Fassung zurückgeben (wird beim Speichern übernommen) */
  onYerel?: (weiss: Blob) => void
}

type Zustand = 'laedt' | 'bereit' | 'hata'

export default function ArkaPlanModal({ ilanUuid, foto, bildUrl, datei, onAbbruch, onFertig, onYerel }: Props) {
  const zurueck = useGeriKapat(true, onAbbruch)
  const quelle = useRef<HTMLCanvasElement | null>(null)
  const anzeige = useRef<HTMLCanvasElement>(null)
  const motor = useRef<Motor | null>(null)
  const [zustand, setZustand] = useState<Zustand>('laedt')
  const [hinweis, setHinweis] = useState('')
  const [hata, setHata] = useState('')
  const [masken, setMasken] = useState<Maske[]>([])
  const [ansicht, setAnsicht] = useState<'secim' | 'once' | 'sonra'>('secim')
  const [rechnet, setRechnet] = useState(false)
  const [speichert, setSpeichert] = useState(false)

  // Foto und Motor laden (Modell wird erst hier, beim ersten Öffnen, geholt)
  useEffect(() => {
    let aus = false
    ;(async () => {
      try {
        const c = await canvasLaden(datei || bildUrl || '')
        if (aus) return
        quelle.current = c
        const r = await motorHazirla(c)
        if (aus) { r.motor.kapat(); return }
        motor.current = r.motor
        if (r.hinweis === 'modul_yok') setHinweis(t('Telefonun nesne tanıma modülü indiriliyor; bu sırada tarayıcı modeli kullanılıyor.'))
        else if (r.hinweis === 'mlkit_hata') setHinweis(t('Telefonun nesne tanıması kullanılamadı; tarayıcı modeli kullanılıyor.'))
        setZustand('bereit')
      } catch {
        if (!aus) { setZustand('hata'); setHata(t('Arka plan kaldırma şu anda başlatılamadı. Lütfen daha sonra tekrar deneyin.')) }
      }
    })()
    return () => { aus = true; motor.current?.kapat(); motor.current = null }
  }, [bildUrl, datei])

  // Anzeige neu zeichnen
  useEffect(() => {
    const c = quelle.current, z = anzeige.current
    if (!c || !z || zustand !== 'bereit') return
    const u = masken.length ? vereinigen(masken, c.width, c.height) : null
    if (ansicht === 'once') { z.width = c.width; z.height = c.height; z.getContext('2d')!.drawImage(c, 0, 0) }
    else if (ansicht === 'sonra' && u) ergebnisZeichnen(c, u, z)
    else auswahlZeichnen(c, u, z)
  }, [masken, ansicht, zustand])

  const tippen = async (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = quelle.current, m = motor.current
    if (!c || !m || rechnet || ansicht !== 'secim') return
    const r = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - r.left) * c.width / r.width, y = (e.clientY - r.top) * c.height / r.height
    const i = Math.round(y) * c.width + Math.round(x)
    // schon ausgewählt → abwählen
    const vorhanden = masken.findIndex((mk) => mk.d[i] > 127)
    if (vorhanden >= 0) { setMasken((a) => a.filter((_, n) => n !== vorhanden)); return }
    setRechnet(true); setHata('')
    try {
      const mk = await m.maskeBei(x, y)
      if (mk) setMasken((a) => [...a, mk])
      else setHata(t('Burada bir nesne bulunamadı. Ürünün üzerine dokun.'))
    } catch { setHata(t('Nesne seçilemedi. Lütfen tekrar dene.')) }
    finally { setRechnet(false) }
  }

  const kaydet = async () => {
    const c = quelle.current
    if (!c || !masken.length || speichert) return
    setSpeichert(true); setHata('')
    try {
      const z = document.createElement('canvas')
      ergebnisZeichnen(c, vereinigen(masken, c.width, c.height), z)
      const blob = await canvasZuBlob(z)
      // Fix 17: lokaler Modus (Einstellen / Süper folgt erst) – Ergebnis an die Maske, Upload beim Speichern
      if (onYerel) { onYerel(blob); return }
      const fd = new FormData()
      fd.append('foto', blob, 'arka-plan.jpg')
      const r = await ve.postForm<{ foto: ArkaPlanFoto }>(`/ilanlar/${ilanUuid}/fotograflar/${foto!.id}/arka-plan`, fd)
      onFertig?.(r.foto)
    } catch (e: any) {
      setHata(e?.message ? t(e.message) : t('Fotoğraf kaydedilemedi.'))
      setSpeichert(false)
    }
  }

  const sekme = (a: 'secim' | 'once' | 'sonra', etiket: string) => (
    <button type="button" role="tab" aria-selected={ansicht === a} disabled={zustand !== 'bereit' || (a === 'sonra' && !masken.length)}
      onClick={() => setAnsicht(a)} className="kb-wahl-dk">
      {etiket}
    </button>
  )

  return createPortal(
    <div className="kb-kirp" role="dialog" aria-modal="true" aria-label={t('Arka planı kaldır')} data-testid="arka-plan-modal">
      <div className="kb-kirp-kopf">
        <button type="button" className="kb-kirp-txt" onClick={zurueck} disabled={speichert}>{t('Vazgeç')}</button>
        <b>{t('Arka planı kaldır')}</b>
        <span style={{ width: 64 }} />
      </div>
      <div className="kb-kirp-buehne" style={{ cursor: ansicht === 'secim' ? 'crosshair' : 'default', padding: 12 }}>
        {zustand === 'laedt' && <p style={{ opacity: 0.8 }}><i className="ti ti-loader-2" aria-hidden="true" /> {t('Nesne tanıma hazırlanıyor…')}</p>}
        {zustand === 'hata' && <p role="alert">{hata}</p>}
        <canvas ref={anzeige} onPointerDown={tippen}
          style={{ display: zustand === 'bereit' ? 'block' : 'none', maxWidth: '100%', maxHeight: '100%', borderRadius: 12, touchAction: 'none' }} />
      </div>
      <div className="kb-kirp-fuss">
        <div role="tablist" aria-label={t('Görünüm')} style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          {sekme('secim', t('Seç'))}
          {sekme('once', t('Öncesi'))}
          {sekme('sonra', t('Sonrası'))}
        </div>
        <p aria-live="polite">
          {hata && zustand === 'bereit' ? hata
            : rechnet ? t('Nesne seçiliyor…')
            : masken.length ? t('{n} nesne seçildi. Başka ürünlere de dokunabilirsin; tekrar dokununca seçim kalkar.', { n: masken.length })
            : t('Fotoğrafta kalmasını istediğin ürünlere dokun (birden fazla olabilir). Geri kalan her şey beyaz olur.')}
        </p>
        {hinweis && <p style={{ fontSize: 12, opacity: 0.75 }}>{hinweis}</p>}
        <button type="button" className={`kb-btn kb-btn-red kb-ileri${masken.length ? '' : ' eksik'}`} style={{ width: '100%' }}
          onClick={kaydet} disabled={!masken.length || speichert || zustand !== 'bereit'}>
          {speichert ? t('Kaydediliyor…') : onYerel ? t('Beyaz arka planı uygula') : t('Arka planı kaldır ve kaydet')}
        </button>
        <p style={{ fontSize: 12, opacity: 0.7 }}>{onYerel ? t('Orijinal fotoğraf saklanır; “Orijinal arka plan” ile istediğin zaman geri dönebilirsin.') : t('Orijinal fotoğraf saklanır; istediğin zaman geri yükleyebilirsin.')}</p>
      </div>
    </div>,
    document.body,
  )
}
