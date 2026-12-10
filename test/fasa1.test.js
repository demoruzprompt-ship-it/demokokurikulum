'use strict';
// Ujian Fasa 1: doPost router, login, sesi, rate limit, tukar kata laluan, audit log
const assert = require('assert');
const { buatMock } = require('./gas-mock');

let lulus = 0, gagal = 0;
function ujian(nama, fn) {
  try { fn(); lulus++; console.log('  LULUS  ' + nama); }
  catch (e) { gagal++; console.log('  GAGAL  ' + nama + '\n         ' + (e && e.message || e).split('\n').join('\n         ')); }
}
const eq = assert.strictEqual;
const deq = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m);
const MIN = 60e3, JAM = 3600e3;

function baharu() {
  const m = buatMock();
  const setup = m.run('setupSystem()');
  m.kataAdmin = setup.kataLaluanAdmin;
  m.semuaJawapan = [];
  const asal = m.api;
  m.api = (a, d, t) => { const r = asal(a, d, t); m.semuaJawapan.push(JSON.stringify(r)); return r; };
  m.login = (u, p) => m.api('login', { username: u, kata_laluan: p });
  return m;
}
function sihat(r) { assert(r.ok === true, 'dijangka ok tetapi: ' + JSON.stringify(r)); return r.data; }
function tolak(r, kod) { assert(r.ok === false, 'dijangka ditolak tetapi ok: ' + JSON.stringify(r).substring(0, 200)); if (kod) eq(r.kod, kod, 'kod: ' + JSON.stringify(r)); return r; }

const m = baharu();

console.log('\n== Login dan profil sesi ==');
let adminSesi, guruSesi;
ujian('login admin berjaya: token 32 aksara hex, peranan Admin, wajib tukar kata laluan = true, banner demo = true', () => {
  adminSesi = sihat(m.login('admin', m.kataAdmin));
  assert(/^[0-9a-f]{32}$/.test(adminSesi.token));
  eq(adminSesi.peranan, 'Admin'); eq(adminSesi.username, 'admin'); eq(adminSesi.wajib_tukar_kata_laluan, true);
  eq(adminSesi.demo_aktif, true); eq(adminSesi.nama_sekolah, 'SK ISKANDAR PERDANA');
  assert(adminSesi.sesi_tamat > Date.now() + 7.9 * JAM && adminSesi.sesi_tamat < Date.now() + 8.1 * JAM, 'tamat ~8 jam');
});
ujian('login guru.demo1 (Demo@1234) berjaya: peranan Guru, tidak wajib tukar, tiada medan demo_aktif', () => {
  guruSesi = sihat(m.login('guru.demo1', 'Demo@1234'));
  eq(guruSesi.peranan, 'Guru'); eq(guruSesi.wajib_tukar_kata_laluan, false);
  eq(guruSesi.demo_aktif, undefined); eq(guruSesi.pengguna_id, 'P-demo0001');
});
ujian('username dinormalkan: " ADMIN " diterima (huruf besar/ruang)', () => sihat(m.login(' ADMIN ', m.kataAdmin)));
ujian('login gagal: username salah dan kata laluan salah memberi mesej dan kod SAMA', () => {
  const a = tolak(m.login('tiadauser', 'apa-apa-123'), 'LOGIN_GAGAL');
  const b = tolak(m.login('guru.demo1', 'salah-salah'), 'LOGIN_GAGAL');
  eq(a.mesej, b.mesej); deq(Object.keys(a).sort(), Object.keys(b).sort());
});
ujian('input pelik tidak menyebabkan ralat server: bukan string, objek, kosong, terlalu panjang', () => {
  [{ username: {}, kata_laluan: 123 }, {}, { username: 'admin' }, { username: 'a', kata_laluan: 'x' },
   { username: 'admin', kata_laluan: 'x'.repeat(5000) }, { username: null, kata_laluan: null }].forEach(d => tolak(m.api('login', d), 'LOGIN_GAGAL'));
});
ujian('me memulangkan profil sesi (tanpa hash/salt/token)', () => {
  const d = sihat(m.api('me', {}, guruSesi.token));
  eq(d.username, 'guru.demo1'); eq(d.nama, 'Cikgu Aminah (Demo)'); assert(d.token === undefined);
});
ujian('last_login dikemas kini dan log_audit merekod login serta login_gagal', () => {
  const g = m.jadual('pengguna').filter(p => p.username === 'guru.demo1')[0];
  assert(g.last_login instanceof Date);
  const log = m.jadual('log_audit');
  assert(log.filter(l => l.tindakan === 'login').length >= 3);
  const gagalLog = log.filter(l => l.tindakan === 'login_gagal');
  assert(gagalLog.length >= 2);
  assert(gagalLog.some(l => l.ringkasan.includes('username=tiadauser')));
  assert(gagalLog.some(l => l.pengguna_id === 'P-demo0001' && l.ringkasan.includes('kata laluan salah')));
});

console.log('\n== Kawalan server: token dan role ==');
ujian('semua action selain login ditolak TIADA_SESI tanpa token, token palsu, token format salah', () => {
  const semua = JSON.parse(JSON.stringify(m.run('Object.keys(ACTIONS_)'))).filter(a => a !== 'login');
  assert(semua.length >= 3);
  semua.forEach(a => {
    tolak(m.api(a, {}), 'TIADA_SESI');
    tolak(m.api(a, {}, 'a'.repeat(32)), 'TIADA_SESI');
    tolak(m.api(a, {}, '../../etc/passwd'), 'TIADA_SESI');
    tolak(m.api(a, {}, null), 'TIADA_SESI');
    tolak(m.api(a, {}, { $ne: 1 }), 'TIADA_SESI');
    tolak(m.api(a, {}, ['x']), 'TIADA_SESI');
  });
});
ujian('token yang SAH hanya sebagai hash dalam tab sesi (token asal tidak disimpan)', () => {
  const sesi = JSON.stringify(m.jadual('sesi'));
  assert(!sesi.includes(adminSesi.token) && !sesi.includes(guruSesi.token));
  assert(m.jadual('sesi').every(s => /^[0-9a-f]{64}$/.test(s.token_hash)));
});
ujian('router menolak: JSON rosak, bukan objek, action tiada, action prototaip', () => {
  tolak(m.apiMentah('bukan json {'), 'PERMINTAAN_TIDAK_SAH');
  tolak(m.apiMentah('[1,2]'), 'PERMINTAAN_TIDAK_SAH');
  tolak(m.apiMentah('null'), 'PERMINTAAN_TIDAK_SAH');
  tolak(m.apiMentah(''), 'PERMINTAAN_TIDAK_SAH');
  ['', 'tiadaAction', 'constructor', '__proto__', 'toString', 'hasOwnProperty'].forEach(a => tolak(m.api(a, {}, guruSesi.token), 'ACTION_TIDAK_DIKENALI'));
  tolak(m.apiMentah(JSON.stringify({ action: ['login'] })), 'ACTION_TIDAK_DIKENALI');
});
// Fasa 1 belum ada action khusus admin (datang dalam Fasa 2). Semakan role router diuji dengan
// action ujian yang didaftarkan sementara dalam mock sahaja.
m.run(`ACTIONS_.ujianAdmin = { peranan: ['Admin'], fn: function () { return { rahsia: 'data-admin' }; } };
       ACTIONS_.ujianGuru = { peranan: ['Guru'], fn: function () { return { ok: 1 }; } };
       ACTIONS_.ujianRalat = { peranan: ['Admin','Guru'], tulis: true, fn: function () { throw new Error('rahsia dalaman: kata laluan=XYZ'); } };
       ACTIONS_.ujianBiasa = { peranan: ['Admin','Guru'], fn: function () { return { ok: 1 }; } };`);
ujian('guru memanggil action khusus admin ditolak TIADA_KEBENARAN di server; admin dibenarkan (selepas tukar kata laluan)', () => {
  const r = tolak(m.api('ujianAdmin', {}, guruSesi.token), 'TIADA_KEBENARAN');
  assert(!JSON.stringify(r).includes('data-admin'));
  sihat(m.api('ujianGuru', {}, guruSesi.token));
  tolak(m.api('ujianGuru', {}, adminSesi.token), 'TIADA_KEBENARAN'); // peranan disemak dua hala
});
ujian('akaun wajib tukar kata laluan disekat di SERVER daripada semua action kecuali me/logout/tukarKataLaluan', () => {
  tolak(m.api('ujianBiasa', {}, adminSesi.token), 'WAJIB_TUKAR_KATA_LALUAN');
  tolak(m.api('ujianAdmin', {}, adminSesi.token), 'WAJIB_TUKAR_KATA_LALUAN');
  sihat(m.api('me', {}, adminSesi.token));
});
ujian('ralat dalaman tidak bocor ke klien (RALAT_SERVER umum) dan kunci dilepaskan', () => {
  const r = tolak(m.api('ujianRalat', {}, guruSesi.token), 'RALAT_SERVER');
  assert(!JSON.stringify(r).includes('rahsia') && !JSON.stringify(r).includes('XYZ'));
  eq(m.kunciStat.dipegang, false);
  sihat(m.api('me', {}, guruSesi.token)); // sistem masih berfungsi, tidak tersekat
});
ujian('doGet tidak membocorkan data', () => eq(m.run('doGet({parameter:{action:"me"}}).getContent()'), 'API aktif'));

console.log('\n== Tukar kata laluan (S-14) ==');
let adminSesi2;
ujian('kata laluan semasa salah ditolak (KATA_LAMA_SALAH)', () => {
  tolak(m.api('tukarKataLaluan', { kata_lama: 'bukan-ini-123', kata_baru: 'KataBaru#2026' }, adminSesi.token), 'KATA_LAMA_SALAH');
});
ujian('validasi: kurang 8 aksara, sama dengan lama, sama dengan username, terlalu panjang', () => {
  tolak(m.api('tukarKataLaluan', { kata_lama: m.kataAdmin, kata_baru: 'pendek1' }, adminSesi.token), 'VALIDASI');
  tolak(m.api('tukarKataLaluan', { kata_lama: m.kataAdmin, kata_baru: m.kataAdmin }, adminSesi.token), 'VALIDASI');
  tolak(m.api('tukarKataLaluan', { kata_lama: 'Demo@1234', kata_baru: 'GURU.DEMO1' }, guruSesi.token), 'VALIDASI');
  tolak(m.api('tukarKataLaluan', { kata_lama: m.kataAdmin, kata_baru: 'x'.repeat(101) }, adminSesi.token), 'VALIDASI');
  tolak(m.api('tukarKataLaluan', { kata_lama: m.kataAdmin }, adminSesi.token), 'VALIDASI');
  tolak(m.api('tukarKataLaluan', {}, adminSesi.token), 'VALIDASI');
});
ujian('tukar berjaya: wajib_tukar jadi FALSE, kata laluan lama tidak lagi berfungsi, baharu berfungsi, salt/hash baharu', () => {
  const sebelum = m.jadual('pengguna').filter(p => p.username === 'admin')[0];
  adminSesi2 = sihat(m.login('admin', m.kataAdmin)); // sesi kedua, untuk uji penamatan sesi lain
  const d = sihat(m.api('tukarKataLaluan', { kata_lama: m.kataAdmin, kata_baru: 'KataBaru#2026' }, adminSesi.token));
  eq(d.wajib_tukar_kata_laluan, false);
  const selepas = m.jadual('pengguna').filter(p => p.username === 'admin')[0];
  eq(selepas.wajib_tukar_kata_laluan, false); assert(selepas.salt !== sebelum.salt && selepas.password_hash !== sebelum.password_hash);
  assert(!JSON.stringify(m.jadual('pengguna')).includes('KataBaru#2026'));
  tolak(m.login('admin', m.kataAdmin), 'LOGIN_GAGAL');
  m.nyahKunci = true;
  adminSesi = sihat(m.login('admin', 'KataBaru#2026'));
  eq(adminSesi.wajib_tukar_kata_laluan, false);
});
ujian('sesi lain milik pengguna sama ditamatkan; sesi yang menukar kekal; sesi pengguna lain tidak terkesan', () => {
  tolak(m.api('me', {}, adminSesi2.token), 'TIADA_SESI');
  sihat(m.api('me', {}, guruSesi.token));
});
ujian('selepas tukar, admin boleh guna action admin (kawalan wajib-tukar dilepaskan)', () => {
  sihat(m.api('ujianAdmin', {}, adminSesi.token));
});
ujian('audit: tukar_katalaluan direkod tanpa kata laluan; log_audit tiada kata laluan/token', () => {
  const log = JSON.stringify(m.jadual('log_audit'));
  assert(log.includes('tukar_katalaluan'));
  [m.kataAdmin, 'KataBaru#2026', 'Demo@1234', adminSesi.token, guruSesi.token].forEach(s => assert(!log.includes(s), 'bocor dalam log_audit: ' + s));
});

console.log('\n== Had percubaan login: 5 gagal / 15 minit = kunci 15 minit ==');
ujian('5 kali salah: percubaan ke-5 sudah DIKUNCI; ke-6 dengan kata laluan BETUL pun ditolak DIKUNCI', () => {
  for (let i = 1; i <= 4; i++) tolak(m.login('guru.demo2', 'salah' + i), 'LOGIN_GAGAL');
  tolak(m.login('guru.demo2', 'salah5'), 'DIKUNCI');
  tolak(m.login('guru.demo2', 'Demo@1234'), 'DIKUNCI');
});
ujian('kunci tamat selepas 15 minit; selepas itu login berjaya dan kiraan dikosongkan', () => {
  m.jam.ofset += 14 * MIN; tolak(m.login('guru.demo2', 'Demo@1234'), 'DIKUNCI');
  m.jam.ofset += 2 * MIN; sihat(m.login('guru.demo2', 'Demo@1234'));
  for (let i = 1; i <= 4; i++) tolak(m.login('guru.demo2', 'x' + i), 'LOGIN_GAGAL'); // kiraan bermula semula
  sihat(m.login('guru.demo2', 'Demo@1234'));                                         // berjaya = kosongkan kiraan
  for (let i = 1; i <= 4; i++) tolak(m.login('guru.demo2', 'y' + i), 'LOGIN_GAGAL'); // masih belum dikunci
});
ujian('username tidak wujud dikunci juga dan mesej kunci sama (tidak membocorkan sama ada akaun wujud)', () => {
  for (let i = 1; i <= 4; i++) tolak(m.login('hantu.tak.wujud', 'abc12345' + i), 'LOGIN_GAGAL');
  const a = tolak(m.login('hantu.tak.wujud', 'abc123456'), 'DIKUNCI');
  m.jam.ofset += 16 * MIN;
  for (let i = 1; i <= 4; i++) tolak(m.login('guru.demo1', 'z' + i), 'LOGIN_GAGAL');
  const b = tolak(m.login('guru.demo1', 'z5'), 'DIKUNCI');
  eq(a.mesej, b.mesej);
});
ujian('kegagalan yang jarang (lebih 15 minit antara satu sama lain) tidak terkumpul', () => {
  for (let i = 0; i < 8; i++) { tolak(m.login('guru.demo2', 'jarang' + i), 'LOGIN_GAGAL'); m.jam.ofset += 4 * MIN; }
  m.jam.ofset += 16 * MIN; sihat(m.login('guru.demo2', 'Demo@1234'));
});
ujian('kunci hanya pada username yang salah; pengguna lain tidak terjejas', () => {
  m.jam.ofset += 20 * MIN;
  for (let i = 1; i <= 5; i++) m.login('guru.demo2', 'q' + i);
  tolak(m.login('guru.demo2', 'Demo@1234'), 'DIKUNCI');
  sihat(m.login('guru.demo1', 'Demo@1234'));
  m.jam.ofset += 16 * MIN;
});
ujian('tukar kata laluan dengan kata semasa salah 5 kali juga mengunci (tidak boleh digunakan untuk meneka)', () => {
  const s = sihat(m.login('guru.demo1', 'Demo@1234'));
  for (let i = 1; i <= 4; i++) tolak(m.api('tukarKataLaluan', { kata_lama: 'tekaan' + i, kata_baru: 'BaruBaru#123' }, s.token), 'KATA_LAMA_SALAH');
  tolak(m.api('tukarKataLaluan', { kata_lama: 'tekaan5', kata_baru: 'BaruBaru#123' }, s.token), 'DIKUNCI');
  tolak(m.api('tukarKataLaluan', { kata_lama: 'Demo@1234', kata_baru: 'BaruBaru#123' }, s.token), 'DIKUNCI');
  m.jam.ofset += 16 * MIN;
});

console.log('\n== Sesi: tamat, logout, nyahaktif, akaun demo ==');
ujian('sesi sah sehingga 8 jam; selepas itu TIADA_SESI', () => {
  const s = sihat(m.login('guru.demo1', 'Demo@1234'));
  m.jam.ofset += 7.9 * JAM; sihat(m.api('me', {}, s.token));
  m.jam.ofset += 0.2 * JAM; tolak(m.api('me', {}, s.token), 'TIADA_SESI');
});
ujian('SESI_JAM dalam tetapan dihormati (1 jam)', () => {
  m.run(`setTetapan_('SESI_JAM', '1')`);
  const s = sihat(m.login('guru.demo1', 'Demo@1234'));
  assert(s.sesi_tamat < Date.now() + m.jam.ofset + 1.1 * JAM && s.sesi_tamat > Date.now() + m.jam.ofset + 0.9 * JAM);
  m.jam.ofset += 1.1 * JAM; tolak(m.api('me', {}, s.token), 'TIADA_SESI');
  m.run(`setTetapan_('SESI_JAM', '8')`);
});
ujian('logout: baris sesi dibuang dan token tidak sah lagi; token lain kekal', () => {
  const a = sihat(m.login('guru.demo1', 'Demo@1234')), b = sihat(m.login('guru.demo1', 'Demo@1234'));
  const sebelum = m.jadual('sesi').length;
  sihat(m.api('logout', {}, a.token));
  eq(m.jadual('sesi').length, sebelum - 1);
  tolak(m.api('me', {}, a.token), 'TIADA_SESI'); sihat(m.api('me', {}, b.token));
});
ujian('akaun dinyahaktif: sesi sedia ada terus tidak sah dan login ditolak (mesej umum)', () => {
  const s = sihat(m.login('guru.demo2', 'Demo@1234'));
  const p = m.jadual('pengguna').filter(x => x.username === 'guru.demo2')[0];
  m.run(`kemaskiniBaris_('pengguna', ${p._baris}, { aktif: false })`);
  tolak(m.api('me', {}, s.token), 'TIADA_SESI');
  tolak(m.login('guru.demo2', 'Demo@1234'), 'LOGIN_GAGAL');
  assert(m.jadual('log_audit').some(l => l.tindakan === 'login_gagal' && l.ringkasan.includes('akaun tidak aktif')));
  m.run(`kemaskiniBaris_('pengguna', ${p._baris}, { aktif: true })`);
  m.jam.ofset += 16 * MIN;
});
ujian('DEMO_AKTIF = TIDAK: akaun demo tidak boleh login dan sesi demo sedia ada mati; admin tidak terjejas', () => {
  const s = sihat(m.login('guru.demo1', 'Demo@1234'));
  m.run(`setTetapan_('DEMO_AKTIF', 'TIDAK')`);
  tolak(m.login('guru.demo1', 'Demo@1234'), 'LOGIN_GAGAL');
  tolak(m.api('me', {}, s.token), 'TIADA_SESI');
  const a = sihat(m.login('admin', 'KataBaru#2026')); eq(a.demo_aktif, false);
  m.run(`setTetapan_('DEMO_AKTIF', 'YA')`);
  m.jam.ofset += 16 * MIN;
});
ujian('selepas clearDemoData(): akaun demo tiada dan tidak boleh login walaupun DEMO_AKTIF dipulihkan', () => {
  const s = sihat(m.login('guru.demo1', 'Demo@1234'));
  m.run('clearDemoData("P-x")');
  tolak(m.api('me', {}, s.token), 'TIADA_SESI');
  tolak(m.login('guru.demo1', 'Demo@1234'), 'LOGIN_GAGAL');
  m.run(`setTetapan_('DEMO_AKTIF', 'YA')`);
  tolak(m.login('guru.demo1', 'Demo@1234'), 'LOGIN_GAGAL');
});

console.log('\n== Keselamatan respons dan data ==');
ujian('tiada respons mana-mana panggilan mengandungi hash, salt atau kata laluan', () => {
  const semua = m.semuaJawapan.join('\n');
  ['password_hash', '"salt"', '1000$', 'KataBaru#2026', 'Demo@1234', m.kataAdmin].forEach(s => assert(!semua.includes(s), 'bocor: ' + s));
  eq(m.jadual('pengguna').length, 1); // hanya admin tinggal selepas clearDemoData
});
ujian('username berniat jahat (formula/panjang) tidak mencetuskan formula dalam log_audit', () => {
  m.login('=HYPERLINK("http://x")', 'abc'); m.login('+cmd|calc', 'abc'); m.login('a'.repeat(500), 'abc');
  eq(m.log.formulaDitulis.length, 0);
  assert(m.jadual('log_audit').every(l => l.ringkasan.length <= 300));
});
ujian('kunci penulisan tidak bersarang dan sentiasa dilepaskan', () => {
  eq(m.kunciStat.bersarangCuba, 0); eq(m.kunciStat.dipegang, false);
});
ujian('kata laluan salah tidak menyebabkan penulisan ke tab pengguna (last_login tidak berubah)', () => {
  const m2 = baharu(); const sebelum = JSON.stringify(m2.jadual('pengguna'));
  m2.login('admin', 'salah123'); m2.login('guru.demo1', 'salah123');
  eq(JSON.stringify(m2.jadual('pengguna')), sebelum);
});

console.log('\n' + lulus + ' lulus, ' + gagal + ' gagal');
process.exit(gagal ? 1 : 0);
