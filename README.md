# Limak One çekiliş sahnesi

Kurum içi tören uygulaması. Genel prova sitesinden ve `app.limak.com.tr/cekilis` yayınından ayrıdır. Kaynak kodu herkese açıktır. Veritabanı parolası, uygulama parolaları ve `data\yayin-ozel.pem` bu depoda yoktur.

Kazananı `public-draw.js` içindeki `winnersFromBeacon` seçer. Ekrandaki algoritma etiketi bu dosyadaki sürümle aynı kaynaktan gelir.

İki çekiliş vardır: İstanbul ve Ankara. Girişte hangisinin yapılacağı seçilir; her çekilişin kaydı veritabanında ayrı şemadadır (`sahne`, `sahne_ankara`). Ödül listeleri `cekilisler.js` içindedir.

- Tören günü ve sunucu komutları: `SUNUCU.md`
- Aynı Excel ile kendi bilgisayarında denetleme: `web/kilavuz.html`

```powershell
npm ci
npm test
npm run build
```

Çalışan süreç `data\veritabani.env` içindeki `appuser_cekilis` bağlantısını kullanır. Şema ve parolalar `SUNUCU.md` içindedir.

Yerel adres `http://127.0.0.1:4577/`. Sunucuda IIS yolu `/cekilis-sahne/` olur.
