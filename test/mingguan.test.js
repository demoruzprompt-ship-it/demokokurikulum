'use strict';
// Ujian Fasa B-D (Laporan Mingguan): laporan perjumpaan, kehadiran, foto dan ringkasan admin.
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
const g1 = sihat(m.api('login', { username: 'guru.demo1', kata_laluan: 'Demo@1234' })).token;
const g2 = sihat(m.api('login', { username: 'guru.demo2', kata_laluan: 'Demo@1234' })).token;
const G1 = (a, d) => m.api(a, d, g1), G2 = (a, d) => m.api(a, d, g2);
const hariIni = m.run("formatTarikh_(new Date(), 'yyyy-MM-dd')");
const unit = () => sihat(A('listUnit')).unit;
const jpg = { nama_fail: 'foto.jpg', mime_type: 'image/jpeg', kandungan: Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4]).toString('base64') };
const pdf = { nama_fail: 'a.pdf', mime_type: 'application/pdf', kandungan: Buffer.from('%PDF-1.4 x').toString('base64') };

console.log('\n== Laporan perjumpaan ==');
const u = unit()[0];
const borang = (tambahan) => Object.assign({ unit_id: u.unit_id, bil: 10, tarikh: hariIni, masa_mula: '14:00', masa_tamat: '15:30',
  tempat: 'Padang', isi_aktiviti: 'Latihan kawad', refleksi: 'Baik', objektif: 'Kawad kaki', sisipan: 'BINA KATA',
  penyemak_nama: 'Cikgu Semak', penyemak_jawatan: 'Penyelaras Unit Beruniform' }, tambahan);
let id, ahli;
ujian('data demo: laporan contoh wujud dan dimuat sekali sahaja', () => {
  const n = m.jadual('perjumpaan').length;
  assert(n > 0);
  sihat(A('muatDemo', { sahkan: true }));
  eq(m.jadual('perjumpaan').length, n);
});
ujian('simpan: semua ahli hadir secara lalai; yang ditanda tidak hadir direkod', () => {
  ahli = sihat(A('getUnit', { unit_id: u.unit_id })).ahli;
  id = sihat(G1('simpanPerjumpaan', borang({ tidak_hadir: [ahli[0].murid_id, 'bukan-ahli'] }))).perjumpaan_id;
  const d = sihat(G2('getPerjumpaan', { perjumpaan_id: id }));
  eq(d.bil_ahli, ahli.length); eq(d.bil_hadir, ahli.length - 1); eq(d.boleh_ubah, false);
  eq(d.masa_mula, '14:00'); eq(d.tarikh, hariIni); eq(d.pelapor.length > 1, true);
});
ujian('pengesahan input dan perjumpaan berulang ditolak', () => {
  tolak(G1('simpanPerjumpaan', borang()), 'DUPLICATE');
  [{ bil: 0 }, { bil: 1.5 }, { tarikh: '2026-02-30' }, { masa_tamat: '13:00' }, { masa_mula: '25:00' }, { tempat: '' }, { isi_aktiviti: '' }, { refleksi: '' }, { objektif: '' },
    { sisipan: '' }, { sisipan: 'BUKAN DALAM SENARAI' }, { penyemak_nama: '' }, { penyemak_jawatan: ' ' }, { penyemak_jawatan: 'Jawatan Lain' }]
    .forEach((x) => tolak(G1('simpanPerjumpaan', borang(Object.assign({ bil: 11 }, x))), 'VALIDASI'));
});
ujian('guru lain tidak boleh ubah atau padam; pemilik dan admin boleh; ahli kekal gambaran asal', () => {
  tolak(G2('simpanPerjumpaan', borang({ perjumpaan_id: id })), 'TIADA_KEBENARAN');
  tolak(G2('padamPerjumpaan', { perjumpaan_id: id }), 'TIADA_KEBENARAN');
  sihat(A('buangAhli', { unit_id: u.unit_id, murid_id: ahli[1].murid_id }));
  sihat(G1('simpanPerjumpaan', borang({ perjumpaan_id: id, tempat: 'Dewan', tidak_hadir: [] })));
  const d = sihat(A('getPerjumpaan', { perjumpaan_id: id }));
  eq(d.tempat, 'Dewan'); eq(d.bil_ahli, ahli.length); eq(d.bil_hadir, ahli.length);
});
ujian('aktiviti utama dan sisipan PIKeBM disimpan dan dibaca semula', () => {
  sihat(G1('simpanPerjumpaan', borang({ perjumpaan_id: id, objektif: 'Pertandingan mewarna', sisipan: 'PENTAS AKSI' })));
  const d = sihat(A('getPerjumpaan', { perjumpaan_id: id }));
  eq(d.objektif, 'Pertandingan mewarna'); eq(d.sisipan, 'PENTAS AKSI');
  tolak(G1('simpanPerjumpaan', borang({ perjumpaan_id: id, objektif: 'x'.repeat(301) })), 'VALIDASI');
});
ujian('sisipan yang disembunyikan admin kekal sah pada laporan lama sahaja', () => {
  const semua = sihat(G1('getSenarai')).pikebm; eq(semua.length, 31); eq(semua[0], 'TIADA SISIPAN');
  sihat(A('simpanSenarai', { jenis: 'pikebm', item: [{ nilai: 'PENTAS AKSI', aktif: false }] }));
  sihat(G1('simpanPerjumpaan', borang({ perjumpaan_id: id, sisipan: 'PENTAS AKSI' })));
  tolak(G1('simpanPerjumpaan', borang({ bil: 20, sisipan: 'PENTAS AKSI' })), 'VALIDASI');
});
ujian('penyelaras: senarai laporan memulangkan nama; jawatan lama kekal sah pada laporan itu sahaja', () => {
  const r = sihat(G1('listPerjumpaan', {})).perjumpaan.find((p) => p.perjumpaan_id === id);
  eq(r.penyemak_nama, 'Cikgu Semak'); eq(r.penyemak_jawatan, 'Penyelaras Unit Beruniform');
  m.run("kemaskiniBaris_('perjumpaan', cariPerjumpaan_('" + id + "')._baris, { penyemak_jawatan: 'Jawatan Lama' })");
  sihat(G1('simpanPerjumpaan', borang({ perjumpaan_id: id, penyemak_jawatan: 'Jawatan Lama' })));
  tolak(G1('simpanPerjumpaan', borang({ bil: 21, penyemak_jawatan: 'Jawatan Lama' })), 'VALIDASI');
});
ujian('tandatangan: pembuat laporan sahaja, admin dan guru lain tidak boleh', () => {
  const ttd = Object.assign({ perjumpaan_id: id, slot: 'ttd' }, jpg);
  tolak(A('uploadFoto', ttd), 'TIADA_KEBENARAN'); tolak(G2('uploadFoto', ttd), 'TIADA_KEBENARAN');
  eq(sihat(G1('getPerjumpaan', { perjumpaan_id: id })).tandatangan, false);
  sihat(G1('uploadFoto', ttd));
  const d = sihat(A('getPerjumpaan', { perjumpaan_id: id }));
  eq(d.tandatangan, true); eq(d.boleh_tandatangan, false); eq(d.foto.join(), 'false,false');
  eq(sihat(A('getFoto', { perjumpaan_id: id, slot: 'ttd' })).kandungan, jpg.kandungan);
});
ujian('formula dalam teks tidak ditulis sebagai formula', () => {
  sihat(G1('simpanPerjumpaan', borang({ bil: 12, tempat: '=HYPERLINK("x")', isi_aktiviti: '+cmd' })));
  eq(m.log.formulaDitulis.length, 0);
});
ujian('foto: dua ruang, imej sahaja, pemilik sahaja', () => {
  tolak(G1('uploadFoto', Object.assign({ perjumpaan_id: id, slot: 3 }, jpg)), 'VALIDASI');
  tolak(G1('uploadFoto', Object.assign({ perjumpaan_id: id, slot: 1 }, pdf)), 'VALIDASI');
  tolak(G2('uploadFoto', Object.assign({ perjumpaan_id: id, slot: 1 }, jpg)), 'TIADA_KEBENARAN');
  sihat(G1('uploadFoto', Object.assign({ perjumpaan_id: id, slot: 1 }, jpg)));
  eq(sihat(G2('getFoto', { perjumpaan_id: id, slot: 1 })).kandungan, jpg.kandungan);
  tolak(G2('getFoto', { perjumpaan_id: id, slot: 2 }), 'TIDAK_DIJUMPAI');
  sihat(G1('padamFoto', { perjumpaan_id: id, slot: 1 }));
  eq(sihat(G1('getPerjumpaan', { perjumpaan_id: id })).foto.join(), 'false,false');
});
ujian('ringkasan: admin sahaja; unit belum hantar dan peratus kehadiran', () => {
  tolak(G1('ringkasanMingguan', {}), 'TIADA_KEBENARAN');
  const r = sihat(A('ringkasanMingguan', { tarikh: hariIni }));
  eq(r.unit.length, 6);
  assert(r.unit.some((x) => x.minggu_ini === 0) && r.unit.some((x) => x.minggu_ini > 0));
  r.unit.forEach((x) => assert(x.peratus >= 0 && x.peratus <= 100));
  assert(r.dari <= hariIni && hariIni <= r.hingga);
});
ujian('padam: hilang daripada senarai; nombor itu boleh digunakan semula', () => {
  sihat(G1('padamPerjumpaan', { perjumpaan_id: id }));
  assert(!sihat(A('listPerjumpaan', {})).perjumpaan.some((p) => p.perjumpaan_id === id));
  tolak(A('getPerjumpaan', { perjumpaan_id: id }), 'TIDAK_DIJUMPAI');
  sihat(G1('simpanPerjumpaan', borang()));
});
ujian('kosongkan demo: laporan demo dibuang, unit dengan laporan sebenar dikekalkan', () => {
  sihat(A('simpanUnit', { komponen: 'Badan Beruniform', nama: 'Kadet Sebenar' }));
  const k = unit().filter((x) => x.nama === 'Kadet Sebenar')[0];
  const s = sihat(A('simpanMurid', { nama: 'Siti Aminah', tahun: '4', kelas: 'Amanah' })).murid;
  sihat(A('tambahAhli', { unit_id: k.unit_id, murid_ids: [s.murid_id] }));
  sihat(A('simpanPerjumpaan', borang({ unit_id: k.unit_id })));
  sihat(A('kosongkanDemo', { sahkan: true }));
  const sisa = sihat(A('listPerjumpaan', {})).perjumpaan;
  eq(sisa.length, 1); eq(sisa[0].unit, 'Kadet Sebenar');
});

console.log('\n== Naik taraf Sheet versi 3 ==');
ujian('tab perjumpaan dicipta sendiri pada permintaan pertama', () => {
  m.run("(function(){ var ss = ss_(); ss.deleteSheet(ss.getSheetByName('perjumpaan')); setTetapan_('VERSI_SKEMA', '3'); PETA_MEMO_ = {}; })()");
  eq(sihat(A('listPerjumpaan', {})).perjumpaan.length, 0);
  eq(m.run("getTetapan_('VERSI_SKEMA')"), '6');
});

console.log('\n' + lulus + ' lulus, ' + gagal + ' gagal');
process.exit(gagal ? 1 : 0);
