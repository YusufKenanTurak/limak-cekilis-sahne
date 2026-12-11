# Limak One çekiliş sahnesi

Kurum içi tören uygulaması. Genel prova sitesinden ve `app.limak.com.tr/cekilis` yayınından ayrıdır.

Kazananı `public-draw.js` içindeki `winnersFromBeacon` seçer. Ekrandaki algoritma etiketi bu dosyadaki sürümle aynı kaynaktan gelir.

- Tören günü ve sunucu komutları: `SUNUCU.md`
- Aynı Excel ile kendi bilgisayarında denetleme: `KILAVUZ.md`

```powershell
npm ci
npm test
npm run build
node .\scripts\olustur-gizli.js .\data
npm start
```

Yerel adres `http://127.0.0.1:4577/`. Sunucuda IIS yolu `/cekilis-sahne/` olur.
