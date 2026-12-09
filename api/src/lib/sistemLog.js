// ════════════════════════════════════════════════════════════════════════════
//  Systemeinträge im İşlem günlüğü (admin_log) ohne angemeldeten Admin
//  (Fix-Paket 2, 09.12.2026, Admin-Test Befund 15).
//
//  Wofür: Folgeereignisse einer Admin-Aktion, die später automatisch passieren –
//  z. B. Fatura-İptal per Gateway-Webhook oder der Abschluss einer İade, die der
//  Admin angestoßen hat. admin_log ist nur INSERT (REVOKE UPDATE/DELETE): der erste
//  Eintrag („iade.uygula“ mit Zwischenstand) wird nie geändert, stattdessen kommt ein
//  verknüpfter Folgeeintrag mit `sonraki.ilk_kayit` = id des Ausgangseintrags.
//  Wirft nie.
// ════════════════════════════════════════════════════════════════════════════
const { pool } = require('../db/pool');

/** id des letzten Eintrags zu einem Ziel (z. B. olay iade.uygula für KB-000123), sonst null. */
async function sonKayit(olaylar, hedefTip, hedefId) {
  try {
    const { rows } = await pool.query(
      'SELECT id FROM admin_log WHERE olay = ANY($1) AND hedef_tip=$2 AND hedef_id=$3 ORDER BY id DESC LIMIT 1',
      [olaylar, hedefTip, String(hedefId)]);
    return rows[0] ? Number(rows[0].id) : null;
  } catch { return null; }
}

/**
 * Eintrag schreiben. yontem: 'WEBHOOK' | 'SISTEM' | 'CRON' | 'MUSTERI'. ip/userAgent: nur bei Kundenaktionen (istemciIp). bagli: { olaylar:[…] } → verknüpft mit dem
 * letzten passenden Admin-Eintrag desselben Ziels (sonraki.ilk_kayit).
 */
async function yaz({ olay, modul = 'finans', aksiyon = 'duzenle', hedefTip, hedefId, hedefOzet = null, onceki = null, sonraki = null,
  sebep = null, yontem = 'SISTEM', kaynak = null, bagli = null, ip = null, userAgent = null } = {}) {
  try {
    let s = sonraki ? { ...sonraki } : {};
    if (kaynak) s.kaynak = kaynak;
    if (bagli && bagli.olaylar && hedefId != null) {
      const id = await sonKayit(bagli.olaylar, hedefTip, hedefId);
      if (id) s.ilk_kayit = id;
    }
    // Fix 4: IP/User-Agent in die eigenen Spalten (İşlem günlüğü zeigt die Spalte „IP“), wie admin/yetki.js adminLog
    await pool.query(`INSERT INTO admin_log(admin_id, modul, aksiyon, olay, hedef_tip, hedef_id, hedef_ozet, onceki, sonraki, sebep, yontem, yol, ip, user_agent)
      VALUES(NULL,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [modul, aksiyon, String(olay).slice(0, 100), hedefTip || null, hedefId != null ? String(hedefId).slice(0, 200) : null,
        hedefOzet ? String(hedefOzet).slice(0, 200) : null, onceki ? JSON.stringify(onceki) : null,
        Object.keys(s).length ? JSON.stringify(s) : null, sebep ? String(sebep).slice(0, 1000) : null,
        String(yontem || 'SISTEM').slice(0, 8), kaynak ? ('sistem:' + kaynak).slice(0, 200) : null,
        ip ? String(ip).slice(0, 45) : null, userAgent ? String(userAgent).slice(0, 400) : null]);
  } catch (e) { console.error('[sistemLog]', e.message); }
}

module.exports = { yaz, sonKayit };
