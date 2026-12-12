'use strict';
// Ujian Fasa 7: data laporan Excel (tindakan dataLaporan). Hanya data demo.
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
const jumlah = (a) => a.reduce((x, y) => x + y, 0);

const m = buatMock();
const setup = m.run('setupSystem()');
const admin = sihat(m.api('login', { username: 'admin', kata_laluan: setup.kataLaluanAdmin })).token;
sihat(m.api('tukarKataLaluan', { kata_lama: setup.kataLaluanAdmin, kata_baru: 'Ujian#Admin2026' }, admin));
const guru = sihat(m.api('login', { username: 'guru.demo1', kata_laluan: 'Demo@1234' })).token;
const A = (a, d) => m.api(a, d, admin);

console.log('\n== Fasa 7: data laporan ==');
const L = sihat(A('dataLaporan', { tahun: '2026' }));

ujian('struktur: peringkat Zon-Antarabangsa (tanpa Sekolah) dan 3 kategori ikut susunan Excel', () => {
  deq(L.peringkat, ['Zon', 'Daerah', 'Negeri', 'Kebangsaan', 'Antarabangsa']);
  deq(L.kategori, ['KELAB & PERSATUAN', 'SUKAN & PERMAINAN', 'PASUKAN BADAN BERUNIFORM']);
  eq(L.tahun, 2026); eq(L.nama_sekolah, m.run("getTetapan_('NAMA_SEKOLAH')"));
});
ujian('jumlah pelibatan sepadan statistik; kedudukan 1-5 + pingat/saguhati = jumlah pencapaian statistik', () => {
  const s = sihat(A('statistik', { tahun: '2026' }));
  let kedudukan = 0, pencapaianStat = 0;
  L.peringkat.forEach((p) => {
    const st = s.peringkat.find((x) => x.peringkat === p);
    eq(jumlah(L.pelibatan[p]), st.penyertaan, p + ' pelibatan');
    const k = jumlah(L.pencapaian[p].map(jumlah));
    assert(k <= st.pencapaian, p + ' kedudukan melebihi pencapaian');
    kedudukan += k; pencapaianStat += st.pencapaian;
  });
  eq(kedudukan + L.tanpa_kedudukan, pencapaianStat);
  eq(L.luar_kategori, 0);
});
ujian('senarai: bil berturutan, susunan Antarabangsa dahulu, program A-Z dalam peringkat', () => {
  assert(L.senarai.length > 0);
  L.senarai.forEach((r, i) => eq(r.bil, i + 1));
  const turut = ['Antarabangsa', 'Kebangsaan', 'Negeri', 'Daerah', 'Zon'];
  const idx = L.senarai.map((r) => turut.indexOf(r.peringkat));
  deq(idx, idx.slice().sort((a, b) => a - b));
  L.senarai.forEach((r, i) => { if (i && r.peringkat === L.senarai[i - 1].peringkat) assert(L.senarai[i - 1].program.localeCompare(r.program) <= 0); });
  eq(L.senarai.length, jumlah(L.peringkat.map((p) => jumlah(L.pelibatan[p]))));
});
ujian('label pencapaian ikut Excel (JOHAN, NAIB JOHAN, KETIGA, PENYERTAAN)', () => {
  const label = new Set(L.senarai.map((r) => r.pencapaian));
  ['JOHAN', 'NAIB JOHAN', 'KETIGA', 'PENYERTAAN'].forEach((x) => assert(label.has(x), 'tiada ' + x));
  label.forEach((x) => assert(!/sahaja|Tempat/.test(x), 'label tidak ditukar: ' + x));
});
ujian('data minimum: setiap baris hanya bil, program, peringkat, nama, kelas, pencapaian', () => {
  L.senarai.forEach((r) => deq(Object.keys(r).sort(), ['bil', 'kelas', 'nama', 'pencapaian', 'peringkat', 'program']));
  L.murid.forEach((r) => deq(Object.keys(r).sort(), ['kelas', 'nama', 'peringkat']));
  assert(!/"(no_kp|jantina|murid_id|\\w*token\\w*|\\w*hash)":/i.test(JSON.stringify(L)), 'medan sensitif bocor');
});
ujian('lembaran murid: setiap murid unik, bendera ikut peringkat Daerah-Antarabangsa', () => {
  deq(L.peringkat_murid, ['Daerah', 'Negeri', 'Kebangsaan', 'Antarabangsa']);
  const nama = L.murid.map((r) => r.nama + '|' + r.kelas);
  eq(new Set(nama).size, nama.length);
  L.murid.forEach((r) => { eq(r.peringkat.length, 4); assert(jumlah(r.peringkat) >= 1); });
  ['Daerah', 'Negeri', 'Kebangsaan', 'Antarabangsa'].forEach((p, i) => {
    const sah = new Set(L.senarai.filter((r) => r.peringkat === p).map((r) => r.nama + '|' + r.kelas));
    eq(L.murid.filter((r) => r.peringkat[i]).length, sah.size, p);
  });
});
ujian('tapis tahun: tahun tanpa data kosong; tahun tidak sah dianggap semua tahun', () => {
  const k = sihat(A('dataLaporan', { tahun: '2001' }));
  eq(k.senarai.length, 0); eq(k.murid.length, 0);
  eq(sihat(A('dataLaporan', { tahun: 'abc' })).tahun, '');
  eq(sihat(A('dataLaporan', {})).senarai.length >= L.senarai.length, true);
});
ujian('pingat baharu tidak masuk matriks 1-5 tetapi dilaporkan dan disenaraikan', () => {
  const akt = sihat(A('listAktiviti', {})).aktiviti.find((a) => a.peringkat === 'Negeri');
  const semuaMurid = sihat(A('listMurid', {})).murid.map((x) => x.murid_id);
  const sebelum = sihat(A('dataLaporan', {}));
  let ok = false;
  for (const id of semuaMurid) {
    const r = A('tambahPenyertaan', { aktiviti_id: akt.aktiviti_id, murid_ids: [id], pencapaian: 'Saguhati' });
    if (r.ok && r.data.ditambah === 1) { ok = true; break; }
  }
  assert(ok, 'tiada murid yang boleh ditambah');
  const b = sihat(A('dataLaporan', {}));
  eq(b.tanpa_kedudukan, sebelum.tanpa_kedudukan + 1);
  deq(b.pencapaian, sebelum.pencapaian);
  eq(jumlah(b.pelibatan.Negeri), jumlah(sebelum.pelibatan.Negeri) + 1);
  assert(b.senarai.some((x) => x.pencapaian === 'SAGUHATI'));
});
ujian('hanya Admin; guru dan tanpa token ditolak', () => {
  tolak(m.api('dataLaporan', {}, guru), 'TIADA_KEBENARAN');
  tolak(m.api('dataLaporan', {}), 'TIADA_SESI');
});
ujian('audit: eksport laporan direkodkan tanpa nama murid', () => {
  const log = m.jadual('log_audit').filter((x) => x.tindakan === 'eksport' && x.objek === 'laporan');
  assert(log.length >= 2);
  assert(!/BIN|BINTI/i.test(JSON.stringify(log)));
});

console.log('\n' + lulus + ' lulus, ' + gagal + ' gagal');
process.exit(gagal ? 1 : 0);
