// ════════════════════════════════════════════════════════════════════════════
//  İlanlarım als Auswahlseite für die Süper-Sammelkasse (Sitzung 24, 07.12.2026, GO Burak).
//  Bauplan: kapbeni/uebergabe/24-super-sammelkasse-plan.md.
//
//  - Je aktiver Anzeige ohne aktives Süper eine Checkbox und die Laufzeit (1 / 7 / 30 Gün).
//  - Preise je Anzeige vom Server (GET /api/super/benim → super_fiyatlar, Faktor eingerechnet),
//    seit Fix 12 brutto (KDV dahil) je Zeile. Summe = Summe der Zeilen (wie Server/iyzico).
//  - „Kasaya geç“ öffnet die Kasse im Modus 'sepet' (eine Bestellung, eine Zahlung).
//  - Vorauswahl aus der Mail: #/panel/ilanlarim?super=1&ilan=<uuid> (App.tsx merkt sich das in
//    sessionStorage kb_ilanlarim_super / kb_ilanlarim_ilan), dann aufgeklappt und angehakt.
//  - Nur Web. In der App ersetzt die Frage „Süper İlan'a çevirmek ister misiniz?“ die Kasse.
//  - Fix 14 (10.12.2026, Burak): in der Startaktion Preise ausgeblendet (nur Laufzeit), Summe „Ücretsiz“,
//    Hinweis „Yeni kullanıcılar için ücretsiz“ mit Enddatum.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react'
import { t } from '../lib/dil'
import { superBenim, superKasseAc, kalanGun, para, SUPER_DEGISTI, useSuperFiyatlar, fiyatGizli, type SuperIlan } from '../lib/super'
import KampanyaHinweis from './kb/KampanyaHinweis'
import IlanResim from './IlanResim'
import AcKapat from './kb/AcKapat'
import SuperVorteile from './kb/SuperVorteile'

const STANDARD_GUN = 7

export default function SuperSecim() {
  const [ilanlar, setIlanlar] = useState<SuperIlan[] | null>(null)
  const [secim, setSecim] = useState<Record<string, string>>({})   // ilan_id → kod
  const [acik, setAcik] = useState(false)
  const kutu = useRef<HTMLDivElement>(null)
  const vorwahl = useRef<{ super: boolean; ilan: string | null } | null>(null)
  // Fix 14: Kampagnen-Status (frisch, nach Resume neu)
  const { fiyat: spFiyat } = useSuperFiyatlar()
  const gizli = fiyatGizli(spFiyat?.kampanya)
  if (vorwahl.current === null) {
    let sup = false; let ilan: string | null = null
    try {
      sup = sessionStorage.getItem('kb_ilanlarim_super') === '1'
      ilan = sessionStorage.getItem('kb_ilanlarim_ilan')
      sessionStorage.removeItem('kb_ilanlarim_super'); sessionStorage.removeItem('kb_ilanlarim_ilan')
    } catch { /* privat */ }
    vorwahl.current = { super: sup, ilan }
  }

  useEffect(() => {
    let ok = true
    const laden = () => superBenim().then((b) => {
      if (!ok) return
      const liste = b.ilanlar.filter((i) => i.yayinda !== false && kalanGun(i.boost_bitis) <= 0 && (i.super_fiyatlar || []).length > 0)
      setIlanlar(liste)
      // Auswahl bereinigen (z. B. nach Kauf ist eine Anzeige Süper geworden)
      setSecim((s) => Object.fromEntries(Object.entries(s).filter(([id]) => liste.some((i) => String(i.ilan_id) === id))))
      const v = vorwahl.current
      if (v && (v.super || v.ilan)) {
        const ziel = v.ilan ? liste.find((i) => i.uuid === v.ilan || String(i.ilan_id) === v.ilan) : null
        if (ziel) setSecim((s) => ({ ...s, [String(ziel.ilan_id)]: standardKod(ziel) }))
        setAcik(true)
        setTimeout(() => kutu.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150)
        vorwahl.current = { super: false, ilan: null }
      }
    }).catch(() => { if (ok) setIlanlar([]) })
    laden()
    window.addEventListener(SUPER_DEGISTI, laden)
    return () => { ok = false; window.removeEventListener(SUPER_DEGISTI, laden) }
  }, [])

  const zeilen = useMemo(() => (ilanlar || []).filter((i) => secim[String(i.ilan_id)]).map((i) => {
    const f = (i.super_fiyatlar || []).find((x) => x.kod === secim[String(i.ilan_id)])
    return { ilan: i, f }
  }).filter((z) => !!z.f), [ilanlar, secim])
  // Summe der Zeilen in Kuruş (wie Server): brutto je Zeile, netto je Zeile
  const toplam = zeilen.reduce((a, z) => a + Math.round((z.f?.brutto || 0) * 100), 0) / 100

  if (!ilanlar || ilanlar.length === 0) return null

  const umschalten = (i: SuperIlan) => setSecim((s) => {
    const k = String(i.ilan_id); const n = { ...s }
    if (n[k]) delete n[k]; else n[k] = standardKod(i)
    return n
  })
  const alleWaehlen = () => setSecim(Object.fromEntries(ilanlar.map((i) => [String(i.ilan_id), secim[String(i.ilan_id)] || standardKod(i)])))

  return (
    <div ref={kutu} className="kb-hs-kart kb-spr-secimkutu" style={{ marginBottom: 12, scrollMarginTop: 90 }}>
      <button type="button" className="kb-hs-row" style={{ width: '100%', textAlign: 'start', background: 'none', border: 0, cursor: 'pointer' }}
        aria-expanded={acik} onClick={() => setAcik((a) => !a)}>
        <span className="ic" style={{ color: '#F2A900' }}><i className="ti ti-star" /></span>
        <div className="tx"><b>{t('Süper İlan’a çevir')}</b><small>{t('Birden fazla ilanı seç, tek ödemeyle öne çıkar.')}</small></div>
        <AcKapat acik={acik} />
      </button>
      {acik && (
        <div style={{ padding: '4px 4px 8px' }}>
          <KampanyaHinweis kampanya={spFiyat?.kampanya} kompakt />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, margin: '4px 0 8px' }}>
            <small className="text-[var(--mute)]">{t('Süper olmayan yayındaki ilanların ({n})', { n: ilanlar.length })}</small>
            <button type="button" className="kb-lnk" style={{ fontSize: 13 }} onClick={alleWaehlen}>{t('Tümünü seç')}</button>
          </div>
          {ilanlar.map((i) => {
            const k = String(i.ilan_id)
            const an = !!secim[k]
            return (
              <div key={k} className="kb-hs-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap', rowGap: 8, borderColor: an ? 'var(--red)' : undefined }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, flex: '1 1 220px', minWidth: 0, cursor: 'pointer' }}>
                  <input type="checkbox" checked={an} onChange={() => umschalten(i)} style={{ width: 20, height: 20, accentColor: 'var(--red)', flex: 'none' }}
                    aria-label={t('{baslik} seç', { baslik: i.baslik })} />
                  <span className="th" style={{ width: 48, height: 48, borderRadius: 10, overflow: 'hidden', flex: 'none', background: 'var(--bg)', display: 'grid', placeItems: 'center' }}>
                    {i.resim ? <IlanResim url={i.resim} sizes="48px" /> : <i className="ti ti-photo" />}
                  </span>
                  <span className="tx" style={{ minWidth: 0 }}><b dir="auto" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.baslik}</b>
                    {i.fiyat ? <small>{para(i.fiyat)}</small> : null}</span>
                </label>
                <div role="radiogroup" aria-label={t('Süre')} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', flex: '1 1 260px', justifyContent: 'flex-end' }}>
                  {(i.super_fiyatlar || []).map((f) => (
                    <button key={f.kod} type="button" role="radio" aria-checked={secim[k] === f.kod}
                      className={`kb-chip kb-chip-sm${secim[k] === f.kod ? ' on' : ''}`} style={{ lineHeight: 1.15, textAlign: 'center' }}
                      onClick={() => setSecim((s) => ({ ...s, [k]: f.kod }))}>
                      {t('{n} gün', { n: f.gun })}{gizli ? null : <> · <b>{para(f.brutto)}</b></>}
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
          {/* Fix 8a (K9): Vorteile von Süper İlan */}
          <SuperVorteile />
          <div style={{ borderTop: '1px solid var(--line)', marginTop: 8, paddingTop: 10, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              {gizli
                ? <div className="kb-kamp-frei" style={{ fontSize: 20, fontWeight: 800 }}>{t('Ücretsiz')}</div>
                : <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--ink)' }}>{para(toplam)} <small style={{ fontSize: 12, fontWeight: 600, color: 'var(--mute)' }}>· {t('KDV dahil')}</small></div>}
              <small className="text-[var(--mute)]">{zeilen.length ? t('{n} ilan', { n: zeilen.length }) : t('Henüz ilan seçmedin.')}</small>
            </div>
            <button type="button" className="kb-btn kb-btn-red disabled:opacity-60" disabled={!zeilen.length}
              onClick={() => superKasseAc({ mod: 'sepet', sepet: zeilen.map((z) => ({ ilan_id: z.ilan.uuid || z.ilan.ilan_id, kod: z.f!.kod })) })}>
              ★ {t('Kasaya geç ({n})', { n: zeilen.length })}
            </button>
          </div>
          <p className="kb-f-hint" style={{ fontSize: 12, marginTop: 8 }}>{t('Süper İlan yalnızca görünürlüğü artırır; satış, mesaj veya görüntülenme sayısı için bir söz verilmez.')}</p>
        </div>
      )}
    </div>
  )
}

/** Standard-Laufzeit: 7 Gün, sonst die mittlere */
function standardKod(i: SuperIlan): string {
  const l = i.super_fiyatlar || []
  return (l.find((f) => f.gun === STANDARD_GUN) || l[Math.min(1, l.length - 1)] || l[0])?.kod || ''
}
