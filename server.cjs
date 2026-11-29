const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const root = __dirname;
const port = Number(process.env.PORT) || 4173;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.sql': 'text/plain; charset=utf-8', '.map': 'application/json; charset=utf-8'
};

http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  let file = decodeURIComponent(url.pathname);
  if (file === '/') file = '/index.html';
  const full = path.join(root, path.normalize(file).replace(/^([\\/]\.\.)+/, ''));
  if (!full.startsWith(root)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  fs.stat(full, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Tidak ditemukan');
      return;
    }
    res.writeHead(200, {
      'Content-Type': types[path.extname(full).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'Service-Worker-Allowed': '/'
    });
    fs.createReadStream(full).pipe(res);
  });
}).listen(port, () => {
  console.log(`Ruang Uang berjalan di http://localhost:${port}`);
});
