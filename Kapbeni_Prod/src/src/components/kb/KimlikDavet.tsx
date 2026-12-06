// ════════════════════════════════════════════════════════════════════════════
//  Nach der Anmeldung in der App (Burak 04.12.2026): Einladung zur Kimlik-Prüfung, solange das
//  Konto nicht geprüft ist. Die T.C. muss nicht eingetippt werden – sie kommt vom Chip.
// ════════════════════════════════════════════════════════════════════════════
import { t } from '../../lib/dil'

export default function KimlikDavet({ onBaslat, onSonra, laeuft }: { onBaslat: () => void; onSonra: () => void; laeuft: boolean }) {
  return (
    <div className="fixed inset-0 z-[65] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={t('Kimliğini doğrula')}>
      <div className="absolute inset-0 bg-black/50" onClick={onSonra} />
      <div className="kb-sheet relative z-10 w-full bg-white rounded-t-[20px] p-5 text-center" data-testid="kimlik-davet">
        <div className="kb-davet-ic"><i className="ti ti-id" /></div>
        <h2 className="text-lg font-extrabold mt-2">{t('Kimliğini doğrula')}</h2>
        <p className="text-sm font-bold text-[var(--red)] mt-1">{t('Kimin sattığını bil, öyle kap.')}</p>
        <p className="text-sm text-[var(--ink2)] mt-1">
          {t('“Kimliği Doğrulanmış Satıcı” rozetin profilinde ve ilanlarında görünsün, alıcılar kiminle yazıştığını bilsin. Kimlik kartını telefonun arkasına tut, yüzünü göster: birkaç dakika sürer.')}
        </p>
        <p className="text-[11px] text-[var(--mute)] mt-2">{t('Kap Beni yalnızca kimliği doğrular; alım-satımın tarafı değildir.')} <a href="#/kimlik-dogrulama" className="underline" onClick={onSonra}>{t('Nasıl çalışır?')}</a></p>
        <button type="button" className="kb-btn kb-btn-red kb-ileri w-full mt-4" onClick={onBaslat} disabled={laeuft}>
          {laeuft ? t('Başlatılıyor…') : t('Şimdi doğrula')}
        </button>
        <button type="button" className="kb-btn kb-btn-ghost w-full mt-2" onClick={onSonra}>{t('Daha sonra')}</button>
      </div>
    </div>
  )
}
