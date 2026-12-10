// ════════════════════════════════════════════════════════════════════════════
//  Fix 14 (10.12.2026, Burak): Hinweis der Startaktion „Yeni kullanıcılar için ücretsiz“ mit Enddatum klein
//  darunter. Erscheint nur, solange die Aktion aktiv ist (Server-Flag fiyat_gizli aus GET /super/fiyatlar);
//  Schalter aus oder Ende erreicht → nichts. Genutzt auf Paketseite, in Kasse, Hesabım und Süper-Auswahl.
//  Rechtlich vorsichtig: keine Prozentangabe, keine Wettbewerber, kein Streichpreis.
// ════════════════════════════════════════════════════════════════════════════
import { t } from '../../lib/dil'
import { fiyatGizli, kampanyaBitisMetni, type SuperKampanya } from '../../lib/super'

export default function KampanyaHinweis({ kampanya, kompakt = false }: { kampanya: SuperKampanya | null | undefined; kompakt?: boolean }) {
  if (!fiyatGizli(kampanya)) return null
  const bitis = kampanyaBitisMetni(kampanya)
  return (
    <div className={`kb-kamp-hinweis${kompakt ? ' kompakt' : ''}`} role="note" data-testid="kampanya-hinweis">
      <i className="ti ti-gift" aria-hidden="true" />
      <span><b>{t('Yeni kullanıcılar için ücretsiz')}</b>{bitis && <small data-testid="kampanya-bitis">{bitis}</small>}</span>
    </div>
  )
}
