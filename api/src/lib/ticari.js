// ════════════════════════════════════════════════════════════════════════════
//  Händler-Erkennung für Privatkonten (Burak 23.12.2026)
//  Gezählt werden nur eigene Anzeigen im Zeitraum ticari_pencere_gun (Standard 90 Tage), keine Nachrichteninhalte:
//   sifir   Anzeigen mit Zustand „Sıfır“          ayni    Anzeigen zum selben Artikel (gleicher Titel oder gleiches Foto)
//   adet    Summe der Stückzahlen (auch verkaufte) satis   verkaufte Stück
//   foto    Anzeigen mit Fotos aus fremden Konten  sikayet Meldungen „ticari satış“ von verschiedenen Personen
//  Stufen: 1) ab ticari_uyari_isaret Signalen → 'uyari' (Hinweis aufs Firmenkonto, sonst nichts)
//          2) frühestens ticari_bekleme_gun Tage nach dem Hinweis und ab ticari_engel_isaret Signalen → 'engelli':
//             nur NEUE Anzeigen gesperrt, bis das Konto gewechselt hat oder ein Mensch im Admin entschieden hat.
//  'serbest' = Admin hat geprüft: bis serbest_bitis weder Erkennung noch Jahresgrenze. Bestehende Anzeigen bleiben immer online.
//  Widerspruch: POST /api/firma/itiraz. Admin: Riskli Hesaplar › Ticari satış şüphesi. Zahlen: Sistem Ayarları.
// ════════════════════════════════════════════════════════════════════════════
const { query } = require('../db/pool');
const kurumsalMi = (u) => u?.hesap_tipi === 'kurumsal';

const ISARET_AD = { sifir: 'Çok sayıda sıfır ürün', ayni: 'Aynı üründen birden fazla ilan', adet: 'Yüksek toplam adet', satis: 'Çok sayıda satış',
  foto: 'Başka hesaplarla aynı fotoğraflar', sikayet: '“Ticari satış yapıyor” bildirimleri' };

async function say(userId, gun) {
  const { rows: [z] } = await query(`WITH i AS (
      SELECT id, durum, stok_adet, satilan_adet, regexp_replace(lower(baslik), '[^[:alnum:]]', '', 'g') AS ad FROM ilanlar
       WHERE user_id=$1 AND created_at > now() - make_interval(days => $2) AND NOT COALESCE(ornek_vitrin,false)),
    f AS (SELECT DISTINCT f.ilan_id, f.sha256 FROM ilan_fotograflar f JOIN i ON i.id=f.ilan_id WHERE f.sha256 IS NOT NULL)
    SELECT (SELECT count(*)::int FROM i WHERE durum='sifir') AS sifir,
      GREATEST((SELECT COALESCE(max(n),0) FROM (SELECT count(*)::int n FROM i WHERE ad<>'' GROUP BY ad) x),
               (SELECT COALESCE(max(n),0) FROM (SELECT count(*)::int n FROM f GROUP BY sha256) y)) AS ayni,
      (SELECT COALESCE(sum(stok_adet+satilan_adet),0)::int FROM i) AS adet,
      (SELECT COALESCE(sum(satilan_adet),0)::int FROM i) AS satis,
      (SELECT count(DISTINCT f.ilan_id)::int FROM f JOIN ilan_fotograflar o ON o.sha256=f.sha256 AND o.ilan_id<>f.ilan_id
         JOIN ilanlar oi ON oi.id=o.ilan_id AND oi.user_id<>$1) AS foto,
      (SELECT count(DISTINCT sikayet_eden)::int FROM sikayet WHERE sikayet_edilen_id=$1 AND sikayet_tipi='ticari_satis'
         AND created_at > now() - make_interval(days => $2)) AS sikayet`, [userId, gun]);
  return z;
}

const oku = async (userId) => (await query('SELECT *, (serbest_bitis > now()) AS serbest_mi FROM ticari_inceleme WHERE user_id=$1', [userId])).rows[0] || null;

/** Stand neu berechnen. → { durum: 'yok'|'uyari'|'engelli'|'serbest', yeni: true bei neuer Stufe }. Wirft nie. */
async function degerlendir(user) {
  try {
    if (!user || kurumsalMi(user) || user.rol === 'admin') return { durum: 'yok' };
    const a = await require('./siteAyar').ilanSinirAyar(query);
    const alt = await oku(user.id);
    if (alt && alt.durum === 'serbest' && alt.serbest_mi) return { durum: 'serbest' };
    if (alt && alt.durum === 'engelli') return { durum: 'engelli' };   // nur ein Mensch oder der Wechsel hebt das auf
    if (!a.ticariAcik) return { durum: 'yok' };
    const z = await say(user.id, a.ticariGun);
    const treffer = Object.keys(z).filter((k) => z[k] >= a.ticariEsik[k]);
    const vorher = alt && alt.durum === 'uyari';
    if (treffer.length < a.ticariUyari) return { durum: vorher ? 'uyari' : 'yok' };
    const isaretler = { ...Object.fromEntries(treffer.map((k) => [k, z[k]])) };
    const wartet = vorher && Date.now() - new Date(alt.uyari_at).getTime() < a.ticariBekleme * 86400000;
    const durum = vorher && !wartet && treffer.length >= a.ticariEngel ? 'engelli' : 'uyari';
    const { rows: [n] } = await query(`INSERT INTO ticari_inceleme(user_id, durum, isaretler, uyari_at) VALUES($1,'uyari',$2,now())
        ON CONFLICT (user_id) DO UPDATE SET durum=$3::text, isaretler=$2, updated_at=now(),
          uyari_at=CASE WHEN ticari_inceleme.durum='uyari' THEN ticari_inceleme.uyari_at ELSE now() END,
          engel_at=CASE WHEN $3::text='engelli' THEN now() ELSE NULL END, serbest_bitis=NULL
        WHERE ticari_inceleme.durum<>'engelli' RETURNING durum`, [user.id, JSON.stringify(isaretler), durum]);
    if (!n) return { durum: 'engelli' };
    const yeni = !vorher || n.durum === 'engelli';
    if (yeni) await melde(user.id, n.durum, isaretler);
    return { durum: n.durum, yeni };
  } catch (e) { console.error('[ticari]', e.message); return { durum: 'yok' }; }
}

async function melde(userId, durum, isaretler) {
  const liste = Object.entries(isaretler).map(([k, n]) => `${ISARET_AD[k] || k}: ${n}`).join(', ');
  await query(`INSERT INTO risk_bayraklari(kullanici_id, tip, aciklama, kaynak) VALUES($1,'ticari',$2,'ilan')`,
    [userId, `${durum === 'engelli' ? 'Yeni ilan verme durduruldu, inceleme bekliyor' : 'Kurumsal hesap önerildi'} (${liste})`]);
  await require('./bildirim').gonder({ userId, tip: 'firma_oneri', kaynakTip: 'user', kaynakId: userId, link: '/#/panel/genel?firma=1',
    ...(durum === 'engelli'
      ? { baslik: 'Yeni ilan verme durduruldu', icerik: 'Hesabın ticari satış yapıyor gibi görünüyor. Kurumsal hesaba geçebilir veya inceleme isteyebilirsin. Mevcut ilanların yayında kalır.' }
      : { baslik: 'Sana kurumsal hesap uygun olabilir', icerik: 'Çok sayıda ürün satıyorsun. Kurumsal hesaba aynı hesabınla geçebilirsin; ilanların, mesajların ve değerlendirmelerin kalır.' }) });
}

/** Widerspruch / Bitte um Prüfung durch einen Menschen. Auch bei erreichter Jahresgrenze. */
async function itiraz(userId, metin) {
  await query(`INSERT INTO ticari_inceleme(user_id, durum, uyari_at, itiraz_at, itiraz_metin) VALUES($1,'uyari',now(),now(),$2)
    ON CONFLICT (user_id) DO UPDATE SET itiraz_at=now(), itiraz_metin=$2, karar_at=NULL, updated_at=now()`, [userId, metin]);
  await query(`INSERT INTO risk_bayraklari(kullanici_id, tip, aciklama, kaynak)
    SELECT $1,'ticari','Kullanıcı inceleme istedi (kurumsal hesap / ilan sınırı)','kullanici'
     WHERE NOT EXISTS (SELECT 1 FROM risk_bayraklari WHERE kullanici_id=$1 AND tip='ticari' AND kaynak='kullanici' AND NOT cozuldu)`, [userId]);
}

module.exports = { degerlendir, say, oku, itiraz, ISARET_AD };
