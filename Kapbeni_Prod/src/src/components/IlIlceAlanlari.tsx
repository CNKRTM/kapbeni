// ════════════════════════════════════════════════════════════════════════════
//  İl + İlçe als zwei Combobox-Felder (Daten aus /api/iller).
//
//  Liefert ZWEI Zellen ohne eigenen Rahmen — der Aufrufer legt das Raster fest
//  (meist grid-cols-2). Freie Eingabe bleibt erlaubt; wird ein İl aus der Liste
//  gewaehlt oder getippt, das die DB kennt, wird es auf deren Schreibweise
//  gebracht und das İlçe geleert, falls es nicht mehr passt.
// ════════════════════════════════════════════════════════════════════════════
import Combobox from './Combobox'
import { useIller, useIlceler, tuerkischGleich } from '../data/iller'
import { t } from '../lib/dil'

interface Props {
  il: string
  ilce: string
  onIl: (v: string) => void
  onIlce: (v: string) => void
  inputCls: string
  labelCls?: string
  ilLabel?: string
  ilceLabel?: string
  /** Fehlertext unter dem İl-Feld. */
  ilHata?: string
  inputStyle?: React.CSSProperties
  /** Ohne Beschriftung (z. B. im Filter, wo die Ueberschrift darueber steht). */
  ohneLabel?: boolean
  /** Klassen der beiden Zellen (z. B. `kb-f` / `kb-f bad` in der Süper-Kasse). */
  zelleCls?: { il?: string; ilce?: string }
  /** Zusatz hinter der Beschriftung (z. B. Pflicht-Stern, „isteğe bağlı“). */
  ilEk?: React.ReactNode
  ilceEk?: React.ReactNode
  /** id des İl-Eingabefelds (für Fokus bei Fehlern) */
  ilId?: string
}

export default function IlIlceAlanlari({
  il, ilce, onIl, onIlce, inputCls, labelCls = 'block text-xs font-bold text-gray-700 mb-1.5',
  ilLabel = t('İl'), ilceLabel = t('İlçe'), ilHata, inputStyle, ohneLabel, zelleCls, ilEk, ilceEk, ilId,
}: Props) {
  const iller = useIller()
  const ilceler = useIlceler(il)

  const ilSetzen = (v: string) => {
    const bekannt = iller.find((x) => tuerkischGleich(x.ad, v))
    const neu = bekannt ? bekannt.ad : v
    if (!tuerkischGleich(neu, il)) onIlce('')
    onIl(neu)
  }

  return (
    <>
      <div className={zelleCls?.il}>
        {!ohneLabel && <label className={labelCls} htmlFor={ilId}>{ilLabel}{ilEk}</label>}
        <Combobox
          value={il}
          onChange={(v) => {
            // Waehrend des Tippens nicht umschreiben, nur bei exaktem Treffer angleichen.
            const bekannt = iller.find((x) => tuerkischGleich(x.ad, v))
            if (bekannt && bekannt.ad !== il) ilSetzen(bekannt.ad)
            else { if (!tuerkischGleich(v, il)) onIlce(''); onIl(v) }
          }}
          onSecim={ilSetzen}
          secenekler={iller.map((x) => x.ad)}
          // Alle 81 İl anzeigen (Standard der Combobox sind 80 Einträge – das letzte İl fehlte sonst)
          limit={100}
          placeholder={t('İl seçin veya yazın')}
          className={inputCls}
          style={inputStyle}
          ariaLabel={ilLabel}
          id={ilId}
        />
        {ilHata && <span className="text-red-500 text-xs mt-1 block">{ilHata}</span>}
      </div>
      <div className={zelleCls?.ilce}>
        {!ohneLabel && <label className={labelCls}>{ilceLabel}{ilceEk}</label>}
        <Combobox
          value={ilce}
          onChange={(v) => {
            const bekannt = ilceler.find((x) => tuerkischGleich(x, v))
            onIlce(bekannt || v)
          }}
          secenekler={ilceler}
          placeholder={il ? t('İlçe seçin veya yazın') : t('Önce il seçin')}
          className={inputCls}
          style={inputStyle}
          ariaLabel={ilceLabel}
        />
      </div>
    </>
  )
}
