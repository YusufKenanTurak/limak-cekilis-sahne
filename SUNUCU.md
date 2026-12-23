# 10.6.112.97 üzerinde kurulum

Hedef adres `https://app.limak.com.tr/cekilis-sahne/` olacaktır. Bu kurulum mevcut `https://app.limak.com.tr/cekilis/` sitesini, onun 4545 portunu ve veritabanını kullanmaz. `docker compose down` çalıştırmayın. Mevcut kapsayıcıları durdurmayın.

Uygulama kendi sürecidir. Yalnız `127.0.0.1:4577` adresini dinler. IIS, gelen `/cekilis-sahne/` isteğinin ön ekini kesip bu porta bırakır. Personel listesi ve tören kaydı PostgreSQL veritabanı `cekilis-sahne` içinde durur. İki çekiliş vardır ve her birinin kaydı ayrı şemadadır: İstanbul `sahne`, Ankara `sahne_ankara`. Görevli hesapları `sahne.kullanici` tablosundadır ve iki çekilişte ortaktır. Uygulama bu veritabanına yalnız `appuser_cekilis` ile bağlanır. Mevcut `https://app.limak.com.tr/cekilis/` veritabanına yazılmaz. Windows’ta yeni bir kullanıcı açılmaz.

Komutları sunucuda, yönetici PowerShell’de, sırayla çalıştırın.

## 1. Node.js 24

Sunucuda `node --version` yazın. `v24` ile başlamıyorsa Node.js 24 kurun. Kurulum, kapsayıcı içindeki eski Node’u değiştirmez; bu, Windows’un kendi Node’udur.

Yeni bir PowerShell açın ve tekrar kontrol edin:

```powershell
node --version
```

## 2. Programı alın

```powershell
New-Item -ItemType Directory -Force -Path C:\LimakCekilisSahne | Out-Null
cd C:\LimakCekilisSahne
git clone https://github.com/YusufKenanTurak/limak-cekilis-sahne.git .
```

Depo herkese açıktır. Klon `C:\LimakCekilisSahne` klasörünün içine iner. Başka bir klasöre klonlayıp buraya kopyalamayın; sürüm etiketi git kaydından okunur.

## 3. Bağımlılıklar, sahne dosyası ve sürüm etiketi

```powershell
cd C:\LimakCekilisSahne
npm ci
npm run build
node .\scripts\yaz-kimlik.js
```

Son satır `draw-algorithm-v2-public-drand` ile başlamalıdır. Bu ad, `public-draw.js` içindeki çalışan algoritmadan okunur. İkinci bir elde yazılmış algoritma adı yoktur. Uyuşmazsa süreç açılmaz.

`npm run build` esbuild ikili dosyasını bulamazsa:

```powershell
npm rebuild esbuild
npm run build
```

## 4. Veritabanı dosyası

Bu dosya repoda yoktur. Parolayı içine siz yazın. `dev_admin` satırı koymayın.

```powershell
New-Item -ItemType Directory -Force -Path C:\LimakCekilisSahne\data, C:\LimakCekilisSahne\logs | Out-Null
@'
PG_HOST=10.6.228.154
PG_PORT=5432
PG_DATABASE=cekilis-sahne
PG_USER=appuser_cekilis
PG_PASSWORD=appuser_cekilis parolasını buraya yazın
'@ | Set-Content -LiteralPath C:\LimakCekilisSahne\data\veritabani.env -Encoding ascii
notepad C:\LimakCekilisSahne\data\veritabani.env
```

`PG_PASSWORD` satırındaki yer tutucuyu `appuser_cekilis` parolasıyla değiştirip kaydedin.

Şema bir kez, ayrı veritabanı hesabıyla kurulur. Bu hesap uygulama açılırken kullanılmaz. Parola yalnız bu pencerenin ortamında durur; dosyaya yazmayın.

```powershell
$env:PG_HOST = '10.6.228.154'
$env:PG_PORT = '5432'
$env:PG_DATABASE = 'cekilis-sahne'
$env:PG_ADMIN_USER = 'dev_admin'
$env:PG_ADMIN_PASSWORD = 'dev_admin parolasını buraya yazın'
node .\scripts\sema-kur.js
Remove-Item Env:PG_ADMIN_USER
Remove-Item Env:PG_ADMIN_PASSWORD
```

Komut iki satır yazmalıdır: `Şema hazır: sahne / cekilis-sahne (İstanbul çekilişi ve görevli hesapları)` ve `Şema hazır: sahne_ankara / cekilis-sahne (Ankara çekilişi)`. Veritabanı yoksa onu da oluşturur. Şema zaten varsa tabloları eksikse tamamlar, olanı silmez.

## 5. Uygulama parolaları

```powershell
node .\scripts\olustur-gizli.js C:\LimakCekilisSahne\data
```

Daha önce `users.json` oluştuysa o parolalar veritabanına alınır ve ekrana yeniden yazılmaz. Dosya yoksa beş parola bir kez yazılır: `YONETICI`, `OPERATOR`, `ONAYLAYAN`, `DENETCI`, `IZLEYICI`. Bunları parola kasasına koyun. Veritabanında yalnız scrypt özeti durur.

Aynı komut kullanıcılar varken yeni parola üretmez.

Unutulan bir parolayı yenilemek için:

```powershell
node .\scripts\parola-sifirla.js operator C:\LimakCekilisSahne\data
```

Kullanıcı adları: `yonetici`, `operator`, `onaylayan`, `denetci`, `izleyici`.

Roller:

- `yonetici` saklama süresini değiştirir ve kaydı siler. Kendi yüklediği dosyayı onaylayamaz.
- `operator` Excel’i yükler ve çekiliş düğmesine basar. Kendi kilidini onaylayamaz.
- `onaylayan` başkasının yüklediği kilidi onaylar. Çekilişi başlatamaz.
- `denetci` sonuç dosyasını indirir, kişi listesini ekranda görmez.
- `izleyici` sahneyi izler. Dosya yükleyemez.
- Hesabı olmayan kişi `https://app.limak.com.tr/cekilis-sahne/dogrula.html` adresini kullanır.

## 6. Süreci açılışta başlatın

Yeni bir Windows kullanıcısı açılmaz. Görev, makinenin kendi SYSTEM hesabıyla `scripts\baslat.ps1` dosyasını çalıştırır. `data` klasörünü IIS sitesine sanal dizin yapmayın.

```powershell
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -ExecutionPolicy Bypass -File C:\LimakCekilisSahne\scripts\baslat.ps1'
$trigger = New-ScheduledTaskTrigger -AtStartup
Register-ScheduledTask -TaskName 'LimakCekilisSahne' -Action $action -Trigger $trigger -User 'SYSTEM' -RunLevel Highest
Start-ScheduledTask -TaskName 'LimakCekilisSahne'
```

Görev, mevcut site uygulama havuzunu değiştirmez. Sunucu `10.6.228.154` adresine 5432 portundan çıkabilmelidir.

Birkaç saniye sonra:

```powershell
Invoke-RestMethod http://127.0.0.1:4577/api/saglik
```

`algorithmVersion` alanı `draw-algorithm-v2-public-drand` olmalıdır. `releaseVersion` bu klasördeki `VERSION` dosyasıyla aynı olmalıdır. Değilse eski bir klasör çalışıyordur.

Port doluysa 4577’de başka bir süreç vardır. Mevcut çekiliş 4545’tedir; onu durdurmayın. Bu uygulama için boş bir port seçip `scripts\baslat.ps1` içindeki `PORT` değerini ve aşağıdaki IIS kuralındaki `4577` sayısını birlikte değiştirin.

## 7. IIS kuralını ekleyin

`app.limak.com.tr` sitesinin `web.config` dosyasını açın. `<rewrite><rules>` bölümünün **en başına**, mevcut `Limak Cekilis - canonical path` kuralından önce, `scripts\iis-cekilis-sahne.rules.xml` içindeki iki kuralı yapıştırın.

Mevcut şu kuralların adresini ve portunu değiştirmeyin:

- `Limak Cekilis - canonical path`
- `Limak Cekilis - reverse proxy` (`127.0.0.1:4545`)

Yapıştırılacak kurallar `cekilis-sahne` yolunu `127.0.0.1:4577` adresine bırakır ve `stopProcessing="true"` olduğu için alttaki çekiliş kuralına düşmez.

web.config kaydedilince kural bir sonraki istekte okunur. Çekilişin uygulama havuzunu geri dönüştürmeyin ve siteyi yeniden başlatmayın. ARR zaten `/cekilis` için çalışıyorsa yeni kural ayrıca ARR kurulumu istemez.

## 8. Nginx de aynı makinede ön taraftaysa

Yalnız `/cekilis-sahne/` için yeni bir blok ekleyin. `/cekilis/` bloğunu değiştirmeyin.

```nginx
location = /cekilis-sahne { return 308 /cekilis-sahne/; }
location /cekilis-sahne/ {
    client_max_body_size 12m;
    proxy_read_timeout 120s;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_pass http://127.0.0.1:4577/;
}
```

`proxy_pass` sonundaki eğik çizgi, `/cekilis-sahne/api/giris` isteğini uygulamanın beklediği `/api/giris` yoluna çevirir. Sonra nginx’i yeniden yükleyin. Mevcut çekiliş upstream’ini değiştirmeyin.

## 9. Dışarı çıkan ağ

Çekiliş ve doğrulama anında sunucu `https://api.drand.sh`, `https://drand.cloudflare.com`, `https://api2.drand.sh` ve `https://api3.drand.sh` adreslerine 443 portundan çıkar. Bunlar aynı quicknet zincirinin resmi röleleridir. Biri yasak, hatalı veya zaman aşımına uğrarsa imzası doğrulanan diğer röle yanıtı kullanılır. Onayda yazılmış tur numarası değişmez. İsim gönderilmez. Dört röle de kapalıysa düğme rastgelelik kaynağına ulaşılamadığını söyler. Tören bilgisayarının tarayıcısı drand’a çıkmak zorunda değildir; turu sunucu okur. Güvenlik duvarı bu dört adresten en az birini açık bırakmalıdır.

## 10. Kontrol

Sunucunun kendi üzerinden:

```powershell
Invoke-RestMethod http://127.0.0.1:4577/api/saglik
```

VPN içinden, tarayıcıda:

- `https://app.limak.com.tr/cekilis-sahne/` görevli girişi açılır.
- `https://app.limak.com.tr/cekilis-sahne/dogrula.html` parola sormadan açılır.
- `https://app.limak.com.tr/cekilis-sahne/kilavuz` denetim kılavuzunu açar.
- `https://app.limak.com.tr/cekilis/` eskisi gibi açılır. Bu kurulumu doğrulamak için o sayfada işlem yapmayın.

Drive’daki kilitli Excel’i operatör yükler. Hash kutusu dosya seçilir seçilmez dolar. Operatör `KİLİDE GÖNDER` der. Onaylayan ayrı hesapla `KİLİDİ ONAYLA` der. Operatör sahneye geçer ve çekilişi başlatır. Sahnenin altındaki küçük yazı dosya parmağını, liste özetini ve turları gösterir. Sonuç dosyasında aynı alanlar vardır.

Saklama süresi varsayılan 90 gündür. Kurumun kendi kararı farklıysa yönetici olarak giriş yapıldıktan sonra bu değer `RETENTION_DAYS` ile süreç yeniden açılmadan da değiştirilebilir: yönetici arayüzü süre için `POST /api/saklama` kullanır. Süre dolunca sunucudaki isimler ve Excel baytları silinir. Hash mezarı kalır. Aynı dosya ikinci kez çekilemez. Silinen kaydın isimleri sunucuda yeniden üretilemez; Drive’daki dosya ve indirilmiş sonuç dosyası sizde kaldığı sürece kılavuzdaki komut çalışır.

## İki çekiliş: İstanbul ve Ankara

Giriş ekranı önce hangi çekilişin yapılacağını sorar. Seçim yapılmadan giriş düğmesi oturum açmaz; sunucu da seçimsiz girişi reddeder. Seçilen çekiliş oturum boyunca değişmez ve hazırlık ekranında, sahnede ve "Tüm kazananlar" ekranında yazar. Diğer çekilişe geçmek için hazırlık ekranındaki `Çekilişi değiştir` düğmesi oturumu kapatır; giriş ekranında öbür çekiliş seçilir.

Her çekilişin Excel’i, hariç listesi, kilit ve onay zinciri, olay kaydı, sonuç dosyası ve saklama süresi kendi şemasındadır. Bir çekilişin silinmesi veya süresinin dolması diğerini etkilemez. Sonuç dosyasında `cekilis` alanı hangi çekilişe ait olduğunu yazar; indirilen dosyanın adı `cekilis-sonuc-ankara.json` veya `cekilis-sonuc-istanbul.json` olur. Doğrulama sayfası ikisini de aynı algoritmayla doğrular.

Varsayılan ödüller `cekilisler.js` içindedir. Her hediye ayrı çekiliştir; aynı hediyeden birden fazla varsa çekilişler numaralanır (Tam Altın Çekilişi 1, 2). Ankara: Limra, Atlantis, Lara, Arcadia, Eurasia, 2 tam altın, 5’li Masaj Paketi (Limak Ambassadore Hotel), 3 adet 25.000 TL Boyner Hediye Çeki, LG 75 inç Televizyon, Iphone 17 Pro ve Iphone 17 Pro Max; 14 çekiliş. İstanbul: dört otel, 5’li Masaj Paketi (Limak Eurasia Hotel), 2 yarım altın, 2 Boyner çeki ve iPhone 17 Pro; 10 çekiliş. Hediye ekranında alt köşe bilgilendirme notu yoktur.

Ödüller kilitten önce sunucuya kaydedildiyse yeni liste kendiliğinden gelmez. Hazırlık ekranında `Ödülleri ilk haline döndür` düğmesine basın. Hazırlık ekranında `Ödülleri ilk haline döndür` seçili çekilişin listesine döner.

## Yedek talihli

Kazanan sahneye gelmezse kutlama ekranındaki `YEDEK TALİHLİ` düğmesi onun yerine yedek çeker. Yanlışlıkla sıradaki çekilişe geçildiyse alttaki şeritten aynı ödül seçilip `SONUCU GÖSTER` denir; kutlama ekranında düğme yine çıkar. Sahnede çekilişi bitmiş bir ödüle dönüldüğünde de düğme görünür. Düğme yalnız `operator` ve `yonetici` hesaplarında vardır.

Yedek, henüz hiçbir ödül almamış kişiler arasından çekilir: bütün asıl kazananlar (henüz açılmamış ödüllerinki dahil) ve daha önce çekilen yedekler havuzdan çıkarılır. Rastgelelik, düğmeye basıldıktan sonraki yeni drand turundan gelir; seçim imzalı `public-draw.js` algoritmasıyla bu küçültülmüş havuzda yapılır. Yedek de gelmezse onun yerine yeniden çekilebilir.

Asıl sonuç ve `Sonuç dosyası` değişmez, doğrulanmaya devam eder. Her yedek, o çekilişin olay tablosuna `yedek` olayı olarak yazılır: gelmeyen kişi, yedek, havuz büyüklüğü, liste özeti, drand turu, rastgelelik, imza ve çeken hesap. Aynı bilgilerle `public-draw.js` içindeki `prepare` ve `winnersFromBeacon` aynı yedeği verir. Kazananlar Excel’inde `Durum` sütunu Kazanan, Gelmedi ve Yedek talihli satırlarını ayırır; `Tüm kazananlar` ekranında yedek yalnız çekildiyse görünür.

## Kaydı sil ve sıfırlama parolası

`Kaydı sil` yalnız o an açık olan çekilişi sıfırlar: Ankara ile girildiyse Ankara, İstanbul ile girildiyse İstanbul. Diğer çekilişin kaydı yerinde kalır. Düğme yalnız `yonetici` hesabında görünür ve ayrıca sıfırlama parolası ister. Parola sunucuda doğrulanır. Beş yanlış denemeden sonra silme 15 dakika kilitlenir. Her deneme ve silme, o çekilişin olay tablosuna (`sil_red`, `kayit_sil`) yazılır; parola yazılmaz. Silmeden sonra ekran o çekilişin varsayılan ödül listesine döner, sahneyi izleyen ekranlar da hazırlık ekranına geçer.

Parolanın kendisi depoda yoktur. Yalnız scrypt özeti `data\sifirlama.json` dosyasında durur; `data` klasörü depoya girmez. Sunucuda bir kez çalıştırın, parola sorulur:

```powershell
cd C:\LimakCekilisSahne
node .\scripts\sifirlama-parolasi.js
```

Komut süreç yeniden başlatılmadan geçerlidir. Parola tanımlı değilse `Kaydı sil` hiçbir şey silmez ve bu komutu söyler.

## Güncelleme

`npm run build` her `git pull` sonrasında şarttır. Derleme, sahne paketinin (`web\raffle.bundle.js`) son satırına kaynak dosyaların özetini yazar. Süreç her sayfa açılışında bu özeti diskteki kaynakla karşılaştırır; uyuşmazsa giriş sayfası yerine `Sahne dosyası güncel değil · npm run build` uyarısı çıkar ve süreç açılırken günlüğe uyarı yazar. `/api/saglik` yanıtındaki `paketGuncel` alanı da bunu gösterir. Eski paketle açılan sayfa girişte bozulduğu için bu kontrol vardır.

Bu sürüm `sahne_ankara` şemasını ister. Şema yoksa süreç açılmaz ve hangi şemanın eksik olduğunu yazar. Bu yüzden `git pull` sonrasında, süreci yeniden başlatmadan önce şema betiğini bir kez çalıştırın. Betik var olan tabloları silmez; İstanbul kaydı yerinde kalır. Ne yazacağını görmek için önce `node .\scripts\sema-kur.js --yazdir` çalıştırılabilir; bu komut veritabanına bağlanmaz.

```powershell
cd C:\LimakCekilisSahne
git pull
npm ci
npm run build
node .\scripts\yaz-kimlik.js
$env:PG_HOST = '10.6.228.154'
$env:PG_PORT = '5432'
$env:PG_DATABASE = 'cekilis-sahne'
$env:PG_ADMIN_USER = 'dev_admin'
$env:PG_ADMIN_PASSWORD = Read-Host 'dev_admin parolası'
node .\scripts\sema-kur.js
Remove-Item Env:PG_ADMIN_USER
Remove-Item Env:PG_ADMIN_PASSWORD
Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File C:\LimakCekilisSahne\scripts\durdur.ps1'
powershell -NoProfile -ExecutionPolicy Bypass -File C:\LimakCekilisSahne\scripts\baslat.ps1
```

`durdur.ps1` yalnız 4577 sürecini ve `baslat.ps1` döngüsünü kapatır. Yönetici onayı ister. Yalnız `node` kapatılırsa döngü üç saniye sonra aynı süreci yeniden açar.

`data` klasörünü silmeyin. `git clean` çalıştırmayın. `data\yayin-ozel.pem` yayın özel anahtarıdır. Yedekleyin. Depoya girmez. Bu sürümü açmak için sunucuda gerekmez; yeni bir kaynak imzası yazılacaksa gerekir.

İmzalı sürüm açılışta diskteki dosyalarla karşılaştırılır. Uyuşmazsa süreç açılmaz. Açıldıktan sonra:

```powershell
node .\scripts\kaynak-karsilastir.js --url https://app.limak.com.tr/cekilis-sahne/api/kaynak
```

Olay tablosu bir kez kurulur. `PG_ADMIN_USER` ve `PG_ADMIN_PASSWORD` yalnız bu komutun ortamına yazılır, dosyaya kaydedilmez. Rol zaten varsa `PG_PASSWORD` gerekmez.

```powershell
$env:PG_HOST = '10.6.228.154'
$env:PG_PORT = '5432'
$env:PG_DATABASE = 'cekilis-sahne'
$env:PG_ADMIN_USER = 'dev_admin'
$env:PG_ADMIN_PASSWORD = 'buraya-yazın'
node .\scripts\sema-kur.js
```

Bu betik `sahne.kullanici` tablosunu ve her çekiliş şeması için (`sahne`, `sahne_ankara`) `kayit`, `olay`, `yukleme` ve `sonuc` tablolarını kurar. Hepsi tek işlemde yazılır; bir adım hata verirse hiçbir değişiklik kalmaz. Yüklenen Excel ve hariç dosyası `yukleme` tablosuna, sonuç dosyasını oluşturan kayıt `sonuc` tablosuna, kilit, onay zinciri, başarılı giriş ve başarısız giriş denemesi `olay` tablosuna eklenir. Parola bu tabloya yazılmaz. Uygulama hesabı bu üç tabloda satır güncelleyemez ve silemez. Veritabanı yazısı zaman aşımına düşerse veya hata verirse çekiliş yine tamamlanır; o anki kayıt süreç belleğinde kalır.
