'use strict';
// 50 "guru" serentak terhadap backend SEBENAR, guna akaun demo (hanya nampak dan cipta data demo).
// Cara guna:   node test/beban-live.js <kata-laluan-akaun-demo> [bilangan]
// Selepas selesai: login admin > Tetapan & Demo > Kosongkan Data Demo.
const fs = require('fs');
const path = require('path');

const url = /const API_URL = "([^"]+)"/.exec(fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'))[1];
const kata = process.argv[2];
const N = Math.min(Number(process.argv[3]) || 50, 50);
if (!kata) { console.log('Cara guna: node test/beban-live.js <kata-laluan-akaun-demo> [bilangan]'); process.exit(1); }

async function api(action, data, token) {
  const mula = Date.now();
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, token, data: data || {} }), signal: AbortSignal.timeout(90000) });
    const j = await r.json();
    return { ok: j.ok, data: j.data, kod: j.kod, saat: (Date.now() - mula) / 1000 };
  } catch (e) {
    return { ok: false, kod: e.name === 'TimeoutError' ? 'TAMAT_MASA' : 'RANGKAIAN', saat: (Date.now() - mula) / 1000 };
  }
}

async function pusingan(nama, tugas) {
  const hasil = await Promise.all(Array.from({ length: N }, (_, i) => tugas(i)));
  const masa = hasil.map((h) => h.saat).sort((a, b) => a - b);
  const gagal = {};
  hasil.filter((h) => !h.ok).forEach((h) => { gagal[h.kod] = (gagal[h.kod] || 0) + 1; });
  console.log(`${nama}: ${hasil.filter((h) => h.ok).length}/${N} berjaya | tengah ${masa[Math.floor(N / 2)].toFixed(1)}s | paling lambat ${masa[N - 1].toFixed(1)}s` +
    (Object.keys(gagal).length ? ' | gagal: ' + JSON.stringify(gagal) : ''));
}

(async () => {
  const login = await api('login', { username: 'guru.demo1', kata_laluan: kata });
  if (!login.ok) { console.log('Login gagal: ' + login.kod); process.exit(1); }
  const token = login.data.token;
  console.log(`Menguji dengan ${N} permintaan serentak...`);
  await pusingan('Buka senarai murid   ', () => api('listMurid', {}, token));
  await pusingan('Buka senarai aktiviti', () => api('listAktiviti', {}, token));
  const hari = new Date().toISOString().slice(0, 10);
  await pusingan('Simpan aktiviti      ', (i) => api('simpanAktiviti', { nama_aktiviti: 'Ujian Serentak ' + (i + 1), kategori: 'Sukan & Permainan',
    peringkat: 'Sekolah', tarikh_mula: hari, tarikh_tamat: hari, lokasi: 'Ujian', penganjur: 'Ujian' }, token));
  await api('logout', {}, token);
  console.log('Selesai. Kosongkan Data Demo untuk buang rekod ujian.');
})();
