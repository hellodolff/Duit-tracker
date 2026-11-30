// Menyiapkan folder web statis untuk Capacitor.
// Hanya aset aplikasi yang disalin; node_modules, test, dan migrasi SQL tidak ikut.
const fs = require('node:fs');
const path = require('node:path');

const root = __dirname;
const out = path.join(root, 'www');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

for (const file of ['index.html', 'manifest.json', 'sw.js']) {
  fs.copyFileSync(path.join(root, file), path.join(out, file));
}
for (const dir of ['assets', 'js']) {
  fs.cpSync(path.join(root, dir), path.join(out, dir), { recursive: true });
}

let count = 0;
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else count++;
  }
};
walk(out);
console.log(`Folder www siap untuk PWA/Capacitor (${count} berkas).`);
