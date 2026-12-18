# Rencana Update Berikutnya

Semua permintaan upgrade dan update dicatat di file ini dulu. Kode tidak diubah dan tidak di-push selama masih di daftar, supaya semua perubahan dirilis bersamaan.

## Aturan

1. Permintaan baru masuk ke bagian **Antrean**, bukan langsung dikerjakan.
2. Satu item berisi tanggal, tujuan, dan file yang kemungkinan tersentuh.
3. Saat siap rilis: kerjakan semua item, jalankan `npm test` dan `npm run build`, naikkan `APP_VERSION` di `js/config.js` dan `CACHE` di `sw.js`, lalu push satu kali.
4. Setelah deploy berhasil, kosongkan bagian **Antrean** dan **Sedang dikerjakan**. Sisakan judul dan aturan ini.
5. Kalau satu item batal, hapus barisnya dan tulis alasannya satu baris di tempat yang sama sebelum dihapus.

## Antrean

- [ ] 2026-12-18 — Beranda: kartu saldo kas pakai Dana tersedia; pengeluaran gabung wallet + kartu kredit
  - Tujuan: hero menampilkan Dana tersedia (besar) dengan Total kas dan Di kantong (kecil). Kartu Pengeluaran, hero, grafik, dan rincian kategori memakai total belanja kartu (belanja + cicilan - refund), dengan rincian kecil Wallet / Kartu kredit di kartu Pengeluaran.
  - File: `js/finance.js`, `js/pages/home.js`, `assets/css/styles.css`, `tests/finance.test.mjs`, `tests/browser-smoke.mjs`.
  - Status: sudah di-ACC, dirilis di 1.6.3.

## Sedang dikerjakan

- [ ] _(kosong)_
