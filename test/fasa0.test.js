'use strict';
// Ujian Fasa 0: setupSystem(), muatDemo(), clearDemoData(), jagaMingguan()
const assert = require('assert');
const { buatMock } = require('./gas-mock');

let lulus = 0, gagal = 0;
function ujian(nama, fn) {
  try { fn(); lulus++; console.log('  LULUS  ' + nama); }
  catch (e) { gagal++; console.log('  GAGAL  ' + nama + '\n         ' + (e && e.message || e).split('\n').join('\n         ')); }
}
const eq = assert.strictEqual;
const deq = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m); // normalkan objek rentas-vm

const SCHEMA = {
  pengguna: ['pengguna_id','nama','username','peranan','password_hash','salt','wajib_tukar_kata_laluan','aktif','last_login','created_at','is_demo'],
  sesi: ['token_hash','pengguna_id','created_at','expires_at'],
  murid: ['murid_id','nama','no_kp','jantina','tahun','kelas','status','created_at','is_demo'],
  aktiviti: ['aktiviti_id','nama_aktiviti','kategori','peringkat','tarikh_mula','tarikh_tamat','tahun','lokasi','penganjur','catatan','created_by','created_at','dipadam','is_demo'],
  penyertaan: ['penyertaan_id','aktiviti_id','murid_id','pencapaian','catatan','created_by','created_at','dipadam','is_demo','tahun_murid','kelas_murid'],
  sijil: ['sijil_id','penyertaan_id','jenis_sijil','nama_fail','drive_file_id','mime_type','saiz_kb','uploaded_by','uploaded_at','dipadam','is_demo'],
  surat_bskk: ['surat_id','aktiviti_id','tajuk_surat','no_rujukan','tarikh_surat','nama_fail','drive_file_id','mime_type','saiz_kb','uploaded_by','uploaded_at','dipadam','is_demo'],
  senarai: ['jenis','nilai','urutan','aktif'],
  unit: ['unit_id','komponen','nama','aktif','created_at','is_demo'],
  keahlian: ['keahlian_id','unit_id','murid_id','sesi','created_at','is_demo'],
  perjumpaan: ['perjumpaan_id','unit_id','sesi','bil','tarikh_jumpa','masa_mula','masa_tamat','tempat','isi_aktiviti','refleksi','penyemak_nama','penyemak_jawatan','hadir','tidak_hadir','foto1','foto2','created_by','created_at','dipadam','is_demo','objektif','sisipan','tandatangan'],
  tetapan: ['kunci','nilai','penerangan'],
  log_audit: ['log_id','masa','pengguna_id','tindakan','objek','objek_id','ringkasan']
};
const PERINGKAT = ['Sekolah', 'Zon', 'Daerah', 'Negeri', 'Kebangsaan', 'Antarabangsa'];

function header(m, tab) {
  const sh = m.sheet(tab);
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
}
function kiraan(m) {
  const o = {};
  Object.keys(SCHEMA).forEach(t => { o[t] = m.jadual(t).length; });
  return o;
}
// Statistik dikira bebas daripada Code.gs, terus dari data Sheet (rujuk BSD 6.5)
function statistik(m, tahun) {
  const akt = {}; m.jadual('aktiviti').filter(a => !a.dipadam && a.tahun === tahun).forEach(a => { akt[a.aktiviti_id] = a; });
  const hasil = {}; PERINGKAT.forEach(p => { hasil[p] = { murid: new Set(), penyertaan: 0, pencapaian: 0 }; });
  const semua = new Set();
  m.jadual('penyertaan').filter(p => !p.dipadam && akt[p.aktiviti_id]).forEach(p => {
    const h = hasil[akt[p.aktiviti_id].peringkat];
    h.murid.add(p.murid_id); h.penyertaan++; if (p.pencapaian !== 'Penyertaan sahaja') h.pencapaian++;
    semua.add(p.murid_id);
  });
  return { hasil, uniqKeseluruhan: semua.size };
}

console.log('\n== FASA 0: setupSystem pada Sheet kosong ==');
const m = buatMock();
const t0 = Date.now();
const r1 = m.run('setupSystem()');
console.log('  (masa jalan di mock: ' + (Date.now() - t0) + ' ms)');

ujian('12 tab wujud dan Sheet1 kosong dibuang', () => {
  const nama = m.spreadsheet.getSheets().map(s => s.getName()).sort();
  deq(nama, Object.keys(SCHEMA).sort());
  eq(r1.ringkas.dicipta.length, 13);
});
ujian('header setiap tab sama dengan SCHEMA BSD 6.2', () => {
  Object.keys(SCHEMA).forEach(t => deq(header(m, t), SCHEMA[t], t));
});
ujian('freeze baris 1, header biru #1D4E89 bertulisan putih tebal', () => {
  Object.keys(SCHEMA).forEach(t => {
    const sh = m.sheet(t);
    eq(sh._beku, 1, 'freeze ' + t);
    const g = sh._gaya.filter(x => x.r === 1 && x.c === 1);
    assert(g.some(x => x.jenis === 'bg' && x.nilai === '#1D4E89'), 'bg ' + t);
    assert(g.some(x => x.jenis === 'color' && x.nilai === '#FFFFFF'), 'color ' + t);
    assert(g.some(x => x.jenis === 'weight' && x.nilai === 'bold'), 'bold ' + t);
  });
});
ujian('format tarikh/masa dan lajur kod berformat teks', () => {
  const f = (t, h) => m.sheet(t)._fmt[(SCHEMA[t].indexOf(h) + 1) + ''];
  eq(f('aktiviti', 'tarikh_mula'), 'dd/MM/yyyy');
  eq(f('aktiviti', 'created_at'), 'dd/MM/yyyy HH:mm');
  eq(f('murid', 'kelas'), '@');
  eq(f('murid', 'no_kp'), '@');
});
ujian('zon masa Sheet ditetapkan Asia/Kuala_Lumpur', () => eq(m.spreadsheet.getSpreadsheetTimeZone(), 'Asia/Kuala_Lumpur'));
ujian('dropdown dipasang (peranan, jantina, status, kategori, peringkat, pencapaian, jenis_sijil, boolean)', () => {
  const v = (t, h) => m.sheet(t)._validasi[(SCHEMA[t].indexOf(h) + 1) + ''];
  deq(v('pengguna', 'peranan').senarai, ['Admin', 'Guru']);
  deq(v('murid', 'jantina').senarai, ['L', 'P']);
  deq(v('murid', 'status').senarai, ['Aktif', 'Tamat', 'Berpindah']);
  deq(v('aktiviti', 'kategori').senarai, ['Sukan & Permainan', 'Unit Beruniform', 'Kelab & Persatuan']);
  deq(v('aktiviti', 'peringkat').senarai, PERINGKAT);
  deq(v('penyertaan', 'pencapaian').senarai, ['Johan', 'Naib Johan', 'Tempat Ketiga', 'Tempat Keempat', 'Tempat Kelima', 'Pingat Emas', 'Pingat Perak', 'Pingat Gangsa', 'Saguhati', 'Penyertaan sahaja']);
  deq(v('sijil', 'jenis_sijil').senarai, ['Penyertaan', 'Pencapaian']);
  deq(v('penyertaan', 'dipadam').senarai, ['TRUE', 'FALSE']);
  deq(v('pengguna', 'wajib_tukar_kata_laluan').senarai, ['TRUE', 'FALSE']);
  eq(v('aktiviti', 'peringkat').benarkanTidakSah, false);
});
ujian('tab pengguna, sesi, log_audit dilindungi (amaran sahaja)', () => {
  ['pengguna', 'sesi', 'log_audit'].forEach(t => {
    const p = m.sheet(t).getProtections('SHEET'); eq(p.length, 1, t); eq(p[0].warningOnly, true);
  });
  eq(m.sheet('murid').getProtections('SHEET').length, 0);
});
ujian('folder Drive: Kokurikulum_Files/{Sijil,Surat_BSKK,Backup,Demo}; ID disimpan dalam tetapan', () => {
  const folder = Object.values(m.drive.folders);
  const nama = folder.map(f => f._nama).sort();
  deq(nama, ['Backup', 'Demo', 'Kokurikulum_Files', 'Sijil', 'Surat_BSKK']);
  const utama = folder.filter(f => f._nama === 'Kokurikulum_Files')[0];
  eq(m.tetapan('FOLDER_UTAMA_ID'), utama._id);
  ['Sijil', 'Surat_BSKK', 'Backup', 'Demo'].forEach(n => eq(folder.filter(f => f._nama === n)[0]._induk, utama));
  eq(m.drive.folders[m.tetapan('FOLDER_SIJIL_ID')]._nama, 'Sijil');
  eq(m.drive.folders[m.tetapan('FOLDER_SURAT_ID')]._nama, 'Surat_BSKK');
  eq(m.drive.folders[m.tetapan('FOLDER_BACKUP_ID')]._nama, 'Backup');
});
ujian('senarai di-seed (52 baris) dan tetapan lengkap 15 kunci dengan nilai awal betul', () => {
  const s = m.jadual('senarai'); eq(s.length, 52);
  deq(s.filter(x => x.jenis === 'peringkat').sort((a, b) => a.urutan - b.urutan).map(x => x.nilai), PERINGKAT);
  const t = m.jadual('tetapan'); eq(t.length, 15);
  eq(m.tetapan('NAMA_SEKOLAH'), 'SK WAKANDA'); eq(m.tetapan('SESI_JAM'), '8'); eq(m.tetapan('MAKS_SAIZ_MB'), '5');
  eq(m.tetapan('VERSI_SKEMA'), '6'); eq(m.tetapan('DEMO_DIMUAT'), 'YA'); eq(m.tetapan('DEMO_AKTIF'), 'YA');
  eq(m.tetapan('TAHUN_SEMASA'), String(new Date(Date.now() + 8 * 3600e3).getUTCFullYear()));
});
ujian('admin awal: kata laluan 12 aksara dipapar sekali, hanya hash disimpan, wajib tukar', () => {
  const kata = r1.kataLaluanAdmin;
  eq(kata.length, 12); assert(/[A-Z]/.test(kata) && /[a-z]/.test(kata) && /[0-9]/.test(kata));
  const admin = m.jadual('pengguna').filter(p => p.username === 'admin')[0];
  eq(admin.peranan, 'Admin'); eq(admin.wajib_tukar_kata_laluan, true); eq(admin.aktif, true); eq(admin.is_demo, false);
  assert(!JSON.stringify(m.jadual('pengguna')).includes(kata), 'kata laluan tersimpan sebagai plain text!');
  eq(m.run('sahkanKataLaluan_(' + JSON.stringify(kata) + ',' + JSON.stringify(admin.salt) + ',' + JSON.stringify(admin.password_hash) + ')'), true);
  eq(m.run('sahkanKataLaluan_("salah123",' + JSON.stringify(admin.salt) + ',' + JSON.stringify(admin.password_hash) + ')'), false);
  assert(m.log.dialog.some(d => d.join(' ').includes(kata)), 'dialog tiada kata laluan');
  assert(m.log.logger.some(l => l.includes(kata)), 'log tiada kata laluan');
});
ujian('trigger mingguan jagaMingguan dipasang (Ahad 02:00)', () => {
  eq(m.pemicu.length, 1); eq(m.pemicu[0].fn, 'jagaMingguan'); eq(m.pemicu[0].hari, 'SUNDAY'); eq(m.pemicu[0].jam, 2); eq(m.pemicu[0].tz, 'Asia/Kuala_Lumpur');
});

console.log('\n== Data demo (BSD 6.4) ==');
ujian('bilangan baris: 30 murid, 12 aktiviti, 47 penyertaan, 67 sijil, 4 surat, 3 pengguna', () => {
  const k = kiraan(m);
  eq(k.murid, 30); eq(k.aktiviti, 12); eq(k.penyertaan, 47); eq(k.sijil, 67); eq(k.surat_bskk, 4); eq(k.pengguna, 3);
  eq(k.sesi, 0);
});
ujian('semua baris demo ada is_demo = TRUE; admin bukan demo', () => {
  ['murid', 'aktiviti', 'penyertaan', 'sijil', 'surat_bskk'].forEach(t => assert(m.jadual(t).every(r => r.is_demo === true), t));
  const p = m.jadual('pengguna'); eq(p.filter(x => x.is_demo).length, 2); eq(p.filter(x => !x.is_demo).length, 1);
});
ujian('pengguna demo: guru.demo1/2, peranan Guru, tidak wajib tukar, kata laluan Demo@1234 (hash sahaja)', () => {
  const g = m.jadual('pengguna').filter(x => x.is_demo);
  deq(g.map(x => x.username).sort(), ['guru.demo1', 'guru.demo2']);
  g.forEach(x => {
    eq(x.peranan, 'Guru'); eq(x.wajib_tukar_kata_laluan, false);
    eq(m.run('sahkanKataLaluan_("Demo@1234",' + JSON.stringify(x.salt) + ',' + JSON.stringify(x.password_hash) + ')'), true);
  });
  assert(!JSON.stringify(m.jadual('pengguna')).includes('Demo@1234'));
  assert(g[0].salt !== g[1].salt && g[0].password_hash !== g[1].password_hash, 'salt mesti unik');
});
ujian('murid D001-D030, tahun dan nama kelas berasingan, no_kp kosong, status Aktif', () => {
  const mu = m.jadual('murid');
  eq(mu[0].murid_id, 'M-demo0001'); eq(mu[29].murid_id, 'M-demo0030');
  const d19 = mu.filter(x => x.murid_id === 'M-demo0019')[0];
  eq(d19.nama, 'Luqman Hakeem bin Salleh'); eq(d19.kelas, 'Dinamik'); eq(d19.tahun, 4); eq(d19.jantina, 'L');
  mu.forEach(x => { eq(x.no_kp, ''); eq(x.status, 'Aktif'); assert(!/^\d/.test(x.kelas), x.kelas); });
  eq(mu.filter(x => x.jantina === 'L').length + mu.filter(x => x.jantina === 'P').length, 30);
  eq(new Set(mu.map(x => x.murid_id)).size, 30);
});
ujian('12 aktiviti: peringkat, tarikh, tahun 2026; ganjil guru.demo1, genap guru.demo2', () => {
  const ak = m.jadual('aktiviti');
  const gu = {}; m.jadual('pengguna').forEach(p => { gu[p.pengguna_id] = p.username; });
  deq(ak.map(a => a.peringkat), ['Sekolah','Sekolah','Daerah','Daerah','Zon','Negeri','Negeri','Negeri','Kebangsaan','Kebangsaan','Kebangsaan','Antarabangsa']);
  ak.forEach((a, i) => { eq(a.tahun, 2026); eq(gu[a.created_by], i % 2 === 0 ? 'guru.demo1' : 'guru.demo2'); eq(a.dipadam, false); });
  const f = (d) => m.run('formatTarikh_(new Date(' + d.getTime() + '), "dd/MM/yyyy")');
  eq(f(ak[0].tarikh_mula), '10/03/2026');
  eq(f(ak[2].tarikh_mula), '14/05/2026'); eq(f(ak[2].tarikh_tamat), '16/05/2026');
  eq(f(ak[7].tarikh_mula), '21/08/2026'); eq(f(ak[7].tarikh_tamat), '24/08/2026');
  eq(f(ak[10].tarikh_mula), '10/10/2026'); eq(f(ak[10].tarikh_tamat), '14/10/2026');
  eq(f(ak[11].tarikh_mula), '28/11/2026');
  eq(ak[11].nama_aktiviti, 'Pertandingan Robotik Antarabangsa (Dalam Talian)');
});
ujian('penyertaan: tiada duplicate (aktiviti, murid); created_by ikut pencipta aktiviti', () => {
  const pen = m.jadual('penyertaan'); const kunci = new Set(pen.map(p => p.aktiviti_id + '|' + p.murid_id));
  eq(kunci.size, 47);
  const ak = {}; m.jadual('aktiviti').forEach(a => { ak[a.aktiviti_id] = a; });
  pen.forEach(p => eq(p.created_by, ak[p.aktiviti_id].created_by));
});
ujian('sijil: 42 Penyertaan + 25 Pencapaian; tiada sijil pada A06/A11 (Penyertaan) dan A06 (Pencapaian)', () => {
  const sj = m.jadual('sijil');
  eq(sj.filter(s => s.jenis_sijil === 'Penyertaan').length, 42);
  eq(sj.filter(s => s.jenis_sijil === 'Pencapaian').length, 25);
  const ak = {}; m.jadual('aktiviti').forEach((a, i) => { ak[a.aktiviti_id] = 'A' + ('0' + (i + 1)).slice(-2); });
  const pen = {}; m.jadual('penyertaan').forEach(p => { pen[p.penyertaan_id] = p; });
  const kodA = (s) => ak[pen[s.penyertaan_id].aktiviti_id];
  eq(sj.filter(s => kodA(s) === 'A06').length, 0);
  eq(sj.filter(s => kodA(s) === 'A11').length, 0);
  sj.filter(s => s.jenis_sijil === 'Pencapaian').forEach(s => assert(pen[s.penyertaan_id].pencapaian !== 'Penyertaan sahaja'));
  // satu sijil setiap jenis bagi setiap penyertaan
  eq(new Set(sj.map(s => s.penyertaan_id + '|' + s.jenis_sijil)).size, 67);
  sj.forEach(s => eq(s.uploaded_by, pen[s.penyertaan_id].created_by));
});
ujian('surat BSKK pada A04, A07, A09, A10 sahaja, no rujukan BSKK/DEMO/001-004', () => {
  const su = m.jadual('surat_bskk'); const ak = {}; m.jadual('aktiviti').forEach((a, i) => { ak[a.aktiviti_id] = 'A' + ('0' + (i + 1)).slice(-2); });
  deq(su.map(s => ak[s.aktiviti_id]), ['A04', 'A07', 'A09', 'A10']);
  deq(su.map(s => s.no_rujukan), ['BSKK/DEMO/001', 'BSKK/DEMO/002', 'BSKK/DEMO/003', 'BSKK/DEMO/004']);
});
ujian('dua PDF demo dalam folder Demo; baris sijil/surat merujuk fail itu; ID dalam tetapan', () => {
  const demo = Object.values(m.drive.folders).filter(f => f._nama === 'Demo')[0];
  const fail = Object.values(m.drive.files).filter(f => f._induk === demo && !f._trashed);
  eq(fail.length, 2); fail.forEach(f => assert(f._bytes.toString().startsWith('%PDF')));
  const idS = m.tetapan('DEMO_SIJIL_FILE_ID'), idL = m.tetapan('DEMO_SURAT_FILE_ID');
  assert(idS && idL && idS !== idL);
  assert(m.jadual('sijil').every(s => s.drive_file_id === idS && s.mime_type === 'application/pdf' && s.saiz_kb >= 1));
  assert(m.jadual('surat_bskk').every(s => s.drive_file_id === idL));
  // dokumen Google asal dibuang (trash)
  const docs = Object.values(m.drive.files).filter(f => f._mime === 'application/vnd.google-apps.document');
  eq(docs.length, 2); assert(docs.every(d => d._trashed));
});

ujian('sekolah rendah: Tahun 1-6, lima murid demo setiap tahun', () => {
  deq([1, 2, 3, 4, 5, 6].map(t => m.jadual('murid').filter(x => x.tahun === t).length), [5, 5, 5, 5, 5, 5]);
});

console.log('\n== Keputusan jangkaan BSD 6.5 (dikira bebas daripada data Sheet) ==');
ujian('statistik 2026: (Sekolah/Zon/Daerah/...) murid unik 12/3/12/10/7/3, penyertaan sama, pencapaian 5/3/6/5/4/3', () => {
  const s = statistik(m, 2026);
  deq(PERINGKAT.map(p => s.hasil[p].murid.size), [12, 3, 12, 10, 7, 3]);
  deq(PERINGKAT.map(p => s.hasil[p].penyertaan), [12, 3, 12, 10, 7, 3]);
  deq(PERINGKAT.map(p => s.hasil[p].pencapaian), [5, 3, 6, 5, 4, 3]);
});
ujian('jumlah: 47 penyertaan, 26 pencapaian, 20 murid unik daripada 30', () => {
  const s = statistik(m, 2026);
  eq(PERINGKAT.reduce((a, p) => a + s.hasil[p].penyertaan, 0), 47);
  eq(PERINGKAT.reduce((a, p) => a + s.hasil[p].pencapaian, 0), 26);
  eq(s.uniqKeseluruhan, 20);
});
ujian('profil: D019 = 5 penyertaan (A01,A04,A07,A10,A12) peringkat tertinggi Antarabangsa; D020 = 4; D001 = 4 (A01,A03,A06,A09) Kebangsaan', () => {
  const mu = {}; m.jadual('murid').forEach(x => { mu['D' + x.murid_id.slice(-3)] = x.murid_id; });
  const ak = {}; m.jadual('aktiviti').forEach((a, i) => { ak[a.aktiviti_id] = { kod: 'A' + ('0' + (i + 1)).slice(-2), p: a.peringkat }; });
  const prof = (no) => m.jadual('penyertaan').filter(p => p.murid_id === mu[no]).map(p => ak[p.aktiviti_id]);
  const tinggi = (l) => PERINGKAT[Math.max(...l.map(x => PERINGKAT.indexOf(x.p)))];
  deq(prof('D019').map(x => x.kod).sort(), ['A01', 'A04', 'A07', 'A10', 'A12']); eq(tinggi(prof('D019')), 'Antarabangsa');
  eq(prof('D020').length, 4);
  deq(prof('D001').map(x => x.kod).sort(), ['A01', 'A03', 'A06', 'A09']); eq(tinggi(prof('D001')), 'Kebangsaan');
});
ujian('10 murid belum pernah menyertai: D005, D006, D011, D012, D017, D018, D023, D024, D028, D029', () => {
  const sertai = new Set(m.jadual('penyertaan').map(p => p.murid_id));
  const belum = m.jadual('murid').filter(x => !sertai.has(x.murid_id)).map(x => ('D' + x.murid_id.slice(-3))).sort();
  deq(belum, ['D005', 'D006', 'D011', 'D012', 'D017', 'D018', 'D023', 'D024', 'D028', 'D029']);
});

console.log('\n== Idempotent: setupSystem() kali kedua ==');
const sebelum = JSON.stringify(kiraan(m));
const fail1 = Object.keys(m.drive.files).length, folder1 = Object.keys(m.drive.folders).length;
const idDemo1 = [m.tetapan('DEMO_SIJIL_FILE_ID'), m.tetapan('DEMO_SURAT_FILE_ID')];
const adminAsal = m.jadual('pengguna').filter(p => p.username === 'admin')[0];
const r2 = m.run('setupSystem()');
ujian('tiada data berganda: kiraan semua tab sama', () => eq(JSON.stringify(kiraan(m)), sebelum));
ujian('tiada tab baharu; semua 12 tab dilaporkan sedia ada', () => {
  eq(m.spreadsheet.getSheets().length, 13); eq(r2.ringkas.dicipta.length, 0); eq(r2.ringkas.sedia.length, 13);
});
ujian('admin tidak dijana semula; kata laluan tidak dipapar; hash sama', () => {
  eq(r2.kataLaluanAdmin, null);
  const a = m.jadual('pengguna').filter(p => p.username === 'admin');
  eq(a.length, 1); eq(a[0].password_hash, adminAsal.password_hash); eq(a[0].pengguna_id, adminAsal.pengguna_id);
});
ujian('folder dan fail Drive tidak digandakan; ID demo kekal', () => {
  eq(Object.keys(m.drive.folders).length, folder1);
  eq(Object.keys(m.drive.files).length, fail1);
  deq([m.tetapan('DEMO_SIJIL_FILE_ID'), m.tetapan('DEMO_SURAT_FILE_ID')], idDemo1);
});
ujian('trigger tidak digandakan; senarai/tetapan tidak digandakan; perlindungan tidak digandakan', () => {
  eq(m.pemicu.length, 1); eq(m.jadual('senarai').length, 52); eq(m.jadual('tetapan').length, 15);
  eq(m.sheet('pengguna').getProtections('SHEET').length, 1);
});
ujian('mesej ringkasan kali kedua menyatakan admin dikekalkan', () => assert(r2.mesej.includes('Akaun admin sedia ada dikekalkan')));

console.log('\n== Data sebenar tidak terpadam oleh setup berulang dan clearDemoData ==');
// tambah data sebenar menggunakan helper Code.gs sendiri
m.run(`tambahBaris_('murid', [{murid_id:'M-real0001', nama:'Murid Sebenar', no_kp:'', jantina:'L', tahun:3, kelas:'Amanah', status:'Aktif', created_at:new Date(), is_demo:false}])`);
m.run(`tambahBaris_('pengguna', [{pengguna_id:'P-real0001', nama:'Cikgu Sebenar', username:'cikgu.sebenar', peranan:'Guru', password_hash:'1000$x', salt:'s', wajib_tukar_kata_laluan:false, aktif:true, last_login:'', created_at:new Date(), is_demo:false}])`);
m.run(`tambahBaris_('aktiviti', [{aktiviti_id:'A-real0001', nama_aktiviti:'Aktiviti Sebenar', kategori:'Unit Beruniform', peringkat:'Sekolah', tarikh_mula:tarikhDari_('2026-12-01'), tarikh_tamat:tarikhDari_('2026-12-01'), tahun:2026, lokasi:'', penganjur:'', catatan:'', created_by:'P-real0001', created_at:new Date(), dipadam:false, is_demo:false}])`);
m.run(`tambahBaris_('penyertaan', [{penyertaan_id:'N-real0001', aktiviti_id:'A-real0001', murid_id:'M-real0001', pencapaian:'Penyertaan sahaja', catatan:'', created_by:'P-real0001', created_at:new Date(), dipadam:false, is_demo:false}])`);
// sesi untuk guru demo, supaya kita boleh uji pembersihan sesi
m.run(`tambahBaris_('sesi', [{token_hash:'abc', pengguna_id:'P-demo0001', created_at:new Date(), expires_at:new Date(Date.now()+3600000)}, {token_hash:'def', pengguna_id:'P-real0001', created_at:new Date(), expires_at:new Date(Date.now()+3600000)}])`);
m.run('setupSystem()');
ujian('setupSystem() ulang tidak memadam data sebenar', () => {
  eq(m.jadual('murid').length, 31); eq(m.jadual('penyertaan').length, 48); eq(m.jadual('pengguna').length, 4);
});

const hasilClear = m.run('clearDemoData("P-admin-uji")');
ujian('clearDemoData(): semua baris demo hilang, data sebenar kekal', () => {
  const k = kiraan(m);
  eq(k.murid, 1); eq(k.aktiviti, 1); eq(k.penyertaan, 1); eq(k.sijil, 0); eq(k.surat_bskk, 0);
  eq(k.pengguna, 2);
  deq(m.jadual('pengguna').map(p => p.username).sort(), ['admin', 'cikgu.sebenar']);
  eq(m.jadual('murid')[0].nama, 'Murid Sebenar');
  deq(hasilClear.murid, 30); eq(hasilClear.penyertaan, 47); eq(hasilClear.sijil, 67); eq(hasilClear.surat_bskk, 4); eq(hasilClear.pengguna, 2);
});
ujian('clearDemoData(): DEMO_AKTIF = TIDAK, fail demo ke trash, ID fail dikosongkan, sesi akaun demo dibuang', () => {
  eq(m.tetapan('DEMO_AKTIF'), 'TIDAK'); eq(m.tetapan('DEMO_DIMUAT'), 'YA');
  eq(m.tetapan('DEMO_SIJIL_FILE_ID'), ''); eq(m.tetapan('DEMO_SURAT_FILE_ID'), '');
  const demo = Object.values(m.drive.folders).filter(f => f._nama === 'Demo')[0];
  assert(Object.values(m.drive.files).filter(f => f._induk === demo).every(f => f._trashed));
  deq(m.jadual('sesi').map(s => s.token_hash), ['def']);
});
ujian('clearDemoData(): rekod audit kosongkan_demo ditulis', () => {
  const l = m.jadual('log_audit').filter(x => x.tindakan === 'kosongkan_demo');
  eq(l.length, 1); eq(l[0].pengguna_id, 'P-admin-uji');
});
ujian('setupSystem() selepas kosongkan TIDAK memuat demo semula (DEMO_DIMUAT kekal YA)', () => {
  m.run('setupSystem()'); eq(m.jadual('murid').length, 1); eq(m.tetapan('DEMO_AKTIF'), 'TIDAK');
});
ujian('muatDemo() selepas kosongkan: demo boleh dimuat semula, data sebenar kekal', () => {
  m.run('muatDemo()');
  const k = kiraan(m);
  eq(k.murid, 31); eq(k.aktiviti, 13); eq(k.penyertaan, 48); eq(k.sijil, 67); eq(k.surat_bskk, 4); eq(k.pengguna, 4);
  eq(m.tetapan('DEMO_AKTIF'), 'YA');
  const demo = Object.values(m.drive.folders).filter(f => f._nama === 'Demo')[0];
  eq(Object.values(m.drive.files).filter(f => f._induk === demo && !f._trashed).length, 2);
  eq(statistik(m, 2026).uniqKeseluruhan, 21); // 20 demo + 1 murid sebenar
});
ujian('muatDemo() dijalankan lagi tidak menggandakan', () => { m.run('muatDemo()'); eq(m.jadual('sijil').length, 67); eq(m.jadual('penyertaan').length, 48); });
ujian('muatDemo() menyambung jika terhenti separuh jalan (hanya tab sijil kosong)', () => {
  const baris = m.jadual('sijil').map(s => s._baris);
  m.run('padamBaris_("sijil", ' + JSON.stringify(baris) + ')');
  eq(m.jadual('sijil').length, 0);
  m.run('muatDemo()');
  eq(m.jadual('sijil').length, 67); eq(m.jadual('murid').length, 31);
});

console.log('\n== Keselamatan data dan helper ==');
ujian('formula injection: teks bebas bermula = + - @ disimpan sebagai teks; tiada formula ditulis', () => {
  const nilai = ['=SUM(1+1)', '+cmd', '-cmd', '@SUM(A1)'];
  nilai.forEach((v, i) => m.run(`tambahBaris_('aktiviti', [{aktiviti_id:'A-inj${i}', nama_aktiviti:${JSON.stringify(v)}, kategori:'Unit Beruniform', peringkat:'Sekolah', tarikh_mula:tarikhDari_('2026-01-01'), tarikh_tamat:tarikhDari_('2026-01-01'), tahun:2026, lokasi:'', penganjur:'', catatan:'', created_by:'x', created_at:new Date(), dipadam:false, is_demo:false}])`));
  eq(m.log.formulaDitulis.length, 0, 'formula tertulis: ' + JSON.stringify(m.log.formulaDitulis));
  const baca = m.jadual('aktiviti').filter(a => a.aktiviti_id.startsWith('A-inj')).map(a => a.nama_aktiviti);
  deq(baca, nilai);
  m.run(`padamBaris_('aktiviti', ${JSON.stringify(m.jadual('aktiviti').filter(a => a.aktiviti_id.startsWith('A-inj')).map(a => a._baris))})`);
});
ujian('lajur kod (no_kp) berformat teks: nilai "=x" tidak jadi formula dan tidak ada awalan literal', () => {
  m.run(`tambahBaris_('murid', [{murid_id:'M-inj', nama:'X', no_kp:'=1+1', jantina:'L', tahun:1, kelas:'A', status:'Aktif', created_at:new Date(), is_demo:false}])`);
  eq(m.log.formulaDitulis.length, 0);
  eq(m.jadual('murid').filter(x => x.murid_id === 'M-inj')[0].no_kp, '=1+1');
  m.run(`padamBaris_('murid', [${m.jadual('murid').filter(x => x.murid_id === 'M-inj')[0]._baris}])`);
});
ujian('padamBaris_: blok tidak bersebelahan dipadam betul dan baris lain kekal', () => {
  const sebelumNo = m.jadual('murid').map(x => x.murid_id);
  const baris = m.jadual('murid').filter(x => ['D003', 'D004', 'D005', 'D010', 'D030'].includes(('D' + x.murid_id.slice(-3)))).map(x => x._baris);
  eq(m.run('padamBaris_("murid", ' + JSON.stringify(baris) + ')'), 5);
  const selepas = m.jadual('murid').map(x => x.murid_id);
  deq(selepas, sebelumNo.filter(n => !['D003', 'D004', 'D005', 'D010', 'D030'].includes('D' + n.slice(-3))));
  m.run('padamBaris_("murid", ' + JSON.stringify(m.jadual('murid').map(x => x._baris)) + ')');   // buang semua baris tanpa ralat
  eq(m.jadual('murid').length, 0);
});
ujian('kunci penulisan: tiada waitLock bersarang sepanjang ujian; kunci dilepaskan', () => {
  eq(m.kunciStat.bersarangCuba, 0); eq(m.kunciStat.dipegang, false); assert(m.kunciStat.jumlahAmbil >= 4);
});
ujian('doGet hanya pulang "API aktif" tanpa data', () => eq(m.run('doGet({}).getContent()'), 'API aktif'));

console.log('\n== jagaMingguan(): backup 8 salinan terkini dan bersih sesi tamat ==');
ujian('backup disalin ke folder Backup; hanya 8 terkini dikekalkan; sesi tamat dibuang', () => {
  const folderBackup = m.drive.folders[m.tetapan('FOLDER_BACKUP_ID')];
  for (let i = 0; i < 10; i++) { m.jam.ofset += 7 * 86400e3; m.run('jagaMingguan()'); }
  const aktif = Object.values(m.drive.files).filter(f => f._induk === folderBackup && f._nama.startsWith('Backup_Kokurikulum_DB_') && !f._trashed);
  eq(aktif.length, 8);
  const trash = Object.values(m.drive.files).filter(f => f._induk === folderBackup && f._trashed);
  eq(trash.length, 2);
  // yang terkini mesti kekal
  const tertua = Math.min(...aktif.map(f => f._dibuat.getTime()));
  assert(trash.every(f => f._dibuat.getTime() < tertua));
  eq(m.jadual('sesi').length, 0); // sesi 'def' sudah tamat selepas 10 minggu
});

console.log('\n== Tab sedia ada: header tidak lengkap dan Sheet berbahasa Melayu ==');
ujian('header yang hilang ditambah di hujung tanpa mengubah data; "Helaian1" dibuang', () => {
  const m2 = buatMock({ namaTabLalai: 'Helaian1' });
  // pengguna cipta tab murid separuh siap dengan data sedia ada
  const sh = m2.spreadsheet.insertSheet('murid');
  sh.getRange(1, 1, 1, 4).setValues([['murid_id', 'no_murid', 'nama', 'kelas']]);
  sh.getRange(2, 1, 1, 4).setValues([['M-lama', 'X1', 'Murid Lama', '2 Bestari']]);
  m2.run('setupSystem()');
  eq(m2.spreadsheet.getSheetByName('Helaian1'), null);
  const h = header(m2, 'murid');
  deq(h.slice(0, 4), ['murid_id', 'no_murid', 'nama', 'kelas']);
  SCHEMA.murid.forEach(c => assert(h.includes(c), 'hilang ' + c));
  eq(h.length, 10);
  const lama = m2.jadual('murid').filter(x => x.murid_id === 'M-lama')[0];
  eq(lama.nama, 'Murid Lama'); eq(lama.kelas, 'Bestari'); eq(lama.tahun, 2); eq(lama.no_murid, 'X1');
  eq(m2.jadual('murid').length, 31);          // 1 lama + 30 demo, ditulis ikut nama lajur
  const d1 = m2.jadual('murid').filter(x => x.murid_id === 'M-demo0001')[0];
  eq(d1.nama, 'Ahmad Danial bin Razak'); eq(d1.kelas, 'Amanah');
});
ujian('fallback PDF ringkas (tanpa DocumentApp) menghasilkan PDF sah dengan jadual xref betul', () => {
  const m3 = buatMock({ tiadaDocumentApp: true });
  m3.run('setupSystem()');
  const demo = Object.values(m3.drive.folders).filter(f => f._nama === 'Demo')[0];
  const fail = Object.values(m3.drive.files).filter(f => f._induk === demo && !f._trashed);
  eq(fail.length, 2);
  fail.forEach(f => {
    const s = f._bytes.toString('latin1');
    assert(s.startsWith('%PDF-1.4') && s.trimEnd().endsWith('%%EOF'));
    const xref = parseInt(/startxref\n(\d+)/.exec(s)[1], 10);
    assert(s.substr(xref, 4) === 'xref', 'startxref salah');
    const ofset = [...s.substr(xref).matchAll(/(\d{10}) 00000 n /g)].map(x => parseInt(x[1], 10));
    eq(ofset.length, 5);
    ofset.forEach((o, i) => assert(s.substr(o, (i + 1 + ' 0 obj').length) === (i + 1) + ' 0 obj', 'ofset objek ' + (i + 1)));
  });
  require('fs').writeFileSync(require('path').join(__dirname, 'hasil-pdf-fallback.pdf'), fail[0]._bytes);
  eq(m3.jadual('sijil').length, 67);
});

console.log('\n' + lulus + ' lulus, ' + gagal + ' gagal');
process.exit(gagal ? 1 : 0);
