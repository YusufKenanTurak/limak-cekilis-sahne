# Çekilişi kendi bilgisayarınızda denetleme

Bu metin, çekilişten şüphelenen ve bilgisayar başına yeni oturan biri için yazıldı. Amaç, tören bilgisayarının sözüne güvenmeden aynı hesabı kendi makinenizde tekrarlamaktır.

## Elinizde ne olmalı

Üç şey yeter.

- Drive’da duran kilitli Excel dosyasının **aynen kopyası**. Dosyayı Excel’de açıp kaydetmeyin. Kaydetmek dosyanın içini yeniden yazar ve parmak izini değiştirir. Drive’dan indirip olduğu gibi kullanın.
- Törende indirilen `cekilis-sonuc.json` dosyası.
- Bu programın klasörü. Tören sunucusundaki `C:\LimakCekilisSahne` kopyası ya da aynı git kaydının klonu iş görür.

Excel’deki kişiler törende açıklanmış olmak zorunda değildir. Doğrulama, dosyayı sizden okur. Sonuç dosyasında bütün personel listesi yoktur; kazananlar, dosyanın parmak izi, liste özeti ve tur numaraları vardır.

## Parmak izi ne demek

SHA-256, dosyanın baytlarından üretilen 64 haneli bir parmaktır. Aynı baytlar her zaman aynı parmağı verir. Tek bir harf, bir boşluk ya da Excel’in sessizce yaptığı bir kayıt değişikliği parmağı tamamen değiştirir. İki dosyanın parmağı aynıysa, o iki dosya bayt bayt aynıdır.

Ekranda dosya ilk yüklenirken görünen değer bu parmaktır. Sonuç dosyasındaki `excelSha256` alanı da aynı değerdir. Sahnenin altındaki küçük yazıda `dosya` diye başlayan bölüm de odur.

## Önce hesap kurmadan bakın

Windows’ta PowerShell’i açın. Excel dosyasının bulunduğu klasöre gidin ve şunu yazın:

```powershell
Get-FileHash -Algorithm SHA256 .\liste.xlsx
```

Dosyanın adı farklıysa o adı yazın. Çıkan `Hash` satırını üç yerle karşılaştırın:

1. Dosya yüklenirken hazırlık ekranındaki kutu.
2. Sahnenin altındaki küçük `dosya` satırı.
3. `cekilis-sonuc.json` içindeki `excelSha256`.

Üçü de aynıysa elinizdeki dosya, çekilişe verilmiş dosyadır. Biri farklıysa bu, o çekilişin dosyası değildir. Devam etmenize gerek kalmaz.

## Programı kurun

1. [Node.js 24](https://nodejs.org/) kurun. Kurulum bitince yeni bir PowerShell açın.
2. Program klasörüne girin. Örnek:

```powershell
cd C:\LimakCekilisSahne
npm ci
```

`npm ci` programın kullandığı hazır kütüphaneleri kilitli sürümleriyle kurar. Bu adım internet ister. Kazanan hesabını bu klasördeki `public-draw.js` yapar. Başka bir seçim yolu yoktur.

## Doğrulamayı çalıştırın

Excel ve sonuç dosyasını bu klasöre koymadıysanız tam yolu yazın.

```powershell
node bin\dogrula.js --sonuc .\cekilis-sonuc.json --excel .\liste.xlsx
```

Hariç listesi kullanıldıysa ve sonuçta `exclusionSha256` doluysa o dosyayı da verin:

```powershell
node bin\dogrula.js --sonuc .\cekilis-sonuc.json --excel .\liste.xlsx --haric .\haric.xlsx
```

Komut bitince ekranda kısa satırlar görürsünüz. Hepsi düzgünse son satır şudur:

`Sonuç: Bu Excel ile bu sonuç dosyası aynı çekilişi gösteriyor.`

Komut `0` koduyla çıkar. Bir satır tutmuyorsa orada durur ve `1` koduyla çıkar.

Bu komut tören sunucusuna sormaz. Excel’i kendi diskinizden okur, parmağı kendisi hesaplar, isim listesini kendisi çıkarır, drand’ın yayımladığı turu internetten kendisi alır, imzayı bu programdaki sabit açık anahtarla kontrol eder ve kazananları kendisi yeniden seçer.

İnternet yalnızca `api.drand.sh` adresine, imzası kontrol edilecek turu okumak için gerekir. İsimler o adrese gitmez.

## Satırlar ne anlatır

- **Excel dosyasının SHA-256 değeri sonuçtaki değerle aynı.** Elinizdeki dosya, sonuçta yazan dosyadır.
- **Algoritma adı programla aynı.** Sonuçtaki ad `draw-algorithm-v2-public-drand` ise bu klasördeki fonksiyonla aynıdır. Ekrandaki sürüm etiketi de bu addır. İkisi ayrı elde yazılmaz; program açılırken biri diğerine uymazsa açılmaz.
- **Liste özeti aynı.** Excel’den çıkan isim ve şirketler ile sonuçtaki ödüller, sonuçta yazan özete bağlanır. Özet, kişilerin sırasından etkilenmez. Aynı kişi iki kez yazılamaz.
- **Duyurulan tur doğrulandı.** Sonuçtaki duyurulan tur, drand’ın gerçekten yayımladığı bir turdur ve imzası tutar.
- **Çekiliş turu ve rastgelelik aynı.** Kullanılan tur, duyurulan turun hemen sonraki turudur. Rastgele sayı, imza kontrolünden sonra sonuçtaki sayıyla aynıdır.
- **Kazananlar yeniden hesaplandı.** Aynı dosya, aynı ödüller ve aynı rastgele sayı yeniden aynı isimleri verir. Sonuçtaki bir isim değiştirilmişse bu satır tutmaz.

## Tutmayan satır ne anlama gelir

- Parmak izi tutmuyorsa dosya başka bir dosyadır. Drive’daki kopya sonradan kaydedilmiş olabilir. İndirdiğiniz dosyayı açıp kaydettiyseniz parmak değişir. Orijinal indirilen kopyayı kullanın.
- Liste özeti tutmuyorsa dosyanın içindeki isim veya şirket, çekilişte kullanılan listeden farklıdır. Parmak aynı olsa bile bu satır, okunan kişileri bağlar.
- Tur veya imza tutmuyorsa sonuçtaki rastgele sayı, o turun yayımlanmış değeri değildir.
- Kazananlar tutmuyorsa sonuç dosyasındaki isimler, bu dosya ve bu turdan çıkan isimler değildir. Dosya değiştirilmiştir.

## Bu kontrol neyi kanıtlar

Aynı Excel baytları, aynı ödül listesi, aynı duyurulan tur ve o turun bir sonraki imzalı drand değeri, her bilgisayarda aynı kazananları üretir. Seçim reddetmeli örnekleme kullanır: kalan aralık atılır, bir kişi bir ödül alır. `Math.random` kullanılmaz.

Onay, dosyayı yükleyen kişiden başka bir hesabın işidir. Onay anında sunucu, o anda yayımlanmış son drand turunu imzasıyla okur ve çekilişi bir sonraki tura bağlar. Yükleyen kişi kendi kilidini onaylayamaz. Onaylayan kişi çekiliş düğmesine basamaz.

Kişi listesi tarayıcının kalıcı deposuna yazılmaz. Sunucuda dosya AES-256-GCM ile şifrelenir. Anahtar depoda değildir; sunucudaki `data\kullanicilar.env` içindedir. Varsayılan saklama 90 gündür. Süre dolunca sunucudaki isimler ve Excel baytları silinir. Hash ve tur mezarı kalır; aynı dosya ikinci kez çekilemez. Bu 90 gün, kurumun kendi saklama kararının yerine geçmez. Süreyi yönetici hesabı değiştirir. Kaydı silmek de yönetici hesabındadır.

Hesabı olmayan biri doğrulama sayfasını açabilir. O sayfa tören sunucusuna sorar. Şüphesi olan kişi için asıl kontrol, yukarıdaki `node bin\dogrula.js` komutudur.

## Bu kontrol neyi tek başına kanıtlamaz

Komut, elinizdeki dosya ile sonuç dosyasının birbirine uyduğunu kanıtlar. Dosyanın, rastgele sayı doğmadan önce odadakilere gösterildiğini ancak o anda ekrandaki parmağı gören kişi ya da o anda çekilmiş bir fotoğraf kanıtlar. Onaydan önce parmak izini ve duyurulan turu fotoğraflayın. Sonuçtaki `excelSha256` ve `announcedRound` o fotoğrafla aynı olmalıdır.

Komut, tören sunucusunun değiştirilmemiş bu programı çalıştırdığını da tek başına kanıtlamaz. Bunu, sunucudaki `/api/sistem` çıktısındaki algoritma adının `public-draw.js` içindeki `VERSION` ile aynı olması ve `sourceCommit` değerinin kurduğunuz git kaydıyla aynı olması gösterir. Algoritma adı uyuşmuyorsa sunucu zaten açılmaz.

GitHub üzerindeki genel prova sitesi bu program değildir. Kurum personeli o sitede doğrulanmaz.
