// ════════════════════════════════════════════════════════════════════════════
//  „Uygulamayı indir“ im Handy-Browser (Paket D1, Sammelliste 4 P23, 07.12.2026).
//  Schmale Leiste über der Seite, nicht aufdringlich, × blendet sie 14 Tage aus.
//  Android: Ein-Klick-Download der Test-APK (apk_url aus GET /api/mobile/surum, sonst APP_INDIR_URL).
//  iOS: noch keine App → „Yakında“. Desktop und App: nichts.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react'
import { t } from '../../lib/dil'
import { API_BASE, APP_INDIR_URL } from '../../lib/app'
import { mobilTarayici } from '../../lib/cihaz'

const KEY = 'kb_indir_bandi_kapali'
const SPERRE = 14 * 864e5

export default function UygulamaIndirBandi() {
  const [os] = useState(() => mobilTarayici())
  const [zu, setZu] = useState(() => { try { return Date.now() - Number(localStorage.getItem(KEY) || 0) < SPERRE } catch { return false } })
  const [url, setUrl] = useState(APP_INDIR_URL)

  useEffect(() => {
    if (os !== 'android' || zu) return
    fetch(API_BASE + '/mobile/surum?platform=android&kanal=test').then((r) => r.ok ? r.json() : null)
      .then((d) => { if (d?.apk_url) setUrl(d.apk_url) }).catch(() => {})
  }, [os, zu])

  if (!os || zu) return null
  const kapat = () => { try { localStorage.setItem(KEY, String(Date.now())) } catch { /* privat */ } setZu(true) }
  return (
    <div className="kb-indir" role="region" aria-label={t('Kap Beni uygulaması')}>
      <img src="/kapbeni-ikon.webp" alt="" width={36} height={36} />
      <div><b>{t('Kap Beni uygulaması')}</b><small>{os === 'android' ? t('Daha hızlı, bildirimlerle') : t('iPhone için yakında')}</small></div>
      {os === 'android'
        ? <a className="kb-btn kb-btn-red kb-btn-sm" href={url} download rel="noopener">{t('Uygulamayı indir')}</a>
        : <span className="kb-yeni kb-yakinda">{t('Yakında')}</span>}
      <button className="kb-indir-x" aria-label={t('Kapat')} onClick={kapat}><i className="ti ti-x" /></button>
    </div>
  )
}
