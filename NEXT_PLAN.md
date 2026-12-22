# Rencana Update Berikutnya

Semua permintaan upgrade dan update dicatat di file ini dulu. Kode tidak diubah dan tidak di-push selama masih di daftar, supaya semua perubahan dirilis bersamaan.

## Aturan

1. Permintaan baru masuk ke bagian **Antrean**, bukan langsung dikerjakan.
2. Satu item berisi tanggal, tujuan, dan file yang kemungkinan tersentuh.
3. Saat siap rilis: kerjakan semua item, jalankan `npm test` dan `npm run build`, naikkan `APP_VERSION` di `js/config.js` dan `CACHE` di `sw.js`, lalu push satu kali.
4. Setelah deploy berhasil, kosongkan bagian **Antrean** dan **Sedang dikerjakan**. Sisakan judul dan aturan ini.
5. Kalau satu item batal, hapus barisnya dan tulis alasannya satu baris di tempat yang sama sebelum dihapus.

## Antrean

- [ ] _(kosong)_

## Sedang dikerjakan

- [ ] 2026-12-22 - Scan struk pengeluaran: foto struk dibaca Gemini lewat Edge Function `receipt-scan`, hasilnya mengisi form pengeluaran baru dan belanja kartu kredit (nominal, tanggal, catatan/keterangan, kategori kalau cocok). Tidak muncul saat ubah transaksi dan saat jenis Refund. Foto tidak disimpan. File: `supabase/functions/receipt-scan/index.ts`, `js/receipt.js`, `js/forms.js`, `js/config.js`, `js/app.js`, `tests/`.
