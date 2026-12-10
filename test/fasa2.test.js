'use strict';
// Ujian Fasa 2: murid (import/simpan/status), pengguna, senarai, tetapan, data demo, naik taraf
const assert = require('assert');
const { buatMock } = require('./gas-mock');

let lulus = 0, gagal = 0;
function ujian(nama, fn) {
  try { fn(); lulus++; console.log('  LULUS  ' + nama); }
  catch (e) { gagal++; console.log('  GAGAL  ' + nama + '\n         ' + (e && e.message || e).split('\n').join('\n         ')); }
}
const eq = assert.strictEqual;
const deq = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m);
function sihat(r) { assert(r.ok === true, 'dijangka ok tetapi: ' + JSON.stringify(r)); return r.data; }
function tolak(r, kod) { assert(r.ok === false, 'dijangka ditolak tetapi ok: ' + JSON.stringify(r).substring(0, 200)); if (kod) eq(r.kod, kod, 'kod: ' + JSON.stringify(r)); return r; }

const m = buatMock();
const setup = m.run('setupSystem()');
const KATA_BARU = 'Ujian#Admin2026';
const admin = sihat(m.api('login', { username: 'admin', kata_laluan: setup.kataLaluanAdmin })).token;
sihat(m.api('tukarKataLaluan', { kata_lama: setup.kataLaluanAdmin, kata_baru: KATA_BARU }, admin));
const guru = sihat(m.api('login', { username: 'guru.demo1', kata_laluan: 'Demo@1234' })).token;
const A = (a, d) => m.api(a, d, admin);
const G = (a, d) => m.api(a, d, guru);

console.log('\n== Kawalan role ==');
const ADMIN_SAHAJA = ['importMurid', 'simpanMurid', 'tukarStatusMurid', 'listPengguna', 'simpanPengguna', 'resetKataLaluan',
  'nyahaktifPengguna', 'simpanSenarai', 'simpanTetapan', 'kosongkanDemo', 'muatDemo'];
ujian('guru ditolak TIADA_KEBENARAN untuk semua 11 action admin', () => ADMIN_SAHAJA.forEach(a => tolak(G(a, { sahkan: true }), 'TIADA_KEBENARAN')));
ujian('guru boleh listMurid, getMuridProfil, getSenarai, getTetapanAwam', () => {
  eq(sihat(G('listMurid')).murid.length, 30);
  sihat(G('getMuridProfil', { murid_id: 'M-demo0001' }));
  const s = sihat(G('getSenarai'));
  eq(s.peringkat.length, 6); eq(s.semua, undefined);
  eq(sihat(G('getTetapanAwam')).nama_sekolah, 'SK ISKANDAR PERDANA');
});

console.log('\n== Murid ==');
ujian('listMurid tidak mendedahkan no_kp penuh', () => {
  sihat(A('simpanMurid', { nama: 'ujian kp', kelas: '1 Amanah', no_kp: '150101-10-1234' }));
  const r = sihat(G('listMurid')).murid.filter(x => x.nama === 'Ujian Kp')[0];
  eq(r.no_kp_akhir, '1234'); eq(r.no_kp, undefined);
  assert(!JSON.stringify(sihat(G('listMurid'))).includes('150101101234'));
});
const TAMPAL = ['Nama\tKelas', 'NUR AISYAH BINTI KAMAL\t4 Dinamik', 'muthu a/l raju\tTahun 5 Elit', 'Ali bin Abu\t6 Fikrah',
  'Ali Bin Abu\t6 Fikrah', '', '\t3 Cemerlang', 'Tanpa Kelas\t', 'Murid Tingkatan\t7 Gigih'].join('\n');
ujian('import pratonton: kira sah/duplicate/ralat dan TIDAK menulis apa-apa', () => {
  const sebelum = m.jadual('murid').length;
  const p = sihat(A('importMurid', { teks: TAMPAL }));
  eq(p.bilanganSah, 3); eq(p.bilanganDuplikat, 1); eq(p.bilanganRalat, 3); eq(p.dimasukkan, 0);
  eq(m.jadual('murid').length, sebelum);
  deq(p.contoh.map(x => x.nama), ['Nur Aisyah binti Kamal', 'Muthu a/l Raju', 'Ali bin Abu']);
  deq(p.contoh.map(x => x.tingkatan), [4, 5, 6]);
});
ujian('import sahkan: 3 dimasukkan, no. murid dijana unik, jantina kosong dibenarkan, is_demo = false', () => {
  eq(sihat(A('importMurid', { teks: TAMPAL, sahkan: true })).dimasukkan, 3);
  const baru = m.jadual('murid').filter(x => !x.is_demo && ['Nur Aisyah binti Kamal', 'Muthu a/l Raju', 'Ali bin Abu'].includes(x.nama));
  eq(baru.length, 3);
  eq(new Set(baru.map(x => x.no_murid)).size, 3);
  baru.forEach(x => { assert(/^S-\d{4}$/.test(x.no_murid), x.no_murid); eq(x.jantina, ''); eq(x.is_demo, false); eq(x.status, 'Aktif'); });
});
ujian('import kali kedua: semua jadi duplicate, 0 dimasukkan', () => {
  const p = sihat(A('importMurid', { teks: TAMPAL, sahkan: true }));
  eq(p.dimasukkan, 0); eq(p.bilanganDuplikat, 4);
});
ujian('import format lengkap tanpa tajuk (5 lajur) dan duplicate no. murid ditanda', () => {
  const p = sihat(A('importMurid', { teks: 'A100\tSiti Hawa\tP\t2\t2 Bestari\nA100\tOrang Lain\tL\t2\t2 Bestari\nD001\tBertindih Demo\tL\t1\t1 Amanah', sahkan: true }));
  eq(p.dimasukkan, 1); eq(p.bilanganDuplikat, 2);
});
ujian('import: data tanpa tajuk yang tidak dikenali dan data kosong ditolak VALIDASI', () => {
  tolak(A('importMurid', { teks: 'a\tb\tc\td' }), 'VALIDASI');
  tolak(A('importMurid', { teks: '   ' }), 'VALIDASI');
  tolak(A('importMurid', { teks: 'Nama\tKelas' }), 'VALIDASI');
  tolak(A('importMurid', {}), 'VALIDASI');
});
ujian('import 1200 murid sekaligus berjaya', () => {
  const baris = ['Nama\tKelas'];
  for (let i = 0; i < 1200; i++) baris.push('Murid Pukal ' + i + '\t' + (1 + i % 6) + ' Pukal');
  eq(sihat(A('importMurid', { teks: baris.join('\n'), sahkan: true })).dimasukkan, 1200);
  assert(sihat(G('listMurid')).murid.length > 1230);
});
ujian('input formula disimpan sebagai teks, bukan formula', () => {
  sihat(A('simpanMurid', { nama: 'Formula Ujian', kelas: '=1+1', tingkatan: 1 }));
  const r = m.jadual('murid').filter(x => x.nama === 'Formula Ujian')[0];
  assert(r.kelas === '=1+1' || r.kelas === "'=1+1", String(r.kelas));
});
ujian('simpanMurid: edit, duplicate no. murid ditolak, tahun luar 1-6 ditolak', () => {
  const s = sihat(A('simpanMurid', { murid_id: 'M-demo0001', nama: 'Nama Baharu', kelas: '2 Bestari', tingkatan: 2, no_murid: 'D001' }));
  eq(s.murid.nama, 'Nama Baharu'); eq(s.murid.tingkatan, 2);
  tolak(A('simpanMurid', { nama: 'Dua', kelas: '1 A', no_murid: 'd001' }), 'DUPLICATE');
  tolak(A('simpanMurid', { nama: 'Tiga', kelas: '1 A', tingkatan: 7 }), 'VALIDASI');
  tolak(A('simpanMurid', { murid_id: 'M-tiada', nama: 'Empat', kelas: '1 A' }), 'TIDAK_DIJUMPAI');
});
ujian('tukarStatusMurid: Berpindah diterima, status rekaan ditolak', () => {
  eq(sihat(A('tukarStatusMurid', { murid_id: 'M-demo0002', status: 'Berpindah' })).murid.status, 'Berpindah');
  tolak(A('tukarStatusMurid', { murid_id: 'M-demo0002', status: 'Hilang' }), 'VALIDASI');
});

console.log('\n== Pengguna ==');
let guruBaru, kataSementara;
ujian('tambah guru: kata laluan sementara dipulangkan, boleh login dan wajib tukar', () => {
  const r = sihat(A('simpanPengguna', { nama: 'Cikgu Baru', username: 'Cikgu.Baru', peranan: 'Guru' }));
  guruBaru = r.pengguna; kataSementara = r.kata_laluan_sementara;
  eq(guruBaru.username, 'cikgu.baru'); eq(kataSementara.length, 10);
  eq(sihat(m.api('login', { username: 'cikgu.baru', kata_laluan: kataSementara })).wajib_tukar_kata_laluan, true);
});
ujian('listPengguna tidak mendedahkan hash atau salt', () => {
  const t = JSON.stringify(sihat(A('listPengguna')));
  assert(!/password_hash|salt|1000\$/.test(t), t.substring(0, 300));
});
ujian('username duplicate dan tidak sah ditolak; peranan rekaan ditolak', () => {
  tolak(A('simpanPengguna', { nama: 'Lain', username: 'cikgu.baru', peranan: 'Guru' }), 'DUPLICATE');
  tolak(A('simpanPengguna', { nama: 'Lain', username: 'ab', peranan: 'Guru' }), 'VALIDASI');
  tolak(A('simpanPengguna', { nama: 'Lain', username: '=cmd', peranan: 'Guru' }), 'VALIDASI');
  tolak(A('simpanPengguna', { nama: 'Lain', username: 'lain.orang', peranan: 'Superadmin' }), 'VALIDASI');
});
ujian('reset kata laluan: sesi lama mati, kata laluan lama gagal, yang baharu berjaya', () => {
  const t = sihat(m.api('login', { username: 'cikgu.baru', kata_laluan: kataSementara })).token;
  const r = sihat(A('resetKataLaluan', { pengguna_id: guruBaru.pengguna_id }));
  tolak(m.api('me', {}, t), 'TIADA_SESI');
  tolak(m.api('login', { username: 'cikgu.baru', kata_laluan: kataSementara }), 'LOGIN_GAGAL');
  sihat(m.api('login', { username: 'cikgu.baru', kata_laluan: r.kata_laluan_sementara }));
  kataSementara = r.kata_laluan_sementara;
});
ujian('nyahaktif: sesi mati dan tidak boleh login; aktifkan semula boleh', () => {
  const t = sihat(m.api('login', { username: 'cikgu.baru', kata_laluan: kataSementara })).token;
  eq(sihat(A('nyahaktifPengguna', { pengguna_id: guruBaru.pengguna_id, aktif: false })).pengguna.aktif, false);
  tolak(m.api('me', {}, t), 'TIADA_SESI');
  tolak(m.api('login', { username: 'cikgu.baru', kata_laluan: kataSementara }));
  sihat(A('nyahaktifPengguna', { pengguna_id: guruBaru.pengguna_id, aktif: true }));
  sihat(m.api('login', { username: 'cikgu.baru', kata_laluan: kataSementara }));
});
ujian('admin tidak boleh nyahaktif, reset atau turunkan peranan diri sendiri', () => {
  const diri = sihat(A('me')).pengguna_id;
  tolak(A('nyahaktifPengguna', { pengguna_id: diri, aktif: false }), 'VALIDASI');
  tolak(A('resetKataLaluan', { pengguna_id: diri }), 'VALIDASI');
  tolak(A('simpanPengguna', { pengguna_id: diri, nama: 'Admin', peranan: 'Guru' }), 'VALIDASI');
});
ujian('boleh ada 3 admin', () => {
  sihat(A('simpanPengguna', { nama: 'Admin Dua', username: 'admin.dua', peranan: 'Admin' }));
  sihat(A('simpanPengguna', { nama: 'Admin Tiga', username: 'admin.tiga', peranan: 'Admin' }));
  eq(sihat(A('listPengguna')).pengguna.filter(p => p.peranan === 'Admin' && p.aktif).length, 3);
});

console.log('\n== Senarai dan tetapan ==');
ujian('tambah kategori baharu dan sembunyikan satu pencapaian', () => {
  const s = sihat(A('simpanSenarai', { jenis: 'kategori', item: [{ nilai: 'Seni Budaya', aktif: true }] }));
  assert(s.kategori.includes('Seni Budaya'));
  const p = sihat(A('simpanSenarai', { jenis: 'pencapaian', item: [{ nilai: 'Saguhati', aktif: false }] }));
  assert(!p.pencapaian.includes('Saguhati'));
  assert(p.semua.some(x => x.nilai === 'Saguhati' && !x.aktif));
});
ujian('peringkat tidak boleh diubah; "Penyertaan sahaja" tidak boleh dimatikan; nilai kosong ditolak', () => {
  tolak(A('simpanSenarai', { jenis: 'peringkat', item: [{ nilai: 'Dunia', aktif: true }] }), 'VALIDASI');
  tolak(A('simpanSenarai', { jenis: 'pencapaian', item: [{ nilai: 'Penyertaan sahaja', aktif: false }] }), 'VALIDASI');
  tolak(A('simpanSenarai', { jenis: 'kategori', item: [{ nilai: '  ', aktif: true }] }), 'VALIDASI');
});
ujian('simpanTetapan: disimpan; tahun salah dan nama bermula "=" ditolak', () => {
  eq(sihat(A('simpanTetapan', { nama_sekolah: 'SK Ujian', tahun_semasa: '2027' })).nama_sekolah, 'SK Ujian');
  eq(sihat(G('me')).tahun_semasa, '2027');
  tolak(A('simpanTetapan', { nama_sekolah: 'SK Ujian', tahun_semasa: '27' }), 'VALIDASI');
  tolak(A('simpanTetapan', { nama_sekolah: '=HYPERLINK("x")', tahun_semasa: '2027' }), 'VALIDASI');
});

console.log('\n== Data demo ==');
ujian('kosongkanDemo perlu pengesahan', () => tolak(A('kosongkanDemo', {}), 'PERLU_PENGESAHAN'));
ujian('kosongkanDemo: demo hilang, data sebenar kekal, guru demo tidak boleh login', () => {
  const sebenar = m.jadual('murid').filter(x => !x.is_demo).length;
  sihat(A('kosongkanDemo', { sahkan: true }));
  eq(m.jadual('murid').filter(x => x.is_demo).length, 0);
  eq(m.jadual('murid').length, sebenar);
  tolak(G('listMurid'), 'TIADA_SESI');
  tolak(m.api('login', { username: 'guru.demo1', kata_laluan: 'Demo@1234' }));
});
ujian('muatDemo: 30 murid demo kembali', () => {
  sihat(A('muatDemo', { sahkan: true }));
  eq(m.jadual('murid').filter(x => x.is_demo).length, 30);
});
ujian('log_audit merekod import, tambah, reset kata laluan; tiada kata laluan dalam log', () => {
  const log = m.jadual('log_audit');
  ['import_murid', 'tambah', 'edit', 'reset_katalaluan'].forEach(t => assert(log.some(l => l.tindakan === t), t));
  assert(!JSON.stringify(log).includes(kataSementara));
});

console.log('\n== Naik taraf Sheet versi awal ==');
ujian('naikTarafSekolah: tambah Zon/Keempat/Kelima yang tiada, tidak sentuh data sebenar, selamat diulang', () => {
  const n = buatMock();
  n.run('setupSystem()');
  // tiru Sheet lama: buang tiga pilihan baharu
  n.run(`(function(){ var b = bacaJadual_('senarai').filter(function(r){ return ['Zon','Tempat Keempat','Tempat Kelima'].indexOf(r.nilai) >= 0; }).map(function(r){ return r._baris; }); padamBaris_('senarai', b); setTetapan_('NAMA_SEKOLAH','[Nama Sekolah]'); })()`);
  n.run(`tambahBaris_('murid', [{ murid_id: 'M-sebenar', no_murid: 'X1', nama: 'Sebenar', tingkatan: 1, kelas: '1 A', status: 'Aktif', created_at: new Date(), is_demo: false }])`);
  eq(n.run('naikTarafSekolah()').ditambah, 3);
  eq(n.run('naikTarafSekolah()').ditambah, 0);
  eq(n.jadual('senarai').length, 21);
  eq(n.jadual('murid').filter(x => x.murid_id === 'M-sebenar').length, 1);
  eq(n.jadual('murid').length, 31);
  eq(n.run("getTetapan_('NAMA_SEKOLAH')"), 'SK ISKANDAR PERDANA');
});

console.log('\n' + lulus + ' lulus, ' + gagal + ' gagal');
process.exit(gagal ? 1 : 0);
