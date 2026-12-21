'use strict';
// İki ayrı çekiliş. Her biri kendi veritabanı şemasında durur: tören kaydı, olay kaydı,
// yüklenen dosyalar ve sonuçlar birbirine karışmaz. Görevli hesapları ortaktır.
// İstanbul, programın ilk kurulduğu "sahne" şemasında kalır; mevcut kayıt taşınmaz.

const OTEL_NOTU = 'Yaz sezonu ve bayram tatilleri dışında geçerlidir. Rezervasyon öncesi İnsan Kaynakları ile iletişime geçiniz.';

const CEKILISLER = [
  {
    id: 'istanbul',
    ad: 'İstanbul',
    sema: 'sahne',
    sonEtiket: 'BÜYÜK ÖDÜL',
    oduller: [
      ['Limak Limra Hotel & Resort Çekilişi', 'Limak Limra Hotel & Resort · 3 Gece', 1],
      ['Limak Arcadia Sport Resort Çekilişi', 'Limak Arcadia Sport Resort · 3 Gece', 1],
      ['Limak Atlantis Deluxe Hotel Çekilişi', 'Limak Atlantis Deluxe Hotel & Resort · 3 Gece', 1],
      ['Limak Lara Deluxe Hotel Çekilişi', 'Limak Lara Deluxe Hotel & Resort · 3 Gece', 1],
      ['Limak Eurasia Luxury Hotel Spa Çekilişi', "Limak Eurasia Luxury Hotel 5'li Spa Paketi", 1],
      ['Yarım Altın Çekilişi', 'Yarım Altın', 2],
      ['Boyner Hediye Çeki Çekilişi', 'Boyner 25.000 TL Hediye Çeki', 2],
      ['iPhone 17 Pro Çekilişi', 'iPhone 17 Pro', 1]
    ],
    notlar: []
  },
  {
    id: 'ankara',
    ad: 'Ankara',
    sema: 'sahne_ankara',
    sonEtiket: 'SON ÖDÜL',
    // Sıra, hediye listesindeki sıra numarasıdır. Toplam 14 hediye.
    oduller: [
      ['Limak Limra Hotel & Resort Çekilişi', 'Limak Limra Hotel & Resort · 2 Yetişkin 3 Gece', 1],
      ['Limak Atlantis Deluxe Hotel Çekilişi', 'Limak Atlantis Deluxe Hotel & Resort · 2 Yetişkin 3 Gece', 1],
      ['Limak Lara Deluxe Hotel Çekilişi', 'Limak Lara Deluxe Hotel & Resort · 2 Yetişkin 3 Gece', 1],
      ['Limak Arcadia Sport Resort Çekilişi', 'Limak Arcadia Sport Resort · 2 Yetişkin 3 Gece', 1],
      ['Limak Eurasia Luxury Hotel Çekilişi', 'Limak Eurasia Luxury Hotel · 2 Yetişkin 2 Gece', 1],
      ['Tam Altın Çekilişi', 'Tam Altın', 2],
      ['Cep Telefonu Çekilişi', ['iPhone 17 Pro', 'iPhone 17 Pro Max']],
      ['Televizyon Çekilişi', 'Televizyon · LG 75QNED70B6 75 inç', 1],
      ['Boyner Hediye Çeki Çekilişi', 'Boyner Hediye Çeki · 25.000 TL', 3],
      ['Masaj Paketi Çekilişi', "Masaj Paketi (5'li)", 1]
    ],
    // Hediye kartlarının alt köşesindeki notlar. Desen hediye adında aranır.
    notlar: [
      ['limra', 'Yaz sezonu ve bayram tatilleri dışında geçerlidir. Hediye sahibi dışında birine devredilemez. Rezervasyon öncesi İnsan Kaynakları ile iletişime geçiniz.'],
      ['atlantis|lara|arcadia', OTEL_NOTU],
      ['eurasia', 'Otel müsaitlik durumu hakkında teyit alınmalıdır. Rezervasyon öncesi İnsan Kaynakları ile iletişime geçiniz.'],
      ['iphone', 'Detaylar için Bilgi Teknolojileri ekibi ile temasa geçiniz.']
    ]
  }
];

function cekilisBul(id) {
  return CEKILISLER.find(item => item.id === id) || null;
}

function varsayilanOduller(id) {
  const cekilis = cekilisBul(id);
  if (!cekilis) return [];
  return cekilis.oduller.map(([title, prize, count]) => Array.isArray(prize)
    ? { title, prize: prize[0], count: prize.length, slots: prize.slice() }
    : { title, prize, count, slots: null });
}

function hediyeNotu(id, text) {
  const cekilis = cekilisBul(id);
  const name = String(text || '');
  if (!cekilis || !name) return '';
  const found = cekilis.notlar.find(([pattern]) => new RegExp(pattern, 'i').test(name));
  return found ? found[1] : '';
}

module.exports = { CEKILISLER, cekilisBul, varsayilanOduller, hediyeNotu };
