// ════════════════════════════════════════════════════════════════════════════
//  Kasten „İlanını öne çıkar“ auf der eigenen Anzeigenseite (nur Besitzer, nur yayında),
//  Sitzung 21. Status aus GET /api/super/benim (Restlaufzeit, Kontingent).
//  Läuft Süper schon: Etikett „Süper · n gün kaldı“ + „Uzat“. Kurumsal mit Kontingent:
//  „Süper hakkı kullan (n kaldı)“ – die Kasse beginnt dann mit der Bestätigung.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { t } from '../lib/dil'
import { superBenim, superKasseAc, kalanGun, SUPER_DEGISTI, SUPER_MAIL_APP, useSuperFiyatlar, appUcretsizYol, superUzatAl, SUPER_UZAT } from '../lib/super'
import SuperMailSor from './SuperMailSor'
import { IST_APP } from '../lib/app'

export default function SuperSahipKutu({ ilanId, ilanNumId }: { ilanId: string; ilanNumId?: number | null }) {
  const [kalan, setKalan] = useState(0)
  const [hak, setHak] = useState(0)
  // Fix 27: erst nach dem ersten Laden ist klar, welcher Weg gilt (Kontingent, Startaktion, Restlaufzeit)
  const [geladen, setGeladen] = useState(false)
  const kutuRef = useRef<HTMLDivElement>(null)
  // Fix 13: Kampagnen-Status (frisch, nach App-Resume neu) – in der App ist 0 TL ohne Zahlung erlaubt
  const { fiyat, hata } = useSuperFiyatlar()
  const kampanya = !!fiyat?.kampanya?.aktif

  useEffect(() => {
    let ok = true
    const laden = () => superBenim().then((b) => {
      if (!ok) return
      const i = b.ilanlar.find((x) => String(x.ilan_id) === ilanId || x.uuid === ilanId || (ilanNumId != null && String(x.ilan_id) === String(ilanNumId)))
      setKalan(kalanGun(i?.boost_bitis))
      setHak(b.kontingent?.birim_kalan || 0)
      setGeladen(true)
    }).catch(() => { if (ok) setGeladen(true) })
    laden()
    window.addEventListener(SUPER_DEGISTI, laden)
    return () => { ok = false; window.removeEventListener(SUPER_DEGISTI, laden) }
  }, [ilanId, ilanNumId])

  // App (Google Play, 07.12.2026): Süper wird nicht angeboten; eine laufende Süper-Anzeige zeigt nur ihren Status.
  // Sitzung 24: Direkt-APK (SUPER_MAIL_APP) fragt stattdessen „Süper İlan'a çevirmek ister misiniz?“ (Mail mit Login-Link).
  // Fix 13: App – Kontingent einlösen bzw. Startaktion (0 TL, nur ohne laufendes Süper) direkt anbieten.
  const appUcretsiz = IST_APP && appUcretsizYol(hak, kampanya && kalan <= 0)

  // Fix 27 (Punkt 1): aus Bildirim/Push „Süper İlan süren bitti / yarın bitiyor“ (/#/ilan/<uuid>?super=uzat) →
  // Kasten zeigen, kurz hervorheben und die Kasse für dieses İlan öffnen (springt direkt auf Süre bzw. Hak).
  // App (Google Play): nur ohne Geldfluss (Kontingent/Startaktion), sonst nur der Kasten – kein anderer Zahlungsweg.
  const fiyatBereit = !!fiyat || hata
  const [uzatSayac, setUzatSayac] = useState(0)
  useEffect(() => {
    const f = () => setUzatSayac((n) => n + 1)
    window.addEventListener(SUPER_UZAT, f)
    return () => window.removeEventListener(SUPER_UZAT, f)
  }, [])
  useEffect(() => {
    if (!geladen || !fiyatBereit || !superUzatAl(ilanId)) return
    const el = kutuRef.current
    if (el) {
      try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }) } catch { el.scrollIntoView() }
      el.classList.add('kb-eksik-vurgu')
      window.setTimeout(() => el.classList.remove('kb-eksik-vurgu'), 2000)
    }
    if (!IST_APP || appUcretsiz) superKasseAc({ mod: 'bireysel', ilanId, ucretsiz: appUcretsiz })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geladen, fiyatBereit, ilanId, uzatSayac])

  if (IST_APP && kalan <= 0 && !appUcretsiz) return SUPER_MAIL_APP ? <div ref={kutuRef}><SuperMailSor ilanId={ilanNumId ?? ilanId} /></div> : null
  return (
    <div className="kb-spr-sahip" ref={kutuRef}>
      <div className="tx">
        {kalan > 0 ? (
          <><span className="kb-spr-etiket">★ {t('Süper · {n} gün kaldı', { n: kalan })}</span><br />{t('İlanın ana sayfada ve kategorinde öne çıkan alanda gösteriliyor.')}</>
        ) : (
          <><b>{t('İlanını öne çıkar.')}</b>{t('Ana sayfada ve kategorinde öne çıkan alanda gösterilsin.')}
            {/* Fix 14: Hinweis der Startaktion (nur solange aktiv) */}
            {kampanya && <><br /><span className="kb-spr-etiket" data-testid="kampanya-sahip" style={{ background: '#E7F6EE', color: 'var(--green)' }}>★ {t('Yeni kullanıcılar için ücretsiz')}</span></>}</>
        )}
      </div>
      {(!IST_APP || appUcretsiz) && <button type="button" className="kb-btn kb-btn-red kb-btn-sm" data-testid="super-sahip-knopf" onClick={() => superKasseAc({ mod: 'bireysel', ilanId, ucretsiz: appUcretsiz })}>
        ★ {hak > 0 ? t('Süper hakkı kullan ({n} kaldı)', { n: hak }) : kalan > 0 ? t('Uzat') : IST_APP ? t('Ücretsiz Süper yap') : t('Süper yap')}
      </button>}
    </div>
  )
}
