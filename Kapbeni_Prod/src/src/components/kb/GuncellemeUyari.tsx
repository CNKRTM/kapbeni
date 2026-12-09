// ════════════════════════════════════════════════════════════════════════════
//  Update-Hinweis in der App (Paket D1, Sammelliste 4 P23, 07.12.2026).
//  Beim Start und bei Rückkehr in den Vordergrund: GET /api/mobile/surum?platform=android&kanal=test
//  (Admin › UYGULAMA › Versiyon Yönetimi). Vergleich über versionCode (kod), sonst Versionsname.
//   - installiert < min  → Pflicht-Update (Vollbild, nicht schließbar)
//   - installiert < son  → Hinweis mit „Yeni neler var“ (Gerätesprache, sonst TR), „Sonra“ merkt die Version
//  „Güncelle“: natives Plugin KapBeniGuncelle.indirKur({url, sha256}) (Paket D2: Download + SHA-256 +
//  Paketinstaller), sonst Öffnen der APK-Adresse im Browser.
// ════════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useState } from 'react'
import { registerPlugin } from '@capacitor/core'
import { t, aktifDil } from '../../lib/dil'
import { IST_APP, API_BASE, TEST_HOST_APP } from '../../lib/app'
import { appSurum, pluginVar, platform, surumKarsilastir } from '../../lib/cihaz'

interface SurumBilgi { son_surum: string | null; son_kod: number | null; min_surum: string | null; min_kod: number | null; apk_url: string | null; sha256: string | null; yenilikler: Record<string, string> }
interface GuncellePlugin { indirKur(o: { url: string; sha256?: string | null }): Promise<{ durum: string }> }
const KapBeniGuncelle = registerPlugin<GuncellePlugin>('KapBeniGuncelle')
const SONRA_KEY = 'kb_guncelleme_sonra'

/** -1 = installiert älter, 0 = gleich, 1 = neuer. Bevorzugt versionCode. */
function vergleich(kod: number | null, surum: string, zKod: number | null, zSurum: string | null): number {
  if (kod != null && zKod != null) return kod < zKod ? -1 : kod > zKod ? 1 : 0
  if (!zSurum) return 0
  return surumKarsilastir(surum, zSurum)
}

export default function GuncellemeUyari() {
  const [bilgi, setBilgi] = useState<(SurumBilgi & { zorunlu: boolean }) | null>(null)
  const [laeuft, setLaeuft] = useState(false)
  const [hata, setHata] = useState('')

  const pruefen = useCallback(async () => {
    try {
      const pf = platform(); if (pf === 'web') return
      const r = await fetch(`${API_BASE}/mobile/surum?platform=${pf}&kanal=${pf === 'android' ? 'test' : 'store'}`)
      if (!r.ok) return
      const d = await r.json() as SurumBilgi
      if (!d?.son_surum && d?.son_kod == null) return
      const s = await appSurum()
      const zorunlu = (d.min_kod != null || !!d.min_surum) && vergleich(s.kod, s.surum, d.min_kod, d.min_surum) < 0
      const neuer = vergleich(s.kod, s.surum, d.son_kod, d.son_surum) < 0
      if (!zorunlu && !neuer) { setBilgi(null); return }
      if (!zorunlu) { try { if (localStorage.getItem(SONRA_KEY) === `${d.son_surum}/${d.son_kod}`) return } catch { /* privat */ } }
      setBilgi({ ...d, zorunlu })
    } catch { /* offline */ }
  }, [])

  useEffect(() => {
    // Test-App (test.kapbeni.com, Paket com.kapbeni.app.test): die Server-APK ist die normale App → kein Hinweis
    if (!IST_APP || TEST_HOST_APP) return
    const z = setTimeout(pruefen, 3000)
    let abo: { remove: () => void } | null = null, aktiv = true
    import('@capacitor/app').then(({ App }) => App.addListener('resume', () => pruefen())).then((h) => { if (aktiv) abo = h; else h.remove() }).catch(() => {})
    return () => { aktiv = false; clearTimeout(z); abo?.remove() }
  }, [pruefen])

  if (!bilgi) return null
  const notiz = bilgi.yenilikler?.[aktifDil()] || bilgi.yenilikler?.tr || ''
  const guncelle = async () => {
    if (!bilgi.apk_url) return
    setHata(''); setLaeuft(true)
    try {
      if (pluginVar('KapBeniGuncelle')) await KapBeniGuncelle.indirKur({ url: bilgi.apk_url, sha256: bilgi.sha256 })
      else window.location.href = bilgi.apk_url
    } catch (e) { setHata((e as Error)?.message || t('İndirme başarısız oldu. Tekrar dene.')) } finally { setLaeuft(false) }
  }
  const sonra = () => { try { localStorage.setItem(SONRA_KEY, `${bilgi.son_surum}/${bilgi.son_kod}`) } catch { /* privat */ } setBilgi(null) }

  return (
    <div className={`kb-ov kb-gu${bilgi.zorunlu ? ' zorunlu' : ''}`} role="dialog" aria-modal="true" aria-labelledby="kb-gu-h">
      <div className="kb-sheet kb-pie-k">
        <div className="kb-pie-ikon"><i className="ti ti-refresh" aria-hidden="true" /></div>
        <h2 id="kb-gu-h">{bilgi.zorunlu ? t('Güncelleme gerekli') : t('Yeni sürüm hazır')}</h2>
        <p>{bilgi.zorunlu
          ? t('Bu sürüm artık desteklenmiyor. Devam etmek için Kap Beni’yi güncelle.')
          : t('Kap Beni {v} sürümü hazır.', { v: bilgi.son_surum || '' })}</p>
        {notiz && <div className="kb-gu-not"><b>{t('Yeni neler var')}</b><p>{notiz}</p></div>}
        {hata && <p className="kb-hs-hata" role="alert">{hata}</p>}
        <button className="kb-btn kb-btn-red" disabled={laeuft || !bilgi.apk_url} onClick={guncelle}>
          <i className={`ti ${laeuft ? 'ti-loader-2 kb-spin' : 'ti-download'}`} /> {t('Güncelle')}
        </button>
        {!bilgi.zorunlu && <button className="kb-btn kb-btn-ghost" onClick={sonra}>{t('Sonra')}</button>}
      </div>
    </div>
  )
}
