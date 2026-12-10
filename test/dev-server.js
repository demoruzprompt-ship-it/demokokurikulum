'use strict';
// Pelayan dev tempatan UNTUK UJIAN SAHAJA. Menjalankan Code.gs melalui mock Apps Script (dalam memori)
// dan menyajikan index.html dengan API_URL dihala ke /api. Bukan untuk deployment sebenar.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { buatMock } = require('./gas-mock');

const PORT = Number(process.env.PORT || 8787);
const m = buatMock();
const setup = m.run('setupSystem()');
const kata = setup.kataLaluanAdmin;
fs.writeFileSync(path.join(__dirname, '.dev-admin.txt'), 'username: admin\nkata laluan: ' + kata + '\n(data mock dalam memori, hilang bila pelayan dihentikan)\n');

const indeks = () => fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')
  .replace(/const API_URL = "[^"]*";/, 'const API_URL = "/api";');
if (!indeks().includes('const API_URL = "/api";')) throw new Error('API_URL tidak dapat dihalakan ke mock');

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(indeks());
  }
  if (req.method === 'POST' && url.pathname === '/api') {
    let badan = '';
    req.on('data', (d) => { badan += d; });
    req.on('end', () => {
      const lewat = Number(url.searchParams.get('lewat') || 0);
      const hasil = m.run('doPost(' + JSON.stringify({ postData: { contents: badan } }) + ')').getContent();
      setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(hasil); }, lewat);
    });
    return;
  }
  // Alat ujian: majukan jam mock (minit). Contoh: /__jam?minit=481
  if (url.pathname === '/__jam') {
    m.jam.ofset += Number(url.searchParams.get('minit') || 0) * 60e3;
    res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ofset(ms)=' + m.jam.ofset);
  }
  res.writeHead(404); res.end('Tiada');
}).listen(PORT, () => console.log('Dev server http://localhost:' + PORT + '  (admin: lihat test/.dev-admin.txt)'));
