// ════════════════════════════════════════════════════════════════════════════
//  Kasten „İlanını öne çıkar“ auf der eigenen Anzeigenseite (nur Besitzer, nur yayında),
//  Sitzung 21. Status aus GET /api/super/benim (Restlaufzeit, Kontingent).
//  Läuft Süper schon: Etikett „Süper · n gün kaldı“ + „Uzat“. Kurumsal mit Kontingent:
//  „Süper hakkı kullan (n kaldı)“ – die Kasse beginnt dann mit der Bestätigung.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react'
import { t } from '../lib/dil'
import { superBenim, superKasseAc, kalanGun, SUPER_DEGISTI, SUPER_MAIL_APP, useSuperFiyatlar, appUcretsizYol } from '../lib/super'
import SuperMailSor from './SuperMailSor'
import { IST_APP } from '../lib/app'

export default function SuperSahipKutu({ ilanId, ilanNumId }: { ilanId: string; ilanNumId?: number | null }) {
  const [kalan, setKalan] = useState(0)
  const [hak, setHak] = useState(0)
  // Fix 13: Kampagnen-Status (frisch, nach App-Resume neu) – in der App ist 0 TL ohne Zahlung erlaubt
  const { fiyat } = useSuperFiyatlar()
  const kampanya = !!fiyat?.kampanya?.aktif

  useEffect(() => {
    let ok = true
    const laden = () => superBenim().then((b) => {
      if (!ok) return
      const i = b.ilanlar.find((x) => String(x.ilan_id) === ilanId || x.uuid === ilanId || (ilanNumId != null && String(x.ilan_id) === String(ilanNumId)))
      setKalan(kalanGun(i?.boost_bitis))
      setHak(b.kontingent?.birim_kalan || 0)
    }).catch(() => {})
    laden()
    window.addEventListener(SUPER_DEGISTI, laden)
    return () => { ok = false; window.removeEventListener(SUPER_DEGISTI, laden) }
  }, [ilanId, ilanNumId])

  // App (Google Play, 07.12.2026): Süper wird nicht angeboten; eine laufende Süper-Anzeige zeigt nur ihren Status.
  // Sitzung 24: Direkt-APK (SUPER_MAIL_APP) fragt stattdessen „Süper İlan'a çevirmek ister misiniz?“ (Mail mit Login-Link).
  // Fix 13: App – Kontingent einlösen bzw. Startaktion (0 TL, nur ohne laufendes Süper) direkt anbieten.
  const appUcretsiz = IST_APP && appUcretsizYol(hak, kampanya && kalan <= 0)
  if (IST_APP && kalan <= 0 && !appUcretsiz) return SUPER_MAIL_APP ? <SuperMailSor ilanId={ilanNumId ?? ilanId} /> : null
  return (
    <div className="kb-spr-sahip">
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
