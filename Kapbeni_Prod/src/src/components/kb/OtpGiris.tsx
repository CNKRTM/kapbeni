// ════════════════════════════════════════════════════════════════════════════
//  SMS-Code-Eingabe nach Vorbild der NetGSM-Seite „İki Adımlı Doğrulama“ (NetGSM OTP Stufe 2, 08.12.2026).
//  - Info-Kasten mit maskierter Nummer (+90 5** *** ** 03) bzw. allgemeinem Text (Şifremi unuttum per E-Mail)
//  - Countdown-Kreis 3:00, danach „Tekrar Gönder“ (vorher gesperrt)
//  - 6 einzelne Ziffernfelder: Auto-Weiter, Rücktaste springt zurück, Einfügen eines 6er-Codes,
//    Android-/iOS-SMS-Autofill über autocomplete="one-time-code" (erstes Feld nimmt den ganzen Code)
//  - Knopf „Doğrula“; bei 6 Ziffern wird automatisch geprüft
//  - Automatische Übernahme (App 0.7.1 / v1.98): App = SMS Retriever bzw. „İzin ver“ (lib/smsOtomatik),
//    Browser = WebOTP; der Code wird eingesetzt und sofort geprüft.
//  Benutzt in: AuthModal (Şifremi unuttum), modals/GSMModal (Handynummer vor der Kimlik-Prüfung).
//  Die Felder stehen immer links→rechts (dir="ltr"), auch in Arabisch. Gleiche Seite in der App (WebView).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { t } from '../../lib/dil'
import { smsKodBekle } from '../../lib/smsOtomatik'

const LAENGE = 6

interface Props {
  /** maskierte Nummer „+90 5** *** ** 03“; null = allgemeiner Hinweis (aciklama) */
  maske: string | null
  /** Gültigkeit in Sekunden (Standard 180) – Countdown startet bei jedem neuen `anahtar` */
  sure?: number
  /** ändert sich bei jedem neu gesendeten Code (setzt Countdown und Felder zurück) */
  anahtar: number
  /** eigener Hinweistext statt „… numaralı cep telefonuna gelen kodu gir“ */
  aciklama?: string
  /** prüft den Code; wirft einen Fehler mit Meldung */
  onDogrula: (kod: string) => Promise<void>
  /** fordert einen neuen Code an; wirft einen Fehler mit Meldung */
  onTekrar: () => Promise<void>
  /** Zusatz unter den Knöpfen (z. B. „Kod gelmedi mi? E-posta ile …“) */
  alt?: React.ReactNode
}

export default function OtpGiris({ maske, sure = 180, anahtar, aciklama, onDogrula, onTekrar, alt }: Props) {
  const [ziffern, setZiffern] = useState<string[]>(Array(LAENGE).fill(''))
  const [bis, setBis] = useState(() => Date.now() + sure * 1000)
  const [simdi, setSimdi] = useState(Date.now())
  const [hata, setHata] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const felder = useRef<(HTMLInputElement | null)[]>([])
  const letzterVersuch = useRef('')
  // immer die aktuelle setzen()-Funktion (für den Rückruf der automatischen Code-Übernahme)
  const setzenRef = useRef<(i: number, roh: string) => void>(() => {})

  // Neuer Code → alles zurück, Fokus aufs erste Feld
  useEffect(() => {
    setZiffern(Array(LAENGE).fill('')); setBis(Date.now() + sure * 1000); setSimdi(Date.now()); setHata('')
    letzterVersuch.current = ''
    const f = setTimeout(() => felder.current[0]?.focus(), 50)
    return () => clearTimeout(f)
  }, [anahtar, sure])

  useEffect(() => {
    const iv = setInterval(() => setSimdi(Date.now()), 250)
    return () => clearInterval(iv)
  }, [])

  const rest = Math.max(0, Math.ceil((bis - simdi) / 1000))
  const abgelaufen = rest === 0
  const anzeige = `${Math.floor(rest / 60)}:${String(rest % 60).padStart(2, '0')}`
  const anteil = sure > 0 ? rest / sure : 0
  const R = 26, U = 2 * Math.PI * R

  const pruefen = async (kod: string) => {
    if (laeuft || kod.length !== LAENGE) return
    letzterVersuch.current = kod
    setHata(''); setLaeuft(true)
    try { await onDogrula(kod) }
    catch (e: any) {
      setHata(e?.message || t('Kod hatalı. Lütfen tekrar deneyin.'))
      setZiffern(Array(LAENGE).fill(''))
      setTimeout(() => felder.current[0]?.focus(), 30)
    } finally { setLaeuft(false) }
  }

  /** Ab Position i Ziffern eintragen (Tippen, Einfügen, SMS-Autofill) */
  const setzen = (i: number, roh: string) => {
    const neu = roh.replace(/\D/g, '')
    const z = [...ziffern]
    if (!neu) { z[i] = ''; setZiffern(z); return }
    // Ganzer Code (Einfügen/Autofill) → immer von vorn
    const start = neu.length >= LAENGE ? 0 : i
    for (let k = 0; k < neu.length && start + k < LAENGE; k++) z[start + k] = neu[k]
    setZiffern(z)
    const naechst = Math.min(start + neu.length, LAENGE - 1)
    felder.current[naechst]?.focus()
    const kod = z.join('')
    if (kod.length === LAENGE && !z.includes('') && kod !== letzterVersuch.current) pruefen(kod)
  }

  setzenRef.current = setzen

  // Automatisch: Code aus der SMS (App: Retriever/İzin ver, Browser: WebOTP) → einsetzen und prüfen
  useEffect(() => smsKodBekle((kod) => setzenRef.current(0, kod)), [anahtar])

  const taste = (i: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !ziffern[i] && i > 0) {
      e.preventDefault()
      const z = [...ziffern]; z[i - 1] = ''; setZiffern(z)
      felder.current[i - 1]?.focus()
    } else if (e.key === 'ArrowLeft' && i > 0) { e.preventDefault(); felder.current[i - 1]?.focus() }
    else if (e.key === 'ArrowRight' && i < LAENGE - 1) { e.preventDefault(); felder.current[i + 1]?.focus() }
    else if (e.key === 'Enter') { e.preventDefault(); pruefen(ziffern.join('')) }
  }

  const tekrar = async () => {
    if (!abgelaufen || laeuft) return
    setHata(''); setLaeuft(true)
    try { await onTekrar() }
    catch (e: any) { setHata(e?.message || t('Kod gönderilemedi. Lütfen daha sonra tekrar deneyin.')) }
    finally { setLaeuft(false) }
  }

  return (
    <div className="kb-otp" data-testid="otp-giris">
      <div className="kb-otp-bilgi" role="status">
        <i className="ti ti-message-2-code" aria-hidden="true" />
        <span>
          {maske
            ? t('Lütfen {no} numaralı cep telefonuna gelen 6 haneli doğrulama kodunu gir.').split('{no}').map((teil, i) => (
                <span key={i}>{i > 0 && <b dir="ltr" className="kb-otp-no">{maske}</b>}{teil}</span>))
            : (aciklama || t('Cep telefonuna gelen 6 haneli doğrulama kodunu gir.'))}
        </span>
      </div>

      <div className="kb-otp-sayac" aria-live="polite" aria-label={abgelaufen ? t('Kodun süresi doldu') : t('Kalan süre {s}', { s: anzeige })}>
        <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
          <circle cx="32" cy="32" r={R} className="bg" />
          <circle cx="32" cy="32" r={R} className="fg" strokeDasharray={U} strokeDashoffset={U * (1 - anteil)} />
        </svg>
        <b dir="ltr">{anzeige}</b>
      </div>

      <div className="kb-otp-felder" dir="ltr" role="group" aria-label={t('Doğrulama kodu')}>
        {ziffern.map((z, i) => (
          <input key={i} ref={(el) => { felder.current[i] = el }}
            value={z} inputMode="numeric" pattern="[0-9]*" maxLength={i === 0 ? LAENGE : 1}
            autoComplete={i === 0 ? 'one-time-code' : 'off'} name={i === 0 ? 'otp' : undefined}
            aria-label={t('{n}. hane', { n: i + 1 })} disabled={laeuft}
            className={hata ? 'bad' : ''}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => taste(i, e)}
            onPaste={(e) => { e.preventDefault(); setzen(i, e.clipboardData.getData('text')) }}
            onChange={(e) => {
              // ganzer Code (Autofill) unverändert; sonst die alte Ziffer herausnehmen, die neue bleibt
              const v = e.target.value
              setzen(i, v.length >= LAENGE ? v : z && v.length > 1 ? v.replace(z, '') : v)
            }} />
        ))}
      </div>

      {hata && <div className="kb-au-hata" role="alert">{hata}</div>}

      <button type="button" className="kb-btn kb-btn-red kb-ileri kb-au-go" disabled={laeuft || ziffern.includes('')}
        onClick={() => pruefen(ziffern.join(''))}>{laeuft ? t('Doğrulanıyor…') : t('Doğrula')}</button>
      <button type="button" className="kb-btn kb-btn-ghost kb-otp-tekrar" disabled={!abgelaufen || laeuft} onClick={tekrar}>
        <i className="ti ti-refresh" aria-hidden="true" /> {abgelaufen ? t('Tekrar Gönder') : t('Tekrar Gönder ({s})', { s: anzeige })}
      </button>
      <p className="kb-au-not kb-otp-not">{t('Kodu kimseyle paylaşma. Kap Beni kodunu hiçbir zaman sormaz.')}</p>
      {alt}
    </div>
  )
}
