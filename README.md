# Ruang Uang

Aplikasi pencatatan keuangan pribadi, mobile-first (iPhone), PWA, tanpa framework.
Semua nominal uang disimpan dan dihitung sebagai bilangan bulat Rupiah (BIGINT), bukan floating-point.

**Responsif:** di bawah ~900px memakai layout mobile/PWA (shell 520px, bottom nav, FAB, sheet dari bawah); di layar ≥900px berubah jadi **website desktop** — lima menu yang sama berpindah ke top navigation, panel aplikasi terang mengambang di atas kanvas gelap, konten multi-kolom (4 kartu ringkasan, dua kolom, grid), tombol `Tambah`, dan sheet menjadi modal tengah. Tidak ada menu baru; `data-nav` lima menu tetap sama.

## Menjalankan

Butuh Node.js 18+.

```bat
start.bat
```

Atau:

```bat
node server.cjs
```

Buka `http://localhost:4173`. Jangan membuka `index.html` lewat `file://` karena login lokal memakai Web Crypto (atau fallback JS) yang hanya dijalankan di `localhost`/HTTPS.

Secara default aplikasi berada di **mode pribadi**: langsung dibuka tanpa halaman login, lalu wallet pertama ditawarkan otomatis. Tidak ada data contoh/dummy. Cara mengaktifkan login kembali ada di bagian **Mode pribadi**.

## Wallet, Kantong, dan Kartu Kredit

Menu **Uang** punya tiga tab:

- **Wallet** menyimpan uang yang benar-benar ada: rekening bank, dompet tunai, atau e-wallet. Saldo wallet dihitung dari ledger transaksi dan totalnya adalah total kas.
- **Kantong** menyimpan rencana dana masa depan seperti dana darurat atau tabungan berikutnya. **Isi kantong** memindahkan sebagian dana tersedia dari wallet ke kantong. Ini bukan pemasukan/pengeluaran dan tidak mengubah total kas.
- **Kartu** mencatat kartu kredit sebagai kewajiban, bukan dompet. **Belanja kartu** menambah tagihan tanpa mengurangi kas; **refund** mengurangi tagihan; **bayar tagihan** mengurangi kas wallet dan tagihan sekaligus. Limit tersedia = limit kartu - tagihan berjalan - sisa pokok cicilan yang belum dibayar.

Di detail wallet ada **Sesuaikan saldo**. Pilih **Set saldo baru**, **Tambah saldo**, atau **Kurangi saldo**; aplikasi menyimpan selisihnya sebagai transaksi `adjustment_in` / `adjustment_out`. Penyesuaian ini **hanya mengubah saldo wallet** dan tidak dihitung sebagai pemasukan atau pengeluaran, sehingga laporan arus kas, kategori, dan grafik pemasukan/pengeluaran tidak terpengaruh. Penyesuaian bisa diedit dan dihapus seperti transaksi lain; saldo dihitung ulang dari ledger.

Fitur **cicilan** memungkinkan pembelian baru atau konversi belanja kartu yang sudah ada menjadi angsuran. Tagihan reguler hanya menampung angsuran bulan berjalan yang belum dibayar; sisa pokok cicilan mengurangi limit tersedia. Pembayaran angsuran mengurangi kas wallet dan menandai angsuran sesuai jadwal. Selisih pembulatan dirata ke angsuran terakhir. Cicilan yang sudah punya pembayaran tidak bisa diubah/dibatalkan secara bebas.

**Bunga cicilan berbasis persen.** Input bunga/admin memakai persen dari total belanja (`% dari total belanja`, bukan nominal Rupiah), boleh desimal (mis. `2,5`), maksimal `100`. Angsuran per bulan dihitung otomatis dari `(pokok + bunga) ÷ tenor` tetapi tetap bisa diedit manual; sisa pembulatan selalu masuk ke angsuran terakhir dan angsuran terakhir harus > 0. Uang tetap BIGINT-only tanpa floating-point: rate disimpan sebagai integer basis points (`fee_rate_bps`, `10000` = `100%`, `500` = `5%`), bunga = `round(pokok × bps ÷ 10.000)`, dan `fee_amount` (Rupiah) tetap disimpan untuk rumus & kompatibilitas data lama. Data cicilan lama yang hanya punya `fee_amount` tetap terbaca; `fee_rate_bps` di-backfill otomatis (IndexedDB v5; Supabase `alter table ... add column fee_rate_bps`). Kolom CSV `fee_rate_bps` ikut diekspor.

Menarik dana dari kantong mengembalikannya menjadi dana tersedia di wallet. Dana yang sudah dialokasikan tidak bisa dipakai untuk pengeluaran, transfer, utang, piutang, atau investasi sampai ditarik kembali.

## Mode pribadi (default)

`FILE_AUTH_ENABLED = false` di `js/config.js` membuat aplikasi langsung dibuka tanpa halaman login. Profil lokal bernama **Pengguna** dibuat otomatis di IndexedDB, menu **Keluar** disembunyikan, dan wallet pertama langsung ditawarkan saat pertama kali dipakai.

Kredensial Supabase yang sudah diisi tetap disimpan, tetapi tidak dipakai selama login dinonaktifkan (RLS Supabase memerlukan sesi login). Saat mau publish dan mengaktifkan login kembali:

1. Set `FILE_AUTH_ENABLED = true` di `js/config.js`.
2. Muat ulang aplikasi. Halaman login muncul kembali.
3. Jika `SUPABASE_URL` dan `SUPABASE_ANON_KEY` terisi, `MODE` otomatis kembali ke `supabase`.

Untuk pengujian sesaat tanpa mengubah file, tambahkan `?auth=1` pada URL. Tambahkan `?local=1` jika ingin memaksa mode lokal walaupun kredensial Supabase terisi.

## Di iPhone tanpa build (PWA)

Aplikasi ini sudah bisa dipakai dari iPhone:

1. Jalankan server di komputer, lalu buka `http://<IP-komputer>:4173` di Safari (komputer dan iPhone harus satu Wi-Fi).
2. Tekan **Bagikan → Tambahkan ke Layar Utama**.
3. Buka ikon **Ruang Uang** seperti aplikasi biasa.

Catatan: cara di atas hanya untuk akses dari komputer yang menyala. Supaya aplikasi tetap bisa dibuka walaupun PC/desktop dimatikan, deploy file statisnya ke Vercel/Netlify seperti di bagian **Deploy PWA ke internet**. Jalur ini tidak butuh Mac.

## Deploy PWA ke internet (Vercel / Netlify)

Ini solusi ketika build native iOS tidak memungkinkan (misalnya Mac tidak support Xcode versi terbaru). Aplikasi tetap berupa PWA, tetapi file-nya disimpan di hosting. Jadi:

- PC/desktop boleh dimatikan.
- Buka lewat URL `https://...` dari iPhone/Android/laptop mana saja.
- Tidak ada server Node di produksi; yang di-upload hanyalah folder statis `www/`.
- HTTPS wajib agar service worker dan **Add to Home Screen** berfungsi.

### 1. Pahami dulu mode datanya

| Mode | Setelah deploy | Kelebihan | Kekurangan |
|---|---|---|---|
| **Mode pribadi** (`FILE_AUTH_ENABLED = false`) | Data tersimpan di IndexedDB perangkat masing-masing | Langsung dipakai tanpa login, bisa offline setelah load pertama | Tidak sinkron antarperangkat; hapus data situs = data hilang |
| **Mode Supabase** (`FILE_AUTH_ENABLED = true`) | Data tersimpan di cloud Supabase | Sinkron lintas perangkat, ada RLS, lebih aman untuk backup | Perlu login dan internet untuk transaksi |

Rekomendasi untuk pemakaian serius: **aktifkan login + Supabase**. Kalau hanya dipakai satu iPhone dan rajin ekspor CSV, mode pribadi sudah cukup.

### 2. Siapkan build statis

Di komputer mana saja (Windows boleh):

```bash
npm install
npm run vendor:supabase
npm test
npm run build:pwa
```

Outputnya adalah folder `www/` berisi `index.html`, `manifest.json`, `sw.js`, `assets/`, dan `js/`.

**Yang di-deploy adalah folder `www/`, bukan folder proyek.** Jangan meng-upload `node_modules/`, `server.cjs`, `tests/`, `supabase/`, atau `ios/`.

Config siap pakai sudah disediakan:

- `vercel.json` → build command `npm run build:pwa`, output directory `www`
- `netlify.toml` → command `npm run build:pwa`, publish `www`

Keduanya juga mengatur `sw.js` agar tidak di-cache browser (`no-cache`) dan boleh mengontrol seluruh origin (`Service-Worker-Allowed: /`). Ini penting supaya update aplikasi terdeteksi.

### 3. Deploy via Vercel

1. Buat akun di <https://vercel.com>.
2. Simpan proyek ke Git (GitHub/GitLab/Bitbucket). Kalau belum punya repo:

   ```bash
   git init
   git add .
   git commit -m "Initial PWA deploy"
   ```

   Lalu buat repo kosong di GitHub dan:

   ```bash
   git remote add origin https://github.com/<USER>/<REPO>.git
   git branch -M main
   git push -u origin main
   ```

3. Di Vercel, klik **Add New → Project**, pilih repo tersebut.
4. Pastikan `vercel.json` ikut ter-commit dan ter-push. File ini memaksa:
   - **Framework Preset**: `Other` (`"framework": null`)
   - **Build Command**: `npm run build:pwa`
   - **Output Directory**: `www`
   - **Install Command**: `npm install`

   Cek juga di dashboard **Project Settings → Build and Deployment** agar tidak ada override lama. Kalau sudah pernah deploy dengan setting lain, klik **Redeploy** setelah push.
5. Klik **Deploy**.
6. Setelah selesai, buka **URL dasar** yang diberikan, misalnya `https://ruang-uang.vercel.app`.

Aplikasi memakai routing hash (`#home`, `#transactions`, `#pockets`, `#investments`, `#profile`), **bukan** path seperti `/dashboard` atau `/home`. Route `#pockets` adalah menu **Uang**; alamat lama tetap kompatibel. Kalau mengunjungi `https://domain.vercel.app/dashboard`, Vercel akan mengembalikan 404. Buka URL dasar lalu pilih menu di navigasi bawah.

Tidak perlu environment variable. `SUPABASE_URL` dan `SUPABASE_ANON_KEY` memang nilai publik (anon/publishable key) dan sudah ada di `js/config.js`. **Jangan pernah memasukkan service_role key.**

### 4. Deploy via Netlify

#### Cara cepat (tanpa Git)

1. Jalankan `npm run build:pwa`.
2. Buka <https://app.netlify.com/drop>.
3. Tarik (drag) folder `www/` ke halaman tersebut.
4. Netlify langsung memberi URL, misalnya `https://random-name.netlify.app`.

Catatan: cara cepat ini tidak otomatis rebuild saat kode berubah. Untuk update, build ulang lalu tarik folder `www/` lagi.

#### Cara rapi (dengan Git / auto deploy)

1. Push kode ke GitHub seperti di langkah Vercel.
2. Di Netlify, klik **Add new site → Import an existing project**.
3. Pilih repo, lalu biarkan `netlify.toml` yang mengatur:
   - **Build command**: `npm run build:pwa`
   - **Publish directory**: `www`
4. Klik **Deploy site**.
5. Ganti nama site di **Site settings → Change site name** agar URL mudah diingat.

### 5. Konfigurasi Supabase untuk PWA yang sudah online

Lakukan ini jika memakai login/cloud.

1. Di Supabase SQL Editor, jalankan **berurutan**:

   ```text
   supabase/schema.sql
   supabase/policies.sql
   supabase/functions.sql
   supabase/fix-permissions.sql
   supabase/fix-transactions.sql
   ```

   `fix-permissions.sql` memberi grant tabel ke role `authenticated`. Tanpa ini, Supabase bisa mengembalikan **permission denied for table profiles** walaupun policy RLS sudah benar. `fix-transactions.sql` membereskan constraint bentuk transaksi (error `23514` pada transaksi non-kartu). Keduanya aman dijalankan ulang.

2. Di `js/config.js`, pastikan:

   ```javascript
   export const SUPABASE_URL = 'https://<PROJECT>.supabase.co';
   export const SUPABASE_ANON_KEY = '<anon/publishable key>';
   const FILE_AUTH_ENABLED = true;
   ```

   Kalau `FILE_AUTH_ENABLED = false`, deployment tetap memakai mode pribadi walaupun kredensial Supabase terisi.

3. Di Supabase Dashboard → **Authentication → URL Configuration**:
   - **Site URL**: `https://<NAMA>.vercel.app` atau `https://<NAMA>.netlify.app`
   - **Redirect URLs**, tambahkan semua yang dipakai:

     ```text
     http://localhost:4173/**
     https://<NAMA>.vercel.app/**
     https://<NAMA>.netlify.app/**
     capacitor://localhost/**
     ```

   Baris `capacitor://localhost/**` hanya perlu kalau nanti tetap ingin build native. `localhost` dipertahankan untuk develop.

4. Jika email confirmation aktif, cek kuota email. SMTP bawaan Supabase hanya **2 email/jam** dan hanya ke anggota organization. Pakai **custom SMTP** di **Authentication → Emails → SMTP Settings**, atau matikan **Confirm email** untuk testing lokal.

5. Build ulang dan deploy ulang setelah mengubah `js/config.js`:

   ```bash
   npm run build:pwa
   git add .
   git commit -m "Enable Supabase auth"
   git push
   ```

   Vercel/Netlify akan otomatis deploy ulang.

### 6. Install ke iPhone / Android

#### iPhone (Safari)

1. Buka URL HTTPS deployment di Safari.
2. Tekan tombol **Bagikan** (kotak dengan panah atas).
3. Pilih **Tambahkan ke Layar Utama**.
4. Buka ikon **Ruang Uang** seperti aplikasi biasa.

#### Android (Chrome)

1. Buka URL HTTPS deployment di Chrome.
2. Tekan menu ⋮ → **Install app** / **Tambahkan ke layar utama**.
3. Buka dari home screen.

Setelah dibuka pertama kali, service worker menyimpan shell aplikasi. UI bisa tampil walaupun internet mati. Untuk mode Supabase, transaksi tetap memerlukan internet; untuk mode pribadi, transaksi bisa tetap dibuat offline.

### 7. Cara cek service worker aktif

- Chrome Desktop: buka URL deployment → **DevTools → Application → Service Workers**. Status harus **Activated and running**.
- iPhone: hubungkan ke Mac, Safari → **Develop → <iPhone> → Ruang Uang → Storage/Service Workers**.

Kalau service worker tidak aktif, cek:
- URL harus `https://`, bukan `http://` (kecuali `localhost`).
- `sw.js` harus bisa dibuka langsung di browser dan berisi `200 OK`.
- Header `Service-Worker-Allowed: /` harus ada (sudah di `vercel.json` / `netlify.toml`).

### 8. Alur update setelah deploy

Setiap kali mengubah HTML/CSS/JS:

```bash
npm test
npm run build:pwa
```

Lalu:

- Vercel/Netlify otomatis deploy jika memakai Git.
- Untuk Netlify Drop, tarik ulang folder `www/`.

Kalau UI lama masih muncul:

1. Naikkan versi cache di baris pertama `sw.js`, misalnya `ruang-uang-v11` → `ruang-uang-v12`.
2. Deploy ulang.
3. Di browser, lakukan hard reload atau hapus app dari home screen lalu tambahkan lagi.

Langkah ini wajib karena file `js/` dan `assets/` tidak memakai nama file ber-hash; tanpa ganti versi cache, browser bisa memakai file lama.

### 9. Error umum saat deploy PWA

| Gejala | Penyebab | Solusi |
|---|---|---|
| Muncul teks **“Tidak ditemukan”** | Vercel masih menjalankan `server.cjs`, bukan static `www/` | Pastikan `vercel.json` ter-push, Framework Preset `Other`, Output `www`, lalu Redeploy |
| 404 setelah deploy | Output directory salah | Harus `www`, bukan root proyek |
| 404 saat membuka `/dashboard` atau `/home` | Aplikasi memakai routing hash, bukan path | Buka URL dasar lalu klik menu bawah (`#home`, dll.) |
| Halaman putih | `www/index.html` tidak ikut ter-upload | Jalankan `npm run build:pwa`, cek isi `www/` |
| Service worker tidak aktif | Bukan HTTPS / `sw.js` ter-blokir | Pakai URL HTTPS, cek header `Service-Worker-Allowed` |
| UI lama terus muncul | Cache lama | Naikkan `CACHE` di `sw.js`, deploy ulang, hard reload |
| Tidak ada menu Install di Android | Belum HTTPS atau SW belum aktif | Cek DevTools → Application → Service Workers |
| `permission denied for table profiles` / tabel lain | Role `authenticated` belum punya grant tabel | Jalankan `supabase/fix-permissions.sql` di SQL Editor, lalu muat ulang |
| `sb.from(...).select(...).catch is not a function` | Klien Supabase v2 returns thenable, bukan Promise | Sudah diperbaiki di `js/db.js` dengan `try/catch`; tarik update lalu deploy ulang |
| `Failed to fetch` saat daftar/login | Origin belum diizinkan Supabase | Tambahkan domain deployment ke Redirect URLs |
| Link verifikasi email kembali ke localhost | Site URL Supabase belum diganti | Set Site URL ke domain deployment |
| `email rate limit exceeded` | SMTP bawaan Supabase | Custom SMTP atau matikan Confirm email untuk testing |
| Data tidak sinkron ke HP lain | Login masih mati / `?local=1` masih aktif | Set `FILE_AUTH_ENABLED = true`, hapus flag `local` |
| Build gagal di Vercel karena `libpg-query` | Dependency test native tidak terpasang | Hapus `libpg-query` dari `devDependencies` atau pastikan install command berjalan; build PWA sendiri hanya butuh Node bawaan |
| Asset CSS/JS tidak berubah setelah deploy | HTTP cache / SW cache | Hard reload + naikkan versi `CACHE` |

### 10. Checklist sebelum publikasi

- [ ] `npm test` lulus
- [ ] `npm run build:pwa` berhasil dan `www/index.html` ada
- [ ] Deploy memakai **Output/Publish directory = `www`**
- [ ] URL deployment ber-HTTPS
- [ ] Service worker status **activated**
- [ ] `manifest.json` dan ikon 192/512 bisa dibuka
- [ ] `FILE_AUTH_ENABLED` sudah sesuai kebutuhan
- [ ] Supabase SQL `schema.sql` → `policies.sql` → `functions.sql` → `fix-permissions.sql` → `fix-transactions.sql` sudah dijalankan
- [ ] Site URL dan Redirect URLs Supabase sudah memakai domain deployment
- [ ] Tidak ada error di browser console
- [ ] Transaksi inti + ekspor CSV sudah diuji dari HP
- [ ] Fitur cicilan (belanja baru/konversi, pembayaran angsuran, limit, net worth) sudah diuji
- [ ] Versi cache `sw.js` sudah dinaikkan jika ada perubahan aset

## Test

```bat
npm test
node tests/browser-smoke.mjs
node tests/browser-full.mjs
node tests/browser-native-fallback.mjs
node tests/browser-private-mode.mjs
```

`npm test` menguji logika finansial murni, kompatibilitas PBKDF2, dan sintaks semua file SQL/PL/pgSQL dengan parser Postgres asli. Test browser memakai Playwright + Microsoft Edge yang sudah terpasang (`playwright` hanya dependency development). `browser-native-fallback.mjs` menyimulasikan WKWebView tanpa `crypto.subtle`.

## Tutorial lengkap native iOS (Capacitor 8)

Kode web yang sama dapat dibungkus menjadi aplikasi iOS asli. Konfigurasi, dependency, dan script sudah disiapkan. **Build `.ipa` wajib dilakukan di Mac** karena Xcode hanya tersedia di macOS. Windows hanya bisa menyiapkan source/bundle, bukan menghasilkan aplikasi iOS.

### 1. Prasyarat

| Kebutuhan | Versi / catatan |
|---|---|
| macOS | Mesin Mac fisik atau lingkungan macOS yang legal |
| Xcode | **26.0+** (Capacitor 8 mensyaratkan ini) |
| Command Line Tools | `xcode-select --install` |
| CocoaPods | `brew install cocoapods` atau `sudo gem install cocoapods` |
| Node.js | 18+ |
| iOS | Minimal **iOS 15** |
| Apple ID | Gratis cukup untuk simulator; untuk perangkat/App Store butuh Apple Developer Program |

Cek sebelum mulai:

```bash
node -v
npm -v
xcodebuild -version
pod --version
```

Kalau `pod` belum ada:

```bash
brew install cocoapods
pod repo update
```

### 2. Setup pertama kali

Di Mac, dari folder proyek:

```bash
cd /path/ke/finance-app
npm install
npm run vendor:supabase
npx cap doctor
npm run build:ios
npm run ios:add
npm run ios:open
```

Penjelasan:

- `npm install` memasang Capacitor, Supabase JS, Playwright, dan dependency lain.
- `npm run vendor:supabase` menyalin klien Supabase ke `assets/js/supabase.js` agar tidak bergantung CDN saat runtime. Aman dijalankan ulang.
- `npx cap doctor` memeriksa apakah Xcode, CocoaPods, dan Capacitor sudah siap.
- `npm run build:ios` membuat folder `www/` berisi **hanya aset aplikasi** (`index.html`, `manifest.json`, `sw.js`, `assets/`, `js/`). File `node_modules/`, `tests/`, `supabase/`, dan `server.cjs` sengaja tidak ikut.
- `npm run ios:add` membuat folder `ios/` dan proyek Xcode. **Jalankan hanya sekali.**
- `npm run ios:open` membuka `ios/App/App.xcworkspace`.

> Selalu buka `App.xcworkspace`, **bukan** `App.xcodeproj`. Kalau salah membuka `.xcodeproj`, CocoaPods tidak akan terhubung dan build bisa gagal.

Kalau folder `ios/` sudah ada, jangan jalankan `ios:add` lagi. Gunakan `ios:sync`.

### 3. Alur develop harian

Setiap kali mengubah HTML/CSS/JS:

```bash
npm run ios:sync
npm run ios:open
```

`ios:sync` melakukan:

```text
build:ios  →  cap sync ios  →  menyalin www/ ke ios/App/App/public/
```

**Jangan pernah mengedit langsung file di `ios/App/App/public/`**, karena folder itu akan ditimpa oleh `cap sync`. Edit selalu di file sumber di root proyek, lalu jalankan `ios:sync`.

#### Opsi live reload saat develop

Jika ingin perubahan langsung terlihat tanpa sync berulang:

1. Jalankan server di Mac:

   ```bash
   npm start
   ```

2. Cari IP Mac, misalnya `192.168.1.10`.
3. Tambahkan sementara ke `capacitor.config.json`:

   ```json
   "server": {
     "url": "http://192.168.1.10:4173",
     "cleartext": true
   }
   ```

4. Jalankan `npm run ios:sync`, lalu Run di Xcode.

Sebelum rilis, **hapus** `"url"` dan `"cleartext"` lalu jalankan `npm run ios:sync` lagi. `cleartext: true` hanya untuk development dan tidak boleh ikut ke App Store.

Catatan: di `http://` LAN, `crypto.subtle` tidak tersedia, tetapi `js/pbkdf2.js` otomatis dipakai sehingga login lokal tetap berfungsi. Untuk Supabase, origin IP LAN harus ditambahkan ke daftar origin yang diizinkan.

### 4. Konfigurasi Xcode

Buka `ios/App/App.xcworkspace`, lalu:

1. Pilih target **App** → tab **General**.
   - **Display Name**: `Ruang Uang`
   - **Bundle Identifier**: `com.ruanguang.app` (harus unik di App Store Connect)
   - **Deployment Target**: `iOS 15.0` atau lebih tinggi
   - **Devices**: `iPhone`
2. Tab **Signing & Capabilities**.
   - Centang **Automatically manage signing**.
   - Pilih **Team** (Apple ID kamu).
   - Jika bundle ID bentrok, ganti dengan identifier lain, lalu jalankan `npm run ios:sync`.
3. Ganti ikon aplikasi.
   - Buka `ios/App/App/Assets.xcassets/AppIcon.appiconset`.
   - Hapus icon placeholder.
   - Masukkan `assets/icons/icon-1024-appstore.png` sebagai `AppIcon` 1024×1024.
   - File ini sudah **opaque / tanpa alpha**, sesuai requirement App Store. Jangan pakai `icon-1024.png` yang masih punya transparansi di sudut.
4. Opsional: ganti splash screen di `Assets.xcassets/Splash.imageset`.

### 5. Menjalankan aplikasi

#### Simulator

1. Pilih simulator iPhone, misalnya **iPhone 16**.
2. Tekan **Run** (`Cmd + R`).
3. Tunggu WKWebView selesai memuat `index.html`.

#### Perangkat fisik

1. Hubungkan iPhone via USB, lalu pilih **Trust This Computer** di perangkat.
2. Pilih nama perangkat di Xcode toolbar.
3. Set **Team** di Signing & Capabilities.
4. Tekan **Run**.

Dengan Apple ID gratis, aplikasi hanya bisa dipasang beberapa hari. Untuk pemakaian/jalur App Store, gunakan Apple Developer Program.

#### Debug console

1. Di Mac, buka **Safari → Settings → Advanced → centang “Show Develop menu in menu bar”**.
2. Saat app berjalan, buka **Develop → <iPhone/Simulator> → Ruang Uang**.
3. Panel Web Inspector menampilkan console, network, dan storage seperti DevTools browser.

Ini cara paling cepat untuk melihat error JavaScript di WKWebView.

### 6. Error umum dan solusinya

| Gejala | Penyebab | Solusi |
|---|---|---|
| `cap: command not found` | dependency belum terpasang | `npm install`, atau pakai `npx cap ...` |
| `CocoaPods not installed` | pod belum ada | `brew install cocoapods && pod repo update` |
| `pod install` gagal | pod lama / cache rusak | `cd ios/App && pod install --repo-update` |
| `Signing requires a development team` | Team belum dipilih | Signing & Capabilities → pilih Team |
| `No matching provisioning profile` | bundle ID bentrok / signing kacau | ganti Bundle ID, centang automatic signing, hapus Derived Data |
| Layar putih / blank | `www/` belum tersalin | `npm run ios:sync`, cek `ios/App/App/public/index.html` ada |
| UI lama masih muncul | bundle lama | `npm run ios:sync`, Clean Build Folder, hapus app dari simulator |
| `Failed to fetch` saat daftar/login | Supabase belum mengizinkan origin | tambahkan `capacitor://localhost` di Supabase Authentication → URL Configuration |
| `email rate limit exceeded` | kuota email SMTP bawaan habis | tunggu ±1 jam, pasang custom SMTP, atau matikan Confirm email untuk testing |
| Input tertutup keyboard | safe area belum terpakai | pastikan `viewport-fit=cover` di `index.html` dan `contentInset: never` di config |
| `Could not find developer disk image` | Xcode tidak mendukung iOS perangkat | update Xcode atau pakai simulator yang kompatibel |
| Upload App Store ditolak karena icon | icon punya alpha / bukan 1024 | pakai `icon-1024-appstore.png` |
| Error setelah ganti Bundle ID | file native belum tersinkron | `npm run ios:sync`, lalu `cd ios/App && pod install` |

Bersihkan Derived Data jika build aneh:

```bash
rm -rf ~/Library/Developer/Xcode/DerivedData
```

Lalu buka ulang `.xcworkspace`.

### 7. Data, auth, dan Supabase di iOS

- Aplikasi native memuat web lewat `capacitor://localhost` (secure context).
- Service worker **sengaja tidak didaftarkan** pada skema `capacitor://`, karena aset sudah ikut di bundle. Tidak perlu khawatir soal cache service worker di native.
- Jika `crypto.subtle` tidak tersedia pada WKWebView tertentu, `js/pbkdf2.js` otomatis dipakai dengan iterasi yang sama, sehingga akun lama tetap bisa masuk.
- Mode pribadi default menyimpan data di IndexedDB WKWebView. **Menghapus aplikasi = data hilang.** Ekspor CSV secara berkala dari halaman Profil.
- Jika login diaktifkan dan Supabase dipakai, tambahkan `capacitor://localhost` ke daftar origin Supabase. RLS dan RPC `apply_financial_changes` tetap berlaku seperti di web.

### 8. Rilis ke App Store

1. Pastikan semuanya lulus:

   ```bash
   npm test
   node tests/browser-smoke.mjs
   node tests/browser-full.mjs
   node tests/browser-native-fallback.mjs
   node tests/browser-private-mode.mjs
   npm run ios:sync
   npx cap doctor
   ```

2. Cek di Safari Web Inspector: tidak ada error console.
3. Naikkan versi di `js/config.js` (`APP_VERSION`) dan **Build number** di Xcode target General.
4. Pastikan icon App Store memakai `icon-1024-appstore.png`.
5. Di Xcode: **Product → Scheme → Edit Scheme → Run → Build Configuration = Release**.
6. Pilih **Any iOS Device (arm64)**, lalu **Product → Archive**.
7. **Organizer → Distribute App → App Store Connect → Upload**.
8. Di App Store Connect, buat app record dengan Bundle ID yang sama, isi deskripsi, screenshot, dan kebijakan privasi.

Akun Developer berbayar diperlukan untuk upload dan distribusi.

### 9. Checklist sebelum Archive

- [ ] `npm run ios:sync` sudah dijalankan setelah perubahan terakhir
- [ ] `ios/App/App/public/index.html` ada dan berisi build terbaru
- [ ] Tidak ada `server.url` / `cleartext` di config untuk rilis
- [ ] Bundle ID unik dan Team sudah dipilih
- [ ] Icon 1024×1024 opaque sudah terpasang
- [ ] Deployment target iOS 15+
- [ ] Supabase origin `capacitor://localhost` terdaftar (jika login aktif)
- [ ] Tidak ada error di Safari Web Inspector
- [ ] Ekspor CSV dan transaksi inti sudah diuji di perangkat

## Mode lokal vs Supabase

Secara default aplikasi berjalan lokal: IndexedDB + login PBKDF2-SHA256. Data tersimpan permanen di perangkat/browser.

Untuk memakai Supabase:

1. Buat project Supabase, lalu jalankan berurutan di SQL Editor:
   `supabase/schema.sql`, `supabase/policies.sql`, `supabase/functions.sql`, `supabase/fix-permissions.sql`, `supabase/fix-transactions.sql`.
   `fix-permissions.sql` mencegah error **permission denied for table profiles**; `fix-transactions.sql` merapikan constraint transaksi.
   Untuk database yang sudah pernah memakai versi sebelumnya, jalankan ulang kelima file dengan urutan yang sama. Migrasi bersifat idempotent dan akan menambahkan tabel `credit_cards`, tabel `card_installments`, tabel `card_installment_entries`, serta kolom `credit_card_id` pada transaksi.
   Jika muncul `23514: check constraint "transactions_card_shape_check" ... is violated`, jalankan `supabase/fix-transactions.sql`. File itu menormalkan baris non-kartu yang masih menyimpan `credit_card_id`, lalu memasang ulang constraint sebagai `NOT VALID` (baris baru tetap dicek) dan menambahkan tipe `adjustment_in` / `adjustment_out`.
2. Isi `SUPABASE_URL` dan `SUPABASE_ANON_KEY` di `js/config.js` dengan **anon/public key** atau **publishable key** (jangan pernah service_role key).
3. Di Supabase Dashboard → **Authentication → URL Configuration**, tambahkan origin yang dipakai ke **Redirect URLs**/Allow List: `http://localhost:4173`, `http://<IP-LAN>:4173`, domain deployment (`https://<NAMA>.vercel.app` / `https://<NAMA>.netlify.app`), dan `capacitor://localhost` jika sudah jadi app iOS. Tanpa ini, browser bisa menampilkan **Failed to fetch**.
4. Muat ulang aplikasi. `MODE` akan otomatis berubah ke `supabase`. Klien Supabase sudah dibundel di `assets/js/supabase.js` (tidak bergantung CDN/esm.sh saat runtime). `npm run vendor:supabase` memperbarui bundel tersebut dari `@supabase/supabase-js` yang terpasang.
5. Registrasi/login sekarang memakai Supabase Auth; setiap tabel dilindungi RLS dan seluruh perubahan finansial dikirim lewat RPC `apply_financial_changes` secara atomik, lalu saldo wallet dihitung ulang dari ledger di database. Tabel `savings_goals` dan `goal_allocations` menyimpan kantong tanpa mencampurnya ke ledger kas. Tabel `credit_cards` menyimpan kartu kredit secara terpisah dari wallet; transaksi `card_charge`, `card_refund`, dan `card_payment` menyimpan pergerakan tagihan kartu di ledger yang sama. Tabel `card_installments` dan `card_installment_entries` menyimpan skema dan pembayaran cicilan, sedangkan transaksi `card_installment_charge` serta `card_installment_payment` menjadi bagian ledger tagihan.
6. Jika email confirmation aktif, setelah daftar user harus membuka email verifikasi dulu sebelum bisa masuk. Pesan ini akan ditampilkan aplikasi, bukan error.

### Email rate limit exceeded

Supabase SMTP bawaan hanya mengirim **2 email per jam untuk seluruh project**, dan hanya ke alamat email anggota organization. Jika kuota habis:

- Tunggu sekitar 1 jam, atau
- Pasang **custom SMTP** di **Authentication → Emails → SMTP Settings** (Resend, SES, SendGrid, dll), lalu naikkan kuota di **Authentication → Rate Limits**, atau
- Untuk pengujian lokal, matikan **Confirm email** di **Authentication → Providers → Email**. Aktifkan kembali sebelum produksi.

Aplikasi menerjemahkan error ini menjadi pesan yang menjelaskan penyebabnya.

## Struktur

- `js/finance.js` — perhitungan saldo, utang/piutang, investasi, analitik (murni, bisa di-test).
- `js/db.js` — adapter IndexedDB dan Supabase.
- `js/auth.js` — autentikasi lokal/Supabase.
- `js/pbkdf2.js` — fallback PBKDF2 murni JS untuk WKWebView tanpa Web Crypto.
- `assets/js/supabase.js` — klien Supabase JS yang dibundel lokal (bukan CDN).
- `js/forms.js`, `js/investment-forms.js` — form dan validasi.
- `js/pages/` — perender tiap halaman.
- `js/app.js` — sesi, routing, aksi global, PWA.
- `capacitor.config.json`, `build-ios.cjs`, `www/` — konfigurasi dan bundle aplikasi iOS/PWA.
- `vercel.json`, `.vercelignore`, `netlify.toml` — konfigurasi deploy PWA statis ke Vercel/Netlify.
- `vendor-supabase.cjs` — menyalin klien Supabase ke `assets/js/supabase.js`.
- `assets/icons/icon-1024-appstore.png` — ikon opaque 1024×1024 untuk App Store.
- `supabase/` — migrasi SQL lengkap.

## Aturan finansial

- Transfer = satu baris ledger yang mengurangi wallet sumber dan menambah wallet tujuan; total kas tidak berubah.
- Utang, piutang, dan investasi tercatat sebagai jenis transaksi tersendiri, bukan pemasukan/pengeluaran konsumtif.
- Saldo wallet selalu dihitung ulang dari seluruh ledger transaksi, bukan angka yang disjointi manual. Penyesuaian saldo manual disimpan sebagai `adjustment_in` / `adjustment_out` agar tetap bisa diaudit, tetapi tidak masuk pemasukan/pengeluaran.
- Isi/tarik kantong hanya mengubah alokasi dana, bukan total kas. Dana tersedia = saldo wallet - dana yang dialokasikan ke kantong.
- Kartu kredit adalah kewajiban: belanja/refund tidak mengubah kas, hanya `card_payment` yang mengurangi kas wallet. Tagihan = belanja - refund - pembayaran; net worth = kas + investasi + piutang - utang - tagihan kartu.
- Saldo negatif ditolak kecuali diaktifkan di Profil & pengaturan.
