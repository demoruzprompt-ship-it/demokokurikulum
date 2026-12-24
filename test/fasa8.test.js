'use strict';
// Ujian Fasa 8: No. KP, PPKI, Naik Tahun, guru pukal dan naik taraf data lama.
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
function tolak(r, kod) { assert(r.ok === false, 'dijangka ditolak tetapi ok'); if (kod) eq(r.kod, kod, 'kod: ' + JSON.stringify(r)); return r; }

function sediakan() {
  const m = buatMock();
  const setup = m.run('setupSystem()');
  const admin = sihat(m.api('login', { username: 'admin', kata_laluan: setup.kataLaluanAdmin })).token;
  sihat(m.api('tukarKataLaluan', { kata_lama: setup.kataLaluanAdmin, kata_baru: 'Ujian#Admin2026' }, admin));
  return { m, admin, A: (a, d) => m.api(a, d, admin) };
}
const murid = (m, id) => m.jadual('murid').filter((x) => x.murid_id === id)[0];

console.log('\n== No. KP dan PPKI ==');
const { m, A } = sediakan();
const guru = sihat(m.api('login', { username: 'guru.demo1', kata_laluan: 'Demo@1234' })).token;
let ppki;
ujian('PPKI diterima; tahun dipisahkan daripada kelas', () => {
  ppki = sihat(A('simpanMurid', { nama: 'Murid Khas', tahun: 'PPKI', kelas: 'Mawar', no_kp: '170101-10-5555' })).murid;
  eq(ppki.tahun, 'PPKI'); eq(ppki.kelas, 'Mawar'); eq(ppki.no_murid, undefined);
  const b = sihat(A('simpanMurid', { nama: 'Murid Empat', kelas: '4 Amanah' })).murid;
  eq(b.tahun, 4); eq(b.kelas, 'Amanah');
  tolak(A('simpanMurid', { nama: 'Murid Silap', tahun: '3', kelas: '4 Amanah' }), 'VALIDASI');
});
ujian('cariKp: padan sebahagian No. KP, kurang 4 digit tiada hasil, No. KP tidak dipulangkan', () => {
  const r = sihat(m.api('cariKp', { digit: '170101105' }, guru));
  eq(r.murid_id.length, 0);   // akaun demo tidak nampak murid sebenar
  const s = sihat(A('cariKp', { digit: '170101-10' }));
  deq(s.murid_id, [ppki.murid_id]);
  eq(sihat(A('cariKp', { digit: '170' })).murid_id.length, 0);
  assert(!JSON.stringify(s).includes('170101105555'));
});
ujian('statistik dan carta mengira PPKI', () => {
  const s = sihat(A('statistik', { tahun_murid: 'PPKI' }));
  eq(s.tahun_murid, 'PPKI'); eq(s.jumlah_murid, 1);
  eq(s.carta.tahun_murid.length, 7); eq(s.carta.tahun_murid[6].label, 'PPKI'); eq(s.carta.tahun_murid[6].jumlah, 1);
});

console.log('\n== Naik Tahun ==');
ujian('pratonton tidak menulis; guru tidak dibenarkan', () => {
  const sebelum = JSON.stringify(m.jadual('murid'));
  const p = sihat(A('naikTahun', {}));
  eq(p.boleh, true); eq(p.ringkas.length, 7);
  eq(JSON.stringify(m.jadual('murid')), sebelum);
  tolak(m.api('naikTahun', { sahkan: true }, guru), 'TIADA_KEBENARAN');
});
ujian('naik: 1-5 naik satu, 6 jadi Tamat, PPKI kekal, rekod lama kekal tahun asal, tidak boleh dua kali', () => {
  const d1 = murid(m, 'M-demo0001'), d26 = murid(m, 'M-demo0026');
  eq(d1.tahun, 1); eq(d26.tahun, 6);
  const tahun = Number(sihat(A('getTetapanAwam')).tahun_semasa);
  const laporanSebelum = sihat(A('dataLaporan', { tahun: '2026' })).senarai;
  const ahliLama = m.jadual('keahlian').filter((k) => k.sesi === tahun);
  const r = sihat(A('naikTahun', { sahkan: true, tukar_tahun_semasa: true, bawa_keahlian: true }));
  eq(r.tahun_semasa, tahun + 1); assert(r.dinaikkan > 0 && r.tamat > 0);
  eq(murid(m, 'M-demo0001').tahun, 2); eq(murid(m, 'M-demo0001').kelas, 'Amanah');
  // Keahlian dibawa ke sesi baharu kecuali murid Tamat; sesi lama kekal; salin sekali lagi tiada apa-apa
  const ahliBaharu = m.jadual('keahlian').filter((k) => k.sesi === tahun + 1);
  const aktifLagi = ahliLama.filter((k) => murid(m, k.murid_id).status === 'Aktif');
  assert(ahliLama.length > aktifLagi.length && aktifLagi.length > 0);
  eq(r.keahlian, aktifLagi.length);
  deq(ahliBaharu.map((k) => k.murid_id + k.unit_id).sort(), aktifLagi.map((k) => k.murid_id + k.unit_id).sort());
  eq(m.jadual('keahlian').filter((k) => k.sesi === tahun).length, ahliLama.length);
  tolak(A('salinKeahlian'), 'VALIDASI');
  eq(murid(m, 'M-demo0026').status, 'Tamat'); eq(murid(m, 'M-demo0026').tahun, 6);
  eq(murid(m, ppki.murid_id).tahun, 'PPKI');
  deq(sihat(A('dataLaporan', { tahun: '2026' })).senarai, laporanSebelum, 'laporan 2026 berubah selepas naik tahun');
  tolak(A('naikTahun', { sahkan: true }), 'VALIDASI');
});

console.log('\n== Guru pukal ==');
const TEKS = ['Nama\tUsername\tPeranan', 'CIKGU AMINAH BINTI ALI\t\t', 'Puan Aminah binti Ali Hassan\t\t', 'Ahmad bin Abu\tahmad.abu\tAdmin',
  'Salah Peranan\t\tPengetua', 'Ahmad bin Abu\t\t'].join('\n');
ujian('pratonton: username dijana tanpa gelaran dan unik; ralat dan duplicate ditanda', () => {
  const p = sihat(A('importPengguna', { teks: TEKS }));
  deq(p.sah.map((g) => g.username), ['aminah.ali', 'aminah.ali2', 'ahmad.abu']);
  eq(p.ralat.length, 1); eq(p.duplikat.length, 1); eq(p.akaun.length, 0);
});
ujian('sahkan: akaun dicipta, boleh login, wajib tukar kata laluan; had 15 setiap panggilan', () => {
  const r = sihat(A('importPengguna', { teks: TEKS, sahkan: true }));
  eq(r.akaun.length, 3);
  const a = r.akaun[0];
  eq(sihat(m.api('login', { username: a.username, kata_laluan: a.kata_laluan_sementara })).wajib_tukar_kata_laluan, true);
  assert(!JSON.stringify(m.jadual('pengguna')).includes(a.kata_laluan_sementara));
  const banyak = ['Nama']; for (let i = 0; i < 16; i++) banyak.push('Guru Nombor ' + i);
  tolak(A('importPengguna', { teks: banyak.join('\n'), sahkan: true }), 'VALIDASI');
  tolak(m.api('importPengguna', { teks: 'Nama\nX Y' }, guru), 'TIADA_KEBENARAN');
});

console.log('\n== Naik taraf data lama ==');
ujian('Sheet versi lama: tingkatan jadi tahun, kelas dibersihkan, rekod penyertaan diisi, sekali sahaja', () => {
  const s = sediakan();
  // tiru Sheet lama: header "tingkatan", kelas "1 Amanah", penyertaan tanpa tahun/kelas
  s.m.run(`(function(){
    var sh = ss_().getSheetByName('murid'); var peta = petaLajur_(sh);
    sh.getRange(1, peta.tahun + 1).setValue('tingkatan');
    PETA_MEMO_ = {};
    var semua = bacaJadual_('murid'); semua.forEach(function (x) { x.kelas = x.tingkatan + ' ' + x.kelas; });
    tulisLajur_('murid', semua, ['kelas']);
    var p = bacaJadual_('penyertaan'); p.forEach(function (x) { x.tahun_murid = ''; x.kelas_murid = ''; });
    tulisLajur_('penyertaan', p, ['tahun_murid', 'kelas_murid']);
    setTetapan_('VERSI_SKEMA', '1'); PETA_MEMO_ = {};
  })()`);
  const l = sihat(s.A('listMurid')).murid;   // permintaan pertama menaik taraf
  eq(s.m.run("getTetapan_('VERSI_SKEMA')"), '6');
  const d1 = l.filter((x) => x.murid_id === 'M-demo0001')[0];
  eq(d1.tahun, 1); eq(d1.kelas, 'Amanah'); eq(l.length, 30);
  const p = s.m.jadual('penyertaan');
  assert(p.every((x) => x.kelas_murid && x.tahun_murid >= 1), 'penyertaan tidak diisi');
  eq(s.m.run('naikTarafData_()'), false);
});

console.log('\n' + lulus + ' lulus, ' + gagal + ' gagal');
process.exit(gagal ? 1 : 0);
