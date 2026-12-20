// ════════════════════════════════════════════════════════════════════════════
//  Fix 31 (Punkt 1, Burak 20.12.2026): Hinweis bei Anfragelimit (HTTP 429).
//
//  api/index.ts meldet jede 429-Antwort des allgemeinen Limits mit dem Ereignis 'kb-cok-istek'.
//  Dann erscheint oben ein Hinweis „Çok fazla istek, birazdan tekrar dene.“ mit „Tekrar dene“
//  (lädt die aktuelle Ansicht neu, Anmeldung bleibt erhalten) und ×. So sieht niemand mehr
//  „İlan bulunamadı“, „Hata oluştu“ oder „Bu bölüm yüklenemedi“ ohne Erklärung.
//  Web und App (dieselbe SPA im Capacitor-Rahmen).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react'
import { t } from '../../lib/dil'
import { COK_FAZLA_ISTEK } from '../../api'

export default function CokIstekUyari() {
  const [sichtbar, setSichtbar] = useState(false)
  useEffect(() => {
    let zt: ReturnType<typeof setTimeout> | undefined
    const f = () => {
      setSichtbar(true)
      // nach 30 s ohne neues 429 von selbst ausblenden (das Limit gilt je Minute)
      if (zt) clearTimeout(zt)
      zt = setTimeout(() => setSichtbar(false), 30000)
    }
    window.addEventListener('kb-cok-istek', f)
    return () => { window.removeEventListener('kb-cok-istek', f); if (zt) clearTimeout(zt) }
  }, [])
  if (!sichtbar) return null
  return (
    <div className="kb-cok-istek" role="alert" data-testid="cok-istek-uyari">
      <i className="ti ti-hourglass" aria-hidden="true" />
      <span>{t(COK_FAZLA_ISTEK)}</span>
      <button type="button" className="kb-btn kb-btn-red kb-btn-sm" onClick={() => window.location.reload()}>
        <i className="ti ti-refresh" aria-hidden="true" /> {t('Tekrar dene')}
      </button>
      <button type="button" className="kapat" onClick={() => setSichtbar(false)} aria-label={t('Kapat')}>
        <i className="ti ti-x" aria-hidden="true" />
      </button>
    </div>
  )
}
