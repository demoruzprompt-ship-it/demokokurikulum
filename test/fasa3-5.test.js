'use strict';
// Ujian Fasa 3 (aktiviti, penyertaan), Fasa 4 (fail) dan Fasa 5 (profil, statistik, CSV)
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
const admin = sihat(m.api('login', { username: 'admin', kata_laluan: setup.kataLaluanAdmin })).token;
sihat(m.api('tukarKataLaluan', { kata_lama: setup.kataLaluanAdmin, kata_baru: 'Ujian#Admin2026' }, admin));
const g1 = sihat(m.api('login', { username: 'guru.demo1', kata_laluan: 'Demo@1234' })).token;
const g2 = sihat(m.api('login', { username: 'guru.demo2', kata_laluan: 'Demo@1234' })).token;
const A = (a, d) => m.api(a, d, admin);
const G1 = (a, d) => m.api(a, d, g1);
const G2 = (a, d) => m.api(a, d, g2);

console.log('\n== Fasa 5: keputusan data demo (diuji dahulu, sebelum data diubah) ==');
ujian('statistik 2026: murid unik 12/3/12/10/7/3; jumlah 47 penyertaan, 20 murid unik, 26 pencapaian', () => {
  const s = sihat(A('statistik', { tahun: '2026' }));
  deq(s.peringkat.map(p => p.peringkat), ['Sekolah', 'Zon', 'Daerah', 'Negeri', 'Kebangsaan', 'Antarabangsa']);
  deq(s.peringkat.map(p => p.murid), [12, 3, 12, 10, 7, 3]);
  deq(s.peringkat.map(p => p.penyertaan), [12, 3, 12, 10, 7, 3]);
  deq(s.peringkat.map(p => p.pencapaian), [5, 3, 6, 5, 4, 3]);
  deq(s.jumlah, { murid: 20, penyertaan: 47, pencapaian: 26 });
  eq(s.jumlah_murid, 30); eq(s.jumlah_aktiviti, 12);
});
ujian('statistik: tahun tanpa data semua 0; tapis kategori dan tingkatan berfungsi', () => {
  deq(sihat(A('statistik', { tahun: '2001' })).jumlah, { murid: 0, penyertaan: 0, pencapaian: 0 });
  const k = ['Sukan & Permainan', 'Unit Beruniform', 'Kelab & Persatuan'].map(x => sihat(A('statistik', { tahun: '2026', kategori: x })).jumlah.penyertaan);
  eq(k[0] + k[1] + k[2], 47);
  let t = 0;
  for (let i = 1; i <= 5; i++) t += sihat(A('statistik', { tahun: '2026', tingkatan: String(i) })).jumlah.penyertaan;
  eq(t, 47);
});
ujian('profil D019: 5 penyertaan, tertinggi Antarabangsa, ada sijil dan surat BSKK', () => {
  const p = sihat(G1('getMuridProfil', { murid_id: 'M-demo0019' }));
  eq(p.jumlah, 5); eq(p.peringkat_tertinggi, 'Antarabangsa');
  eq(p.pecahan.reduce((n, x) => n + x.bilangan, 0), 5);
  assert(p.penyertaan.some(x => x.sijil.length) && p.penyertaan.some(x => x.surat.length));
});
ujian('listMurid: D001 4 penyertaan (Kebangsaan); 10 murid belum pernah menyertai', () => {
  const l = sihat(G1('listMurid')).murid;
  const d1 = l.filter(x => x.no_murid === 'D001')[0];
  eq(d1.bil_penyertaan, 4); eq(d1.peringkat_tertinggi, 'Kebangsaan');
  eq(l.filter(x => x.bil_penyertaan === 0).length, 10);
});

console.log('\n== Fasa 3: aktiviti ==');
const BORANG = { nama_aktiviti: 'Kejohanan Catur Zon', kategori: 'Sukan & Permainan', peringkat: 'Zon', tarikh_mula: '2026-11-02', lokasi: 'Dewan' };
let akt;
ujian('listAktiviti: 12 aktiviti demo, bilangan murid dan status surat betul', () => {
  const l = sihat(G1('listAktiviti')).aktiviti;
  eq(l.length, 12);
  eq(l.reduce((n, a) => n + a.bil_murid, 0), 47);
  eq(l.filter(a => a.ada_surat).length, 4);
});
ujian('guru cipta aktiviti; tarikh_tamat lalai = tarikh_mula; tahun dikira', () => {
  akt = sihat(G1('simpanAktiviti', BORANG)).aktiviti_id;
  const a = sihat(G1('getAktiviti', { aktiviti_id: akt })).aktiviti;
  eq(a.tarikh_mula, '2026-11-02'); eq(a.tarikh_tamat, '2026-11-02'); eq(a.tahun, 2026); eq(a.boleh_ubah, true);
});
ujian('validasi aktiviti: nama pendek, kategori/peringkat rekaan, tarikh mustahil, tamat sebelum mula', () => {
  [{ nama_aktiviti: 'ab' }, { kategori: 'Rekaan' }, { peringkat: 'Dunia' }, { tarikh_mula: '2026-02-30' }, { tarikh_mula: 'semalam' },
   { tarikh_tamat: '2026-11-01' }, { catatan: 'x'.repeat(501) }].forEach(u => tolak(G1('simpanAktiviti', Object.assign({}, BORANG, u)), 'VALIDASI'));
});
ujian('guru lain tidak boleh edit atau padam aktiviti bukan miliknya; admin boleh', () => {
  tolak(G2('simpanAktiviti', Object.assign({ aktiviti_id: akt }, BORANG)), 'TIADA_KEBENARAN');
  tolak(G2('padamAktiviti', { aktiviti_id: akt }), 'TIADA_KEBENARAN');
  eq(sihat(G2('getAktiviti', { aktiviti_id: akt })).aktiviti.boleh_ubah, false);
  sihat(A('simpanAktiviti', Object.assign({}, BORANG, { aktiviti_id: akt, lokasi: 'Dewan Besar' })));
});

console.log('\n== Fasa 3: penyertaan ==');
const SEPULUH = Array.from({ length: 10 }, (_, i) => 'M-demo' + String(i + 1).padStart(4, '0'));
ujian('tambah 10 murid sekali gus', () => {
  eq(sihat(G1('tambahPenyertaan', { aktiviti_id: akt, murid_ids: SEPULUH, pencapaian: 'Tempat Keempat' })).ditambah, 10);
  eq(sihat(G1('getAktiviti', { aktiviti_id: akt })).peserta.length, 10);
});
ujian('duplicate ditolak dengan mesej jelas; campuran dilangkau dan dilaporkan', () => {
  const r = tolak(G1('tambahPenyertaan', { aktiviti_id: akt, murid_ids: ['M-demo0001'] }), 'DUPLICATE');
  assert(r.mesej.length > 20);
  const c = sihat(G1('tambahPenyertaan', { aktiviti_id: akt, murid_ids: ['M-demo0001', 'M-demo0011', 'M-demo0011'] }));
  eq(c.ditambah, 1); eq(c.duplikat.length, 2);
});
ujian('murid tidak wujud, murid tidak aktif, ID prototaip dan pencapaian rekaan ditolak', () => {
  tolak(G1('tambahPenyertaan', { aktiviti_id: akt, murid_ids: ['M-tiada'] }), 'VALIDASI');
  tolak(G1('tambahPenyertaan', { aktiviti_id: akt, murid_ids: ['__proto__', 'constructor'] }), 'VALIDASI');
  sihat(A('tukarStatusMurid', { murid_id: 'M-demo0012', status: 'Berpindah' }));
  tolak(G1('tambahPenyertaan', { aktiviti_id: akt, murid_ids: ['M-demo0012'] }), 'VALIDASI');
  tolak(G1('tambahPenyertaan', { aktiviti_id: akt, murid_ids: ['M-demo0013'], pencapaian: 'Juara Dunia' }), 'VALIDASI');
  tolak(G1('tambahPenyertaan', { aktiviti_id: akt, murid_ids: [] }), 'VALIDASI');
});
let peserta;
ujian('edit dan soft delete ikut pemilik; selepas padam boleh ditambah semula', () => {
  peserta = sihat(G1('getAktiviti', { aktiviti_id: akt })).peserta;
  const p = peserta.filter(x => x.murid_id === 'M-demo0002')[0];
  tolak(G2('kemaskiniPenyertaan', { penyertaan_id: p.penyertaan_id, pencapaian: 'Johan' }), 'TIADA_KEBENARAN');
  tolak(G2('padamPenyertaan', { penyertaan_id: p.penyertaan_id }), 'TIADA_KEBENARAN');
  sihat(G1('kemaskiniPenyertaan', { penyertaan_id: p.penyertaan_id, pencapaian: 'Johan', catatan: '=1+1' }));
  sihat(G1('padamPenyertaan', { penyertaan_id: p.penyertaan_id }));
  eq(m.jadual('penyertaan').filter(x => x.penyertaan_id === p.penyertaan_id)[0].dipadam, true);
  eq(sihat(G1('getAktiviti', { aktiviti_id: akt })).peserta.length, 10);
  sihat(G1('tambahPenyertaan', { aktiviti_id: akt, murid_ids: ['M-demo0002'] }));
});

console.log('\n== Fasa 4: fail ==');
const b64 = (awal, saiz) => Buffer.concat([Buffer.from(awal), Buffer.alloc(saiz || 100, 65)]).toString('base64');
const PDF = b64('%PDF-1.4\n', 3 * 1024 * 1024);
const JPG = b64([0xFF, 0xD8, 0xFF, 0xE0], 4 * 1024 * 1024);
const PNG = b64([0x89, 0x50, 0x4E, 0x47, 13, 10, 26, 10]);
let pid, sijilId, suratId;
const sijil = (token, ubah) => token('uploadSijil', Object.assign({ penyertaan_id: pid, jenis_sijil: 'Penyertaan', nama_fail: 'sijil ali.pdf', mime_type: 'application/pdf', kandungan: PDF }, ubah));
ujian('muat naik PDF 3 MB: berjaya, nama fail Drive ikut BSD, boleh dibuka semula tepat', () => {
  pid = sihat(G1('getAktiviti', { aktiviti_id: akt })).peserta[0].penyertaan_id;
  sijilId = sihat(sijil(G1)).sijil_id;
  const f = sihat(G2('getFile', { jenis: 'sijil', id: sijilId }));
  eq(f.mime_type, 'application/pdf'); eq(f.kandungan, PDF);
  const nama = Object.values(m.drive.files).map(x => x._nama).filter(n => n.includes(pid));
  assert(/^SIJIL_Penyertaan_N-[0-9a-z]+_\d{14}\.pdf$/.test(nama[0]), nama[0]);
});
ujian('muat naik JPG 4 MB (jenis Pencapaian) dan PNG kecil berjaya', () => {
  sihat(sijil(G1, { jenis_sijil: 'Pencapaian', nama_fail: 'a.jpg', mime_type: 'image/jpeg', kandungan: JPG }));
  sihat(sijil(G1, { jenis_sijil: 'Pencapaian', nama_fail: 'a.png', mime_type: 'image/png', kandungan: PNG }));
});
ujian('jenis sama menggantikan: hanya satu sijil aktif setiap jenis', () => {
  const s = m.jadual('sijil').filter(x => x.penyertaan_id === pid);
  eq(s.length, 3); eq(s.filter(x => !x.dipadam).length, 2);
});
ujian('ditolak: .exe, PDF palsu, sambungan tak sepadan, 8 MB, base64 rosak, jenis sijil rekaan', () => {
  tolak(sijil(G1, { nama_fail: 'virus.exe', mime_type: 'application/x-msdownload', kandungan: b64('MZ') }), 'VALIDASI');
  tolak(sijil(G1, { kandungan: b64('ini fail teks biasa') }), 'VALIDASI');
  tolak(sijil(G1, { nama_fail: 'a.exe' }), 'VALIDASI');
  tolak(sijil(G1, { mime_type: 'text/html', nama_fail: 'a.html', kandungan: b64('<script>') }), 'VALIDASI');
  tolak(sijil(G1, { kandungan: b64('%PDF', 8 * 1024 * 1024) }), 'VALIDASI');
  tolak(sijil(G1, { kandungan: 'bukan base64 !!!' }), 'VALIDASI');
  tolak(sijil(G1, { jenis_sijil: 'Rekaan' }), 'VALIDASI');
});
ujian('guru lain tidak boleh ganti atau padam sijil orang', () => {
  tolak(sijil(G2), 'TIADA_KEBENARAN');
  tolak(G2('padamSijil', { sijil_id: sijilId }), 'TIADA_KEBENARAN');
});
ujian('getFile: tanpa token, ID rawak, jenis rekaan, ID Drive terus - semua ditolak', () => {
  tolak(m.api('getFile', { jenis: 'sijil', id: sijilId }), 'TIADA_SESI');
  tolak(G1('getFile', { jenis: 'sijil', id: 'C-rawak123' }), 'TIDAK_DIJUMPAI');
  tolak(G1('getFile', { jenis: 'tetapan', id: sijilId }), 'TIDAK_DIJUMPAI');
  tolak(G1('getFile', { jenis: 'sijil', id: m.tetapan('DEMO_SIJIL_FILE_ID') }), 'TIDAK_DIJUMPAI');
  assert(!JSON.stringify(sihat(G1('getAktiviti', { aktiviti_id: akt }))).includes('drive_file_id'));
});
ujian('padam sijil: tidak boleh dibuka lagi', () => {
  sihat(G1('padamSijil', { sijil_id: sijilId }));
  tolak(G1('getFile', { jenis: 'sijil', id: sijilId }), 'TIDAK_DIJUMPAI');
});
ujian('surat BSKK pada A04 muncul pada aktiviti dan profil SEMUA muridnya', () => {
  suratId = sihat(G1('uploadSurat', { aktiviti_id: 'A-demo0004', tajuk_surat: 'Surat Ujian', no_rujukan: 'BSKK/1', tarikh_surat: '2026-06-02', nama_fail: 's.pdf', mime_type: 'application/pdf', kandungan: b64('%PDF') })).surat_id;
  const a = sihat(G1('getAktiviti', { aktiviti_id: 'A-demo0004' }));
  assert(a.surat.some(s => s.surat_id === suratId));
  a.peserta.forEach(p => assert(sihat(G1('getMuridProfil', { murid_id: p.murid_id })).penyertaan.some(x => x.surat.some(s => s.surat_id === suratId))));
  tolak(G2('padamSurat', { surat_id: suratId }), 'TIADA_KEBENARAN');
  sihat(A('padamSurat', { surat_id: suratId }));
});
ujian('aktiviti dipadam: hilang dari senarai, statistik dan fail tidak boleh dibuka', () => {
  const lama = sihat(A('statistik', { tahun: '2026' })).jumlah.penyertaan;
  const s = sihat(sijil(G1)).sijil_id;
  sihat(G1('padamAktiviti', { aktiviti_id: akt }));
  tolak(G1('getAktiviti', { aktiviti_id: akt }), 'TIDAK_DIJUMPAI');
  tolak(G1('getFile', { jenis: 'sijil', id: s }), 'TIDAK_DIJUMPAI');
  eq(sihat(A('statistik', { tahun: '2026' })).jumlah.penyertaan, lama - 11);
});

console.log('\n== Fasa 5: eksport CSV ==');
ujian('guru ditolak statistik dan eksportCsv', () => {
  tolak(G1('statistik', {}), 'TIADA_KEBENARAN');
  tolak(G1('eksportCsv', { jenis: 'murid' }), 'TIADA_KEBENARAN');
});
ujian('CSV murid: ada BOM, lajur tersusun, tiada no_kp, formula dineutralkan', () => {
  sihat(A('simpanMurid', { nama: 'Ujian Csv', kelas: '=HYPERLINK("x")', tingkatan: 1, no_kp: '150101101234' }));
  const c = sihat(A('eksportCsv', { jenis: 'murid' }));
  assert(c.csv.charCodeAt(0) === 0xFEFF);
  assert(c.csv.includes('No. Murid,Nama,Tingkatan,Kelas,Status,Jumlah Penyertaan,Jumlah Pencapaian,Sekolah,Zon,'));
  assert(c.csv.includes('"\'=HYPERLINK(""x"")"'), 'formula tidak dineutralkan');
  assert(!c.csv.includes('150101101234'));
});
ujian('CSV statistik ada baris Jumlah; jenis rekaan ditolak', () => {
  assert(/\r\nJumlah,\d+,\d+,\d+\r\n/.test(sihat(A('eksportCsv', { jenis: 'statistik', tahun: '2026' })).csv));
  tolak(A('eksportCsv', { jenis: 'pengguna' }), 'VALIDASI');
});

console.log('\n== Data sebenar vs demo ==');
ujian('akaun demo TIDAK nampak data sebenar; guru sebenar nampak', () => {
  const murid = sihat(A('simpanMurid', { nama: 'Rahsia Sebenar', kelas: '2 A', tingkatan: 2 })).murid.murid_id;
  const akt2 = sihat(A('simpanAktiviti', Object.assign({}, BORANG, { nama_aktiviti: 'Aktiviti Rahsia' }))).aktiviti_id;
  sihat(A('tambahPenyertaan', { aktiviti_id: akt2, murid_ids: [murid] }));
  const demo = JSON.stringify([sihat(G1('listMurid')), sihat(G1('listAktiviti'))]);
  assert(!demo.includes('Rahsia'), 'bocor kepada akaun demo');
  tolak(G1('getMuridProfil', { murid_id: murid }), 'TIDAK_DIJUMPAI');
  tolak(G1('getAktiviti', { aktiviti_id: akt2 }), 'TIDAK_DIJUMPAI');
  tolak(G1('tambahPenyertaan', { aktiviti_id: 'A-demo0001', murid_ids: [murid] }), 'VALIDASI');
  const u = sihat(A('simpanPengguna', { nama: 'Guru Sebenar', username: 'guru.sebenar', peranan: 'Guru' }));
  const t = sihat(m.api('login', { username: 'guru.sebenar', kata_laluan: u.kata_laluan_sementara })).token;
  sihat(m.api('tukarKataLaluan', { kata_lama: u.kata_laluan_sementara, kata_baru: 'Guru#Sebenar26' }, t));
  assert(JSON.stringify(sihat(m.api('listAktiviti', {}, t))).includes('Aktiviti Rahsia'));
  sihat(A('padamAktiviti', { aktiviti_id: akt2 }));
});
ujian('kosongkanDemo selepas percubaan guru demo: semua rekod percubaan hilang, rekod admin kekal', () => {
  const baru = sihat(A('simpanAktiviti', Object.assign({}, BORANG, { nama_aktiviti: 'Aktiviti Sebenar' }))).aktiviti_id;
  const murid = sihat(A('simpanMurid', { nama: 'Murid Sebenar', kelas: '1 A', tingkatan: 1 })).murid.murid_id;
  sihat(A('tambahPenyertaan', { aktiviti_id: baru, murid_ids: [murid] }));
  sihat(G1('simpanAktiviti', Object.assign({}, BORANG, { nama_aktiviti: 'Percubaan Guru Demo' })));
  sihat(A('kosongkanDemo', { sahkan: true }));
  deq(sihat(A('listAktiviti')).aktiviti.map(a => a.nama_aktiviti), ['Aktiviti Sebenar']);
  eq(sihat(A('statistik', {})).jumlah.penyertaan, 1);
  eq(m.jadual('sijil').filter(x => x.is_demo).length, 0);
});
ujian('log_audit merekod muat_naik, buka_fail, padam dan eksport', () => {
  const t = m.jadual('log_audit').map(l => l.tindakan);
  ['muat_naik', 'buka_fail', 'padam', 'eksport'].forEach(x => assert(t.includes(x), x));
});

console.log('\n== Fasa 6: semakan menyeluruh ==');
ujian('SETIAP action selain login ditolak tanpa token; doGet tidak bocor data', () => {
  const semua = JSON.parse(JSON.stringify(m.run('Object.keys(ACTIONS_)'))).filter(a => a !== 'login');
  eq(semua.length, 33);
  semua.forEach(a => tolak(m.api(a, { sahkan: true }), 'TIADA_SESI'));
  eq(m.run('doGet({}).getContent()'), 'API aktif');
});
ujian('nama action berbahaya ditolak', () => {
  ['__proto__', 'constructor', 'toString', 'setupSystem', 'clearDemoData', 'bacaJadual_'].forEach(a => tolak(m.api(a, {}, admin), 'ACTION_TIDAK_DIKENALI'));
});

console.log('\n' + lulus + ' lulus, ' + gagal + ' gagal');
process.exit(gagal ? 1 : 0);
