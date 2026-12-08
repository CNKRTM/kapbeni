// ════════════════════════════════════════════════════════════════════════════
//  Kurumsal satıcı bilgileri (Stufe G2, 09, 02.12.2026).
//  Ein Ort für Prüfung, Pflichtfelder, Speichern mit Änderungsverlauf und die
//  öffentliche Künye. Abzeichen „Kayıtlı satıcı“ = Kurumsal-Konto mit allen
//  Pflichtangaben + hinterlegter T.C. des Yetkili. Geprüft wird nur das FORMAT
//  (Prüfziffern, Längen) – keine Abfrage bei GİB/MERSİS/TOBB, keine Vorabprüfung
//  von İlanlar. Kap Beni ist nur Plattform.
// ════════════════════════════════════════════════════════════════════════════
const { vergiNoGecerli, vknGecerli, tcknGecerli, VKN_HATA } = require('./dogrula');

const TUR_ETIKET = { sirket: 'Şirket (Ltd., A.Ş. vb.)', sahis: 'Şahıs şirketi', esnaf: 'Esnaf / sanatkâr' };
const ETIKET = {
  isletme_turu: 'İşletme türü', firma_adi: 'Ticaret unvanı / Ad soyad', vergi_dairesi: 'Vergi dairesi',
  vkn: 'Vergi kimlik no (VKN/TCKN)', mersis_no: 'MERSİS no', ticaret_sicil_no: 'Ticaret / esnaf sicil no',
  oda_adi: 'Kayıtlı olduğu oda', ticari_adres: 'Açık adres', isletme_telefon: 'İşletme telefonu',
  isletme_eposta: 'İşletme e-postası', kep_adresi: 'KEP adresi', yetkili_kisi: 'Yetkili kişi', sektor: 'Sektör',
  hesap_tipi: 'Hesap türü', tc: 'Yetkili kişinin kimlik doğrulaması',
};
const ALANLAR = ['isletme_turu', 'firma_adi', 'vergi_dairesi', 'vkn', 'mersis_no', 'ticaret_sicil_no', 'oda_adi',
  'ticari_adres', 'isletme_telefon', 'isletme_eposta', 'kep_adresi', 'yetkili_kisi', 'sektor'];
const MAX = { firma_adi: 255, vergi_dairesi: 120, ticaret_sicil_no: 40, oda_adi: 160, ticari_adres: 600,
  isletme_eposta: 160, kep_adresi: 160, yetkili_kisi: 255, sektor: 100 };
const EPOSTA = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// v1.60: Gleiche Regeln wie Kapbeni_Prod/src/src/lib/dogrula.ts (unvanHata, adresHata, vergiDairesiHata)
const SIRKET_KURZ = ['ltd', 'aş', 'koll', 'kom', 'koop'], SIRKET_LANG = ['limited', 'anonim', 'kollektif', 'komandit', 'kooperatif'];
/** Enthält der Unvan eine Rechtsform? Kurzformen nur als ganzes Wort („aş“ ≠ „aşçı“), „A. Ş.“ zählt. */
const sirketTuruVar = (v) => {
  const k = v.toLocaleLowerCase('tr').replace(/i̇/g, 'i').replace(/a\.\s*ş\./g, 'aş');
  return k.split(/[\s,()]+/).some((w) => SIRKET_KURZ.includes(w.replace(/\./g, '')) || SIRKET_LANG.some((t) => w.startsWith(t)));
};
function unvanHata(v, tur) {
  if (v.length < 3) return tur === 'sirket' ? 'Ticaret unvanını girin (en az 3 karakter).' : 'Ad soyad / unvan girin (en az 3 karakter).';
  if (!/[a-zA-ZÇĞİÖŞÜçğıöşü]/.test(v)) return 'Unvan harf içermelidir.';
  if (tur === 'sirket' && !sirketTuruVar(v)) return 'Ticaret unvanı şirket türünü içermelidir (ör. „Ltd. Şti.“ veya „A.Ş.“).';
  return null;
}
const ADRES_HATA = 'Açık adresi mahalle, cadde/sokak, kapı no, ilçe ve il ile girin (en az 15 karakter, numara dahil).';
const VD_MUSTER = /^[a-zA-ZÇĞİÖŞÜçğıöşüÂâÎîÛû .\-]{3,120}$/;

/** Festnetz oder Mobil, auch 444-Nummern. Ergebnis +90XXXXXXXXXX bzw. 444XXXX, sonst null. */
function isletmeTelefon(roh) {
  let d = String(roh || '').replace(/\D/g, '');
  if (/^444\d{4}$/.test(d)) return d;
  if (d.startsWith('0090')) d = d.slice(4); else if (d.startsWith('90') && d.length === 12) d = d.slice(2); else if (d.startsWith('0')) d = d.slice(1);
  return /^[2-58]\d{9}$/.test(d) ? '+90' + d : null;
}
function telefonGoster(t) {
  const m = /^\+90(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(t || '');
  return m ? `+90 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : (t || '');
}

/** Pflichtfelder je İşletme türü. KEP und MERSİS sind „falls vorhanden“ (Standard, offen für Burak/Anwalt). */
function pflicht(tur) {
  const p = ['isletme_turu', 'firma_adi', 'vergi_dairesi', 'vkn', 'ticaret_sicil_no', 'ticari_adres', 'isletme_telefon', 'isletme_eposta', 'yetkili_kisi'];
  if (tur === 'esnaf') p.push('oda_adi');
  return p;
}

/**
 * Prüft und normalisiert Eingaben (nur übergebene Felder). Leerer String = Feld leeren.
 * Rückgabe { werte } oder { hata, alan }.
 */
function dogrula(b, { tur: turAlt } = {}) {
  const werte = {};
  const hat = (k) => b[k] !== undefined && b[k] !== null;
  const text = (k) => String(b[k]).replace(/\s+/g, ' ').trim();
  if (hat('isletme_turu')) {
    const t = text('isletme_turu');
    if (t && !TUR_ETIKET[t]) return { hata: 'Geçersiz işletme türü.', alan: 'isletme_turu' };
    werte.isletme_turu = t || null;
  }
  const tur = werte.isletme_turu !== undefined ? werte.isletme_turu : turAlt;
  for (const k of ['firma_adi', 'vergi_dairesi', 'oda_adi', 'yetkili_kisi', 'sektor', 'ticaret_sicil_no']) {
    if (!hat(k)) continue;
    const v = text(k);
    if (v.length > MAX[k]) return { hata: `${ETIKET[k]} en fazla ${MAX[k]} karakter olabilir.`, alan: k };
    if (k === 'ticaret_sicil_no' && v && !/^[0-9A-Za-zÇĞİÖŞÜçğıöşü\-\/ .]{1,40}$/.test(v)) return { hata: 'Sicil numarası yalnızca rakam, harf, „-“ ve „/“ içerebilir.', alan: k };
    if (k === 'yetkili_kisi' && v && v.split(' ').length < 2) return { hata: 'Yetkili kişinin adını ve soyadını girin.', alan: k };
    if (k === 'firma_adi' && v) { const h = unvanHata(v, tur); if (h) return { hata: h, alan: k }; }
    if (k === 'vergi_dairesi' && v && !VD_MUSTER.test(v)) return { hata: 'Vergi dairesinin adını girin (yalnızca harf, ör. Kadıköy).', alan: k };
    werte[k] = v || null;
  }
  if (hat('ticari_adres')) {
    const v = String(b.ticari_adres).trim();
    if (v.length > MAX.ticari_adres) return { hata: 'Adres en fazla 600 karakter olabilir.', alan: 'ticari_adres' };
    if (v && (v.length < 15 || v.split(/\s+/).length < 3 || !/\d/.test(v))) return { hata: ADRES_HATA, alan: 'ticari_adres' };
    werte.ticari_adres = v || null;
  }
  if (hat('vkn')) {
    const v = String(b.vkn).replace(/\D/g, '');
    if (v) {
      if (!vergiNoGecerli(v)) return { hata: VKN_HATA, alan: 'vkn' };
      if (tur === 'sirket' && !vknGecerli(v)) return { hata: 'Şirketler için 10 haneli Vergi Kimlik No girin.', alan: 'vkn' };
    }
    werte.vkn = v || null;
  }
  if (hat('mersis_no')) {
    const v = String(b.mersis_no).replace(/\D/g, '');
    if (v && v.length !== 16) return { hata: 'MERSİS No 16 haneli olmalıdır.', alan: 'mersis_no' };
    werte.mersis_no = v || null;
  }
  if (hat('isletme_telefon')) {
    const roh = text('isletme_telefon');
    const v = roh ? isletmeTelefon(roh) : null;
    if (roh && !v) return { hata: 'Geçerli bir işletme telefonu girin: +90 ile 10 hane (ör. 212 123 45 67 veya 532 123 45 67) ya da 444 XX XX.', alan: 'isletme_telefon' };
    werte.isletme_telefon = v;
  }
  for (const k of ['isletme_eposta', 'kep_adresi']) {
    if (!hat(k)) continue;
    const v = text(k).toLowerCase();
    if (v.length > MAX[k]) return { hata: `${ETIKET[k]} çok uzun.`, alan: k };
    if (v && !EPOSTA.test(v)) return { hata: `Geçerli bir ${k === 'kep_adresi' ? 'KEP adresi (ör. firma@hs01.kep.tr)' : 'e-posta adresi'} girin.`, alan: k };
    if (k === 'kep_adresi' && v && !/\.kep\.tr$/.test(v)) return { hata: 'KEP adresi „.kep.tr“ ile bitmelidir.', alan: k };
    werte[k] = v || null;
  }
  return { werte };
}

const tcKayitli = (u) => ['bekliyor', 'dogrulandi'].includes(u?.tc_dogrulama_durumu);

/** Fehlende Pflichtangaben als [{alan, etiket}] (leer = vollständig). */
function eksikler(u) {
  if (!u || u.hesap_tipi !== 'kurumsal') return [];
  const out = pflicht(u.isletme_turu).filter((k) => !String(u[k] ?? '').trim()).map((k) => ({ alan: k, etiket: ETIKET[k] }));
  if (!tcKayitli(u)) out.push({ alan: 'tc', etiket: ETIKET.tc });
  // Format nachprüfen (Altbestand könnte ungültig sein)
  if (u.vkn && (!vergiNoGecerli(u.vkn) || (u.isletme_turu === 'sirket' && !vknGecerli(u.vkn)))) out.push({ alan: 'vkn', etiket: ETIKET.vkn + ' (geçersiz)' });
  return out;
}
const kayitliMi = (u) => u?.hesap_tipi === 'kurumsal' && eksikler(u).length === 0;

const SPALTEN = 'id, hesap_tipi, tc_dogrulama_durumu, kayitli_satici, ' + ALANLAR.join(', ');

/** Abzeichen neu berechnen (nach jeder Änderung). Liefert den neuen Zustand. */
async function durumGuncelle(db, userId) {
  const { rows } = await db.query(`SELECT ${SPALTEN} FROM users WHERE id=$1`, [userId]);
  const u = rows[0]; if (!u) return false;
  const neu = kayitliMi(u);
  if (neu !== !!u.kayitli_satici) {
    await db.query(`UPDATE users SET kayitli_satici=$2, kayitli_satici_at=CASE WHEN $2 THEN NOW() ELSE NULL END WHERE id=$1`, [userId, neu]);
    await db.query(`INSERT INTO kurumsal_bilgi_gecmisi(user_id, alan, eski, yeni, degistiren) VALUES($1,'kayitli_satici',$2,$3,'sistem')`,
      [userId, String(!!u.kayitli_satici), String(neu)]);
  }
  return neu;
}

/**
 * Speichert geprüfte Werte (+ optional hesap_tipi) und schreibt je geänderter Spalte eine Verlaufszeile.
 * werte: Ergebnis von dogrula(). Gibt { kayitli_satici, degisen } zurück.
 */
async function kaydet(db, userId, werte, { degistiren = 'kullanici', ip = null, hesapTipi } = {}) {
  const felder = Object.keys(werte).filter((k) => ALANLAR.includes(k));
  if (hesapTipi) felder.push('hesap_tipi');
  const { rows } = await db.query(`SELECT ${SPALTEN} FROM users WHERE id=$1`, [userId]);
  const alt = rows[0]; if (!alt) throw new Error('kullanici yok');
  const daten = { ...werte }; if (hesapTipi) daten.hesap_tipi = hesapTipi;
  const degisen = felder.filter((k) => String(alt[k] ?? '') !== String(daten[k] ?? ''));
  if (degisen.length) {
    await db.query(`UPDATE users SET ${degisen.map((k, i) => `${k}=$${i + 2}`).join(', ')} WHERE id=$1`, [userId, ...degisen.map((k) => daten[k])]);
    for (const k of degisen) {
      await db.query('INSERT INTO kurumsal_bilgi_gecmisi(user_id, alan, eski, yeni, degistiren, ip) VALUES($1,$2,$3,$4,$5,$6)',
        [userId, k, alt[k] ?? null, daten[k] ?? null, degistiren, ip]);
    }
  }
  return { kayitli_satici: await durumGuncelle(db, userId), degisen };
}

/** Steuernummer öffentlich: VKN (10 Stellen) offen. P14 (Paket A): eine TCKN (Şahıs/Esnaf, 11 Stellen)
 *  wird nirgends angezeigt, auch nicht maskiert → null (Zeile entfällt in der Künye). */
function vergiNoGoster(v) {
  if (!v) return null;
  return String(v).replace(/\D/g, '').length === 11 ? null : v;
}

/** Öffentliche Künye „Satıcı bilgileri“ (nur Kurumsal). Yetkili nur mit Namen, nie T.C. */
function kunye(u) {
  if (!u || u.hesap_tipi !== 'kurumsal') return null;
  const satir = (etiket, deger) => (deger ? { etiket, deger } : null);
  return {
    kayitli_satici: !!u.kayitli_satici,
    satirlar: [
      satir(u.isletme_turu === 'sirket' ? 'Ticaret unvanı' : 'Ad soyad / unvan', u.firma_adi),
      satir('İşletme türü', TUR_ETIKET[u.isletme_turu]),
      satir('Vergi dairesi', u.vergi_dairesi),
      satir('Vergi kimlik no', vergiNoGoster(u.vkn)),
      satir('MERSİS no', u.mersis_no),
      satir(u.isletme_turu === 'esnaf' ? 'Esnaf sicil no' : 'Ticaret sicil no', u.ticaret_sicil_no),
      satir('Kayıtlı olduğu oda', u.oda_adi),
      satir('Adres', u.ticari_adres),
      satir('Telefon', telefonGoster(u.isletme_telefon)),
      satir('E-posta', u.isletme_eposta),
      satir('KEP adresi', u.kep_adresi),
      satir('Yetkili kişi', u.yetkili_kisi),
    ].filter(Boolean),
  };
}

/** Formatprüfung für die Admin-Ansicht: je Feld ok/eksik/hatali. */
function formatKontrol(u) {
  const p = new Set(pflicht(u.isletme_turu));
  const out = {};
  for (const k of ALANLAR.filter((a) => a !== 'sektor')) {
    const v = u[k];
    if (!String(v ?? '').trim()) { out[k] = p.has(k) ? 'eksik' : 'yok'; continue; }
    const r = dogrula({ [k]: v }, { tur: u.isletme_turu });
    out[k] = r.hata ? 'hatali' : 'ok';
  }
  out.tc = tcKayitli(u) ? 'ok' : 'eksik';
  return out;
}

/**
 * Paket 26-K: VKN-Status für die Kurumsal-Freigabe (Kurumsal-Pakete, Kontingent, Rozet).
 * Geprüft wird die Prüfziffer (GİB-Algorithmus); bei Şahıs şirketi (11 Ziffern = TCKN) muss die
 * Nummer zur geprüften Kimlik des Kontos passen (HMAC-Vergleich, kein Klartext).
 * Ein automatischer Abgleich mit der GİB gibt es nicht (kein freier offizieller Dienst, s. genehmigungen.md).
 * Rückgabe { gerekli, ok, durum: 'yok'|'gecersiz'|'kimlik_bekliyor'|'kimlik_uyusmuyor'|'tamam', yontem }.
 */
function vknDurumu(u) {
  if (!u || u.hesap_tipi !== 'kurumsal') return { gerekli: false, ok: true, durum: 'gerekmez', yontem: null };
  const v = String(u.vkn || '').replace(/\D/g, '');
  if (!v) return { gerekli: true, ok: false, durum: 'yok', yontem: null };
  if (!vergiNoGecerli(v) || (u.isletme_turu === 'sirket' && !vknGecerli(v))) return { gerekli: true, ok: false, durum: 'gecersiz', yontem: 'prufziffer' };
  if (v.length === 11) {
    if (u.tc_dogrulama_durumu !== 'dogrulandi') return { gerekli: true, ok: false, durum: 'kimlik_bekliyor', yontem: 'prufziffer' };
    let gleich = false;
    try { gleich = !!u.tc_hmac && require('../services/tcDogrulama').hmac(v) === u.tc_hmac; } catch { gleich = false; }
    if (!gleich) return { gerekli: true, ok: false, durum: 'kimlik_uyusmuyor', yontem: 'prufziffer+kimlik' };
    return { gerekli: true, ok: true, durum: 'tamam', yontem: 'prufziffer+kimlik' };
  }
  return { gerekli: true, ok: true, durum: 'tamam', yontem: 'prufziffer' };
}
const VKN_MESAJ = 'Kurumsal özellikler için önce geçerli bir Vergi Kimlik No ekleyin (Hesabım › Satıcı bilgileri).';

module.exports = { vknDurumu, VKN_MESAJ, ALANLAR, ETIKET, TUR_ETIKET, pflicht, dogrula, eksikler, kayitliMi, durumGuncelle, kaydet, kunye,
  formatKontrol, isletmeTelefon, telefonGoster, vergiNoGoster, tcKayitli };
