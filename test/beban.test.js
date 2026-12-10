'use strict';
// Ujian skala: 1,200 murid, 3,000 penyertaan, 50 guru. Menguji logik dan saiz data, BUKAN kelajuan Google.
const assert = require('assert');
const { buatMock } = require('./gas-mock');

const m = buatMock();
const setup = m.run('setupSystem()');
const sihat = (r) => { assert(r.ok === true, JSON.stringify(r).substring(0, 300)); return r.data; };
const admin = sihat(m.api('login', { username: 'admin', kata_laluan: setup.kataLaluanAdmin })).token;
sihat(m.api('tukarKataLaluan', { kata_lama: setup.kataLaluanAdmin, kata_baru: 'Ujian#Admin2026' }, admin));

m.run('ujiBeban()');
console.log('LULUS  ujiBeban memuatkan data');
m.run('ujiBeban()');
const senarai = sihat(m.api('listMurid', {}, admin)).murid;
assert.strictEqual(senarai.length, 1230);
console.log('LULUS  1,230 murid (1,200 ujian + 30 demo), tidak berganda bila dijalankan dua kali');

const guru = [];
for (let i = 1; i <= 50; i++) {
  const u = sihat(m.api('simpanPengguna', { nama: 'Guru Ujian ' + i, username: 'guru.ujian' + i, peranan: 'Guru' }, admin));
  const t = sihat(m.api('login', { username: 'guru.ujian' + i, kata_laluan: u.kata_laluan_sementara })).token;
  sihat(m.api('tukarKataLaluan', { kata_lama: u.kata_laluan_sementara, kata_baru: 'Guru#Ujian2026' + i }, t));
  guru.push(t);
}
console.log('LULUS  50 akaun guru dicipta, 50 sesi aktif pada masa yang sama');

guru.forEach((t, i) => {
  const id = sihat(m.api('simpanAktiviti', { nama_aktiviti: 'Aktiviti Guru ' + i, kategori: 'Sukan & Permainan', peringkat: 'Sekolah',
    tarikh_mula: '2026-03-01', tarikh_tamat: '2026-03-01', lokasi: 'Padang', penganjur: 'Sekolah' }, t)).aktiviti_id;
  assert(id);
});
assert.strictEqual(m.jadual('aktiviti').filter(a => /^Aktiviti Guru/.test(a.nama_aktiviti)).length, 50);
console.log('LULUS  50 guru masing-masing merekod satu aktiviti, tiada yang hilang');

for (const [a, d] of [['listMurid', {}], ['listAktiviti', {}], ['statistik', {}], ['getMuridProfil', { murid_id: 'M-beban0001' }]]) {
  const kb = Math.round(JSON.stringify(sihat(m.api(a, d, admin))).length / 1024);
  assert(kb < 1024, a + ' terlalu besar: ' + kb + ' KB');
  console.log('LULUS  ' + a + ': ' + kb + ' KB dihantar ke browser');
}
sihat(m.api('kosongkanDemo', { sahkan: true }, admin));
assert.strictEqual(m.jadual('murid').length, 0);
console.log('LULUS  Kosongkan Data Demo membuang semua data ujian beban');
