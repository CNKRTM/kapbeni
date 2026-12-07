// ════════════════════════════════════════════════════════════════════════════
//  Admin-Seite „Moderasyon“ (07.12.2026) – eigene Datei, damit index.html nur drei kleine
//  Einträge braucht (SIDEBAR, Titel, views). Nutzt die globalen Helfer aus index.html
//  (api, apiOk, V, el, escH, showToast, fmtTam, sebepModal). Wird VOR dem Hauptskript geladen.
//  Reiter per Hash: #/moderasyon (İhlaller), #/moderasyon/kelimeler, #/moderasyon/ayarlar.
//  Server: admin/moderasyon.js, Logik: api/src/lib/moderasyon.js.
// ════════════════════════════════════════════════════════════════════════════
/* global api, apiOk, V, el, escH, showToast, fmtTam */
const MOD_TIP = { kufur: ['Küfür / hakaret', 'red'], cinsel: ['Cinsel ürün', 'amber'], izinli: ['İstisna', 'green'] };
const MOD_BAGLAM = { mesaj: 'Yalnız mesaj', ilan: 'Yalnız ilan', ikisi: 'Mesaj + ilan' };
const MOD_KAYNAK = { mesaj: 'Mesaj', teklif: 'Teklif notu', degerlendirme: 'Değerlendirme', degerlendirme_cevap: 'Değerlendirme yanıtı',
  ilan: 'İlan (yeni)', ilan_duzenle: 'İlan (düzenleme)', ilan_gorsel: 'İlan fotoğrafı' };
const mdrRozet = (t) => { const [ad, renk] = MOD_TIP[t] || [t, 'gray']; return `<span class="badge ${renk}">${escH(ad)}</span>`; };

async function vModerasyon() {
  const reiter = (location.hash.split('/')[2] || 'ihlaller').split('?')[0];
  const o = await api('/moderasyon/ozet').catch(() => null);
  const kachel = (titel, wert, alt) => `<div class="stat-card"><p style="font-size:12px;color:#64748b">${escH(titel)}</p>
    <p style="font-size:24px;font-weight:800;color:#1a2e4a">${wert ?? '—'}</p><p style="font-size:11.5px;color:#94a3b8">${escH(alt || '')}</p></div>`;
  const tab = (id, ad) => `<a href="#/moderasyon/${id}" class="btn btn-sm ${reiter === id ? 'btn-primary' : 'btn-secondary'}">${ad}</a>`;
  V(`<div class="card" style="margin-bottom:12px">
      <p style="font-size:13px;color:#475569;line-height:1.5">Otomatik engeller: müşteriler arası <b>mesaj, teklif notu ve değerlendirmelerde küfür/hakaret</b> iletilmez;
      <b>cinsel içerikli ürün</b> ilanı oluşturulamaz (Burak 07.12.2026). Kap Beni ilanları önceden incelemez – bu sabit bir yasak listesidir.
      Liste değişiklikleri en geç 1 dakika içinde geçerli olur.</p></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px">
      ${kachel('İhlal (24 saat)', o?.ihlal_24s, `${o?.ihlal_7g ?? '—'} son 7 gün`)}
      ${kachel('İncelenmemiş', o?.acik, 'ihlal kaydı')}
      ${kachel('Küfür kelimesi', o?.kufur, 'aktif')}
      ${kachel('Cinsel ürün kelimesi', o?.cinsel, 'aktif')}
      ${kachel('İstisna', o?.izinli, 'ör. şikayet, sikke')}
    </div>
    <div style="display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap">${tab('ihlaller', 'İhlaller')}${tab('kelimeler', 'Kelime listesi')}${tab('ayarlar', 'Ayarlar & deneme')}</div>
    <div id="mod-icerik"></div>`);
  if (reiter === 'kelimeler') return modKelimeler();
  if (reiter === 'ayarlar') return modAyarlar();
  return modIhlaller();
}

// ── İhlaller ────────────────────────────────────────────────────────────────
let MOD_IH_FILTRE = { tip: '', acik: '1' };
async function modIhlaller() {
  const box = el('mod-icerik'); if (!box) return;
  const qs = new URLSearchParams(Object.entries(MOD_IH_FILTRE).filter(([, v]) => v)).toString();
  const liste = await api('/moderasyon/ihlaller' + (qs ? '?' + qs : '')).catch(() => null); if (!liste) return;
  box.innerHTML = `<div class="card">
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
      <select id="mod-ih-tip" onchange="MOD_IH_FILTRE.tip=this.value;modIhlaller()" style="width:auto">
        <option value="">Tüm türler</option><option value="kufur" ${MOD_IH_FILTRE.tip === 'kufur' ? 'selected' : ''}>Küfür / hakaret</option>
        <option value="cinsel" ${MOD_IH_FILTRE.tip === 'cinsel' ? 'selected' : ''}>Cinsel ürün</option></select>
      <label style="display:flex;align-items:center;gap:6px;margin:0;cursor:pointer"><input type="checkbox" ${MOD_IH_FILTRE.acik ? 'checked' : ''}
        onchange="MOD_IH_FILTRE.acik=this.checked?'1':'';modIhlaller()"> Yalnız incelenmemiş</label>
      <span style="font-size:12px;color:#64748b">${liste.length} kayıt · engellenen içerik müşteriye iletilmedi/yayınlanmadı</span>
    </div>
    ${liste.length ? `<div style="overflow-x:auto"><table><thead><tr><th>Zaman</th><th>Müşteri</th><th>Kaynak</th><th>Tür</th><th>Eşleşen</th><th>Metin</th><th></th></tr></thead><tbody>
    ${liste.map((r) => `<tr>
      <td style="white-space:nowrap;font-size:12px">${fmtTam(r.olusturma)}</td>
      <td style="font-size:12.5px">${r.musteri_no ? `<a href="#/musteri/${encodeURIComponent(r.musteri_no)}/zaman">${escH(r.musteri_no)}</a>` : '—'}<br>
        <span style="color:#64748b">${escH(r.ad || '')}</span>${r.test_verisi ? ' <span class="badge gray">TEST</span>' : ''}
        ${r.son24 >= 3 ? `<br><span class="badge red">${r.son24}× / 24 saat</span>` : ''}</td>
      <td style="font-size:12.5px">${escH(MOD_KAYNAK[r.kaynak] || r.kaynak)}${r.ilan_baslik ? `<br><span style="color:#64748b">${escH(r.ilan_baslik)}</span>` : ''}
        ${r.karsi_no ? `<br><span style="color:#94a3b8">karşı taraf ${escH(r.karsi_no)}</span>` : ''}</td>
      <td>${mdrRozet(r.tip)}</td>
      <td style="font-size:12px">${(r.eslesen || []).map((x) => `<code>${escH(x)}</code>`).join(' ')}</td>
      <td style="font-size:12.5px;max-width:340px;word-break:break-word">${escH(r.metin || '')}</td>
      <td>${r.incelendi ? '<span class="badge green">İncelendi</span>' : `<button class="btn btn-success btn-sm" onclick="modIncelendi(${r.id})">İncelendi</button>`}</td>
    </tr>`).join('')}</tbody></table></div>` : '<p style="color:#64748b;font-size:13px">✓ Kayıt yok</p>'}
    <p style="font-size:11.5px;color:#94a3b8;margin-top:10px">Eşik aşıldığında (Ayarlar) müşteri otomatik olarak „Riskli Hesaplar“a düşer ve sistem şikayeti oluşur (tür kufur_otomatik / yasakli_urun_otomatik). Hesap otomatik kapatılmaz.</p>
  </div>`;
}
async function modIncelendi(id) { await apiOk('/moderasyon/ihlaller/' + id + '/incelendi', { method: 'PATCH' }); showToast('İncelendi ✓'); modIhlaller(); }

// ── Kelime listesi ──────────────────────────────────────────────────────────
let MOD_KL_FILTRE = { tip: '', baglam: '', ara: '' };
async function modKelimeler() {
  const box = el('mod-icerik'); if (!box) return;
  const qs = new URLSearchParams(Object.entries(MOD_KL_FILTRE).filter(([, v]) => v)).toString();
  const liste = await api('/moderasyon/kelimeler' + (qs ? '?' + qs : '')).catch(() => null); if (!liste) return;
  const sel = (id, obj, wert, leer) => `<select id="${id}" style="width:auto">${leer ? `<option value="">${leer}</option>` : ''}${Object.entries(obj)
    .map(([k, v]) => `<option value="${k}" ${wert === k ? 'selected' : ''}>${escH(Array.isArray(v) ? v[0] : v)}</option>`).join('')}</select>`;
  box.innerHTML = `<div class="card" style="margin-bottom:12px">
      <p class="section-title" style="margin:0 0 8px">Kelime ekle</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <input id="mod-yeni-k" placeholder="ör. kelime, kok*, iki kelime, =göt" style="flex:1;min-width:200px">
        ${sel('mod-yeni-t', MOD_TIP, 'kufur')}${sel('mod-yeni-b', MOD_BAGLAM, 'ikisi')}
        <input id="mod-yeni-d" placeholder="dil (tr, en…)" style="width:110px">
        <button class="btn btn-primary btn-sm" onclick="modKelimeEkle()">Ekle</button>
      </div>
      <p style="font-size:11.5px;color:#64748b;margin-top:8px;line-height:1.5">Yazım: <code>kelime</code> = tam kelime · <code>kok*</code> = ile başlayan · <code>*parca*</code> = kelimenin içinde ·
      <code>iki kelime</code> = kelime dizisi · <code>=göt</code> = Türkçe harfler ayrı tutulur (got ≠ göt). Büyük/küçük harf, ç/ş/ğ/ı/ö/ü, 0→o 1→i 3→e 4→a 5→s, araya konan nokta/boşluk
      ve tekrar eden harfler otomatik yakalanır. „İstisna“ yanlış eşleşmeleri kaldırır (ör. <code>sikayet*</code>, <code>beton vibrator*</code>).</p>
    </div>
    <div class="card">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        ${sel('mod-f-t', MOD_TIP, MOD_KL_FILTRE.tip, 'Tüm türler')}${sel('mod-f-b', MOD_BAGLAM, MOD_KL_FILTRE.baglam, 'Tüm bağlamlar')}
        <input id="mod-f-a" placeholder="Ara…" value="${escH(MOD_KL_FILTRE.ara)}" style="width:180px">
        <button class="btn btn-secondary btn-sm" onclick="MOD_KL_FILTRE={tip:el('mod-f-t').value,baglam:el('mod-f-b').value,ara:el('mod-f-a').value.trim()};modKelimeler()">Filtrele</button>
        <span style="font-size:12px;color:#64748b">${liste.length} kelime</span>
      </div>
      <div style="overflow-x:auto;max-height:65vh"><table><thead><tr><th>Kelime</th><th>Tür</th><th>Bağlam</th><th>Dil</th><th>Durum</th><th></th></tr></thead><tbody>
      ${liste.map((k) => `<tr style="${k.aktif ? '' : 'opacity:.5'}">
        <td dir="auto"><code>${escH(k.kelime)}</code></td><td>${mdrRozet(k.tip)}</td>
        <td><select style="width:auto;font-size:12px" onchange="modKelimeDegistir(${k.id},{baglam:this.value})">${Object.entries(MOD_BAGLAM)
          .map(([b, ad]) => `<option value="${b}" ${k.baglam === b ? 'selected' : ''}>${ad}</option>`).join('')}</select></td>
        <td style="font-size:12px">${escH(k.dil || '')}</td>
        <td>${k.aktif ? '<span class="badge green">Aktif</span>' : '<span class="badge gray">Pasif</span>'}</td>
        <td style="white-space:nowrap"><button class="btn btn-secondary btn-sm" onclick="modKelimeDegistir(${k.id},{aktif:${!k.aktif}})">${k.aktif ? 'Pasif yap' : 'Aktif yap'}</button>
          <button class="btn btn-secondary btn-sm" style="color:#b91c1c" onclick="modKelimeSil(${k.id})">Sil</button></td>
      </tr>`).join('')}</tbody></table></div>
    </div>`;
}
async function modKelimeEkle() {
  const kelime = el('mod-yeni-k').value.trim(); if (!kelime) return;
  await apiOk('/moderasyon/kelimeler', { method: 'POST', body: JSON.stringify({ kelime, tip: el('mod-yeni-t').value, baglam: el('mod-yeni-b').value, dil: el('mod-yeni-d').value.trim() }) });
  showToast('Kelime eklendi ✓'); modKelimeler();
}
async function modKelimeDegistir(id, body) { await apiOk('/moderasyon/kelimeler/' + id, { method: 'PATCH', body: JSON.stringify(body) }); showToast('Kaydedildi ✓'); modKelimeler(); }
async function modKelimeSil(id) {
  if (typeof sebepModal === 'function') { const s = await sebepModal('Kelimeyi sil', 'Kelime listeden kalıcı olarak silinir. Geçici kapatmak için „Pasif yap“ kullanın.', 'Sil', { zorunlu: false }); if (s === null || s === undefined) return; }
  await apiOk('/moderasyon/kelimeler/' + id, { method: 'DELETE' }); showToast('Silindi'); modKelimeler();
}

// ── Ayarlar & deneme ────────────────────────────────────────────────────────
async function modAyarlar() {
  const box = el('mod-icerik'); if (!box) return;
  const a = await api('/moderasyon/ayarlar').catch(() => null); if (!a) return;
  box.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px">
    <div class="card"><p class="section-title" style="margin:0 0 8px">Ayarlar</p>
      <label>Riskli Hesaplar'a düşme eşiği (ihlal sayısı)<input id="mod-a-sayi" type="number" min="1" max="50" value="${escH(a.moderasyon_esik_sayi)}"></label>
      <label>Süre (saat)<input id="mod-a-saat" type="number" min="1" max="720" value="${escH(a.moderasyon_esik_saat)}"></label>
      <label style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" id="mod-a-gorsel" ${a.moderasyon_gorsel === '1' ? 'checked' : ''} style="width:auto">
        Fotoğraf filtresi (Claude): çıplaklık/cinsel ürün görünen yeni ilanlar yayından alınır („moderasyonda“, Riskli İlanlar'dan karar verilir)</label>
      <p style="font-size:11.5px;color:${a.anahtar_var ? '#15803d' : '#b45309'}">${a.anahtar_var ? 'Claude anahtarı mevcut (Entegrasyonlar → Claude).' : 'Claude anahtarı yok – fotoğraf filtresi çalışmaz.'}</p>
      <button class="btn btn-primary btn-sm" onclick="modAyarKaydet()">Kaydet</button></div>
    <div class="card"><p class="section-title" style="margin:0 0 8px">Metin dene (kayıt oluşturmaz)</p>
      <textarea id="mod-d-metin" rows="4" placeholder="Test metni…"></textarea>
      <div style="display:flex;gap:8px;align-items:center;margin-top:8px">
        <select id="mod-d-b" style="width:auto"><option value="mesaj">Mesaj olarak</option><option value="ilan">İlan metni olarak</option></select>
        <button class="btn btn-secondary btn-sm" onclick="modDene()">Dene</button></div>
      <div id="mod-d-sonuc" style="margin-top:10px;font-size:13px"></div></div>
  </div>`;
}
async function modAyarKaydet() {
  await apiOk('/moderasyon/ayarlar', { method: 'POST', body: JSON.stringify({ moderasyon_esik_sayi: el('mod-a-sayi').value, moderasyon_esik_saat: el('mod-a-saat').value, moderasyon_gorsel: el('mod-a-gorsel').checked }) });
  showToast('Ayarlar kaydedildi ✓');
}
async function modDene() {
  const r = await apiOk('/moderasyon/dene', { method: 'POST', body: JSON.stringify({ metin: el('mod-d-metin').value, baglam: el('mod-d-b').value }) });
  el('mod-d-sonuc').innerHTML = r.temiz ? '<span class="badge green">Temiz – engellenmez</span>'
    : `${mdrRozet(r.tip)} engellenir · eşleşen: ${[...r.kufur, ...r.cinsel].map((x) => `<code>${escH(x)}</code>`).join(' ')}`;
}
