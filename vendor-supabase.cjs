// Menyalin klien Supabase UMD ke assets/js agar aplikasi tidak bergantung CDN saat runtime.
const fs = require('node:fs');
const path = require('node:path');

const src = path.join(__dirname, 'node_modules', '@supabase', 'supabase-js', 'dist', 'umd', 'supabase.js');
const dest = path.join(__dirname, 'assets', 'js', 'supabase.js');

if (!fs.existsSync(src)) {
  throw new Error('@supabase/supabase-js belum terpasang. Jalankan npm install terlebih dahulu.');
}
fs.copyFileSync(src, dest);
console.log(`Supabase JS disalin ke ${path.relative(__dirname, dest)}`);
