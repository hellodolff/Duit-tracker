# Ruang Uang

Aplikasi pencatatan keuangan pribadi, mobile-first (iPhone), PWA, tanpa framework.
Semua nominal uang disimpan dan dihitung sebagai bilangan bulat Rupiah (BIGINT), bukan floating-point.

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

Kalau `start.bat` bilang **port sudah dipakai / EADDRINUSE**, berarti server memang sudah berjalan — cukup buka alamat tersebut. Kalau ingin port lain:

```bat
set PORT=4174
node server.cjs
```

Kalau muncul **'node' is not recognized**, install Node.js 18+ dari https://nodejs.org lalu tutup dan buka kembali terminal/`start.bat`.

Pada pertama kali masuk, pilih **Daftar**, lalu buat kantong pertama. Tidak ada data contoh/dummy.

## Di iPhone tanpa build (PWA)

Aplikasi ini sudah bisa dipakai dari iPhone:

1. Jalankan server di komputer, lalu buka `http://<IP-komputer>:4173` di Safari (komputer dan iPhone harus satu Wi-Fi).
2. Tekan **Bagikan → Tambahkan ke Layar Utama**.
3. Buka ikon **Ruang Uang** seperti aplikasi biasa.

Catatan: server harus tetap menyala kalau datanya belum dipindah ke Supabase. Untuk pemakaian harian tanpa komputer, pakai jalur native/iOS di bawah atau aktifkan Supabase.

## Test

```bat
npm test
node tests/browser-smoke.mjs
node tests/browser-full.mjs
node tests/browser-native-fallback.mjs
node tests/browser-private-mode.mjs
```

`npm test` menguji logika finansial murni, kompatibilitas PBKDF2, dan sintaks semua file SQL/PL/pgSQL dengan parser Postgres asli. Test browser memakai Playwright + Microsoft Edge yang sudah terpasang (`playwright` hanya dependency development). `browser-native-fallback.mjs` menyimulasikan WKWebView tanpa `crypto.subtle`.

## Menjadi aplikasi iOS asli (Capacitor)

Ya, kode yang sama bisa dibungkus menjadi app iOS asli dengan Capacitor 8. Konfigurasi dan dependency-nya sudah disiapkan di proyek ini.

**Yang dibutuhkan di Mac:** macOS, Xcode 26+, CocoaPods, dan Apple Developer account (untuk menjalankan di perangkat / App Store). Minimum iOS 15. Proses build `.ipa` tidak bisa dilakukan di Windows.

Di Mac, dari folder proyek:

```bash
npm install
npm run ios:add     # hanya pertama kali: membuat folder ios/
npm run ios:sync    # jalankan setiap kali ada perubahan JS/CSS/HTML
npm run ios:open    # membuka ios/App/App.xcworkspace di Xcode
```

Di Xcode:

1. Pilih target **App**, tab **Signing & Capabilities**, lalu set **Team**.
2. Pastikan **Bundle Identifier** = `com.ruanguang.app` (boleh diganti, tapi harus unik di App Store Connect).
3. Ganti ikon app dengan `assets/icons/icon-1024.png` di `Assets.xcassets/AppIcon.appiconset`.
4. Pilih iPhone simulator/perangkat lalu **Run**. Untuk rilis: **Product → Archive → Distribute App**.

Aplikasi native memuat web melalui `capacitor://localhost` (secure context). Jika `crypto.subtle` tidak tersedia pada WKWebView tertentu, `js/pbkdf2.js` otomatis dipakai dengan jumlah iterasi yang sama, sehingga akun lama tetap bisa masuk. Service worker sengaja tidak didaftarkan pada skema `capacitor://`; aset sudah ikut di dalam bundle native. Data lokal disimpan IndexedDB di perangkat—jika data browser/WebView dihapus, datanya ikut hilang kecuali mode Supabase aktif.

## Mode pribadi (default)

`AUTH_ENABLED = false` di `js/config.js` membuat aplikasi langsung dibuka tanpa halaman login. Profil lokal bernama **Pengguna** dibuat otomatis di IndexedDB, menu **Keluar** disembunyikan, dan kantong pertama langsung ditawarkan saat pertama dibuka.

Kredensial Supabase yang sudah diisi tetap disimpan, tetapi tidak dipakai selama login dinonaktifkan (RLS Supabase memerlukan sesi login). Saat mau publish dan mengaktifkan login kembali:

1. Set `FILE_AUTH_ENABLED = true` di `js/config.js`.
2. Muat ulang aplikasi. Halaman login muncul kembali.
3. Jika `SUPABASE_URL` dan `SUPABASE_ANON_KEY` terisi, `MODE` otomatis kembali ke `supabase`.

## Mode lokal vs Supabase

Secara default aplikasi berjalan lokal: IndexedDB + login PBKDF2-SHA256. Data tersimpan permanen di perangkat/browser.

Untuk memakai Supabase:

1. Buat project Supabase, lalu jalankan berurutan di SQL Editor:
   `supabase/schema.sql`, `supabase/policies.sql`, `supabase/functions.sql`.
2. Isi `SUPABASE_URL` dan `SUPABASE_ANON_KEY` di `js/config.js` dengan **anon/public key** atau **publishable key** (jangan pernah service_role key).
3. Di Supabase Dashboard → **Authentication → URL Configuration**, tambahkan origin yang dipakai ke **Redirect URLs**/Allow List: `http://localhost:4173`, `http://<IP-LAN>:4173`, dan `capacitor://localhost` jika sudah jadi app iOS. Tanpa ini, browser bisa menampilkan **Failed to fetch**.
4. Muat ulang aplikasi. `MODE` akan otomatis berubah ke `supabase`. Klien Supabase sudah dibundel di `assets/js/supabase.js` (tidak bergantung CDN/esm.sh saat runtime). `npm run vendor:supabase` memperbarui bundel tersebut dari `@supabase/supabase-js` yang terpasang.
5. Registrasi/login sekarang memakai Supabase Auth; setiap tabel dilindungi RLS dan seluruh perubahan finansial dikirim lewat RPC `apply_financial_changes` secara atomik, lalu saldo kantong dihitung ulang dari ledger di database.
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
- `capacitor.config.json`, `build-ios.cjs`, `www/` — konfigurasi dan bundle aplikasi iOS.
- `supabase/` — migrasi SQL lengkap.

## Aturan finansial

- Transfer = satu baris ledger yang mengurangi kantong sumber dan menambah kantong tujuan; total kas tidak berubah.
- Utang, piutang, dan investasi tercatat sebagai jenis transaksi tersendiri, bukan pemasukan/pengeluaran konsumtif.
- Saldo kantong selalu dihitung ulang dari seluruh ledger transaksi, bukan angka yang disjointi manual.
- Saldo negatif ditolak kecuali diaktifkan di Profil & pengaturan.
