// ════════════════════════════════════════════════════════════════════════════
//  İlanlar, die auf die Kimlik-Prüfung warten (Sammelliste 4, Punkt 15 – Burak 06.12.2026).
//
//  Regel: Ohne geprüfte Kimlik (users.tc_dogrulama_durumu='dogrulandi') wird kein İlan
//  öffentlich. „Yayınla“ speichert es als ilan_durum='kimlik_bekliyor'. Sobald die Kimlik
//  geprüft ist (App-Ablauf kimlikApp /dogrula oder Test-Schalter im Admin), werden alle
//  wartenden İlanlar automatisch veröffentlicht (Bildirim + Push „İlanın yayında“).
//
//  Täglicher Job (lib/cron.js, 'kimlik_bekleme'):
//   - nach 1 Tag Erinnerung, nach 3 Tagen Erinnerung mit Ankündigung der Löschung,
//     2 Tage vor dem Löschdatum letzte Erinnerung in der Sprache des Kontos (Paket 26-K),
//   - am Löschdatum (Beginn + 7 Tage, Admin kann verlängern) werden NUR die wartenden
//     İlanlar gelöscht (inkl. Fotos/Video), NICHT das Konto (Käufer brauchen keine Prüfung),
//   - Einträge ohne wartende İlanlar werden entfernt.
//  Alles wird in kimlik_bekleme_log protokolliert (Admin „Kimliğini doğrulamamış satıcılar“).
//  Push-/Bildirim-Texte Türkisch. Wirft im Job nie nach außen.
// ════════════════════════════════════════════════════════════════════════════
const { query } = require('../db/pool');

const SILME_GUN = 7;
const KIMLIK_LINK = '/#/panel/kimlik';

async function log(userId, islem, detay = null, adminId = null) {
  try {
    await query('INSERT INTO kimlik_bekleme_log(user_id, islem, detay, admin_id) VALUES($1,$2,$3,$4)',
      [userId, islem, detay ? JSON.stringify(detay) : null, adminId]);
  } catch (e) { console.warn('[kimlikBekleme] log:', e.message); }
}

/** Ist die Kimlik des Nutzers geprüft? (Notschalter TC_DOGRULAMA_MODU=kapali → immer ja) */
function dogrulandiMi(u) {
  if (!require('../services/tcDogrulama').zorunlu()) return true;
  return !!u && u.tc_dogrulama_durumu === 'dogrulandi';
}

/** Bildirim + Push (Push nur, wenn FCM live ist; wartet nicht). */
async function haberVer(userId, { tip = 'kimlik', baslik, icerik, link = KIMLIK_LINK }) {
  await require('./bildirim').gonder({ userId, tip, baslik, icerik, link, kaynakTip: 'kimlik' });
  require('./push').gonder(userId, { baslik, icerik, link, tur: 'hesap' }).catch?.(() => {});
}

/** Neues wartendes İlan: Eintrag anlegen, falls noch keiner läuft. */
async function kaydet(userId, ilan) {
  const { rows } = await query(
    `INSERT INTO kimlik_bekleme(user_id, silme_tarihi) VALUES($1, now() + ($2 || ' days')::interval)
     ON CONFLICT (user_id) DO UPDATE SET guncelleme=now() RETURNING (xmax = 0) AS neu, silme_tarihi`, [userId, String(SILME_GUN)]);
  await log(userId, 'kayit', { ilan_uuid: ilan?.uuid || null, baslik: ilan?.baslik || null, neu: !!rows[0]?.neu });
  return rows[0] || null;
}

/** Alle wartenden İlanlar eines Nutzers veröffentlichen (nach erfolgreicher Kimlik-Prüfung). */
async function yayinla(userId, { kaynak = 'kimlik', adminId = null } = {}) {
  try {
    const { rows } = await query(
      `UPDATE ilanlar SET ilan_durum='aktif', created_at=now(), updated_at=now()
        WHERE user_id=$1 AND ilan_durum='kimlik_bekliyor' RETURNING uuid, baslik`, [userId]);
    await query('DELETE FROM kimlik_bekleme WHERE user_id=$1', [userId]);
    const meili = require('./meiliSync');
    // Paket 26-K: auch die schon aktiven İlanlar des Kontos werden mit der Kimlik wieder öffentlich (lib/oeffentlich.js)
    await meili.syncNutzer(userId).catch(() => {});
    if (!rows.length) return 0;
    for (const r of rows) await meili.syncListing(String(r.uuid)).catch(() => {});
    await log(userId, 'yayinlandi', { kaynak, adet: rows.length, ilanlar: rows.map((r) => r.uuid) }, adminId);
    const bir = rows.length === 1;
    await haberVer(userId, {
      tip: 'ilan_onay',
      baslik: bir ? 'İlanın yayında' : `${rows.length} ilanın yayında`,
      icerik: bir
        ? `Kimliğin doğrulandı. "${require('./bildirim').kisalt(rows[0].baslik, 60)}" artık yayında.`
        : 'Kimliğin doğrulandı. Bekleyen ilanların artık yayında.',
      link: '/#/panel/ilanlarim',
    });
    return rows.length;
  } catch (e) { console.error('[kimlikBekleme] yayinla:', e.message); return 0; }
}

/** Wartende İlanlar eines Nutzers löschen (Job am Löschdatum oder Admin „hemen sil“). */
async function ilanlariSil(userId, { kaynak = 'sistem', adminId = null } = {}) {
  const { rows } = await query(`SELECT uuid, baslik FROM ilanlar WHERE user_id=$1 AND ilan_durum='kimlik_bekliyor'`, [userId]);
  const arsiv = require('./ilanArsiv');
  let n = 0;
  for (const r of rows) {
    try {
      const e = await arsiv.ilanSilVeArsivle({ uuid: String(r.uuid), grund: 'kimlik_dogrulanmadi',
        grundDetay: `Kimlik ${SILME_GUN} gün içinde doğrulanmadı`, kaynak: adminId ? 'admin' : 'sistem', adminId,
        audit: { kaynak: adminId ? 'admin' : 'cron', adminId }, dateienLoeschen: true });
      if (e.ok) n++;
    } catch (e) { console.error('[kimlikBekleme] sil', r.uuid, e.message); }
  }
  await query('DELETE FROM kimlik_bekleme WHERE user_id=$1', [userId]);
  await log(userId, adminId ? 'admin_sil' : 'silindi', { kaynak, adet: n, basliklar: rows.map((r) => r.baslik).slice(0, 20) }, adminId);
  if (n) {
    await haberVer(userId, {
      baslik: 'Bekleyen ilanların silindi',
      icerik: `Kimliğin ${SILME_GUN} gün içinde doğrulanmadığı için yayınlanmamış ${n} ilanın silindi. Hesabın açık kalır; yeniden ilan vermek için kimliğini Kap Beni uygulamasında doğrula.`,
    });
  }
  return n;
}

/** Admin: Löschdatum verlängern (Tage ab dem späteren von heute und dem alten Datum). */
async function uzat(userId, gun, adminId) {
  const g = Math.min(Math.max(parseInt(gun, 10) || 7, 1), 60);
  const { rows } = await query(
    `UPDATE kimlik_bekleme SET silme_tarihi=GREATEST(silme_tarihi, now()) + ($2 || ' days')::interval,
            uzatma_sayisi=uzatma_sayisi+1, son_uzatan=$3, guncelleme=now(), hatirlatma3_at=NULL, hatirlatma_son_at=NULL
      WHERE user_id=$1 RETURNING silme_tarihi`, [userId, String(g), adminId]);
  if (rows[0]) await log(userId, 'uzatildi', { gun: g, yeni_tarih: rows[0].silme_tarihi }, adminId);
  return rows[0] || null;
}

// Texte der 2-Tage-Erinnerung (7 Sprachen, Rückfall TR). Sachlich, ohne Versprechen.
const SON_HATIRLATMA = {
  tr: ['Bekleyen ilanların 2 gün içinde silinecek', '{n} ilanın kimlik doğrulaması bekliyor. 2 gün içinde kimliğini doğrulamazsan bu ilanlar silinir; hesabın kalır.'],
  de: ['Deine wartenden Anzeigen werden in 2 Tagen gelöscht', '{n} deiner Anzeigen warten auf die Identitätsprüfung. Ohne Prüfung innerhalb von 2 Tagen werden sie gelöscht; dein Konto bleibt.'],
  en: ['Your pending listings will be deleted in 2 days', '{n} of your listings are waiting for identity verification. If you do not verify within 2 days, they will be deleted; your account stays.'],
  ar: ['سيتم حذف إعلاناتك المعلّقة خلال يومين', '{n} من إعلاناتك بانتظار التحقق من الهوية. إذا لم تتحقق خلال يومين فستُحذف هذه الإعلانات، ويبقى حسابك.'],
  ru: ['Ваши ожидающие объявления будут удалены через 2 дня', '{n} ваших объявлений ожидают подтверждения личности. Если не подтвердить её в течение 2 дней, они будут удалены; аккаунт сохранится.'],
  uk: ['Ваші оголошення, що очікують, буде видалено за 2 дні', '{n} ваших оголошень очікують підтвердження особи. Якщо не підтвердити її протягом 2 днів, їх буде видалено; акаунт залишиться.'],
  az: ['Gözləyən elanların 2 gün ərzində silinəcək', '{n} elanın şəxsiyyət təsdiqini gözləyir. 2 gün ərzində şəxsiyyətini təsdiqləməsən, bu elanlar silinəcək; hesabın qalır.'],
};
function sonHatirlatmaMetni(dil, adet) {
  const t = SON_HATIRLATMA[String(dil || '').slice(0, 2)] || SON_HATIRLATMA.tr;
  return { baslik: t[0], icerik: t[1].replace('{n}', String(adet)) };
}

/** Täglicher Lauf: Erinnerungen, Löschungen, Aufräumen. Liefert eine Zusammenfassung. */
async function gunluk() {
  const ozet = { hatirlatma1: 0, hatirlatma3: 0, silinen_ilan: 0, silinen_hesap: 0, temizlendi: 0, yayinlandi: 0 };
  try {
    // Einträge ohne wartende İlanlar entfernen (Nutzer hat sie selbst gelöscht)
    const t = await query(`DELETE FROM kimlik_bekleme b WHERE NOT EXISTS
      (SELECT 1 FROM ilanlar i WHERE i.user_id=b.user_id AND i.ilan_durum='kimlik_bekliyor') RETURNING user_id`);
    for (const r of t.rows) await log(r.user_id, 'temizlendi', { sebep: 'bekleyen ilan yok' });
    ozet.temizlendi = t.rowCount;
    // Wartende İlanlar ohne Eintrag (z. B. nach Neustart/Altbestand) nachtragen
    await query(`INSERT INTO kimlik_bekleme(user_id, baslangic, silme_tarihi)
      SELECT i.user_id, min(i.created_at), min(i.created_at) + ($1 || ' days')::interval FROM ilanlar i
       WHERE i.ilan_durum='kimlik_bekliyor' GROUP BY i.user_id ON CONFLICT (user_id) DO NOTHING`, [String(SILME_GUN)]);
    const { rows } = await query(`SELECT b.*, u.tc_dogrulama_durumu, u.dil,
        (SELECT count(*)::int FROM ilanlar i WHERE i.user_id=b.user_id AND i.ilan_durum='kimlik_bekliyor') AS adet
      FROM kimlik_bekleme b JOIN users u ON u.id=b.user_id`);
    const simdi = Date.now();
    for (const b of rows) {
      // Inzwischen geprüft (z. B. Veröffentlichung fehlgeschlagen) → jetzt veröffentlichen
      if (dogrulandiMi(b)) { ozet.yayinlandi += await yayinla(b.user_id, { kaynak: 'gunluk' }); continue; }
      if (new Date(b.silme_tarihi).getTime() <= simdi) {
        ozet.silinen_ilan += await ilanlariSil(b.user_id, { kaynak: 'gunluk' });
        ozet.silinen_hesap++;
        continue;
      }
      const gun = (simdi - new Date(b.baslangic).getTime()) / 864e5;
      const kalan = Math.max(1, Math.ceil((new Date(b.silme_tarihi).getTime() - simdi) / 864e5));
      // Paket 26-K: Erinnerung 2 Tage vor der Löschung (Bildirim + Push in der Sprache des Kontos; keine SMS)
      const kalanMs = new Date(b.silme_tarihi).getTime() - simdi;
      if (kalanMs <= 2 * 864e5 && !b.hatirlatma_son_at) {
        const m = sonHatirlatmaMetni(b.dil, b.adet);
        await haberVer(b.user_id, { baslik: m.baslik, icerik: m.icerik });
        await query('UPDATE kimlik_bekleme SET hatirlatma_son_at=now(), hatirlatma3_at=COALESCE(hatirlatma3_at, now()), hatirlatma1_at=COALESCE(hatirlatma1_at, now()) WHERE user_id=$1', [b.user_id]);
        await log(b.user_id, 'hatirlatma_son', { adet: b.adet, kalan_saat: Math.round(kalanMs / 36e5), dil: b.dil || 'tr' });
        ozet.hatirlatma_son = (ozet.hatirlatma_son || 0) + 1;
        continue;
      }
      if (gun >= 3 && !b.hatirlatma3_at) {
        await haberVer(b.user_id, {
          baslik: 'İlanların silinecek: kimliğini doğrula',
          icerik: `${b.adet} ilanın kimlik doğrulaması bekliyor. ${kalan} gün içinde kimliğini doğrulamazsan bu ilanlar silinir.`,
        });
        await query('UPDATE kimlik_bekleme SET hatirlatma3_at=now(), hatirlatma1_at=COALESCE(hatirlatma1_at, now()) WHERE user_id=$1', [b.user_id]);
        await log(b.user_id, 'hatirlatma3', { adet: b.adet, kalan_gun: kalan });
        ozet.hatirlatma3++;
      } else if (gun >= 1 && !b.hatirlatma1_at) {
        await haberVer(b.user_id, {
          baslik: 'İlanın kimlik doğrulaması bekliyor',
          icerik: `${b.adet} ilanın yayına hazır. Yayınlanması için kimliğini Kap Beni uygulamasında doğrula.`,
        });
        await query('UPDATE kimlik_bekleme SET hatirlatma1_at=now() WHERE user_id=$1', [b.user_id]);
        await log(b.user_id, 'hatirlatma1', { adet: b.adet, kalan_gun: kalan });
        ozet.hatirlatma1++;
      }
    }
  } catch (e) { console.error('[kimlikBekleme] gunluk:', e.message); ozet.hata = e.message; }
  await log(null, 'gunluk', ozet);
  return ozet;
}

module.exports = { kaydet, yayinla, ilanlariSil, uzat, gunluk, dogrulandiMi, log, SILME_GUN, sonHatirlatmaMetni };
