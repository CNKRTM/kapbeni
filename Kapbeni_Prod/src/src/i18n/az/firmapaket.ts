// Burak 24.12.2026: Firmenpakete (Anzeigen gleichzeitig), Sammel-Upload im Hintergrund. Schlüssel = türkischer Originaltext.
const s: Record<string, string> = {
  "Aynı anda {n} ilan": "Eyni anda {n} elan",
  "İlan hakkın": "Elan haqqın",
  "{n} / {max} ilan yayında": "{n} / {max} elan yayımda",
  "Paketin: {ad}. Bitiş: {tarih}": "Paketin: {ad}. Bitmə: {tarih}",
  "Paketin yok. Aynı anda {n} ilan ücretsiz.": "Paketin yoxdur. Eyni anda {n} elan pulsuzdur.",
  "{tarih} tarihine kadar paket almazsan en eski {n} ilan duraklatılır. Hiçbir ilan silinmez.": "{tarih} tarixinədək paket almasan, ən köhnə {n} elan dayandırılır. Heç bir elan silinmir.",
  "{n} ilanın duraklatıldı. Daha büyük bir paket alınca hemen yayına döner.": "{n} elanın dayandırılıb. Daha böyük paket alanda dərhal yayıma qayıdır.",
  "{tarih} tarihinden itibaren paketsiz sınır: {n} ilan.": "{tarih} tarixindən paketsiz limit: {n} elan.",
  "Başlangıç döneminde her kurumsal hesap aynı anda {n} ilanı ücretsiz yayınlayabilir. Paketin ilan sayısı bu dönem bitince önem kazanır.": "Başlanğıc dövründə hər korporativ hesab eyni anda {n} elanı pulsuz yayımlaya bilər. Paketin elan sayı bu dövr bitəndən sonra önəm qazanır.",
  "Paketsiz aynı anda {n} ilan ücretsiz.": "Paketsiz eyni anda {n} elan pulsuzdur.",
  "Aynı anda en fazla {n} ilanın yayında olabilir. Daha fazlası için bir paket seçebilirsin.": "Eyni anda ən çoxu {n} elanın yayımda ola bilər. Daha çoxu üçün paket seçə bilərsən.",
  "Paketleri gör": "Paketlərə bax",
  "Sunucumuz şu an yoğun. Yükleme kendiliğinden devam eder.": "Serverimiz hazırda yüklüdür. Yükləmə özü davam edəcək.",
  "Şu anda çok yoğunuz. Birkaç dakika sonra tekrar dene.": "Hazırda çox yüklüyük. Bir neçə dəqiqədən sonra yenidən yoxla.",
  "Ürünlerini arka planda sırayla ekliyoruz. Sayfayı kapatabilirsin; bitince bildirim göndeririz.": "Məhsullarını arxa planda növbə ilə əlavə edirik. Səhifəni bağlaya bilərsən; bitəndə bildiriş göndərərik.",
}
export default s
