// ════════════════════════════════════════════════════════════════════════════
//  Erklärschirm vor der Bildirim-Erlaubnis (Paket D1, Sammelliste 4 P16, 07.12.2026).
//  Nur in der App, nur wenn das Push-Plugin da ist (Paket D2) und die Erlaubnis noch offen ist.
//  Einmal je Installation (localStorage kb_push_izin_soruldu). Erst „İzin ver“ löst den System-Dialog aus.
//  Danach Hinweis auf „Telefon kurulumu“ (Xiaomi & Co. stoppen Apps im Hintergrund).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react'
import { t } from '../../lib/dil'
import { IST_APP } from '../../lib/app'
import { pluginVar, cihazBilgi } from '../../lib/cihaz'
import { izinDurumu, izinIste } from '../../lib/push'
import { markaBul } from './BildirimAyarlari'

const KEY = 'kb_push_izin_soruldu'

export default function PushIzinEkrani({ angemeldet, onKurulum }: { angemeldet: boolean; onKurulum: () => void }) {
  const [schritt, setSchritt] = useState<null | 'frage' | 'kurulum'>(null)

  useEffect(() => {
    if (!IST_APP || !angemeldet || !pluginVar('PushNotifications')) return
    try { if (localStorage.getItem(KEY)) return } catch { return }
    let aktiv = true
    const z = setTimeout(async () => { if (aktiv && (await izinDurumu()) === 'prompt') setSchritt('frage') }, 2500)
    return () => { aktiv = false; clearTimeout(z) }
  }, [angemeldet])

  if (!schritt) return null
  const merken = () => { try { localStorage.setItem(KEY, String(Date.now())) } catch { /* privat */ } }
  const izinVer = async () => {
    merken()
    const r = await izinIste()
    if (r !== 'granted') { setSchritt(null); return }
    // Nur bei Herstellern mit aggressivem Akku-Sparen den Kurulum-Hinweis zeigen
    setSchritt(markaBul(await cihazBilgi()) === 'diger' ? null : 'kurulum')
  }

  return (
    <div className="kb-ov kb-pie" role="dialog" aria-modal="true" aria-labelledby="kb-pie-h">
      <div className="kb-sheet kb-pie-k">
        <div className="kb-pie-ikon"><i className={`ti ${schritt === 'frage' ? 'ti-bell-ringing' : 'ti-tool'}`} aria-hidden="true" /></div>
        {schritt === 'frage' ? (<>
          <h2 id="kb-pie-h">{t('Mesajları kaçırma')}</h2>
          <p>{t('Bir alıcı yazdığında veya teklif geldiğinde sana hemen haber verelim. Hangi bildirimleri alacağını Hesabım › Bildirimler bölümünden seçebilirsin.')}</p>
          <ul>
            <li><i className="ti ti-message-circle" /> {t('Yeni mesajlar')}</li>
            <li><i className="ti ti-tag" /> {t('Teklifler ve cevaplar')}</li>
            <li><i className="ti ti-trending-down" /> {t('Takip ettiğin ilanlarda fiyat düşüşü')}</li>
          </ul>
          <button className="kb-btn kb-btn-red" onClick={izinVer}>{t('İzin ver')}</button>
          <button className="kb-btn kb-btn-ghost" onClick={() => { merken(); setSchritt(null) }}>{t('Şimdi değil')}</button>
        </>) : (<>
          <h2 id="kb-pie-h">{t('Telefonunu bir kez ayarla')}</h2>
          <p>{t('Telefonun pil tasarrufu için Kap Beni’yi arka planda durdurabilir. Bildirimlerin zamanında gelmesi için kısa kurulumu yap.')}</p>
          <button className="kb-btn kb-btn-red" onClick={() => { setSchritt(null); onKurulum() }}>{t('Telefon kurulumu')}</button>
          <button className="kb-btn kb-btn-ghost" onClick={() => setSchritt(null)}>{t('Sonra')}</button>
        </>)}
      </div>
    </div>
  )
}
