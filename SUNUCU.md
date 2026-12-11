# 10.6.112.97 üzerinde kurulum

Hedef adres `https://app.limak.com.tr/cekilis-sahne/` olacaktır. Bu kurulum mevcut `https://app.limak.com.tr/cekilis/` sitesini, onun 4545 portunu ve veritabanını kullanmaz. `docker compose down` çalıştırmayın. Mevcut kapsayıcıları durdurmayın.

Uygulama kendi sürecidir. Yalnız `127.0.0.1:4577` adresini dinler. IIS, gelen `/cekilis-sahne/` isteğinin ön ekini kesip bu porta bırakır. Personel listesi `data\depo.enc` dosyasında AES-256-GCM ile durur. Kurumun veritabanı motoruna bağlanmaz; böylece mevcut çekiliş veritabanına yazılmaz.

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

Depo özeldir. GitHub hesabınız bu depoyu okuyabilmelidir. Klon `C:\LimakCekilisSahne` klasörünün içine iner. Başka bir klasöre klonlayıp buraya kopyalamayın; sürüm etiketi git kaydından okunur.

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

## 4. Parolalar ve veri anahtarı

```powershell
New-Item -ItemType Directory -Force -Path C:\LimakCekilisSahne\data, C:\LimakCekilisSahne\logs | Out-Null
node .\scripts\olustur-gizli.js C:\LimakCekilisSahne\data
```

Ekrana beş parola bir kez yazılır: `YONETICI`, `OPERATOR`, `ONAYLAYAN`, `DENETCI`, `IZLEYICI`. Bunları parola kasasına koyun. Komut bunları depoya yazmaz. `data\users.json` yalnız tuzlu scrypt özetini, `data\kullanicilar.env` yalnız `DATA_KEY` değerini tutar.

Aynı komut ikinci kez çalışırsa yeni parola üretmez.

Unutulan bir parolayı yenilemek için, o kişinin kullanıcı adıyla:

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

## 5. Dosya izinleri

Windows kullanıcısı oluşturun. Bu kullanıcı Administrators grubuna eklenmez. Parolayı ekrandan parola kasasına alın.

```powershell
$win = -join ((48..57 + 65..90 + 97..122 | Get-Random -Count 24 | ForEach-Object { [char]$_ }))
net user cekilis-sahne $win /add
Write-Output $win
icacls C:\LimakCekilisSahne /inheritance:r /grant:r 'cekilis-sahne:(OI)(CI)RX' 'Administrators:(OI)(CI)F' 'SYSTEM:(OI)(CI)F'
icacls C:\LimakCekilisSahne\data /inheritance:r /grant:r 'cekilis-sahne:(OI)(CI)M' 'Administrators:(OI)(CI)F' 'SYSTEM:(OI)(CI)F'
icacls C:\LimakCekilisSahne\logs /inheritance:r /grant:r 'cekilis-sahne:(OI)(CI)M' 'Administrators:(OI)(CI)F' 'SYSTEM:(OI)(CI)F'
```

`data` klasörü IIS sitesinin fiziksel klasörü değildir. Site köküne sanal dizin olarak eklemeyin.

## 6. Süreci açılışta başlatın

```powershell
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -ExecutionPolicy Bypass -File C:\LimakCekilisSahne\scripts\baslat.ps1'
$trigger = New-ScheduledTaskTrigger -AtStartup
Register-ScheduledTask -TaskName 'LimakCekilisSahne' -Action $action -Trigger $trigger -User 'cekilis-sahne' -Password $win -RunLevel Limited
Start-ScheduledTask -TaskName 'LimakCekilisSahne'
```

`$win` bir önceki adımda üretilen Windows parolasıdır. Görev, mevcut site uygulama havuzunu değiştirmez.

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

Çekiliş anında sunucu `https://api.drand.sh` adresine 443 portundan çıkar. İsim gönderilmez. Güvenlik duvarı bu adresi keserse düğme rastgelelik kaynağına ulaşılamadığını söyler. Tören bilgisayarının tarayıcısı drand’a çıkmak zorunda değildir; turu sunucu okur.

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

## Güncelleme

```powershell
cd C:\LimakCekilisSahne
git pull
npm ci
npm run build
node .\scripts\yaz-kimlik.js
Stop-ScheduledTask -TaskName 'LimakCekilisSahne'
Start-ScheduledTask -TaskName 'LimakCekilisSahne'
```

`data` klasörünü silmeyin. `git clean` çalıştırmayın.
