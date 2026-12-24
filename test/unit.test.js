'use strict';
// Ujian Fasa A (Laporan Mingguan): unit, keahlian dan import.
const assert = require('assert');
const { buatMock } = require('./gas-mock');

let lulus = 0, gagal = 0;
function ujian(nama, fn) {
  try { fn(); lulus++; console.log('  LULUS  ' + nama); }
  catch (e) { gagal++; console.log('  GAGAL  ' + nama + '\n         ' + (e && e.message || e).split('\n').join('\n         ')); }
}
const eq = assert.strictEqual;
function sihat(r) { assert(r.ok === true, 'dijangka ok tetapi: ' + JSON.stringify(r)); return r.data; }
function tolak(r, kod) { assert(r.ok === false, 'dijangka ditolak tetapi ok'); eq(r.kod, kod, 'kod: ' + JSON.stringify(r)); }

const m = buatMock();
const setup = m.run('setupSystem()');
const token = sihat(m.api('login', { username: 'admin', kata_laluan: setup.kataLaluanAdmin })).token;
sihat(m.api('tukarKataLaluan', { kata_lama: setup.kataLaluanAdmin, kata_baru: 'Ujian#Admin2026' }, token));
const A = (a, d) => m.api(a, d, token);
const guru = sihat(m.api('login', { username: 'guru.demo1', kata_laluan: 'Demo@1234' })).token;
const tsv = (baris) => baris.map((b) => b.join('\t')).join('\n');
const KEPALA = ['ID', 'Nama', 'No. KP', 'Tahun', 'Kelas', 'Badan Beruniform', 'Kelab & Persatuan', 'Sukan & Permainan'];

let siti, ali;
console.log('\n== Unit dan keahlian ==');
ujian('data demo: 6 unit, setiap murid demo satu unit bagi setiap komponen', () => {
  const d = sihat(A('listUnit'));
  eq(d.unit.length, 6);
  eq(d.unit.reduce((n, u) => n + u.bil_ahli, 0), d.jumlah_murid * 3);
  Object.values(d.keahlian).forEach((x) => eq(x.length, 3));
});
ujian('simpanUnit: admin sahaja, duplicate ditolak, akaun demo tidak nampak unit sebenar', () => {
  tolak(m.api('simpanUnit', { komponen: 'Badan Beruniform', nama: 'Kadet Remaja' }, guru), 'TIADA_KEBENARAN');
  tolak(A('simpanUnit', { komponen: 'Lain', nama: 'X Y' }), 'VALIDASI');
  tolak(A('simpanUnit', { komponen: 'Badan Beruniform', nama: 'pengakap' }), 'DUPLICATE');
  sihat(A('simpanUnit', { komponen: 'Badan Beruniform', nama: 'Kadet Remaja' }));
  eq(sihat(m.api('listUnit', {}, guru)).unit.length, 6);
});
ujian('import: pratonton tidak menulis; padan ikut No. KP, nama+kelas dan ID; ralat dilaporkan', () => {
  siti = sihat(A('simpanMurid', { nama: 'Siti Aminah', tahun: '4', kelas: 'Amanah', no_kp: '150101105555' })).murid;
  ali = sihat(A('simpanMurid', { nama: 'Ali bin Abu', tahun: '5', kelas: 'Bestari' })).murid;
  const teks = tsv([KEPALA,
    ['', 'Nama Lain', '150101-10-5555', '', '', 'Pengakap', '', 'Catur'],
    ['', 'ALI BIN ABU', '', '5', 'Bestari', 'TKRS', '', ''],
    ['', 'Tiada Orang', '', '1', 'Amanah', 'Pengakap', '', ''],
    ['', 'Belum Diisi', '', '1', 'Amanah', '', '', ''],
    [siti.murid_id, 'Siti Aminah', '', '4', 'Amanah', 'Puteri Islam', '', '']]);
  const sebelum = m.jadual('keahlian').length;
  const p = sihat(A('importKeahlian', { teks }));
  eq(p.tambah, 3); eq(p.barisSah, 2); eq(p.bilanganRalat, 2);
  eq(p.unitBaharu.map((u) => u.nama).join(), 'Catur,TKRS');
  eq(m.jadual('keahlian').length, sebelum);
  const r = sihat(A('importKeahlian', { teks, sahkan: true }));
  eq(r.disimpan, true); eq(m.jadual('keahlian').length, sebelum + 3);
});
const unit = (nama) => sihat(A('listUnit')).unit.filter((u) => u.nama === nama)[0];
ujian('import semula: tiada duplicate; unit lain dalam komponen sama = pindah', () => {
  const sama = sihat(A('importKeahlian', { teks: tsv([KEPALA, [siti.murid_id, 'Siti Aminah', '', '4', 'Amanah', 'Pengakap', '', 'Catur']]), sahkan: true }));
  eq(sama.tambah, 0); eq(sama.sama, 2);
  const pindah = sihat(A('importKeahlian', { teks: tsv([KEPALA, [siti.murid_id, 'Siti Aminah', '', '4', 'Amanah', 'Kadet Remaja', '', '']]), sahkan: true }));
  eq(pindah.pindah, 1); eq(pindah.tambah, 0);
  eq(sihat(A('getUnit', { unit_id: unit('Kadet Remaja').unit_id })).ahli.length, 1);
  eq(sihat(A('listUnit')).keahlian[siti.murid_id].length, 2);
});
ujian('tambahAhli dan buangAhli; No. KP penuh tidak dipulangkan', () => {
  const u = unit('Catur');
  const r = sihat(A('tambahAhli', { unit_id: u.unit_id, murid_ids: [ali.murid_id, ali.murid_id] }));
  eq(r.ditambah, 1);
  const d = sihat(A('getUnit', { unit_id: u.unit_id }));
  eq(d.ahli.length, 2); assert(!JSON.stringify(d).includes('150101105555'));
  eq(sihat(A('buangAhli', { unit_id: u.unit_id, murid_id: ali.murid_id })).dibuang, 1);
  tolak(m.api('buangAhli', { unit_id: u.unit_id, murid_id: siti.murid_id }, guru), 'TIADA_KEBENARAN');
});
ujian('salin ahli sesi lalu: admin sahaja; pilihan yang sudah dibuat dalam sesi baharu tidak diubah', () => {
  const t = sihat(A('getTetapanAwam')), tahun = Number(t.tahun_semasa);
  const asal = sihat(A('listUnit'));
  sihat(A('simpanTetapan', { nama_sekolah: t.nama_sekolah, tahun_semasa: String(tahun + 1) }));
  const kosong = sihat(A('listUnit'));
  eq(Object.keys(kosong.keahlian).length, 0); assert(kosong.boleh_salin > 0);
  const beruniform = ['Pengakap', 'Puteri Islam'].map((n) => kosong.unit.find((u) => u.nama === n));
  const id = Object.keys(asal.keahlian).find((x) => x.startsWith('M-demo') && asal.keahlian[x].includes(beruniform[0].unit_id));
  sihat(A('tambahAhli', { unit_id: beruniform[1].unit_id, murid_ids: [id] }));
  tolak(m.api('salinKeahlian', {}, sihat(m.api('login', { username: 'guru.demo1', kata_laluan: 'Demo@1234' })).token), 'TIADA_KEBENARAN');
  eq(sihat(A('salinKeahlian')).disalin, kosong.boleh_salin - 1);
  const siap = sihat(A('listUnit'));
  eq(siap.boleh_salin, 0);
  assert(siap.keahlian[id].includes(beruniform[1].unit_id) && !siap.keahlian[id].includes(beruniform[0].unit_id));
  sihat(A('simpanTetapan', { nama_sekolah: t.nama_sekolah, tahun_semasa: String(tahun) }));
  eq(JSON.stringify(sihat(A('listUnit')).keahlian), JSON.stringify(asal.keahlian));
});
ujian('kosongkan demo: unit demo berisi murid sebenar dikekalkan, yang lain dibuang', () => {
  sihat(A('kosongkanDemo', { sahkan: true }));
  const d = sihat(A('listUnit'));
  eq(d.unit.map((u) => u.nama).sort().join(), 'Catur,Kadet Remaja,TKRS');
  assert(m.jadual('keahlian').every((k) => k.murid_id === siti.murid_id || k.murid_id === ali.murid_id));
});

console.log('\n== Naik taraf Sheet versi 2 ==');
ujian('tab unit dan keahlian dicipta sendiri pada permintaan pertama', () => {
  m.run("(function(){ var ss = ss_(); ss.deleteSheet(ss.getSheetByName('unit')); ss.deleteSheet(ss.getSheetByName('keahlian')); setTetapan_('VERSI_SKEMA', '2'); PETA_MEMO_ = {}; })()");
  eq(sihat(A('listUnit')).unit.length, 0);
  eq(m.run("getTetapan_('VERSI_SKEMA')"), '6');
});

console.log('\n' + lulus + ' lulus, ' + gagal + ' gagal');
process.exit(gagal ? 1 : 0);
