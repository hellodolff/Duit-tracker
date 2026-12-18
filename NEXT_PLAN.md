# Rencana Update Berikutnya

Semua permintaan upgrade dan update dicatat di file ini dulu. Kode tidak diubah dan tidak di-push selama masih di daftar, supaya semua perubahan dirilis bersamaan.

## Aturan

1. Permintaan baru masuk ke bagian **Antrean**, bukan langsung dikerjakan.
2. Satu item berisi tanggal, tujuan, dan file yang kemungkinan tersentuh.
3. Saat siap rilis: kerjakan semua item, jalankan `npm test` dan `npm run build`, naikkan `APP_VERSION` di `js/config.js` dan `CACHE` di `sw.js`, lalu push satu kali.
4. Setelah deploy berhasil, kosongkan bagian **Antrean** dan **Sedang dikerjakan**. Sisakan judul dan aturan ini.
5. Kalau satu item batal, hapus barisnya dan tulis alasannya satu baris di tempat yang sama sebelum dihapus.

## Antrean

- [ ] 2026-12-18 — Icon PWA memakai `assets/icons/duitracker.png`
  - Tujuan: icon homescreen Android/desktop dan apple-touch-icon iOS memakai logo D oranye, ukuran icon di manifest sesuai file asli, cache PWA dinaikkan.
  - File: `manifest.json`, `index.html`, `sw.js`, `assets/icons/make-icons.ps1`, icon hasil generate.
  - Status: dikerjakan, dirilis di 1.6.4.

## Sedang dikerjakan

- [ ] _(kosong)_
