// ════════════════════════════════════════════════════════════════════════════
//  Paket 26-K (08.12.2026): Hinweis „Kimlik doğrulaması gerekli“.
//  Der Server sperrt Aktionen ohne geprüfte Kimlik mit 403 kod KIMLIK_GEREKLI (api/src/lib/kimlikZorunlu.js);
//  api/index.ts sendet dann das Ereignis KIMLIK_GEREKLI_OLAY. Dieselbe Meldung kann jede Stelle vorab zeigen
//  (kimlikGerekliGoster(), z. B. beim Öffnen von „İlan ver“). Gesperrte Aktionen bleiben sichtbar.
//  App: Knopf startet den nativen Kimlik-Ablauf; Web: Hesabım › Kimlik (mit Hinweis auf die App).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../../lib/dil'
import { IST_APP } from '../../lib/app'
import { kimlikAppBaslat } from '../../lib/kimlikAkis'
import { useGeriKapat } from '../../lib/geriTusu'

export const KIMLIK_GEREKLI_OLAY = 'kb-kimlik-gerekli'
export const KIMLIK_GEREKLI_TR = "Kap Beni'de işlem yapmak için kimlik doğrulaması gereklidir. Kimliğini doğruladıktan sonra devam edebilirsin."

/** Hinweis öffnen (mehrfacher Aufruf öffnet nur ein Fenster). */
export function kimlikGerekliGoster(mesaj?: string) {
  window.dispatchEvent(new CustomEvent(KIMLIK_GEREKLI_OLAY, { detail: { mesaj } }))
}

/** Ist dieser Fehler die Kimlik-Sperre des Servers? */
export const kimlikGerekliHatasi = (e: unknown) => (e as { kod?: string } | null)?.kod === 'KIMLIK_GEREKLI'

export default function KimlikGerekliModal({ onKimlikSayfasi }: { onKimlikSayfasi: () => void }) {
  const [offen, setOffen] = useState(false)
  const [laeuft, setLaeuft] = useState(false)
  useEffect(() => {
    const ac = () => setOffen(true)
    window.addEventListener(KIMLIK_GEREKLI_OLAY, ac)
    return () => window.removeEventListener(KIMLIK_GEREKLI_OLAY, ac)
  }, [])
  const kapat = useGeriKapat(offen, () => setOffen(false))
  if (!offen) return null

  const dogrula = async () => {
    if (IST_APP) {
      setLaeuft(true)
      try { await kimlikAppBaslat() } catch { /* Abbruch im nativen Ablauf: still */ }
      finally { setLaeuft(false); kapat() }
      return
    }
    kapat()
    onKimlikSayfasi()
  }

  return createPortal(
    <div className="kb-ov" style={{ zIndex: 120 }} onClick={kapat} data-testid="kimlik-gerekli">
      <div className="kb-sheet" role="dialog" aria-modal="true" aria-labelledby="kimlik-gerekli-baslik"
        onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={kapat}>×</button>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', marginTop: 4 }}>
          <span className="ic" style={{ fontSize: 28, color: 'var(--kb-red)', lineHeight: 1 }}><i className="ti ti-id" /></span>
          <div style={{ minWidth: 0 }}>
            <h3 id="kimlik-gerekli-baslik" style={{ margin: '0 0 6px', fontSize: 17, fontWeight: 800 }}>{t('Kimlik doğrulaması gerekli')}</h3>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: 'var(--ink2)' }}>{t(KIMLIK_GEREKLI_TR)}</p>
            <p style={{ margin: '8px 0 0', fontSize: 12.5, lineHeight: 1.45, color: 'var(--mute)' }}>
              {t('Göz atmak, aramak ve Destek kimlik doğrulaması olmadan da kullanılabilir.')}
              {!IST_APP && <> {t('Kimlik doğrulama Kap Beni uygulamasında yapılır.')}</>}
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
          <button type="button" className="kb-btn kb-btn-ghost" style={{ flex: '1 1 120px' }} onClick={kapat}>{t('Daha sonra')}</button>
          <button type="button" className="kb-btn kb-btn-red" style={{ flex: '1 1 160px' }} onClick={dogrula} disabled={laeuft}
            data-testid="kimlik-gerekli-dogrula">
            <i className="ti ti-id" /> {t('Kimliğini doğrula')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
