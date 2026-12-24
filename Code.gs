/**
 * Dashboard Kokurikulum - Code.gs
 * Backend Google Apps Script (container-bound pada Google Sheet "Kokurikulum DB").
 *
 * Rujukan: BSD seksyen 3 (jadual), 4 (akses), 5 (fail), 6 (setup dan demo).
 *
 * ISI FAIL
 *   1. Pemalar dan SCHEMA
 *   2. Util asas (Sheet, ID, hash, kunci)
 *   3. FASA 0: setupSystem(), muatDemo(), clearDemoData(), jagaMingguan()
 *   4. FASA 1: doGet/doPost, auth, login, logout, me, tukarKataLaluan, audit
 *   5. FASA 2: murid, pengguna (guru/admin), senarai, tetapan, data demo
 *   6. FASA 3: aktiviti dan penyertaan
 *   7. FASA 4: sijil dan surat BSKK
 *   8. FASA 5: profil murid, statistik, eksport CSV
 */

// =====================================================================
// 1. PEMALAR DAN SCHEMA
// =====================================================================

const TZ = 'Asia/Kuala_Lumpur';
const NAMA_FOLDER_UTAMA = 'Kokurikulum_Files';
const AWALAN_BACKUP = 'Backup_Kokurikulum_DB_';
const BILANGAN_BACKUP = 8;
const HASH_PUSINGAN = 1000;          // key stretching SHA-256 (TRD seksyen 5)
const FORMAT_TARIKH = 'dd/MM/yyyy';
const FORMAT_MASA = 'dd/MM/yyyy HH:mm';
const NAMA_SHEET_LALAI = ['Sheet1', 'Helaian1', 'Hoja1', 'Feuille 1', 'Tabelle1'];

// BSD seksyen 6.2
const SCHEMA = {
  pengguna:   ['pengguna_id','nama','username','peranan','password_hash','salt','wajib_tukar_kata_laluan','aktif','last_login','created_at','is_demo'],
  sesi:       ['token_hash','pengguna_id','created_at','expires_at'],
  murid:      ['murid_id','nama','no_kp','jantina','tahun','kelas','status','created_at','is_demo'],
  aktiviti:   ['aktiviti_id','nama_aktiviti','kategori','peringkat','tarikh_mula','tarikh_tamat','tahun','lokasi','penganjur','catatan','created_by','created_at','dipadam','is_demo'],
  penyertaan: ['penyertaan_id','aktiviti_id','murid_id','pencapaian','catatan','created_by','created_at','dipadam','is_demo','tahun_murid','kelas_murid'],
  sijil:      ['sijil_id','penyertaan_id','jenis_sijil','nama_fail','drive_file_id','mime_type','saiz_kb','uploaded_by','uploaded_at','dipadam','is_demo'],
  surat_bskk: ['surat_id','aktiviti_id','tajuk_surat','no_rujukan','tarikh_surat','nama_fail','drive_file_id','mime_type','saiz_kb','uploaded_by','uploaded_at','dipadam','is_demo'],
  senarai:    ['jenis','nilai','urutan','aktif'],
  unit:       ['unit_id','komponen','nama','aktif','created_at','is_demo'],
  keahlian:   ['keahlian_id','unit_id','murid_id','sesi','created_at','is_demo'],
  perjumpaan: ['perjumpaan_id','unit_id','sesi','bil','tarikh_jumpa','masa_mula','masa_tamat','tempat','isi_aktiviti','refleksi','penyemak_nama','penyemak_jawatan','hadir','tidak_hadir','foto1','foto2','created_by','created_at','dipadam','is_demo','objektif','sisipan','tandatangan'],
  tetapan:    ['kunci','nilai','penerangan'],
  log_audit:  ['log_id','masa','pengguna_id','tindakan','objek','objek_id','ringkasan']
};

// Jenis lajur: menentukan format sel dan cara baca. Lajur tanpa jenis = teks bebas
// (nama, catatan, dll.) yang diberi awalan ' jika bermula = + - @ (anti formula injection).
const LAJUR_BOOL = ['wajib_tukar_kata_laluan', 'aktif', 'dipadam', 'is_demo'];
const LAJUR_NOMBOR = ['tahun', 'tahun_murid', 'saiz_kb', 'urutan', 'sesi', 'bil'];
const LAJUR_TARIKH = ['tarikh_mula', 'tarikh_tamat', 'tarikh_surat', 'tarikh_jumpa'];
const LAJUR_MASA = ['created_at', 'expires_at', 'last_login', 'uploaded_at', 'masa'];
// Lajur kod/ID: format teks biasa (@) supaya "D001" atau "0123" tidak ditukar oleh Sheets.
const LAJUR_KOD = ['perjumpaan_id', 'masa_mula', 'masa_tamat', 'hadir', 'tidak_hadir', 'foto1', 'foto2', 'tandatangan', 'unit_id', 'keahlian_id', 'pengguna_id', 'username', 'password_hash', 'salt', 'token_hash', 'murid_id',
  'no_kp', 'kelas', 'kelas_murid', 'aktiviti_id', 'penyertaan_id', 'sijil_id', 'surat_id', 'log_id', 'drive_file_id',
  'no_rujukan', 'created_by', 'uploaded_by', 'objek_id', 'jenis', 'nilai', 'kunci'];

const LEBAR_LAJUR = {
  nama: 220, nama_aktiviti: 300, tajuk_surat: 280, nama_fail: 220, catatan: 260, ringkasan: 320,
  password_hash: 260, salt: 200, token_hash: 260, drive_file_id: 260, penerangan: 320, nilai: 240,
  kunci: 200, lokasi: 180, penganjur: 180, username: 150, kelas: 110
};

// Sisipan Bahasa Melayu dalam kokurikulum (PIKeBM): senarai yang sama dengan sistem laporan lama
const SEED_PIKEBM = ['TIADA SISIPAN', 'AKHBAR PEMBUKA MINDA', 'AKULAH JAGUH', 'BINA KATA', 'BISIK-BISIK SAYANG', 'BURUNG TIONG',
  'CAKNA MATA', 'CEF CILIK', 'CUIT-CUIT FIKIR', 'JURUBAHAH HARI INI', 'FIKIR-FIKIRKAN', 'GETARAN BAHASA', 'HAI HAIKU', 'JIKA MAKA',
  'JUALAN LANGSUNG', 'KUKUNCI', 'LANGKAH DEMI LANGKAH SAYANG', 'MADAH BERIRAMA', 'PENTAS AKSI', 'PINTAR BAHASA', 'PROFESOR SERBA TAHU',
  'SAHUTLAH PANGGILANKU', 'SORAK BERENTAP', 'STESEN KE STESEN', 'SULUH PEDOMAN', 'TAK KENAL MAKA TAK CINTA', 'TEKA KATA PILIHAN',
  'TELEFON CIKGU', 'TERAMPIL DAN TELADAN', 'TIGA PERKATAAN', 'USAHAWAN MUDA'];

// BSD seksyen 6.3
const SEED_SENARAI = [
  ['kategori', 'Sukan & Permainan', 1], ['kategori', 'Unit Beruniform', 2], ['kategori', 'Kelab & Persatuan', 3],
  ['peringkat', 'Sekolah', 1], ['peringkat', 'Zon', 2], ['peringkat', 'Daerah', 3], ['peringkat', 'Negeri', 4],
  ['peringkat', 'Kebangsaan', 5], ['peringkat', 'Antarabangsa', 6],
  ['pencapaian', 'Johan', 1], ['pencapaian', 'Naib Johan', 2], ['pencapaian', 'Tempat Ketiga', 3],
  ['pencapaian', 'Tempat Keempat', 4], ['pencapaian', 'Tempat Kelima', 5],
  ['pencapaian', 'Pingat Emas', 6], ['pencapaian', 'Pingat Perak', 7], ['pencapaian', 'Pingat Gangsa', 8],
  ['pencapaian', 'Saguhati', 9], ['pencapaian', 'Penyertaan sahaja', 10],
  ['jenis_sijil', 'Penyertaan', 1], ['jenis_sijil', 'Pencapaian', 2]
].concat(SEED_PIKEBM.map(function (n, i) { return ['pikebm', n, i + 1]; }));

// BSD seksyen 3 (tetapan) dan 6.3. Kunci ID folder dan fail demo diisi oleh setup.
const SEED_TETAPAN = [
  ['NAMA_SEKOLAH', 'SK WAKANDA', 'Dipaparkan di bar atas'],
  ['TAHUN_SEMASA', '', 'Tahun lalai untuk tapisan dan statistik'],
  ['PENYEMAK_NAMA', '', 'Nama lalai "Disemak oleh" pada laporan mingguan'],
  ['PENYEMAK_JAWATAN', 'Setiausaha Kokurikulum', 'Jawatan lalai "Disemak oleh" pada laporan mingguan'],
  ['SESI_JAM', '8', 'Tempoh sesi login (jam)'],
  ['MAKS_SAIZ_MB', '5', 'Saiz maksimum satu fail muat naik (MB)'],
  ['DEMO_AKTIF', 'TIDAK', 'YA = akaun demo boleh login'],
  ['DEMO_DIMUAT', 'TIDAK', 'YA = data demo pernah dimuat oleh setupSystem()'],
  ['FOLDER_UTAMA_ID', '', 'ID folder Drive utama (jangan ubah)'],
  ['FOLDER_SIJIL_ID', '', 'ID folder Sijil (jangan ubah)'],
  ['FOLDER_SURAT_ID', '', 'ID folder Surat_BSKK (jangan ubah)'],
  ['FOLDER_BACKUP_ID', '', 'ID folder Backup (jangan ubah)'],
  ['DEMO_SIJIL_FILE_ID', '', 'ID fail PDF sijil demo'],
  ['DEMO_SURAT_FILE_ID', '', 'ID fail PDF surat demo'],
  ['VERSI_SKEMA', '1', 'Versi skema database']
];

// =====================================================================
// 2. UTIL ASAS
// =====================================================================

function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function tab_(nama) {
  const sh = ss_().getSheetByName(nama);
  if (!sh) throw new Error('Tab "' + nama + '" tidak wujud. Jalankan setupSystem().');
  return sh;
}

function id_(awalan) {
  return awalan + '-' + Utilities.getUuid().replace(/-/g, '').substring(0, 8);
}

function benar_(v) {
  return v === true || String(v).toUpperCase() === 'TRUE';
}

function sha256Hex_(teks) {
  const bait = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, teks, Utilities.Charset.UTF_8);
  return bait.map(function (b) {
    const x = b < 0 ? b + 256 : b;
    return (x < 16 ? '0' : '') + x.toString(16);
  }).join('');
}

function formatTarikh_(d, corak) {
  return Utilities.formatDate(d, TZ, corak);
}

function tarikhDari_(teks) { // 'yyyy-MM-dd' -> Date pada zon Asia/Kuala_Lumpur
  return Utilities.parseDate(teks, TZ, 'yyyy-MM-dd');
}

// Kunci penulisan. Tidak boleh bersarang: panggilan dalam kunci yang sama terus dijalankan.
let KUNCI_DALAM_ = 0;
function denganKunci_(fn, tungguMs) {
  if (KUNCI_DALAM_ > 0) return fn();
  const kunci = LockService.getScriptLock();
  try {
    kunci.waitLock(tungguMs || 20000);
  } catch (e) {
    throw { api: true, kod: 'SIBUK', mesej: 'Sistem sibuk. Sila cuba lagi sebentar.' };
  }
  KUNCI_DALAM_++;
  try {
    return fn();
  } finally {
    KUNCI_DALAM_--;
    kunci.releaseLock();
  }
}

// ---- Baca dan tulis jadual (semua ikut nama lajur, bukan kedudukan) ----

let PETA_MEMO_ = {};
function petaLajur_(sh) {
  const nama = sh.getName();
  if (PETA_MEMO_[nama]) return PETA_MEMO_[nama];
  const lc = sh.getLastColumn();
  const peta = {};
  if (lc > 0) {
    sh.getRange(1, 1, 1, lc).getValues()[0].forEach(function (h, i) {
      if (h !== '' && peta[String(h)] === undefined) peta[String(h)] = i;
    });
  }
  PETA_MEMO_[nama] = peta;
  return peta;
}

function tukarJenis_(lajur, v) {
  if (LAJUR_BOOL.indexOf(lajur) >= 0) return benar_(v);
  if (LAJUR_NOMBOR.indexOf(lajur) >= 0) return v === '' ? '' : (isNaN(Number(v)) ? String(v) : Number(v)); // "PPKI" kekal teks
  if (LAJUR_TARIKH.indexOf(lajur) >= 0 || LAJUR_MASA.indexOf(lajur) >= 0) return v;
  if (v === '' || v === null) return '';
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

// Akaun demo (kata laluannya tertulis dalam kod) hanya boleh melihat rekod demo, tidak pernah data sebenar.
let HANYA_DEMO_ = false;
const TAB_BERDEMO_ = ['perjumpaan', 'unit', 'keahlian', 'murid', 'aktiviti', 'penyertaan', 'sijil', 'surat_bskk'];

function bacaJadual_(nama) {
  const sh = tab_(nama);
  const lr = sh.getLastRow();
  const lc = sh.getLastColumn();
  if (lr < 2 || lc < 1) return [];
  const nilai = sh.getRange(1, 1, lr, lc).getValues();
  const kepala = nilai[0].map(String);
  const hasil = [];
  for (let r = 1; r < nilai.length; r++) {
    const baris = nilai[r];
    if (baris.every(function (v) { return v === ''; })) continue;
    const o = { _baris: r + 1 };
    for (let c = 0; c < kepala.length; c++) {
      if (kepala[c] !== '') o[kepala[c]] = tukarJenis_(kepala[c], baris[c]);
    }
    if (HANYA_DEMO_ && TAB_BERDEMO_.indexOf(nama) >= 0 && o.is_demo !== true) continue;
    hasil.push(o);
  }
  return hasil;
}

// Teks bebas yang bermula = + - @ (atau tab/CR) diberi awalan ' (TRD seksyen 6). Lajur kod
// berformat teks (@) sudah selamat dan tidak diberi awalan supaya ' tidak tersimpan literal.
function nilaiSel_(lajur, v) {
  if (typeof v === 'string' && LAJUR_KOD.indexOf(lajur) < 0 && /^[=+\-@\t\r]/.test(v)) return "'" + v;
  return v;
}

function tambahBaris_(nama, rekod) {
  if (!rekod.length) return 0;
  const sh = tab_(nama);
  const peta = petaLajur_(sh);
  let nLajur = 0;
  Object.keys(peta).forEach(function (k) { nLajur = Math.max(nLajur, peta[k] + 1); });
  const baris = rekod.map(function (o) {
    const arr = [];
    for (let i = 0; i < nLajur; i++) arr.push('');
    Object.keys(o).forEach(function (k) {
      if (peta[k] === undefined) throw new Error('Lajur "' + k + '" tiada dalam tab ' + nama);
      arr[peta[k]] = nilaiSel_(k, o[k]);
    });
    return arr;
  });
  const mula = sh.getLastRow() + 1;
  const akhir = mula + baris.length - 1;
  if (akhir > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), akhir - sh.getMaxRows() + 200);
  sh.getRange(mula, 1, baris.length, nLajur).setValues(baris);
  return baris.length;
}

function kemaskiniBaris_(nama, noBaris, perubahan) {
  const sh = tab_(nama);
  const peta = petaLajur_(sh);
  Object.keys(perubahan).forEach(function (k) {
    if (peta[k] === undefined) throw new Error('Lajur "' + k + '" tiada dalam tab ' + nama);
    sh.getRange(noBaris, peta[k] + 1).setValue(nilaiSel_(k, perubahan[k]));
  });
}

// Padam baris (nombor baris Sheet) dengan memadam blok bersebelahan dari bawah ke atas.
function padamBaris_(nama, senaraiNoBaris) {
  if (!senaraiNoBaris.length) return 0;
  const sh = tab_(nama);
  const nombor = senaraiNoBaris.slice().sort(function (a, b) { return b - a; });
  // Sheet tidak boleh kehilangan semua baris bukan-beku.
  if (sh.getMaxRows() - nombor.length < 3) sh.insertRowsAfter(sh.getMaxRows(), 10);
  let i = 0;
  while (i < nombor.length) {
    let j = i;
    while (j + 1 < nombor.length && nombor[j + 1] === nombor[j] - 1) j++;
    sh.deleteRows(nombor[j], nombor[i] - nombor[j] + 1);
    i = j + 1;
  }
  return nombor.length;
}

// ---- Tetapan dan senarai ----

let TETAPAN_MEMO_ = null;
function semuaTetapan_() {
  if (TETAPAN_MEMO_) return TETAPAN_MEMO_;
  const m = {};
  bacaJadual_('tetapan').forEach(function (r) { m[r.kunci] = r.nilai; });
  TETAPAN_MEMO_ = m;
  return m;
}

function getTetapan_(kunci) {
  const v = semuaTetapan_()[kunci];
  return v === undefined ? '' : String(v);
}

function setTetapan_(kunci, nilai, penerangan) {
  const baris = bacaJadual_('tetapan').filter(function (r) { return r.kunci === kunci; })[0];
  if (baris) {
    kemaskiniBaris_('tetapan', baris._baris, { nilai: String(nilai) });
  } else {
    tambahBaris_('tetapan', [{ kunci: kunci, nilai: String(nilai), penerangan: penerangan || '' }]);
  }
  TETAPAN_MEMO_ = null;
}

function senaraiAktif_(jenis) {
  let baris = [];
  try {
    baris = bacaJadual_('senarai').filter(function (r) { return r.jenis === jenis && r.aktif; });
  } catch (e) { baris = []; }
  if (!baris.length) { // senarai belum di-seed: guna nilai asal
    return SEED_SENARAI.filter(function (s) { return s[0] === jenis; })
      .sort(function (a, b) { return a[2] - b[2]; })
      .map(function (s) { return s[1]; });
  }
  return baris.sort(function (a, b) { return a.urutan - b.urutan; }).map(function (r) { return r.nilai; });
}

// ---- Kata laluan ----

function garamBaru_() {
  return Utilities.getUuid().replace(/-/g, '');
}

// Format simpanan: "<pusingan>$<hex>". Pusingan disimpan supaya boleh dinaikkan kemudian
// tanpa memutuskan hash lama.
function hashKataLaluan_(kata, salt, pusingan) {
  const n = pusingan || HASH_PUSINGAN;
  let h = sha256Hex_(salt + ':' + kata);
  for (let i = 0; i < n; i++) h = sha256Hex_(h + ':' + salt + ':' + kata);
  return n + '$' + h;
}

function samaTeks_(a, b) { // banding masa tetap
  a = String(a); b = String(b);
  let beza = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) beza |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return beza === 0;
}

function sahkanKataLaluan_(kata, salt, simpanan) {
  const bahagian = String(simpanan).split('$');
  const n = parseInt(bahagian[0], 10);
  if (!n || bahagian.length !== 2) return false;
  return samaTeks_(hashKataLaluan_(kata, salt, n), simpanan);
}

function kataLaluanRawak_(panjang) {
  const abjad = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  for (let cuba = 0; cuba < 100; cuba++) {
    const hex = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    let s = '';
    for (let i = 0; i < panjang; i++) s += abjad.charAt(parseInt(hex.substr(i * 3, 3), 16) % abjad.length);
    if (/[A-Z]/.test(s) && /[a-z]/.test(s) && /[0-9]/.test(s)) return s;
  }
  throw new Error('Gagal menjana kata laluan rawak');
}

// =====================================================================
// 3. FASA 0: SETUP (F-10)
// =====================================================================

/**
 * Dijalankan SEKALI oleh admin dari editor Apps Script. Selamat dijalankan semula:
 * tidak memadam data, tidak menggandakan data.
 */
function setupSystem() {
  const ringkas = { dicipta: [], sedia: [] };
  const kataLaluanAdmin = denganKunci_(function () {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    PETA_MEMO_ = {};
    TETAPAN_MEMO_ = null;
    ss.setSpreadsheetTimeZone(TZ);
    namakanSemulaLajur_(ss);
    Object.keys(SCHEMA).forEach(function (nama) {
      pastikanTab_(ss, nama, SCHEMA[nama], ringkas);
    });
    buangSheet1Kosong_(ss);
    pasangDropdown_(ss);
    lindungiTab_(ss, ['pengguna', 'sesi', 'log_audit']);
    pastikanFolderDrive_();
    seedSenaraiDanTetapan_();
    naikTarafData_();
    const kata = seedAdminAwal_();
    pasangTriggerMingguan_();
    if (getTetapan_('DEMO_DIMUAT') !== 'YA') {
      muatDemo();
      setTetapan_('DEMO_DIMUAT', 'YA');
      setTetapan_('DEMO_AKTIF', 'YA');
    }
    return kata;
  }, 30000);
  // Dialog dipapar selepas kunci dilepaskan (alert menunggu pengguna tekan OK).
  return paparRingkasan_(ringkas, kataLaluanAdmin);
}

// 0.1 Cipta tab, tambah header yang hilang, freeze, format, lebar lajur
function pastikanTab_(ss, nama, header, ringkas) {
  let sh = ss.getSheetByName(nama);
  if (!sh) {
    sh = ss.insertSheet(nama);
    ringkas.dicipta.push(nama);
  } else {
    ringkas.sedia.push(nama);
  }
  delete PETA_MEMO_[nama];

  // Header: tambah yang hilang di hujung kanan, tidak ubah susunan atau data sedia ada.
  const lc = sh.getLastColumn();
  const semasa = lc > 0 ? sh.getRange(1, 1, 1, lc).getValues()[0].map(String) : [];
  while (semasa.length && semasa[semasa.length - 1] === '') semasa.pop();
  let berubah = false;
  header.forEach(function (h) {
    if (semasa.indexOf(h) === -1) { semasa.push(h); berubah = true; }
  });
  if (berubah) sh.getRange(1, 1, 1, semasa.length).setValues([semasa]);

  // Format header
  sh.getRange(1, 1, 1, semasa.length)
    .setFontWeight('bold').setBackground('#1D4E89').setFontColor('#FFFFFF');
  sh.setFrozenRows(1);

  // Format lajur data dan lebar
  const baris = Math.max(sh.getMaxRows() - 1, 1);
  semasa.forEach(function (h, i) {
    const lajur = i + 1;
    sh.setColumnWidth(lajur, LEBAR_LAJUR[h] || 130);
    if (LAJUR_TARIKH.indexOf(h) >= 0) sh.getRange(2, lajur, baris, 1).setNumberFormat(FORMAT_TARIKH);
    else if (LAJUR_MASA.indexOf(h) >= 0) sh.getRange(2, lajur, baris, 1).setNumberFormat(FORMAT_MASA);
    else if (LAJUR_KOD.indexOf(h) >= 0) sh.getRange(2, lajur, baris, 1).setNumberFormat('@');
  });
  return sh;
}

function buangSheet1Kosong_(ss) {
  ss.getSheets().forEach(function (sh) {
    if (NAMA_SHEET_LALAI.indexOf(sh.getName()) >= 0 && !SCHEMA[sh.getName()] &&
        sh.getLastRow() === 0 && sh.getLastColumn() === 0 && ss.getSheets().length > 1) {
      ss.deleteSheet(sh);
    }
  });
}

// 0.2 Dropdown, perlindungan tab, folder Drive
function pasangDropdown_(ss) {
  const bool = ['TRUE', 'FALSE'];
  const peraturan = {
    pengguna:   { peranan: ['Admin', 'Guru'], wajib_tukar_kata_laluan: bool, aktif: bool, is_demo: bool },
    murid:      { jantina: ['L', 'P'], status: ['Aktif', 'Tamat', 'Berpindah'], is_demo: bool },
    aktiviti:   { kategori: senaraiAktif_('kategori'), peringkat: senaraiAktif_('peringkat'), dipadam: bool, is_demo: bool },
    penyertaan: { pencapaian: senaraiAktif_('pencapaian'), dipadam: bool, is_demo: bool },
    sijil:      { jenis_sijil: senaraiAktif_('jenis_sijil'), dipadam: bool, is_demo: bool },
    surat_bskk: { dipadam: bool, is_demo: bool },
    senarai:    { jenis: ['kategori', 'peringkat', 'pencapaian', 'jenis_sijil', 'pikebm'], aktif: bool }
  };
  Object.keys(peraturan).forEach(function (nama) {
    const sh = ss.getSheetByName(nama);
    if (!sh) return;
    const peta = petaLajur_(sh);
    const baris = Math.max(sh.getMaxRows() - 1, 1);
    Object.keys(peraturan[nama]).forEach(function (lajur) {
      if (peta[lajur] === undefined) return;
      const rule = SpreadsheetApp.newDataValidation()
        .requireValueInList(peraturan[nama][lajur], true)
        .setAllowInvalid(false)
        .build();
      sh.getRange(2, peta[lajur] + 1, baris, 1).setDataValidation(rule);
    });
  });
}

function lindungiTab_(ss, senarai) {
  senarai.forEach(function (nama) {
    const sh = ss.getSheetByName(nama);
    if (!sh) return;
    if (sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length > 0) return;
    sh.protect().setDescription('Tab sistem: jangan edit tangan').setWarningOnly(true);
  });
}

function folderAda_(id) {
  if (!id) return null;
  try {
    const f = DriveApp.getFolderById(id);
    return f.isTrashed() ? null : f;
  } catch (e) {
    return null;
  }
}

function folderPastikan_(kunci, induk, nama) {
  const sedia = folderAda_(kunci ? getTetapan_(kunci) : '');
  if (sedia) return sedia;
  let f = null;
  if (induk) {
    const it = induk.getFoldersByName(nama);
    while (it.hasNext()) {
      const c = it.next();
      if (!c.isTrashed()) { f = c; break; }
    }
    if (!f) f = induk.createFolder(nama);
  } else {
    f = DriveApp.createFolder(nama);
  }
  if (kunci) setTetapan_(kunci, f.getId());
  return f;
}

function pastikanFolderDrive_() {
  const utama = folderPastikan_('FOLDER_UTAMA_ID', null, NAMA_FOLDER_UTAMA);
  folderPastikan_('FOLDER_SIJIL_ID', utama, 'Sijil');
  folderPastikan_('FOLDER_SURAT_ID', utama, 'Surat_BSKK');
  folderPastikan_('FOLDER_BACKUP_ID', utama, 'Backup');
  folderPastikan_('', utama, 'Demo');   // folder Demo dicari mengikut nama
  return utama;
}

function folderDemo_() {
  return folderPastikan_('', folderPastikan_('FOLDER_UTAMA_ID', null, NAMA_FOLDER_UTAMA), 'Demo');
}

// 0.3 Seed senarai, tetapan dan admin awal
function seedSenaraiDanTetapan_() {
  if (bacaJadual_('senarai').length === 0) {
    tambahBaris_('senarai', SEED_SENARAI.map(function (s) {
      return { jenis: s[0], nilai: s[1], urutan: s[2], aktif: true };
    }));
  }
  const sedia = semuaTetapan_();
  const baharu = [];
  SEED_TETAPAN.forEach(function (t) {
    if (sedia[t[0]] === undefined) {
      const nilai = t[0] === 'TAHUN_SEMASA' ? formatTarikh_(new Date(), 'yyyy') : t[1];
      baharu.push({ kunci: t[0], nilai: nilai, penerangan: t[2] });
    }
  });
  if (baharu.length) tambahBaris_('tetapan', baharu);
  TETAPAN_MEMO_ = null;
}

function seedAdminAwal_() {
  const ada = bacaJadual_('pengguna').some(function (p) { return p.peranan === 'Admin' && !p.is_demo; });
  if (ada) return null;
  const kata = kataLaluanRawak_(12);
  const salt = garamBaru_();
  tambahBaris_('pengguna', [{
    pengguna_id: id_('P'), nama: 'Pentadbir Sistem', username: 'admin', peranan: 'Admin',
    password_hash: hashKataLaluan_(kata, salt), salt: salt, wajib_tukar_kata_laluan: true,
    aktif: true, last_login: '', created_at: new Date(), is_demo: false
  }]);
  return kata;
}

// 0.4 Data demo (BSD seksyen 6.4). ID demo tetap (cth M-demo0001) supaya muatDemo() boleh
// disambung semula dengan selamat jika terhenti separuh jalan.
const DEMO_KATA_LALUAN = 'Demo@1234';
const DEMO_PENGGUNA = [
  ['P-demo0001', 'guru.demo1', 'Cikgu Aminah (Demo)'],
  ['P-demo0002', 'guru.demo2', 'Cikgu Razif (Demo)']
];
const DEMO_MURID = [
  ['D001', 'Ahmad Danial bin Razak', 'L', '1 Amanah'], ['D002', 'Nur Aisyah binti Kamal', 'P', '1 Amanah'],
  ['D003', 'Muhammad Hafiz bin Ismail', 'L', '1 Amanah'], ['D004', 'Siti Balqis binti Azman', 'P', '1 Amanah'],
  ['D005', 'Adam Haikal bin Zulkifli', 'L', '1 Amanah'], ['D006', 'Nurul Izzah binti Hamid', 'P', '2 Bestari'],
  ['D007', 'Imran Hakim bin Yusof', 'L', '2 Bestari'], ['D008', 'Farah Nabilah binti Roslan', 'P', '2 Bestari'],
  ['D009', 'Aiman Syafiq bin Hashim', 'L', '2 Bestari'], ['D010', 'Alya Sofea binti Rahman', 'P', '2 Bestari'],
  ['D011', 'Darwisy Iskandar bin Osman', 'L', '3 Cemerlang'], ['D012', 'Husna Maisarah binti Daud', 'P', '3 Cemerlang'],
  ['D013', 'Irfan Zikri bin Latif', 'L', '3 Cemerlang'], ['D014', 'Qistina Dania binti Fauzi', 'P', '3 Cemerlang'],
  ['D015', 'Haziq Mirza bin Samad', 'L', '3 Cemerlang'], ['D016', 'Nur Syafiqah binti Jamal', 'P', '4 Dinamik'],
  ['D017', 'Zafran Aqil bin Nasir', 'L', '4 Dinamik'], ['D018', 'Maisarah Huda binti Aziz', 'P', '4 Dinamik'],
  ['D019', 'Luqman Hakeem bin Salleh', 'L', '4 Dinamik'], ['D020', 'Aina Humaira binti Khalid', 'P', '4 Dinamik'],
  ['D021', 'Syahmi Naufal bin Rashid', 'L', '5 Elit'], ['D022', 'Nabihah Zahra binti Mansor', 'P', '5 Elit'],
  ['D023', 'Arif Danish bin Wahab', 'L', '5 Elit'], ['D024', 'Sarah Amani binti Taib', 'P', '5 Elit'],
  ['D025', 'Rayyan Hadi bin Kassim', 'L', '5 Elit'], ['D026', 'Atiqah Nasuha binti Ghani', 'P', '6 Fikrah'],
  ['D027', 'Firdaus Hakimi bin Mahmud', 'L', '6 Fikrah'], ['D028', 'Dayana Insyirah binti Omar', 'P', '6 Fikrah'],
  ['D029', 'Harith Aizat bin Ramli', 'L', '6 Fikrah'], ['D030', 'Insyirah Zulaikha binti Jaafar', 'P', '6 Fikrah']
];
const DEMO_AKTIVITI = [
  ['A01', 'Kejohanan Olahraga Tahunan Sekolah', 'Sukan & Permainan', 'Sekolah', '2026-03-10', '2026-03-10'],
  ['A02', 'Pertandingan Pidato Kelab Bahasa', 'Kelab & Persatuan', 'Sekolah', '2026-04-22', '2026-04-22'],
  ['A03', 'Perkhemahan Kadet Remaja Daerah', 'Unit Beruniform', 'Daerah', '2026-05-14', '2026-05-16'],
  ['A04', 'Kejohanan Bola Sepak Peringkat Daerah', 'Sukan & Permainan', 'Daerah', '2026-06-02', '2026-06-02'],
  ['A05', 'Pertandingan Debat Bahasa Melayu Zon', 'Kelab & Persatuan', 'Zon', '2026-06-18', '2026-06-18'],
  ['A06', 'Kejohanan Badminton Peringkat Negeri', 'Sukan & Permainan', 'Negeri', '2026-07-20', '2026-07-20'],
  ['A07', 'Pertandingan Robotik Peringkat Negeri', 'Kelab & Persatuan', 'Negeri', '2026-08-08', '2026-08-08'],
  ['A08', 'Karnival Pengakap Peringkat Negeri', 'Unit Beruniform', 'Negeri', '2026-08-21', '2026-08-24'],
  ['A09', 'Kejohanan Olahraga Peringkat Kebangsaan', 'Sukan & Permainan', 'Kebangsaan', '2026-09-05', '2026-09-05'],
  ['A10', 'Pertandingan Inovasi Peringkat Kebangsaan', 'Kelab & Persatuan', 'Kebangsaan', '2026-09-19', '2026-09-19'],
  ['A11', 'Jambori Kadet Polis Peringkat Kebangsaan', 'Unit Beruniform', 'Kebangsaan', '2026-10-10', '2026-10-14'],
  ['A12', 'Pertandingan Robotik Antarabangsa (Dalam Talian)', 'Kelab & Persatuan', 'Antarabangsa', '2026-11-28', '2026-11-28']
];
const DEMO_LOKASI = {
  Sekolah: ['Padang Sekolah', 'Unit Kokurikulum Sekolah'], Zon: ['Dewan Sekolah Zon', 'Jawatankuasa Zon'], Daerah: ['Stadium Daerah', 'PPD'],
  Negeri: ['Kompleks Sukan Negeri', 'JPN'], Kebangsaan: ['Venue Kebangsaan', 'Kementerian'],
  Antarabangsa: ['Dalam Talian', 'Penganjur Antarabangsa (Demo)']
};
const KOD_PENCAPAIAN = { J: 'Johan', NJ: 'Naib Johan', T3: 'Tempat Ketiga', E: 'Pingat Emas', P: 'Pingat Perak',
  G: 'Pingat Gangsa', SG: 'Saguhati', PS: 'Penyertaan sahaja' };
const DEMO_PENYERTAAN = {
  A01: 'D001:J D002:PS D007:NJ D008:PS D013:T3 D014:PS D019:PS D025:PS',
  A02: 'D004:J D010:NJ D016:PS D022:PS',
  A03: 'D001:PS D003:PS D009:PS D015:PS D021:PS D027:PS',
  A04: 'D013:NJ D019:NJ D020:NJ D025:NJ D026:NJ D030:NJ',
  A05: 'D004:J D010:J D016:J',
  A06: 'D001:T3 D007:PS D014:PS',
  A07: 'D019:P D020:P D025:P',
  A08: 'D003:PS D009:PS D015:PS D021:G',
  A09: 'D001:P D007:PS',
  A10: 'D019:E D020:E D025:E',
  A11: 'D003:PS D021:PS',
  A12: 'D019:G D020:G D025:G'
};
const DEMO_TANPA_SIJIL_PENYERTAAN = ['A06', 'A11'];  // tiada sijil Penyertaan
const DEMO_TANPA_SIJIL_PENCAPAIAN = ['A06'];         // tiada sijil Pencapaian
const DEMO_SURAT_PADA = ['A04', 'A07', 'A09', 'A10'];

function p4_(n) { return ('0000' + n).slice(-4); }

function adaDemo_(nama) {
  return bacaJadual_(nama).some(function (r) { return r.is_demo === true; });
}

// PDF 1 halaman paling ringkas (fallback jika DocumentApp tidak dapat digunakan)
function pdfRingkas_(tajuk) {
  const teks = String(tajuk).replace(/[^\x20-\x7E]/g, '').replace(/([\\()])/g, '\\$1');
  const isi = 'BT /F1 28 Tf 72 700 Td (' + teks + ') Tj ET';
  const objek = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + isi.length + ' >>\nstream\n' + isi + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  let pdf = '%PDF-1.4\n';
  const ofset = [];
  objek.forEach(function (o, i) {
    ofset.push(pdf.length);
    pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n';
  });
  const xref = pdf.length;
  pdf += 'xref\n0 ' + (objek.length + 1) + '\n0000000000 65535 f \n';
  ofset.forEach(function (o) { pdf += ('0000000000' + o).slice(-10) + ' 00000 n \n'; });
  pdf += 'trailer\n<< /Size ' + (objek.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
  return Utilities.newBlob(pdf, 'application/pdf');
}

function failDemo_(kunci, tajuk, namaFail, folder) {
  try {
    const f = DriveApp.getFileById(getTetapan_(kunci));
    if (!f.isTrashed()) return f;
  } catch (e) { /* tiada, cipta baharu */ }
  let blob = null;
  try {
    const doc = DocumentApp.create(tajuk);
    doc.getBody().appendParagraph(tajuk);
    doc.getBody().appendParagraph('Dokumen contoh untuk mod demo. Bukan dokumen sebenar.');
    doc.saveAndClose();
    const fail = DriveApp.getFileById(doc.getId());
    blob = fail.getAs('application/pdf');
    fail.setTrashed(true);
  } catch (e) {
    Logger.log('DocumentApp tidak digunakan (' + e + '), guna PDF ringkas.');
    blob = pdfRingkas_(tajuk);
  }
  blob.setName(namaFail);
  const baharu = folder.createFile(blob);
  setTetapan_(kunci, baharu.getId());
  return baharu;
}

function muatDemo() {
  naikTarafData_();
  return denganKunci_(function () {
    const kira = {};
    const folder = folderDemo_();
    const sijilFail = failDemo_('DEMO_SIJIL_FILE_ID', 'SIJIL DEMO', 'SIJIL_DEMO.pdf', folder);
    const suratFail = failDemo_('DEMO_SURAT_FILE_ID', 'SURAT BSKK DEMO', 'SURAT_BSKK_DEMO.pdf', folder);
    const sijilKb = Math.max(1, Math.round(sijilFail.getSize() / 1024));
    const suratKb = Math.max(1, Math.round(suratFail.getSize() / 1024));
    const sekarang = new Date();
    const G1 = DEMO_PENGGUNA[0][0], G2 = DEMO_PENGGUNA[1][0];

    // pengguna
    if (!adaDemo_('pengguna')) {
      kira.pengguna = tambahBaris_('pengguna', DEMO_PENGGUNA.map(function (p) {
        const salt = garamBaru_();
        return { pengguna_id: p[0], nama: p[2], username: p[1], peranan: 'Guru',
          password_hash: hashKataLaluan_(DEMO_KATA_LALUAN, salt), salt: salt,
          wajib_tukar_kata_laluan: false, aktif: true, last_login: '', created_at: sekarang, is_demo: true };
      }));
    }
    // murid
    const muridId = {};
    DEMO_MURID.forEach(function (m, i) { muridId[m[0]] = 'M-demo' + p4_(i + 1); });
    if (!adaDemo_('murid')) {
      kira.murid = tambahBaris_('murid', DEMO_MURID.map(function (m) {
        return { murid_id: muridId[m[0]], nama: m[1], no_kp: '', jantina: m[2],
          tahun: pisahKelas_(m[3]).tahun, kelas: pisahKelas_(m[3]).kelas, status: 'Aktif', created_at: sekarang, is_demo: true };
      }));
    }
    // aktiviti (ganjil = guru.demo1, genap = guru.demo2)
    const aktivitiId = {}, pencipta = {};
    DEMO_AKTIVITI.forEach(function (a, i) {
      aktivitiId[a[0]] = 'A-demo' + p4_(i + 1);
      pencipta[a[0]] = (i % 2 === 0) ? G1 : G2;
    });
    if (!adaDemo_('aktiviti')) {
      kira.aktiviti = tambahBaris_('aktiviti', DEMO_AKTIVITI.map(function (a) {
        const lok = DEMO_LOKASI[a[3]];
        return { aktiviti_id: aktivitiId[a[0]], nama_aktiviti: a[1], kategori: a[2], peringkat: a[3],
          tarikh_mula: tarikhDari_(a[4]), tarikh_tamat: tarikhDari_(a[5]), tahun: parseInt(a[4].substr(0, 4), 10),
          lokasi: lok[0], penganjur: lok[1], catatan: 'Data demo', created_by: pencipta[a[0]],
          created_at: sekarang, dipadam: false, is_demo: true };
      }));
    }
    // penyertaan (47)
    const penyertaan = [];
    Object.keys(DEMO_PENYERTAAN).forEach(function (kod) {
      DEMO_PENYERTAAN[kod].split(' ').forEach(function (s) {
        const p = s.split(':');
        penyertaan.push({ kod: kod, noMurid: p[0], pencapaian: KOD_PENCAPAIAN[p[1]] });
      });
    });
    penyertaan.forEach(function (p, i) { p.id = 'N-demo' + p4_(i + 1); });
    if (!adaDemo_('penyertaan')) {
      const muridDemo = petaIkut_(bacaJadual_('murid'), 'murid_id');
      kira.penyertaan = tambahBaris_('penyertaan', penyertaan.map(function (p) {
        const md = muridDemo[muridId[p.noMurid]] || {};
        return { tahun_murid: md.tahun || '', kelas_murid: md.kelas || '', penyertaan_id: p.id, aktiviti_id: aktivitiId[p.kod], murid_id: muridId[p.noMurid],
          pencapaian: p.pencapaian, catatan: '', created_by: pencipta[p.kod], created_at: sekarang,
          dipadam: false, is_demo: true };
      }));
    }
    // sijil (42 Penyertaan + 25 Pencapaian = 67)
    if (!adaDemo_('sijil')) {
      const sijil = [];
      penyertaan.forEach(function (p) {
        if (DEMO_TANPA_SIJIL_PENYERTAAN.indexOf(p.kod) < 0) sijil.push({ p: p, jenis: 'Penyertaan' });
        if (p.pencapaian !== 'Penyertaan sahaja' && DEMO_TANPA_SIJIL_PENCAPAIAN.indexOf(p.kod) < 0) {
          sijil.push({ p: p, jenis: 'Pencapaian' });
        }
      });
      kira.sijil = tambahBaris_('sijil', sijil.map(function (s, i) {
        return { sijil_id: 'C-demo' + p4_(i + 1), penyertaan_id: s.p.id, jenis_sijil: s.jenis,
          nama_fail: 'SIJIL_DEMO.pdf', drive_file_id: sijilFail.getId(), mime_type: 'application/pdf',
          saiz_kb: sijilKb, uploaded_by: pencipta[s.p.kod], uploaded_at: sekarang, dipadam: false, is_demo: true };
      }));
    }
    // surat BSKK (4)
    if (!adaDemo_('surat_bskk')) {
      kira.surat_bskk = tambahBaris_('surat_bskk', DEMO_SURAT_PADA.map(function (kod, i) {
        const a = DEMO_AKTIVITI.filter(function (x) { return x[0] === kod; })[0];
        return { surat_id: 'L-demo' + p4_(i + 1), aktiviti_id: aktivitiId[kod],
          tajuk_surat: 'Surat Pengiktirafan BSKK - ' + a[1], no_rujukan: 'BSKK/DEMO/' + ('000' + (i + 1)).slice(-3),
          tarikh_surat: tarikhDari_(a[4]), nama_fail: 'SURAT_BSKK_DEMO.pdf', drive_file_id: suratFail.getId(),
          mime_type: 'application/pdf', saiz_kb: suratKb, uploaded_by: pencipta[kod], uploaded_at: sekarang,
          dipadam: false, is_demo: true };
      }));
    }
    if (!adaDemo_('unit')) muatDemoUnit_(kira, sekarang);
    if (!adaDemo_('perjumpaan')) muatDemoPerjumpaan_(kira, sekarang);
    setTetapan_('DEMO_DIMUAT', 'YA');
    setTetapan_('DEMO_AKTIF', 'YA');
    return kira;
  });
}

// Ujian beban: jalankan dari editor Apps Script. Tambah 1,200 murid, 150 aktiviti dan 3,000 penyertaan
// REKAAN (ditanda demo), kemudian ukur masa bacaan utama. Buang semula dengan "Kosongkan Data Demo".
function ujiBeban() {
  naikTarafData_();
  if (getTetapan_('DEMO_AKTIF') !== 'YA') throw new Error('Mod demo tidak aktif. Ujian beban hanya untuk sebelum guna data sebenar.');
  if (bacaJadual_('murid').some(function (m) { return !m.is_demo; })) {
    throw new Error('Sudah ada murid sebenar dalam sistem. Ujian beban dibatalkan.');
  }
  const N_MURID = 1200, N_AKTIVITI = 150, N_SEORANG = 20;
  denganKunci_(function () {
    if (bacaJadual_('murid').some(function (m) { return String(m.murid_id).indexOf('M-beban') === 0; })) return;
    const kini = new Date(), tahun = parseInt(formatTarikh_(kini, 'yyyy'), 10);
    const kelas = ['Amanah', 'Bestari', 'Cerdik', 'Dinamik', 'Efisien', 'Fitrah'];
    const peringkat = ['Sekolah', 'Zon', 'Daerah', 'Negeri', 'Kebangsaan', 'Antarabangsa'];
    const pencapaian = ['Penyertaan sahaja', 'Johan', 'Naib Johan', 'Tempat Ketiga'];
    const sukan = ['Bola Sepak', 'Bola Baling', 'Badminton', 'Olahraga', 'Catur'];
    const murid = [], aktiviti = [], penyertaan = [];
    for (let i = 0; i < N_MURID; i++) {
      const th = (i % 6) + 1;
      murid.push({ murid_id: 'M-beban' + p4_(i + 1), nama: 'Murid Ujian ' + p4_(i + 1), no_kp: '',
        jantina: i % 2 ? 'P' : 'L', tahun: th, kelas: kelas[Math.floor(i / 6) % 6], status: 'Aktif', created_at: kini, is_demo: true });
    }
    for (let i = 0; i < N_AKTIVITI; i++) {
      const tarikh = tarikhDari_(tahun + '-' + ('0' + (i % 12 + 1)).slice(-2) + '-' + ('0' + (i % 28 + 1)).slice(-2));
      aktiviti.push({ aktiviti_id: 'A-beban' + p4_(i + 1), nama_aktiviti: 'Ujian ' + sukan[i % 5] + ' ' + (i + 1), kategori: 'Sukan & Permainan',
        peringkat: peringkat[i % 6], tarikh_mula: tarikh, tarikh_tamat: tarikh, tahun: tahun, lokasi: 'Ujian', penganjur: 'Ujian',
        catatan: 'Data ujian beban', created_by: DEMO_PENGGUNA[i % 2][0], created_at: kini, dipadam: false, is_demo: true });
      for (let j = 0; j < N_SEORANG; j++) {
        const n = penyertaan.length;
        penyertaan.push({ penyertaan_id: 'N-beban' + p4_(n + 1), aktiviti_id: 'A-beban' + p4_(i + 1), murid_id: 'M-beban' + p4_((n * 7) % N_MURID + 1),
          pencapaian: pencapaian[n % 4], catatan: '', created_by: DEMO_PENGGUNA[i % 2][0], created_at: kini, dipadam: false, is_demo: true });
      }
    }
    const ikutId = petaIkut_(murid, 'murid_id');
    penyertaan.forEach(function (x) { x.tahun_murid = ikutId[x.murid_id].tahun; x.kelas_murid = ikutId[x.murid_id].kelas; });
    tambahBaris_('murid', murid);
    tambahBaris_('aktiviti', aktiviti);
    tambahBaris_('penyertaan', penyertaan);
  });
  if (SpreadsheetApp.flush) SpreadsheetApp.flush();
  const konteks = { pengguna: bacaJadual_('pengguna').filter(function (p) { return p.peranan === 'Admin'; })[0] };
  const hasil = {};
  [['Senarai murid', aksiListMurid_], ['Senarai aktiviti', aksiListAktiviti_], ['Statistik', aksiStatistik_]].forEach(function (u) {
    const mula = Date.now();
    u[1]({}, konteks);
    hasil[u[0]] = ((Date.now() - mula) / 1000).toFixed(1) + ' saat';
  });
  Logger.log(JSON.stringify(hasil, null, 2));
  return hasil;
}

// 0.5 Kosongkan demo dan penjagaan mingguan
function clearDemoData(penggunaId) {
  return denganKunci_(function () {
    const dipadam = {};
    kosongkanDemoUnit_(dipadam);
    ['sijil', 'surat_bskk', 'penyertaan', 'aktiviti', 'murid', 'pengguna'].forEach(function (nama) {
      const baris = bacaJadual_(nama).filter(function (r) { return r.is_demo === true; })
        .map(function (r) { return r._baris; });
      dipadam[nama] = padamBaris_(nama, baris);
    });
    // Buang sesi milik pengguna yang sudah tiada
    const wujud = {};
    bacaJadual_('pengguna').forEach(function (p) { wujud[p.pengguna_id] = true; });
    dipadam.sesi = padamBaris_('sesi', bacaJadual_('sesi')
      .filter(function (s) { return !wujud[s.pengguna_id]; }).map(function (s) { return s._baris; }));
    // Hantar fail dalam folder Demo ke trash
    let fail = 0;
    const folder = folderDemo_();
    const it = folder.getFiles();
    while (it.hasNext()) { it.next().setTrashed(true); fail++; }
    dipadam.fail = fail;
    setTetapan_('DEMO_AKTIF', 'TIDAK');
    setTetapan_('DEMO_SIJIL_FILE_ID', '');
    setTetapan_('DEMO_SURAT_FILE_ID', '');
    if (!bacaJadual_('murid').length) setTetapan_('NAIK_TAHUN_TERAKHIR', '');
    catatAudit_(penggunaId || '', 'kosongkan_demo', 'tetapan', '', JSON.stringify(dipadam));
    return dipadam;
  });
}

function jagaMingguan() {
  return denganKunci_(function () {
    const hasil = { backup: '', sesiDibuang: 0, backupDibuang: 0 };
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    PETA_MEMO_ = {};
    TETAPAN_MEMO_ = null;
    const folder = folderAda_(getTetapan_('FOLDER_BACKUP_ID')) || folderPastikan_('FOLDER_BACKUP_ID',
      folderPastikan_('FOLDER_UTAMA_ID', null, NAMA_FOLDER_UTAMA), 'Backup');
    const nama = AWALAN_BACKUP + formatTarikh_(new Date(), 'yyyyMMdd_HHmm');
    DriveApp.getFileById(ss.getId()).makeCopy(nama, folder);
    hasil.backup = nama;
    // Simpan 8 salinan terkini
    const salinan = [];
    const it = folder.getFiles();
    while (it.hasNext()) {
      const f = it.next();
      if (f.getName().indexOf(AWALAN_BACKUP) === 0 && !f.isTrashed()) salinan.push(f);
    }
    salinan.sort(function (a, b) { return b.getDateCreated().getTime() - a.getDateCreated().getTime(); });
    salinan.slice(BILANGAN_BACKUP).forEach(function (f) { f.setTrashed(true); hasil.backupDibuang++; });
    // Bersihkan sesi tamat
    const kini = new Date().getTime();
    hasil.sesiDibuang = padamBaris_('sesi', bacaJadual_('sesi').filter(function (s) {
      return !(s.expires_at instanceof Date) || s.expires_at.getTime() <= kini;
    }).map(function (s) { return s._baris; }));
    return hasil;
  });
}

function pasangTriggerMingguan_() {
  const ada = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'jagaMingguan'; });
  if (ada) return false;
  ScriptApp.newTrigger('jagaMingguan').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(2).inTimezone(TZ).create();
  return true;
}

// 0.6 Ringkasan akhir
function paparRingkasan_(ringkas, kataLaluanAdmin) {
  const kiraDemo = function (nama) {
    return bacaJadual_(nama).filter(function (r) { return r.is_demo === true; }).length;
  };
  const baris = [
    'SETUP SELESAI',
    '',
    'Tab dicipta (' + ringkas.dicipta.length + '): ' + (ringkas.dicipta.join(', ') || '-'),
    'Tab sedia ada (' + ringkas.sedia.length + '): ' + (ringkas.sedia.join(', ') || '-'),
    'Data demo: ' + kiraDemo('murid') + ' murid, ' + kiraDemo('aktiviti') + ' aktiviti, ' +
      kiraDemo('penyertaan') + ' penyertaan, ' + kiraDemo('sijil') + ' sijil, ' + kiraDemo('surat_bskk') + ' surat BSKK',
    'URL Sheet: ' + ss_().getUrl()
  ];
  if (kataLaluanAdmin) {
    baris.push('', 'AKAUN ADMIN BAHARU', 'Username: admin', 'Kata laluan: ' + kataLaluanAdmin,
      'SALIN DAN SIMPAN SEKARANG. Kata laluan ini tidak akan dipaparkan lagi.');
  } else {
    baris.push('', 'Akaun admin sedia ada dikekalkan (kata laluan tidak berubah).');
  }
  const mesej = baris.join('\n');
  Logger.log(mesej);
  try {
    SpreadsheetApp.getUi().alert('Setup Dashboard Kokurikulum', mesej, SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (e) { /* tiada UI (contoh dijalankan dari trigger) */ }
  return { ringkas: ringkas, kataLaluanAdmin: kataLaluanAdmin, mesej: mesej };
}

// =====================================================================
// 4. FASA 1: API, AUTH, SESI (F-01)
// =====================================================================

const LOGIN_GAGAL_MAKS = 5;          // TRD seksyen 5: 5 percubaan gagal / 15 minit
const LOGIN_TETINGKAP_SAAT = 900;    // 15 minit (juga tempoh kunci)
const KATA_LALUAN_MIN = 8;
const KATA_LALUAN_MAKS = 100;
const PERANAN_SEMUA = ['Admin', 'Guru'];
const MESEJ_LOGIN_GAGAL = 'Username atau kata laluan tidak betul.';
const MESEJ_DIKUNCI = 'Terlalu banyak percubaan gagal. Cuba lagi selepas 15 minit.';

// Jadual action. Fasa seterusnya hanya menambah baris di sini.
//   awam            : tiada token diperlukan (hanya login)
//   peranan         : senarai peranan dibenarkan (disemak di server)
//   bolehTanpaTukar : boleh dipanggil walaupun akaun masih wajib tukar kata laluan
//   tulis           : dijalankan dalam LockService
const ACTIONS_ = {
  login:           { awam: true, fn: aksiLogin_ },
  logout:          { peranan: PERANAN_SEMUA, bolehTanpaTukar: true, tulis: true, fn: aksiLogout_ },
  me:              { peranan: PERANAN_SEMUA, bolehTanpaTukar: true, fn: aksiMe_ },
  tukarKataLaluan: { peranan: PERANAN_SEMUA, bolehTanpaTukar: true, tulis: true, fn: aksiTukarKataLaluan_ },
  // Fasa 2 (BSD seksyen 4.2)
  listMurid:        { peranan: PERANAN_SEMUA, fn: aksiListMurid_ },
  getMuridProfil:   { peranan: PERANAN_SEMUA, fn: aksiGetMuridProfil_ },
  importMurid:      { peranan: ['Admin'], tulis: true, fn: aksiImportMurid_ },
  simpanMurid:      { peranan: ['Admin'], tulis: true, fn: aksiSimpanMurid_ },
  tukarStatusMurid: { peranan: ['Admin'], tulis: true, fn: aksiTukarStatusMurid_ },
  cariKp:           { peranan: PERANAN_SEMUA, fn: aksiCariKp_ },
  naikTahun:        { peranan: ['Admin'], tulis: true, fn: aksiNaikTahun_ },
  importPengguna:   { peranan: ['Admin'], tulis: true, fn: aksiImportPengguna_ },
  listPengguna:     { peranan: ['Admin'], fn: aksiListPengguna_ },
  simpanPengguna:   { peranan: ['Admin'], tulis: true, fn: aksiSimpanPengguna_ },
  resetKataLaluan:  { peranan: ['Admin'], tulis: true, fn: aksiResetKataLaluan_ },
  nyahaktifPengguna:{ peranan: ['Admin'], tulis: true, fn: aksiNyahaktifPengguna_ },
  getSenarai:       { peranan: PERANAN_SEMUA, fn: aksiGetSenarai_ },
  simpanSenarai:    { peranan: ['Admin'], tulis: true, fn: aksiSimpanSenarai_ },
  getTetapanAwam:   { peranan: PERANAN_SEMUA, fn: aksiGetTetapanAwam_ },
  simpanTetapan:    { peranan: ['Admin'], tulis: true, fn: aksiSimpanTetapan_ },
  kosongkanDemo:    { peranan: ['Admin'], tulis: true, fn: aksiKosongkanDemo_ },
  muatDemo:         { peranan: ['Admin'], tulis: true, fn: aksiMuatDemo_ },
  // Fasa 3
  listAktiviti:       { peranan: PERANAN_SEMUA, fn: aksiListAktiviti_ },
  getAktiviti:        { peranan: PERANAN_SEMUA, fn: aksiGetAktiviti_ },
  simpanAktiviti:     { peranan: PERANAN_SEMUA, tulis: true, fn: aksiSimpanAktiviti_ },
  padamAktiviti:      { peranan: PERANAN_SEMUA, tulis: true, fn: aksiPadamAktiviti_ },
  tambahPenyertaan:   { peranan: PERANAN_SEMUA, tulis: true, fn: aksiTambahPenyertaan_ },
  kemaskiniPenyertaan:{ peranan: PERANAN_SEMUA, tulis: true, fn: aksiKemaskiniPenyertaan_ },
  padamPenyertaan:    { peranan: PERANAN_SEMUA, tulis: true, fn: aksiPadamPenyertaan_ },
  // Fasa 4 (muat naik mengambil kunci sendiri selepas fail disahkan)
  uploadSijil:        { peranan: PERANAN_SEMUA, fn: aksiUploadSijil_ },
  uploadSurat:        { peranan: PERANAN_SEMUA, fn: aksiUploadSurat_ },
  getFile:            { peranan: PERANAN_SEMUA, fn: aksiGetFile_ },
  padamSijil:         { peranan: PERANAN_SEMUA, tulis: true, fn: aksiPadamSijil_ },
  padamSurat:         { peranan: PERANAN_SEMUA, tulis: true, fn: aksiPadamSurat_ },
  // Fasa 5
  statistik:          { peranan: ['Admin'], fn: aksiStatistik_ },
  eksportCsv:         { peranan: ['Admin'], fn: aksiEksportCsv_ },
  // Fasa 7
  dataLaporan:        { peranan: ['Admin'], fn: aksiDataLaporan_ },
  // Fasa A (Laporan Mingguan): unit dan keahlian
  listUnit:           { peranan: PERANAN_SEMUA, fn: aksiListUnit_ },
  getUnit:            { peranan: PERANAN_SEMUA, fn: aksiGetUnit_ },
  simpanUnit:         { peranan: ['Admin'], tulis: true, fn: aksiSimpanUnit_ },
  tambahAhli:         { peranan: ['Admin'], tulis: true, fn: aksiTambahAhli_ },
  buangAhli:          { peranan: ['Admin'], tulis: true, fn: aksiBuangAhli_ },
  salinKeahlian:      { peranan: ['Admin'], tulis: true, fn: aksiSalinKeahlian_ },
  importKeahlian:     { peranan: ['Admin'], tulis: true, fn: aksiImportKeahlian_ },
  // Fasa B-D: laporan perjumpaan mingguan (muat naik foto mengambil kunci sendiri)
  listPerjumpaan:     { peranan: PERANAN_SEMUA, fn: aksiListPerjumpaan_ },
  getPerjumpaan:      { peranan: PERANAN_SEMUA, fn: aksiGetPerjumpaan_ },
  simpanPerjumpaan:   { peranan: PERANAN_SEMUA, tulis: true, fn: aksiSimpanPerjumpaan_ },
  padamPerjumpaan:    { peranan: PERANAN_SEMUA, tulis: true, fn: aksiPadamPerjumpaan_ },
  uploadFoto:         { peranan: PERANAN_SEMUA, fn: aksiUploadFoto_ },
  getFoto:            { peranan: PERANAN_SEMUA, fn: aksiGetFoto_ },
  padamFoto:          { peranan: PERANAN_SEMUA, tulis: true, fn: aksiPadamFoto_ },
  ringkasanMingguan:  { peranan: ['Admin'], fn: aksiRingkasanMingguan_ }
};

function gagal_(kod, mesej) {
  throw { api: true, kod: kod, mesej: mesej };
}

function doGet(e) {
  return ContentService.createTextOutput('API aktif');
}

function doPost(e) {
  let jawapan;
  try {
    jawapan = prosesPermintaan_(e);
  } catch (err) {
    if (err && err.api) {
      jawapan = { ok: false, kod: err.kod, mesej: err.mesej };
    } else {
      Logger.log('RALAT_SERVER: ' + (err && err.stack || err));
      jawapan = { ok: false, kod: 'RALAT_SERVER', mesej: 'Ralat dalaman. Sila cuba lagi atau hubungi admin.' };
    }
  }
  return ContentService.createTextOutput(JSON.stringify(jawapan)).setMimeType(ContentService.MimeType.JSON);
}

function prosesPermintaan_(e) {
  let req = null;
  try { req = JSON.parse(e && e.postData && e.postData.contents); } catch (x) { req = null; }
  if (!req || typeof req !== 'object' || Array.isArray(req)) gagal_('PERMINTAAN_TIDAK_SAH', 'Permintaan tidak sah.');
  const action = typeof req.action === 'string' ? req.action : '';
  if (!Object.prototype.hasOwnProperty.call(ACTIONS_, action)) gagal_('ACTION_TIDAK_DIKENALI', 'Tindakan tidak dikenali.');
  const def = ACTIONS_[action];
  const data = (req.data && typeof req.data === 'object' && !Array.isArray(req.data)) ? req.data : {};

  naikTarafData_();                                   // skema lama dinaik taraf sekali sahaja
  let konteks = null;
  if (!def.awam) {
    konteks = auth_(req.token);                       // 1. token sah?
    perlu_(konteks, def.peranan);                     // 2. role dibenarkan?
    if (konteks.pengguna.wajib_tukar_kata_laluan && !def.bolehTanpaTukar) {
      gagal_('WAJIB_TUKAR_KATA_LALUAN', 'Sila tukar kata laluan anda dahulu.');
    }
  }
  const jalan = function () { return def.fn(data, konteks); };
  HANYA_DEMO_ = !!(konteks && konteks.pengguna.is_demo === true);
  try {
    return { ok: true, data: def.tulis ? denganKunci_(jalan) : jalan() };
  } finally {
    HANYA_DEMO_ = false;
  }
}

// ---- Auth ----

function cariBarisSesi_(tokenHash) {
  const sh = tab_('sesi');
  const lr = sh.getLastRow();
  if (lr < 2) return 0;
  const peta = petaLajur_(sh);
  const hash = sh.getRange(2, peta.token_hash + 1, lr - 1, 1).getValues();
  for (let i = 0; i < hash.length; i++) if (hash[i][0] === tokenHash) return i + 2;
  return 0;
}

function penggunaDenganId_(id) {
  return bacaJadual_('pengguna').filter(function (p) { return p.pengguna_id === id; })[0] || null;
}

function demoBolehLogin_(pengguna) {
  return !pengguna.is_demo || getTetapan_('DEMO_AKTIF') === 'YA';
}

// Token sah, belum tamat, pengguna masih aktif (BSD seksyen 4.2). Pulang konteks atau lempar TIADA_SESI.
function auth_(token) {
  const tiada = function () { gagal_('TIADA_SESI', 'Sesi tamat, sila login semula.'); };
  if (typeof token !== 'string' || !/^[0-9a-f]{32}$/.test(token)) tiada();
  const tokenHash = sha256Hex_(token);
  const baris = cariBarisSesi_(tokenHash);
  if (!baris) tiada();
  const sh = tab_('sesi');
  const peta = petaLajur_(sh);
  const nilai = sh.getRange(baris, 1, 1, sh.getLastColumn()).getValues()[0];
  const tamat = nilai[peta.expires_at];
  if (!(tamat instanceof Date) || tamat.getTime() <= new Date().getTime()) tiada();
  const pengguna = penggunaDenganId_(nilai[peta.pengguna_id]);
  if (!pengguna || !pengguna.aktif || !demoBolehLogin_(pengguna)) tiada();
  return { pengguna: pengguna, tokenHash: tokenHash, tamat: tamat };
}

function perlu_(konteks, peranan) {
  const senarai = Array.isArray(peranan) ? peranan : [peranan];
  if (senarai.indexOf(konteks.pengguna.peranan) < 0) {
    gagal_('TIADA_KEBENARAN', 'Anda tidak dibenarkan melakukan tindakan ini.');
  }
}

// Maklumat yang dihantar ke frontend. Tidak pernah mengandungi hash, salt atau no_kp.
function maklumatSesi_(pengguna, tamat) {
  const o = {
    pengguna_id: pengguna.pengguna_id, nama: pengguna.nama, username: pengguna.username,
    peranan: pengguna.peranan, wajib_tukar_kata_laluan: pengguna.wajib_tukar_kata_laluan === true,
    nama_sekolah: getTetapan_('NAMA_SEKOLAH'), tahun_semasa: getTetapan_('TAHUN_SEMASA'),
    maks_saiz_mb: Number(getTetapan_('MAKS_SAIZ_MB')) || 5,
    sesi_tamat: tamat.getTime()
  };
  if (pengguna.peranan === 'Admin') o.demo_aktif = getTetapan_('DEMO_AKTIF') === 'YA';
  return o;
}

// ---- Had percubaan login (CacheService, mengikut username; username tak wujud pun dikira) ----

function idHad_(username) {
  return sha256Hex_(String(username || '').toLowerCase()).substring(0, 32);
}

function adaKunci_(idHad) {
  return CacheService.getScriptCache().get('kunci_' + idHad) !== null;
}

// Rekod satu kegagalan. Pulang true jika kegagalan ini menyebabkan akaun dikunci.
// Mesti dipanggil dalam denganKunci_ supaya kiraan tidak bertindih.
function rekodGagal_(idHad) {
  const cache = CacheService.getScriptCache();
  const kini = new Date().getTime();
  let rekod = null;
  try { rekod = JSON.parse(cache.get('gagal_' + idHad)); } catch (e) { rekod = null; }
  if (!rekod || kini - rekod.mula > LOGIN_TETINGKAP_SAAT * 1000) rekod = { n: 0, mula: kini };
  rekod.n++;
  const baki = Math.max(1, Math.ceil(LOGIN_TETINGKAP_SAAT - (kini - rekod.mula) / 1000));
  cache.put('gagal_' + idHad, JSON.stringify(rekod), baki);
  if (rekod.n >= LOGIN_GAGAL_MAKS) {
    cache.put('kunci_' + idHad, '1', LOGIN_TETINGKAP_SAAT);
    return true;
  }
  return false;
}

function kosongkanGagal_(idHad) {
  const cache = CacheService.getScriptCache();
  cache.remove('gagal_' + idHad);
  cache.remove('kunci_' + idHad);
}

// ---- Action ----

function aksiLogin_(data) {
  const username = typeof data.username === 'string' ? data.username.trim().toLowerCase() : '';
  const kata = typeof data.kata_laluan === 'string' ? data.kata_laluan : '';
  const idHad = idHad_(username);
  if (adaKunci_(idHad)) gagal_('DIKUNCI', MESEJ_DIKUNCI);

  const bentukSah = /^[a-z0-9._]{3,30}$/.test(username) && kata.length > 0 && kata.length <= KATA_LALUAN_MAKS;
  const pengguna = bentukSah ? bacaJadual_('pengguna').filter(function (p) { return p.username === username; })[0] : null;

  // Kerja hash dibuat walaupun username tidak wujud supaya masa respons tidak mendedahkan username.
  let sah = false;
  if (pengguna) sah = sahkanKataLaluan_(kata, pengguna.salt, pengguna.password_hash);
  else if (bentukSah) hashKataLaluan_(kata, 'garam-palsu-untuk-masa-tetap');

  let sebab = '';
  if (!sah) sebab = pengguna ? 'kata laluan salah' : 'username tidak sah';
  else if (!pengguna.aktif) sebab = 'akaun tidak aktif';
  else if (!demoBolehLogin_(pengguna)) sebab = 'akaun demo tidak aktif';

  if (sebab) {
    const dikunci = denganKunci_(function () {
      const k = rekodGagal_(idHad);
      catatAudit_(pengguna ? pengguna.pengguna_id : '', 'login_gagal', 'pengguna', pengguna ? pengguna.pengguna_id : '',
        'username=' + username.substring(0, 40) + '; ' + sebab + (k ? '; dikunci 15 minit' : ''));
      return k;
    });
    if (dikunci) gagal_('DIKUNCI', MESEJ_DIKUNCI);
    gagal_('LOGIN_GAGAL', MESEJ_LOGIN_GAGAL);
  }

  const token = Utilities.getUuid().replace(/-/g, '');
  const jam = Number(getTetapan_('SESI_JAM')) || 8;
  const tamat = new Date(new Date().getTime() + jam * 3600 * 1000);
  denganKunci_(function () {
    // Baca semula dalam kunci: nombor baris boleh berubah jika ada penulisan lain sejak bacaan awal.
    const terkini = penggunaDenganId_(pengguna.pengguna_id);
    if (!terkini || !terkini.aktif) gagal_('LOGIN_GAGAL', MESEJ_LOGIN_GAGAL);
    tambahBaris_('sesi', [{ token_hash: sha256Hex_(token), pengguna_id: pengguna.pengguna_id,
      created_at: new Date(), expires_at: tamat }]);
    kemaskiniBaris_('pengguna', terkini._baris, { last_login: new Date() });
    catatAudit_(pengguna.pengguna_id, 'login', 'pengguna', pengguna.pengguna_id, 'username=' + username);
  });
  kosongkanGagal_(idHad);
  const hasil = maklumatSesi_(pengguna, tamat);
  hasil.token = token;
  return hasil;
}

function aksiLogout_(data, konteks) {
  const baris = cariBarisSesi_(konteks.tokenHash);
  if (baris) padamBaris_('sesi', [baris]);
  return {};
}

function aksiMe_(data, konteks) {
  return maklumatSesi_(konteks.pengguna, konteks.tamat);
}

function aksiTukarKataLaluan_(data, konteks) {
  const lama = typeof data.kata_lama === 'string' ? data.kata_lama : '';
  const baru = typeof data.kata_baru === 'string' ? data.kata_baru : '';
  const p = penggunaDenganId_(konteks.pengguna.pengguna_id);
  const idHad = idHad_(p.username);
  if (adaKunci_(idHad)) gagal_('DIKUNCI', MESEJ_DIKUNCI);
  if (baru.length < KATA_LALUAN_MIN) gagal_('VALIDASI', 'Kata laluan baharu mesti sekurang-kurangnya ' + KATA_LALUAN_MIN + ' aksara.');
  if (baru.length > KATA_LALUAN_MAKS) gagal_('VALIDASI', 'Kata laluan baharu terlalu panjang (maksimum ' + KATA_LALUAN_MAKS + ' aksara).');
  if (baru.toLowerCase() === p.username) gagal_('VALIDASI', 'Kata laluan baharu tidak boleh sama dengan username.');
  if (baru === lama) gagal_('VALIDASI', 'Kata laluan baharu mesti berbeza daripada kata laluan semasa.');
  if (lama.length === 0 || lama.length > KATA_LALUAN_MAKS || !sahkanKataLaluan_(lama, p.salt, p.password_hash)) {
    const dikunci = rekodGagal_(idHad);
    catatAudit_(p.pengguna_id, 'login_gagal', 'pengguna', p.pengguna_id,
      'tukar kata laluan: kata laluan semasa salah' + (dikunci ? '; dikunci 15 minit' : ''));
    gagal_(dikunci ? 'DIKUNCI' : 'KATA_LAMA_SALAH', dikunci ? MESEJ_DIKUNCI : 'Kata laluan semasa tidak betul.');
  }
  const salt = garamBaru_();
  kemaskiniBaris_('pengguna', p._baris, { password_hash: hashKataLaluan_(baru, salt), salt: salt, wajib_tukar_kata_laluan: false });
  // Sesi lain milik pengguna ini ditamatkan; sesi semasa kekal.
  const lain = bacaJadual_('sesi').filter(function (s) {
    return s.pengguna_id === p.pengguna_id && s.token_hash !== konteks.tokenHash;
  }).map(function (s) { return s._baris; });
  padamBaris_('sesi', lain);
  kosongkanGagal_(idHad);
  catatAudit_(p.pengguna_id, 'tukar_katalaluan', 'pengguna', p.pengguna_id, 'kata laluan ditukar sendiri');
  return maklumatSesi_(penggunaDenganId_(p.pengguna_id), konteks.tamat);
}

function catatAudit_(penggunaId, tindakan, objek, objekId, ringkasan) {
  // Dipanggil dalam kunci penulisan oleh pemanggil.
  tambahBaris_('log_audit', [{
    log_id: id_('G'), masa: new Date(), pengguna_id: penggunaId || '', tindakan: tindakan,
    objek: objek || '', objek_id: objekId || '', ringkasan: String(ringkasan || '').substring(0, 300)
  }]);
}

// =====================================================================
// 5. FASA 2: MURID, PENGGUNA, SENARAI, TETAPAN (F-02, F-03, F-10)
// =====================================================================

const TAHUN_SENARAI = [1, 2, 3, 4, 5, 6, 'PPKI']; // sekolah rendah: Tahun 1-6 dan Pendidikan Khas
const SKEMA_VERSI = '6';
const STATUS_MURID = ['Aktif', 'Tamat', 'Berpindah'];
const IMPORT_MAKS_BARIS = 3000;
const PENCAPAIAN_WAJIB = 'Penyertaan sahaja'; // digunakan dalam kiraan statistik

function teks_(v) {
  return (typeof v === 'string' || typeof v === 'number') ? String(v).replace(/\s+/g, ' ').trim() : '';
}

// "NUR AISYAH BINTI KAMAL" -> "Nur Aisyah binti Kamal" (BSD seksyen 7)
function kemasNama_(nama) {
  const kecil = ['bin', 'binti', 'bt', 'bte', 'a/l', 'a/p', 'anak'];
  return teks_(nama).toLowerCase().split(' ').map(function (w, i) {
    if (i > 0 && kecil.indexOf(w) >= 0) return w;
    return w.replace(/(^|[-'(@.\/])([a-z\u00e0-\u00ff])/g, function (x, a, b) {
      // apostrof di tengah nama (cth Ni'mah) tidak menjadikan huruf besar
      return a === "'" ? x : a + b.toUpperCase();
    });
  }).join(' ');
}

// ---- Murid ----

// no_kp tidak pernah dihantar penuh ke frontend (BSD seksyen 4.2)
function muridAwam_(m) {
  const kp = String(m.no_kp || '').replace(/\D/g, '');
  return { murid_id: m.murid_id, nama: m.nama, no_kp_akhir: kp ? kp.slice(-4) : '',
    jantina: m.jantina, tahun: m.tahun, kelas: m.kelas, status: m.status };
}

// "4", "Tahun 4" -> 4; "ppki" -> "PPKI"; selain itu 0
function huraiTahun_(v) {
  const t = teks_(v).replace(/^(tahun|darjah|thn)\s*/i, '');
  if (/^ppki$/i.test(t)) return 'PPKI';
  return /^[1-6]$/.test(t) ? Number(t) : 0;
}

// "4 Bestari" -> { tahun: 4, kelas: "Bestari" }. Tanpa awalan tahun: tahun 0, kelas kekal.
function pisahKelas_(kelas) {
  const m = /^(?:(?:tahun|darjah|thn)\s*)?([1-6]|ppki)(?:\s*-\s*|\s+)(.+)$/i.exec(teks_(kelas));
  return m ? { tahun: huraiTahun_(m[1]), kelas: m[2] } : { tahun: 0, kelas: teks_(kelas) };
}

function labelKelas_(tahun, kelas) {
  return (tahun === '' || tahun === undefined ? '' : tahun + ' ') + String(kelas || '');
}

// Sahkan dan kemas medan murid. Pulang { data } atau { ralat }.
function sahkanMurid_(input) {
  const nama = kemasNama_(input.nama);
  if (nama.length < 2) return { ralat: 'Nama tiada atau terlalu pendek' };
  if (nama.length > 120) return { ralat: 'Nama melebihi 120 aksara' };
  const pisah = pisahKelas_(input.kelas);
  const kelas = pisah.kelas;
  if (!kelas) return { ralat: 'Kelas tiada' };
  if (kelas.length > 40) return { ralat: 'Nama kelas melebihi 40 aksara' };

  const diberi = teks_(input.tahun);
  const tahun = diberi ? huraiTahun_(diberi) : pisah.tahun;
  if (!tahun) return { ralat: 'Tahun mesti 1 hingga 6 atau PPKI' };
  if (pisah.tahun && pisah.tahun !== tahun) return { ralat: 'Tahun pada lajur Tahun dan Kelas tidak sama' };

  let jantina = teks_(input.jantina).toUpperCase();
  if (jantina === 'LELAKI') jantina = 'L';
  if (jantina === 'PEREMPUAN') jantina = 'P';
  if (jantina && jantina !== 'L' && jantina !== 'P') return { ralat: 'Jantina mesti L atau P (atau biar kosong)' };

  const noKp = teks_(input.no_kp).replace(/[\s-]/g, '');
  if (noKp && !/^\d{4,12}$/.test(noKp)) return { ralat: 'No. KP mesti nombor (4 hingga 12 digit)' };

  return { data: { nama: nama, no_kp: noKp, jantina: jantina, tahun: tahun, kelas: kelas } };
}

function kunciNamaKelas_(nama, tahun, kelas) {
  return (teks_(nama) + '|' + tahun + '|' + teks_(kelas)).toLowerCase();
}

// ---- Naik taraf data lama (sekali sahaja) ----

// Lajur murid "tingkatan" dinamakan semula kepada "tahun" tanpa mengubah susunan.
function namakanSemulaLajur_(ss) {
  const sh = ss.getSheetByName('murid');
  if (!sh) return;
  delete PETA_MEMO_.murid;
  const peta = petaLajur_(sh);
  if (peta.tingkatan !== undefined && peta.tahun === undefined) sh.getRange(1, peta.tingkatan + 1).setValue('tahun');
  delete PETA_MEMO_.murid;
}

// Tulis beberapa lajur bagi banyak baris sekaligus (jauh lebih laju daripada sel demi sel).
// Hanya untuk lajur nombor, senarai tetap atau lajur berformat teks.
function tulisLajur_(nama, rekod, lajur) {
  if (!rekod.length) return;
  const sh = tab_(nama);
  const peta = petaLajur_(sh);
  const n = sh.getLastRow() - 1;
  lajur.forEach(function (l) {
    const julat = sh.getRange(2, peta[l] + 1, n, 1);
    const nilai = julat.getValues();
    rekod.forEach(function (o) { nilai[o._baris - 2][0] = nilaiSel_(l, o[l]); });
    julat.setValues(nilai);
  });
}

function naikTarafData_() {
  if (getTetapan_('VERSI_SKEMA') === SKEMA_VERSI) return false;
  return denganKunci_(function () {
    TETAPAN_MEMO_ = null;
    if (getTetapan_('VERSI_SKEMA') === SKEMA_VERSI) return false;
    const ss = ss_();
    if (!ss.getSheetByName('murid') || !ss.getSheetByName('penyertaan')) return false;
    namakanSemulaLajur_(ss);
    const ringkas = { dicipta: [], sedia: [] };
    pastikanTab_(ss, 'murid', SCHEMA.murid, ringkas);
    pastikanTab_(ss, 'penyertaan', SCHEMA.penyertaan, ringkas);
    pastikanTab_(ss, 'unit', SCHEMA.unit, ringkas);
    pastikanTab_(ss, 'keahlian', SCHEMA.keahlian, ringkas);
    pastikanTab_(ss, 'perjumpaan', SCHEMA.perjumpaan, ringkas);
    if (!bacaJadual_('senarai').some(function (r) { return r.jenis === 'pikebm'; })) {
      pasangDropdown_(ss);   // benarkan jenis baharu sebelum baris ditulis
      tambahBaris_('senarai', SEED_PIKEBM.map(function (n, i) { return { jenis: 'pikebm', nilai: n, urutan: i + 1, aktif: true }; }));
    }

    const murid = bacaJadual_('murid');
    murid.forEach(function (m) { // "4 Bestari" -> kelas "Bestari"
      const k = pisahKelas_(m.kelas);
      if (k.tahun && (m.tahun === '' || k.tahun === m.tahun)) { m.tahun = k.tahun; m.kelas = k.kelas; }
    });
    tulisLajur_('murid', murid, ['tahun', 'kelas']);

    // Rekod penyertaan lama diberi tahun dan kelas murid semasa naik taraf
    const ikut = petaIkut_(murid, 'murid_id');
    const lama = bacaJadual_('penyertaan').filter(function (x) { return !x.kelas_murid && ikut[x.murid_id]; });
    lama.forEach(function (x) { x.tahun_murid = ikut[x.murid_id].tahun; x.kelas_murid = ikut[x.murid_id].kelas; });
    tulisLajur_('penyertaan', lama, ['tahun_murid', 'kelas_murid']);
    setTetapan_('VERSI_SKEMA', SKEMA_VERSI);
    return true;
  }, 30000);
}

function cariMurid_(id) {
  const m = bacaJadual_('murid').filter(function (x) { return x.murid_id === id; })[0];
  if (!m) gagal_('TIDAK_DIJUMPAI', 'Murid tidak dijumpai.');
  return m;
}

// Tajuk lajur yang dikenali semasa tampal atau muat naik Excel
const TAJUK_IMPORT = {
  nama: ['nama', 'nama murid', 'nama penuh', 'nama pelajar'],
  jantina: ['jantina'],
  tahun: ['tahun', 'darjah', 'tingkatan'],
  kelas: ['kelas', 'nama kelas'],
  no_kp: ['no kp', 'no. kp', 'no_kp', 'ic', 'no ic', 'no. ic', 'kad pengenalan', 'no. kad pengenalan', 'mykid', 'no mykid']
};
// Susunan lalai jika tiada baris tajuk, mengikut bilangan lajur
const SUSUNAN_IMPORT = {
  2: ['nama', 'kelas'],
  3: ['nama', 'tahun', 'kelas'],
  4: ['nama', 'no_kp', 'tahun', 'kelas'],
  5: ['nama', 'no_kp', 'jantina', 'tahun', 'kelas']
};

function huraiImport_(teksTampal) {
  const baris = String(teksTampal).split(/\r\n|\r|\n/)
    .map(function (t, i) { return { no: i + 1, sel: t.split('\t'), teks: t }; })
    .filter(function (b) { return b.teks.trim() !== ''; });
  if (!baris.length) gagal_('VALIDASI', 'Tiada data. Salin lajur dari Excel dan tampal di sini.');

  const kepala = baris[0].sel.map(function (x) { return teks_(x).toLowerCase(); });
  const peta = {};
  kepala.forEach(function (h, i) {
    Object.keys(TAJUK_IMPORT).forEach(function (medan) {
      if (peta[medan] === undefined && TAJUK_IMPORT[medan].indexOf(h) >= 0) peta[medan] = i;
    });
  });
  let isi = baris;
  if (peta.nama !== undefined) {
    if (peta.kelas === undefined) gagal_('VALIDASI', 'Lajur "Kelas" tidak dijumpai pada baris tajuk.');
    isi = baris.slice(1);
  } else {
    const susunan = SUSUNAN_IMPORT[baris[0].sel.length];
    if (!susunan) gagal_('VALIDASI', 'Lajur tidak dapat dikenal pasti. Sertakan baris tajuk (sekurang-kurangnya "Nama" dan "Kelas").');
    Object.keys(peta).forEach(function (k) { delete peta[k]; });
    susunan.forEach(function (medan, i) { peta[medan] = i; });
  }
  if (!isi.length) gagal_('VALIDASI', 'Hanya baris tajuk ditampal, tiada data murid.');
  if (isi.length > IMPORT_MAKS_BARIS) gagal_('VALIDASI', 'Maksimum ' + IMPORT_MAKS_BARIS + ' baris sekali import.');
  return isi.map(function (b) {
    const o = { baris: b.no };
    Object.keys(peta).forEach(function (medan) { o[medan] = b.sel[peta[medan]] || ''; });
    return o;
  });
}

// data: { teks, sahkan }. sahkan != true hanya pratonton (tiada penulisan).
function aksiImportMurid_(data, konteks) {
  if (typeof data.teks !== 'string' || data.teks.length > 600000) gagal_('VALIDASI', 'Data tampal tiada atau terlalu besar.');
  const rekod = huraiImport_(data.teks);
  // Duplicate: No. KP sama; atau nama + tahun + kelas sama apabila salah satu tiada No. KP
  const kpSedia = {}, namaSedia = {}, kpTampal = {}, namaTampal = {};
  const catat = function (peta, kunci, kp) { (peta[kunci] = peta[kunci] || []).push(kp); };
  bacaJadual_('murid').forEach(function (m) {
    const kp = String(m.no_kp || '').replace(/\D/g, '');
    if (kp) kpSedia[kp] = true;
    catat(namaSedia, kunciNamaKelas_(m.nama, m.tahun, m.kelas), kp);
  });
  const samaNama = function (peta, kunci, kp) { return !!peta[kunci] && (!kp || peta[kunci].indexOf('') >= 0); };
  const sah = [], duplikat = [], ralat = [];
  rekod.forEach(function (r) {
    const h = sahkanMurid_(r);
    if (h.ralat) { ralat.push({ baris: r.baris, nama: teks_(r.nama).substring(0, 120), sebab: h.ralat }); return; }
    const m = h.data;
    const nk = kunciNamaKelas_(m.nama, m.tahun, m.kelas);
    let sebab = '';
    if (m.no_kp && kpSedia[m.no_kp]) sebab = 'No. KP sudah ada dalam sistem';
    else if (m.no_kp && kpTampal[m.no_kp]) sebab = 'No. KP berulang dalam data';
    else if (samaNama(namaSedia, nk, m.no_kp)) sebab = 'Nama dan kelas sama sudah ada dalam sistem';
    else if (samaNama(namaTampal, nk, m.no_kp)) sebab = 'Nama dan kelas sama berulang dalam data';
    if (sebab) { duplikat.push({ baris: r.baris, nama: m.nama, sebab: sebab }); return; }
    if (m.no_kp) kpTampal[m.no_kp] = true;
    catat(namaTampal, nk, m.no_kp);
    sah.push(m);
  });

  const hasil = {
    jumlah: rekod.length, bilanganSah: sah.length, bilanganDuplikat: duplikat.length, bilanganRalat: ralat.length,
    duplikat: duplikat.slice(0, 100), ralat: ralat.slice(0, 100),
    contoh: sah.slice(0, 10).map(muridAwam_),
    dimasukkan: 0
  };
  if (data.sahkan !== true || !sah.length) return hasil;

  const sekarang = new Date();
  hasil.dimasukkan = tambahBaris_('murid', sah.map(function (m) {
    return { murid_id: id_('M'), nama: m.nama, no_kp: m.no_kp, jantina: m.jantina,
      tahun: m.tahun, kelas: m.kelas, status: 'Aktif', created_at: sekarang, is_demo: false };
  }));
  catatAudit_(konteks.pengguna.pengguna_id, 'import_murid', 'murid', '',
    'dimasukkan=' + hasil.dimasukkan + '; duplicate=' + duplikat.length + '; ralat=' + ralat.length);
  return hasil;
}

function aksiSimpanMurid_(data, konteks) {
  const id = teks_(data.murid_id);
  const lama = id ? cariMurid_(id) : null;
  const h = sahkanMurid_(data);
  if (h.ralat) gagal_('VALIDASI', h.ralat + '.');
  const m = h.data;
  const status = teks_(data.status) || (lama ? lama.status : 'Aktif');
  if (STATUS_MURID.indexOf(status) < 0) gagal_('VALIDASI', 'Status tidak sah.');
  if (m.no_kp && bacaJadual_('murid').some(function (x) {
    return x.murid_id !== id && String(x.no_kp).replace(/\D/g, '') === m.no_kp;
  })) gagal_('DUPLICATE', 'No. KP ini sudah digunakan oleh murid lain.');

  const medan = { nama: m.nama, jantina: m.jantina, tahun: m.tahun, kelas: m.kelas, status: status };
  if (m.no_kp) medan.no_kp = m.no_kp;          // kosong = kekalkan yang sedia ada
  let muridId = id;
  if (lama) {
    kemaskiniBaris_('murid', lama._baris, medan);
    // Pembetulan tahun/kelas turut membetulkan rekod tahun semasa. Rekod tahun lepas tidak disentuh.
    if (lama.tahun !== m.tahun || lama.kelas !== m.kelas) {
      const tahunSemasa = Number(getTetapan_('TAHUN_SEMASA'));
      const aktiviti = petaIkut_(bacaJadual_('aktiviti'), 'aktiviti_id');
      const betul = bacaJadual_('penyertaan').filter(function (p) {
        return p.murid_id === id && p.tahun_murid === lama.tahun && p.kelas_murid === lama.kelas &&
          aktiviti[p.aktiviti_id] && aktiviti[p.aktiviti_id].tahun === tahunSemasa;
      });
      betul.forEach(function (p) { p.tahun_murid = m.tahun; p.kelas_murid = m.kelas; });
      tulisLajur_('penyertaan', betul, ['tahun_murid', 'kelas_murid']);
    }
  } else {
    muridId = id_('M');
    medan.murid_id = muridId;
    medan.no_kp = m.no_kp;
    medan.created_at = new Date();
    medan.is_demo = false;
    tambahBaris_('murid', [medan]);
  }
  catatAudit_(konteks.pengguna.pengguna_id, lama ? 'edit' : 'tambah', 'murid', muridId, '');
  return { murid: muridAwam_(cariMurid_(muridId)) };
}

// data: { digit }. Carian No. KP dibuat di pelayan supaya No. KP tidak dihantar ke pelayar.
function aksiCariKp_(data) {
  const digit = teks_(data.digit).replace(/\D/g, '');
  if (digit.length < 4) return { murid_id: [] };
  return { murid_id: bacaJadual_('murid')
    .filter(function (m) { return String(m.no_kp || '').replace(/\D/g, '').indexOf(digit) >= 0; })
    .map(function (m) { return m.murid_id; }) };
}

// data: { sahkan, tukar_tahun_semasa }. Tahun 1-5 naik satu, Tahun 6 jadi "Tamat", PPKI kekal.
const NAIK_TAHUN_JARAK_HARI = 180; // halang tekan dua kali
function aksiNaikTahun_(data, konteks) {
  const aktif = bacaJadual_('murid').filter(function (m) { return m.status === 'Aktif'; });
  const ringkas = TAHUN_SENARAI.map(function (t) {
    return { tahun: t, bilangan: aktif.filter(function (m) { return m.tahun === t; }).length };
  });
  const terakhir = teks_(getTetapan_('NAIK_TAHUN_TERAKHIR'));
  const boleh = !terakhir || (Date.now() - tarikhDari_(terakhir).getTime()) / 86400000 >= NAIK_TAHUN_JARAK_HARI;
  const semasa = Number(getTetapan_('TAHUN_SEMASA'));
  const hasil = { ringkas: ringkas, boleh: boleh, terakhir: terakhir, tahun_semasa: semasa, dinaikkan: 0, tamat: 0, keahlian: 0 };
  if (data.sahkan !== true) return hasil;
  if (!boleh) gagal_('VALIDASI', 'Naik Tahun sudah dibuat pada ' + terakhir + '. Ia hanya boleh dibuat sekali setahun.');

  const ubah = aktif.filter(function (m) { return typeof m.tahun === 'number' && m.tahun >= 1 && m.tahun <= 6; });
  if (!ubah.length) gagal_('VALIDASI', 'Tiada murid aktif untuk dinaikkan.');
  ubah.forEach(function (m) {
    if (m.tahun === 6) { m.status = 'Tamat'; hasil.tamat++; }
    else { m.tahun++; hasil.dinaikkan++; }
  });
  tulisLajur_('murid', ubah, ['tahun', 'status']);
  setTetapan_('NAIK_TAHUN_TERAKHIR', formatTarikh_(new Date(), 'yyyy-MM-dd'), 'Tarikh Naik Tahun terakhir');
  if (data.tukar_tahun_semasa === true) {
    setTetapan_('TAHUN_SEMASA', String(semasa + 1));
    if (data.bawa_keahlian === true) {
      const bawa = calonSalinan_(semasa, semasa + 1);
      tambahBaris_('keahlian', bawa);
      hasil.keahlian = bawa.length;
    }
  }
  hasil.tahun_semasa = Number(getTetapan_('TAHUN_SEMASA'));
  catatAudit_(konteks.pengguna.pengguna_id, 'edit', 'murid', '', 'naik tahun: dinaikkan=' + hasil.dinaikkan + '; tamat=' + hasil.tamat + '; keahlian=' + hasil.keahlian);
  return hasil;
}

function aksiTukarStatusMurid_(data, konteks) {
  const m = cariMurid_(teks_(data.murid_id));
  const status = teks_(data.status);
  if (STATUS_MURID.indexOf(status) < 0) gagal_('VALIDASI', 'Status tidak sah.');
  kemaskiniBaris_('murid', m._baris, { status: status });
  catatAudit_(konteks.pengguna.pengguna_id, 'edit', 'murid', m.murid_id, 'status=' + status);
  return { murid: muridAwam_(cariMurid_(m.murid_id)) };
}

// ---- Unit dan keahlian (Laporan Mingguan) ----

const KOMPONEN_UNIT = ['Badan Beruniform', 'Kelab & Persatuan', 'Sukan & Permainan'];
const TAJUK_KEAHLIAN = {
  murid_id: ['id', 'id murid'],
  nama: TAJUK_IMPORT.nama,
  no_kp: TAJUK_IMPORT.no_kp,
  tahun: TAJUK_IMPORT.tahun,
  kelas: TAJUK_IMPORT.kelas,
  k0: ['badan beruniform', 'beruniform', 'unit beruniform', 'pasukan badan beruniform'],
  k1: ['kelab & persatuan', 'kelab dan persatuan', 'kelab', 'persatuan', 'kelab/persatuan'],
  k2: ['sukan & permainan', 'sukan dan permainan', 'sukan', 'permainan', 'sukan/permainan']
};
const DEMO_UNIT = [['Pengakap', 0], ['Puteri Islam', 0], ['Kelab Bahasa', 1], ['Kelab Sains', 1], ['Bola Sepak', 2], ['Badminton', 2]];

function sesiSemasa_() {
  return Number(getTetapan_('TAHUN_SEMASA')) || Number(formatTarikh_(new Date(), 'yyyy'));
}

function cariUnit_(id) {
  const u = bacaJadual_('unit').filter(function (x) { return x.unit_id === id; })[0];
  if (!u) gagal_('TIDAK_DIJUMPAI', 'Unit tidak dijumpai.');
  return u;
}

function unitAwam_(u, bilAhli) {
  return { unit_id: u.unit_id, komponen: u.komponen, nama: u.nama, aktif: u.aktif, bil_ahli: bilAhli };
}

function ahliSesi_(sesi) {
  return bacaJadual_('keahlian').filter(function (k) { return k.sesi === sesi; });
}

function aksiListUnit_(data, konteks) {
  const sesi = sesiSemasa_();
  const aktif = petaIkut_(bacaJadual_('murid').filter(function (m) { return m.status === 'Aktif'; }), 'murid_id');
  const bil = {}, ikutMurid = {};
  ahliSesi_(sesi).forEach(function (k) {
    if (!aktif[k.murid_id]) return;
    bil[k.unit_id] = (bil[k.unit_id] || 0) + 1;
    (ikutMurid[k.murid_id] = ikutMurid[k.murid_id] || []).push(k.unit_id);
  });
  const unit = bacaJadual_('unit').map(function (u) { return unitAwam_(u, bil[u.unit_id] || 0); });
  unit.sort(function (a, b) {
    return KOMPONEN_UNIT.indexOf(a.komponen) - KOMPONEN_UNIT.indexOf(b.komponen) || a.nama.localeCompare(b.nama);
  });
  return { sesi: sesi, komponen: KOMPONEN_UNIT, unit: unit, keahlian: ikutMurid, jumlah_murid: Object.keys(aktif).length,
    boleh_salin: konteks.pengguna.peranan === 'Admin' ? calonSalinan_(sesi - 1, sesi).length : 0 };
}

function aksiGetUnit_(data) {
  const u = cariUnit_(teks_(data.unit_id));
  const sesi = sesiSemasa_();
  const murid = petaIkut_(bacaJadual_('murid'), 'murid_id');
  const ahli = ahliSesi_(sesi)
    .filter(function (k) { return k.unit_id === u.unit_id && murid[k.murid_id] && murid[k.murid_id].status === 'Aktif'; })
    .map(function (k) { return muridAwam_(murid[k.murid_id]); });
  ahli.sort(function (a, b) { return String(a.tahun).localeCompare(String(b.tahun)) || a.kelas.localeCompare(b.kelas) || a.nama.localeCompare(b.nama); });
  return { sesi: sesi, unit: unitAwam_(u, ahli.length), ahli: ahli };
}

function namaUnit_(v) {
  const nama = teks_(v);
  if (nama.length > 60) return '';
  return nama;
}

function aksiSimpanUnit_(data, konteks) {
  const id = teks_(data.unit_id);
  const lama = id ? cariUnit_(id) : null;
  const komponen = lama ? lama.komponen : teks_(data.komponen);   // komponen unit sedia ada tidak diubah
  if (KOMPONEN_UNIT.indexOf(komponen) < 0) gagal_('VALIDASI', 'Komponen tidak sah.');
  const nama = namaUnit_(data.nama);
  if (nama.length < 2) gagal_('VALIDASI', 'Nama unit mesti 2 hingga 60 aksara.');
  if (bacaJadual_('unit').some(function (u) {
    return u.unit_id !== id && u.komponen === komponen && u.nama.toLowerCase() === nama.toLowerCase();
  })) gagal_('DUPLICATE', 'Unit ini sudah ada.');
  let unitId = id;
  if (lama) {
    kemaskiniBaris_('unit', lama._baris, { nama: nama, aktif: data.aktif !== false });
  } else {
    unitId = id_('U');
    tambahBaris_('unit', [{ unit_id: unitId, komponen: komponen, nama: nama, aktif: true, created_at: new Date(), is_demo: false }]);
  }
  catatAudit_(konteks.pengguna.pengguna_id, lama ? 'edit' : 'tambah', 'unit', unitId, '');
  return { unit_id: unitId };
}

// Seorang murid hanya satu unit bagi setiap komponen setiap sesi: masuk unit lain = berpindah.
// senarai: [{ murid, unit }]. Pulang bilangan tambah / pindah / sama.
function rancangAhli_(senarai, sesi) {
  const unit = petaIkut_(bacaJadual_('unit'), 'unit_id');
  senarai.forEach(function (x) { unit[x.unit.unit_id] = x.unit; });
  const sedia = {};
  ahliSesi_(sesi).forEach(function (k) {
    if (unit[k.unit_id]) sedia[k.murid_id + '|' + unit[k.unit_id].komponen] = k;
  });
  const baharu = [], pindah = [];
  let sama = 0;
  senarai.forEach(function (x) {
    const k = sedia[x.murid.murid_id + '|' + x.unit.komponen];
    if (!k) baharu.push({ keahlian_id: id_('K'), unit_id: x.unit.unit_id, murid_id: x.murid.murid_id, sesi: sesi,
      created_at: new Date(), is_demo: x.murid.is_demo === true && x.unit.is_demo === true });
    else if (k.unit_id === x.unit.unit_id) sama++;
    else { k.unit_id = x.unit.unit_id; pindah.push(k); }
  });
  return { baharu: baharu, pindah: pindah, sama: sama };
}

// Keahlian sesi lama untuk dibawa ke sesi baharu: murid aktif dan unit aktif sahaja.
// Murid yang sudah ada unit bagi komponen itu dalam sesi baharu tidak disentuh.
function calonSalinan_(dari, ke) {
  const unit = petaIkut_(bacaJadual_('unit').filter(function (u) { return u.aktif; }), 'unit_id');
  const murid = petaIkut_(bacaJadual_('murid').filter(function (m) { return m.status === 'Aktif'; }), 'murid_id');
  const senarai = ahliSesi_(dari).filter(function (k) { return unit[k.unit_id] && murid[k.murid_id]; })
    .map(function (k) { return { murid: murid[k.murid_id], unit: unit[k.unit_id] }; });
  return senarai.length ? rancangAhli_(senarai, ke).baharu : [];
}

function aksiSalinKeahlian_(data, konteks) {
  const sesi = sesiSemasa_();
  const bawa = calonSalinan_(sesi - 1, sesi);
  if (!bawa.length) gagal_('VALIDASI', 'Tiada ahli sesi ' + (sesi - 1) + ' untuk disalin.');
  tambahBaris_('keahlian', bawa);
  catatAudit_(konteks.pengguna.pengguna_id, 'edit', 'unit', '', 'salin keahlian ' + (sesi - 1) + ' ke ' + sesi + '=' + bawa.length);
  return { disalin: bawa.length };
}

function simpanAhli_(r) {
  tulisLajur_('keahlian', r.pindah, ['unit_id']);
  tambahBaris_('keahlian', r.baharu);
}

function aksiTambahAhli_(data, konteks) {
  const u = cariUnit_(teks_(data.unit_id));
  const ids = Array.isArray(data.murid_ids) ? data.murid_ids : [];
  if (!ids.length || ids.length > 500) gagal_('VALIDASI', 'Pilih 1 hingga 500 murid.');
  const murid = petaIkut_(bacaJadual_('murid'), 'murid_id');
  const senarai = [];
  const sudah = {};
  ids.forEach(function (id) {
    const m = murid[teks_(id)];
    if (!m || m.status !== 'Aktif' || sudah[m.murid_id]) return;
    sudah[m.murid_id] = true;
    senarai.push({ murid: m, unit: u });
  });
  const r = rancangAhli_(senarai, sesiSemasa_());
  simpanAhli_(r);
  catatAudit_(konteks.pengguna.pengguna_id, 'edit', 'unit', u.unit_id, 'ahli tambah=' + r.baharu.length + '; pindah=' + r.pindah.length);
  return { ditambah: r.baharu.length, dipindah: r.pindah.length };
}

function aksiBuangAhli_(data, konteks) {
  const u = cariUnit_(teks_(data.unit_id));
  const muridId = teks_(data.murid_id);
  const baris = ahliSesi_(sesiSemasa_())
    .filter(function (k) { return k.unit_id === u.unit_id && k.murid_id === muridId; })
    .map(function (k) { return k._baris; });
  padamBaris_('keahlian', baris);
  catatAudit_(konteks.pengguna.pengguna_id, 'edit', 'unit', u.unit_id, 'ahli dibuang=' + baris.length);
  return { dibuang: baris.length };
}

// data: { teks, sahkan }. Satu baris satu murid; lajur unit yang kosong tidak mengubah apa-apa.
function aksiImportKeahlian_(data, konteks) {
  if (typeof data.teks !== 'string' || data.teks.length > 600000) gagal_('VALIDASI', 'Data tiada atau terlalu besar.');
  const baris = data.teks.split(/\r\n|\r|\n/)
    .map(function (t, i) { return { no: i + 1, sel: t.split('\t'), teks: t }; })
    .filter(function (b) { return b.teks.trim() !== ''; });
  const peta = {};
  if (baris.length) baris[0].sel.forEach(function (h, i) {
    const tajuk = teks_(h).toLowerCase();
    Object.keys(TAJUK_KEAHLIAN).forEach(function (medan) {
      if (peta[medan] === undefined && TAJUK_KEAHLIAN[medan].indexOf(tajuk) >= 0) peta[medan] = i;
    });
  });
  if (peta.nama === undefined) gagal_('VALIDASI', 'Baris tajuk mesti mengandungi "Nama". Guna templat.');
  if (peta.k0 === undefined && peta.k1 === undefined && peta.k2 === undefined) {
    gagal_('VALIDASI', 'Tiada lajur unit. Sertakan "Badan Beruniform", "Kelab & Persatuan" atau "Sukan & Permainan".');
  }
  const isi = baris.slice(1);
  if (!isi.length) gagal_('VALIDASI', 'Tiada data murid.');
  if (isi.length > IMPORT_MAKS_BARIS) gagal_('VALIDASI', 'Maksimum ' + IMPORT_MAKS_BARIS + ' baris sekali import.');

  const aktif = bacaJadual_('murid').filter(function (m) { return m.status === 'Aktif'; });
  const ikutId = petaIkut_(aktif, 'murid_id'), ikutKp = {}, ikutNk = {}, ikutNama = {};
  aktif.forEach(function (m) {
    const kp = String(m.no_kp || '').replace(/\D/g, '');
    if (kp) ikutKp[kp] = m;
    const nk = kunciNamaKelas_(m.nama, m.tahun, m.kelas), n = teks_(m.nama).toLowerCase();
    (ikutNk[nk] = ikutNk[nk] || []).push(m);
    (ikutNama[n] = ikutNama[n] || []).push(m);
  });
  const unitIkut = {};
  bacaJadual_('unit').forEach(function (u) { unitIkut[u.komponen + '|' + u.nama.toLowerCase()] = u; });

  const ralat = [], unitBaharu = [], senarai = [], dipilih = {};
  let barisSah = 0;
  isi.forEach(function (b) {
    const sel = function (medan) { return peta[medan] === undefined ? '' : teks_(b.sel[peta[medan]]); };
    const nama = sel('nama');
    const gagal = function (sebab) { ralat.push({ baris: b.no, nama: nama.substring(0, 120), sebab: sebab }); };
    const unitBaris = [0, 1, 2].map(function (i) { return { komponen: KOMPONEN_UNIT[i], nama: sel('k' + i) }; })
      .filter(function (x) { return x.nama && x.nama !== '-'; });
    if (!unitBaris.length) return;                                   // murid belum diisi unit
    if (unitBaris.some(function (x) { return x.nama.length < 2 || x.nama.length > 60; })) return gagal('Nama unit mesti 2 hingga 60 aksara');

    let m = ikutId[sel('murid_id')];
    const kp = sel('no_kp').replace(/[\s-]/g, '');
    if (!m && kp) m = ikutKp[kp];
    if (!m) {
      const pisah = pisahKelas_(sel('kelas'));
      const tahun = sel('tahun') ? huraiTahun_(sel('tahun')) : pisah.tahun;
      const calon = (pisah.kelas && tahun ? ikutNk[kunciNamaKelas_(kemasNama_(nama), tahun, pisah.kelas)]
        : ikutNama[teks_(nama).toLowerCase()]) || [];
      if (calon.length > 1) return gagal('Lebih daripada seorang murid sepadan; isi No. KP');
      m = calon[0];
    }
    if (!m) return gagal('Murid aktif tidak dijumpai');

    const bercanggah = unitBaris.filter(function (x) {
      const lama = dipilih[m.murid_id + '|' + x.komponen];
      return lama && lama !== x.nama.toLowerCase();
    })[0];
    if (bercanggah) return gagal('Murid ini diberi dua unit ' + bercanggah.komponen + ' dalam fail');

    barisSah++;
    unitBaris.forEach(function (x) {
      const kunci = x.komponen + '|' + x.nama.toLowerCase();
      if (dipilih[m.murid_id + '|' + x.komponen]) return;
      dipilih[m.murid_id + '|' + x.komponen] = x.nama.toLowerCase();
      if (!unitIkut[kunci]) {
        unitIkut[kunci] = { unit_id: id_('U'), komponen: x.komponen, nama: x.nama, aktif: true, created_at: new Date(), is_demo: false };
        unitBaharu.push(unitIkut[kunci]);
      }
      senarai.push({ murid: m, unit: unitIkut[kunci] });
    });
  });

  const sesi = sesiSemasa_();
  const r = rancangAhli_(senarai, sesi);
  const hasil = {
    sesi: sesi, jumlah: isi.length, barisSah: barisSah, tambah: r.baharu.length, pindah: r.pindah.length, sama: r.sama,
    unitBaharu: unitBaharu.map(function (u) { return { komponen: u.komponen, nama: u.nama }; }),
    bilanganRalat: ralat.length, ralat: ralat.slice(0, 100), disimpan: false
  };
  if (data.sahkan !== true || !senarai.length) return hasil;
  tambahBaris_('unit', unitBaharu);
  simpanAhli_(r);
  hasil.disimpan = true;
  catatAudit_(konteks.pengguna.pengguna_id, 'import_keahlian', 'unit', '',
    'tambah=' + hasil.tambah + '; pindah=' + hasil.pindah + '; unit baharu=' + unitBaharu.length + '; ralat=' + ralat.length);
  return hasil;
}

// ---- Laporan perjumpaan mingguan (Fasa B-D) ----
// Satu baris bagi setiap perjumpaan. Kehadiran disimpan sebagai senarai ID murid (hadir, tidak_hadir),
// iaitu gambaran ahli pada hari itu: pertukaran ahli kemudian tidak mengubah laporan lama.

const BIL_PERJUMPAAN_MAKS = 60;

function senaraiId_(v) { return String(v || '').split(' ').filter(Boolean); }

function cariPerjumpaan_(id) {
  const p = aktifSahaja_('perjumpaan').filter(function (x) { return x.perjumpaan_id === id; })[0];
  if (!p) gagal_('TIDAK_DIJUMPAI', 'Laporan tidak dijumpai.');
  return p;
}

function ringkasPerjumpaan_(p, unit, nama, konteks) {
  const u = unit[p.unit_id] || {};
  const hadir = senaraiId_(p.hadir).length;
  return { perjumpaan_id: p.perjumpaan_id, unit_id: p.unit_id, unit: u.nama || '-', komponen: u.komponen || '-',
    sesi: p.sesi, bil: p.bil, tarikh: isoTarikh_(p.tarikh_jumpa), tempat: p.tempat, pelapor: nama[p.created_by] || '-',
    bil_hadir: hadir, bil_ahli: hadir + senaraiId_(p.tidak_hadir).length,
    bil_foto: (p.foto1 ? 1 : 0) + (p.foto2 ? 1 : 0), boleh_ubah: bolehUbah_(konteks, p.created_by) };
}

function aksiListPerjumpaan_(data, konteks) {
  const semasa = sesiSemasa_();
  const sesi = Number(data.sesi) || semasa;
  const semua = aktifSahaja_('perjumpaan');
  const unit = petaIkut_(bacaJadual_('unit'), 'unit_id');
  const nama = namaPengguna_();
  const senarai = semua.filter(function (p) { return p.sesi === sesi; })
    .map(function (p) { return ringkasPerjumpaan_(p, unit, nama, konteks); });
  senarai.sort(function (a, b) { return b.tarikh.localeCompare(a.tarikh) || a.unit.localeCompare(b.unit); });
  const adaSesi = {};
  adaSesi[semasa] = true;
  semua.forEach(function (p) { adaSesi[p.sesi] = true; });
  return { sesi: sesi, sesi_semasa: semasa, senarai_sesi: Object.keys(adaSesi).map(Number).sort().reverse(), perjumpaan: senarai };
}

function aksiGetPerjumpaan_(data, konteks) {
  const p = cariPerjumpaan_(teks_(data.perjumpaan_id));
  const unit = petaIkut_(bacaJadual_('unit'), 'unit_id');
  const murid = petaIkut_(bacaJadual_('murid'), 'murid_id');
  const ahli = [];
  [[p.hadir, true], [p.tidak_hadir, false]].forEach(function (k) {
    senaraiId_(k[0]).forEach(function (id) {
      if (!murid[id]) return;
      const m = muridAwam_(murid[id]);
      ahli.push({ murid_id: id, nama: m.nama, tahun: m.tahun, kelas: m.kelas, hadir: k[1] });
    });
  });
  ahli.sort(function (a, b) { return String(a.tahun).localeCompare(String(b.tahun)) || a.kelas.localeCompare(b.kelas) || a.nama.localeCompare(b.nama); });
  const r = ringkasPerjumpaan_(p, unit, namaPengguna_(), konteks);
  r.masa_mula = p.masa_mula; r.masa_tamat = p.masa_tamat;
  r.isi_aktiviti = p.isi_aktiviti; r.refleksi = p.refleksi;
  r.objektif = p.objektif || ''; r.sisipan = p.sisipan || '';
  r.penyemak_nama = p.penyemak_nama; r.penyemak_jawatan = p.penyemak_jawatan;
  r.foto = [!!p.foto1, !!p.foto2];
  r.tandatangan = !!p.tandatangan;
  r.boleh_tandatangan = p.created_by === konteks.pengguna.pengguna_id;
  r.ahli = ahli;
  return r;
}

function masaSah_(v) {
  const m = teks_(v);
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(m) ? m : '';
}

function teksHad_(v, min, maks, label) {
  const t = String(v === undefined || v === null ? '' : v).replace(/\r\n?/g, '\n').trim();
  if (t.length < min || t.length > maks) gagal_('VALIDASI', label + (min ? ' mesti ' + min + ' hingga ' + maks + ' aksara.' : ' melebihi ' + maks + ' aksara.'));
  return t;
}

function aksiSimpanPerjumpaan_(data, konteks) {
  const id = teks_(data.perjumpaan_id);
  const lama = id ? cariPerjumpaan_(id) : null;
  if (lama) pastikanPemilik_(konteks, lama.created_by);
  const unit = cariUnit_(lama ? lama.unit_id : teks_(data.unit_id));
  if (!lama && !unit.aktif) gagal_('VALIDASI', 'Unit ini tidak aktif.');
  const sesi = lama ? lama.sesi : sesiSemasa_();

  const bil = Number(data.bil);
  if (!(bil >= 1 && bil <= BIL_PERJUMPAAN_MAKS && Math.floor(bil) === bil)) gagal_('VALIDASI', 'Perjumpaan ke- mesti nombor 1 hingga ' + BIL_PERJUMPAAN_MAKS + '.');
  const tarikh = tarikhSah_(data.tarikh);
  if (!tarikh) gagal_('VALIDASI', 'Sila isi tarikh perjumpaan.');
  const mula = masaSah_(data.masa_mula), tamat = masaSah_(data.masa_tamat);
  if (!mula || !tamat) gagal_('VALIDASI', 'Sila isi masa mula dan masa tamat.');
  if (tamat <= mula) gagal_('VALIDASI', 'Masa tamat mesti selepas masa mula.');
  const tempat = teksHad_(data.tempat, 2, 100, 'Tempat');
  const isi = teksHad_(data.isi_aktiviti, 3, 3000, 'Aktiviti');
  const refleksi = teksHad_(data.refleksi, 2, 2000, 'Refleksi');
  const objektif = teksHad_(data.objektif, 2, 300, 'Aktiviti utama');
  const sisipan = teks_(data.sisipan);
  if (!sisipan || (senaraiAktif_('pikebm').indexOf(sisipan) < 0 && !(lama && lama.sisipan === sisipan))) gagal_('VALIDASI', 'Sila pilih Sisipan PIKeBM daripada senarai.');
  const penyemak = teksHad_(data.penyemak_nama, 2, 100, 'Nama penyemak');
  const jawatan = teksHad_(data.penyemak_jawatan, 2, 100, 'Jawatan penyemak');

  if (aktifSahaja_('perjumpaan').some(function (x) {
    return x.unit_id === unit.unit_id && x.sesi === sesi && x.bil === bil && x.perjumpaan_id !== id;
  })) gagal_('DUPLICATE', 'Laporan perjumpaan ke-' + bil + ' untuk ' + unit.nama + ' sudah ada.');

  const murid = petaIkut_(bacaJadual_('murid'), 'murid_id');
  const roster = lama ? senaraiId_(lama.hadir).concat(senaraiId_(lama.tidak_hadir))
    : ahliSesi_(sesi).filter(function (k) { return k.unit_id === unit.unit_id && murid[k.murid_id] && murid[k.murid_id].status === 'Aktif'; })
      .map(function (k) { return k.murid_id; });
  if (!roster.length) gagal_('VALIDASI', 'Unit ini belum ada ahli. Minta admin masukkan ahli dahulu.');
  const tiada = {};
  (Array.isArray(data.tidak_hadir) ? data.tidak_hadir : []).forEach(function (x) { tiada[String(x)] = true; });

  const rekod = { bil: bil, tarikh_jumpa: tarikhDari_(tarikh), masa_mula: mula, masa_tamat: tamat, tempat: tempat,
    objektif: objektif, sisipan: sisipan, isi_aktiviti: isi, refleksi: refleksi, penyemak_nama: penyemak, penyemak_jawatan: jawatan,
    hadir: roster.filter(function (x) { return !tiada[x]; }).join(' '),
    tidak_hadir: roster.filter(function (x) { return tiada[x]; }).join(' ') };
  let baharu = id;
  if (lama) {
    kemaskiniBaris_('perjumpaan', lama._baris, rekod);
  } else {
    baharu = id_('P');
    rekod.perjumpaan_id = baharu; rekod.unit_id = unit.unit_id; rekod.sesi = sesi;
    rekod.created_by = konteks.pengguna.pengguna_id; rekod.created_at = new Date(); rekod.dipadam = false;
    rekod.is_demo = konteks.pengguna.is_demo === true || roster.every(function (x) { return murid[x] && murid[x].is_demo === true; });
    tambahBaris_('perjumpaan', [rekod]);
  }
  catatAudit_(konteks.pengguna.pengguna_id, lama ? 'kemaskini' : 'cipta', 'perjumpaan', baharu, unit.nama + ' ke-' + bil);
  return { perjumpaan_id: baharu };
}

function aksiPadamPerjumpaan_(data, konteks) {
  const p = cariPerjumpaan_(teks_(data.perjumpaan_id));
  pastikanPemilik_(konteks, p.created_by);
  kemaskiniBaris_('perjumpaan', p._baris, { dipadam: true });
  catatAudit_(konteks.pengguna.pengguna_id, 'padam', 'perjumpaan', p.perjumpaan_id, '');
  return { dipadam: true };
}

function lajurFoto_(slot) {
  if (slot === 'ttd') return 'tandatangan';
  if (Number(slot) !== 1 && Number(slot) !== 2) gagal_('VALIDASI', 'Setiap laporan hanya ada dua ruang foto.');
  return 'foto' + Number(slot);
}

function aksiUploadFoto_(data, konteks) {
  const id = teks_(data.perjumpaan_id);
  const lajur = lajurFoto_(data.slot);
  const pembuat = cariPerjumpaan_(id).created_by;
  pastikanPemilik_(konteks, pembuat);
  if (lajur === 'tandatangan' && pembuat !== konteks.pengguna.pengguna_id) gagal_('TIADA_KEBENARAN', 'Hanya pembuat laporan boleh menandatangani laporan ini.');
  const f = sahkanFail_(data);
  if (f.mime.indexOf('image/') !== 0) gagal_('VALIDASI', 'Foto mesti JPG atau PNG.');
  const cap = formatTarikh_(new Date(), 'yyyyMMddHHmmss');
  return denganKunci_(function () {
    const p = cariPerjumpaan_(id);
    const demo = konteks.pengguna.is_demo === true || p.is_demo === true;
    const fail = simpanKeDrive_(f, (lajur === 'tandatangan' ? 'TTD_' + id : 'FOTO_' + id + '_' + Number(data.slot)) + '_' + cap + '.' + f.ext, 'FOLDER_UTAMA_ID', 'Foto ' + p.sesi, demo);
    const ubah = {};
    ubah[lajur] = fail.getId();
    kemaskiniBaris_('perjumpaan', p._baris, ubah);
    catatAudit_(konteks.pengguna.pengguna_id, 'muat_naik', 'perjumpaan', id, lajur);
    return { disimpan: true };
  }, 30000);
}

function aksiGetFoto_(data) {
  const p = cariPerjumpaan_(teks_(data.perjumpaan_id));
  const idFail = p[lajurFoto_(data.slot)];
  if (!idFail) gagal_('TIDAK_DIJUMPAI', 'Tiada foto.');
  let blob;
  try {
    const fail = DriveApp.getFileById(idFail);
    if (fail.isTrashed()) throw new Error('dalam trash');
    blob = fail.getBlob();
  } catch (e) { gagal_('TIDAK_DIJUMPAI', 'Foto tiada dalam Drive. Hubungi admin.'); }
  return { mime_type: blob.getContentType(), kandungan: Utilities.base64Encode(blob.getBytes()) };
}

function aksiPadamFoto_(data, konteks) {
  const p = cariPerjumpaan_(teks_(data.perjumpaan_id));
  pastikanPemilik_(konteks, p.created_by);
  const ubah = {};
  ubah[lajurFoto_(data.slot)] = '';
  kemaskiniBaris_('perjumpaan', p._baris, ubah);   // fail Drive kekal
  catatAudit_(konteks.pengguna.pengguna_id, 'padam', 'perjumpaan', p.perjumpaan_id, 'foto');
  return { dipadam: true };
}

// Ringkasan admin bagi satu minggu (Isnin hingga Ahad) dan keseluruhan sesi
function aksiRingkasanMingguan_(data) {
  const tarikh = tarikhSah_(data.tarikh) || formatTarikh_(new Date(), 'yyyy-MM-dd');
  const d = new Date(tarikh + 'T00:00:00Z');
  const hari = function (n) { return new Date(d.getTime() + n * 86400000).toISOString().slice(0, 10); };
  const keIsnin = -((d.getUTCDay() + 6) % 7);
  const dari = hari(keIsnin), hingga = hari(keIsnin + 6);
  const sesi = sesiSemasa_();
  const aktif = petaIkut_(bacaJadual_('murid').filter(function (m) { return m.status === 'Aktif'; }), 'murid_id');
  const bilAhli = {};
  ahliSesi_(sesi).forEach(function (k) { if (aktif[k.murid_id]) bilAhli[k.unit_id] = (bilAhli[k.unit_id] || 0) + 1; });
  const ikutUnit = {};
  aktifSahaja_('perjumpaan').forEach(function (p) {
    if (p.sesi === sesi) (ikutUnit[p.unit_id] = ikutUnit[p.unit_id] || []).push(p);
  });
  const unit = bacaJadual_('unit').filter(function (u) { return u.aktif; }).map(function (u) {
    let hadir = 0, jumlah = 0, minggu = 0, akhir = '';
    (ikutUnit[u.unit_id] || []).forEach(function (p) {
      const h = senaraiId_(p.hadir).length, t = isoTarikh_(p.tarikh_jumpa);
      hadir += h; jumlah += h + senaraiId_(p.tidak_hadir).length;
      if (t >= dari && t <= hingga) minggu++;
      if (t > akhir) akhir = t;
    });
    return { unit_id: u.unit_id, unit: u.nama, komponen: u.komponen, bil_ahli: bilAhli[u.unit_id] || 0,
      bil_laporan: (ikutUnit[u.unit_id] || []).length, peratus: jumlah ? Math.round(hadir * 100 / jumlah) : null,
      terakhir: akhir, minggu_ini: minggu };
  });
  unit.sort(function (a, b) {
    return KOMPONEN_UNIT.indexOf(a.komponen) - KOMPONEN_UNIT.indexOf(b.komponen) || a.unit.localeCompare(b.unit);
  });
  return { sesi: sesi, tarikh: tarikh, dari: dari, hingga: hingga, unit: unit };
}

// Laporan demo: tiga minggu terakhir; sebahagian unit sengaja belum hantar minggu ini
function muatDemoPerjumpaan_(kira, sekarang) {
  const sesi = sesiSemasa_();
  const sedia = {};
  bacaJadual_('perjumpaan').forEach(function (p) { sedia[p.unit_id + '|' + p.sesi] = true; });
  const muridDemo = petaIkut_(bacaJadual_('murid').filter(function (m) { return m.is_demo === true && m.status === 'Aktif'; }), 'murid_id');
  const ahli = ahliSesi_(sesi).filter(function (k) { return muridDemo[k.murid_id]; });
  const BAHAN = [
    ['Taklimat tahunan, pemilihan jawatankuasa dan pengenalan aktiviti.', 'Murid memberi kerjasama yang baik.', 'Taklimat tahunan unit'],
    ['Latihan asas mengikut kumpulan kecil.', 'Sebahagian murid perlu bimbingan tambahan.', 'Latihan asas'],
    ['Latihan lanjutan dan permainan berpasukan.', 'Objektif tercapai. Murid aktif dan bersemangat.', 'Latihan lanjutan berpasukan']
  ];
  const rekod = [];
  bacaJadual_('unit').filter(function (u) { return u.is_demo === true; }).forEach(function (u, i) {
    if (sedia[u.unit_id + '|' + sesi]) return;
    const roster = ahli.filter(function (k) { return k.unit_id === u.unit_id; }).map(function (k) { return k.murid_id; });
    if (!roster.length) return;
    BAHAN.forEach(function (b, j) {
      if (j === 2 && i % 3 === 2) return;
      const tiada = function (x, n) { return (n + i + j) % 7 === 0; };
      rekod.push({ perjumpaan_id: 'P-demo' + p4_(i * 3 + j + 1), unit_id: u.unit_id, sesi: sesi, bil: j + 1,
        tarikh_jumpa: tarikhDari_(formatTarikh_(new Date(sekarang.getTime() - (2 - j) * 7 * 86400000), 'yyyy-MM-dd')),
        masa_mula: '14:00', masa_tamat: '15:30', tempat: 'Dewan Sekolah', objektif: b[2], sisipan: SEED_PIKEBM[(i * 3 + j) % SEED_PIKEBM.length], isi_aktiviti: b[0], refleksi: b[1],
        penyemak_nama: 'Cikgu Penyelaras (Demo)', penyemak_jawatan: 'Penolong Kanan Kokurikulum',
        hadir: roster.filter(function (x, n) { return !tiada(x, n); }).join(' '), tidak_hadir: roster.filter(tiada).join(' '),
        foto1: '', foto2: '', created_by: DEMO_PENGGUNA[i % 2][0], created_at: sekarang, dipadam: false, is_demo: true });
    });
  });
  kira.perjumpaan = tambahBaris_('perjumpaan', rekod);
}

// ---- Data demo unit ----

function muatDemoUnit_(kira, sekarang) {
  const sedia = {};
  bacaJadual_('unit').forEach(function (u) { sedia[u.komponen + '|' + u.nama.toLowerCase()] = true; });
  const unit = DEMO_UNIT.map(function (d, i) {
    return { unit_id: 'U-demo' + p4_(i + 1), komponen: KOMPONEN_UNIT[d[1]], nama: d[0], aktif: true, created_at: sekarang, is_demo: true };
  }).filter(function (u) { return !sedia[u.komponen + '|' + u.nama.toLowerCase()]; });
  kira.unit = tambahBaris_('unit', unit);
  const senarai = [];
  bacaJadual_('murid').filter(function (m) { return m.is_demo === true && m.status === 'Aktif'; }).forEach(function (m, i) {
    KOMPONEN_UNIT.forEach(function (k) {
      const pilih = unit.filter(function (u) { return u.komponen === k; });
      if (pilih.length) senarai.push({ murid: m, unit: pilih[i % pilih.length] });
    });
  });
  const r = rancangAhli_(senarai, sesiSemasa_());
  simpanAhli_(r);
  kira.keahlian = r.baharu.length;
}

// Unit demo yang sudah diisi murid sebenar dikekalkan sebagai unit sebenar.
function kosongkanDemoUnit_(dipadam) {
  const muridDemo = petaIkut_(bacaJadual_('murid').filter(function (m) { return m.is_demo === true; }), 'murid_id');
  const ahli = bacaJadual_('keahlian');
  const buang = ahli.filter(function (k) { return k.is_demo === true || muridDemo[k.murid_id]; });
  const diguna = {};
  ahli.forEach(function (k) { if (buang.indexOf(k) < 0) diguna[k.unit_id] = true; });
  const jumpa = bacaJadual_('perjumpaan');
  jumpa.forEach(function (p) { if (p.is_demo !== true && !p.dipadam) diguna[p.unit_id] = true; });
  dipadam.perjumpaan = padamBaris_('perjumpaan', jumpa.filter(function (p) { return p.is_demo === true; }).map(function (p) { return p._baris; }));
  const unitDemo = bacaJadual_('unit').filter(function (u) { return u.is_demo === true; });
  unitDemo.filter(function (u) { return diguna[u.unit_id]; }).forEach(function (u) { kemaskiniBaris_('unit', u._baris, { is_demo: false }); });
  dipadam.keahlian = padamBaris_('keahlian', buang.map(function (k) { return k._baris; }));
  dipadam.unit = padamBaris_('unit', unitDemo.filter(function (u) { return !diguna[u.unit_id]; }).map(function (u) { return u._baris; }));
}

// ---- Pengguna (guru dan admin) ----

// Senarai putih medan: hash dan salt tidak pernah keluar dari server.
function penggunaAwam_(p) {
  return { pengguna_id: p.pengguna_id, nama: p.nama, username: p.username, peranan: p.peranan, aktif: p.aktif,
    wajib_tukar_kata_laluan: p.wajib_tukar_kata_laluan, is_demo: p.is_demo,
    last_login: p.last_login instanceof Date ? p.last_login.getTime() : null };
}

function aksiListPengguna_() {
  const senarai = bacaJadual_('pengguna').map(penggunaAwam_);
  senarai.sort(function (a, b) { return a.nama.localeCompare(b.nama); });
  return { pengguna: senarai };
}

function cariPenggunaWajib_(id) {
  const p = penggunaDenganId_(id);
  if (!p) gagal_('TIDAK_DIJUMPAI', 'Pengguna tidak dijumpai.');
  return p;
}

// Mesti sentiasa ada sekurang-kurangnya satu admin aktif (BSD seksyen 4.2)
function pastikanAdminLain_(kecualiId) {
  const ada = bacaJadual_('pengguna').some(function (p) {
    return p.pengguna_id !== kecualiId && p.peranan === 'Admin' && p.aktif && !p.is_demo;
  });
  if (!ada) gagal_('VALIDASI', 'Mesti ada sekurang-kurangnya satu Admin aktif.');
}

function tamatkanSesiPengguna_(penggunaId) {
  padamBaris_('sesi', bacaJadual_('sesi').filter(function (s) { return s.pengguna_id === penggunaId; })
    .map(function (s) { return s._baris; }));
}

// Tambah (tanpa pengguna_id; kata laluan sementara dipulangkan SEKALI) atau edit nama/peranan.
function aksiSimpanPengguna_(data, konteks) {
  const id = teks_(data.pengguna_id);
  const nama = teks_(data.nama);
  const peranan = teks_(data.peranan);
  if (nama.length < 2 || nama.length > 100) gagal_('VALIDASI', 'Nama mesti 2 hingga 100 aksara.');
  if (PERANAN_SEMUA.indexOf(peranan) < 0) gagal_('VALIDASI', 'Peranan mesti Admin atau Guru.');

  if (id) {
    const p = cariPenggunaWajib_(id);
    if (p.peranan === 'Admin' && peranan !== 'Admin') {
      if (p.pengguna_id === konteks.pengguna.pengguna_id) gagal_('VALIDASI', 'Anda tidak boleh menurunkan peranan akaun sendiri.');
      pastikanAdminLain_(p.pengguna_id);
    }
    kemaskiniBaris_('pengguna', p._baris, { nama: nama, peranan: peranan });
    catatAudit_(konteks.pengguna.pengguna_id, 'edit', 'pengguna', id, 'username=' + p.username + '; peranan=' + peranan);
    return { pengguna: penggunaAwam_(cariPenggunaWajib_(id)) };
  }

  const username = teks_(data.username).toLowerCase();
  if (!/^[a-z0-9._]{3,30}$/.test(username)) gagal_('VALIDASI', 'Username: 3 hingga 30 aksara, huruf kecil, nombor, titik atau garis bawah.');
  if (bacaJadual_('pengguna').some(function (p) { return p.username === username; })) gagal_('DUPLICATE', 'Username "' + username + '" sudah digunakan.');
  const kata = kataLaluanRawak_(10);
  const salt = garamBaru_();
  const baharuId = id_('P');
  tambahBaris_('pengguna', [{ pengguna_id: baharuId, nama: nama, username: username, peranan: peranan,
    password_hash: hashKataLaluan_(kata, salt), salt: salt, wajib_tukar_kata_laluan: true, aktif: true,
    last_login: '', created_at: new Date(), is_demo: false }]);
  kosongkanGagal_(idHad_(username));
  catatAudit_(konteks.pengguna.pengguna_id, 'tambah', 'pengguna', baharuId, 'username=' + username + '; peranan=' + peranan);
  return { pengguna: penggunaAwam_(cariPenggunaWajib_(baharuId)), kata_laluan_sementara: kata };
}

const IMPORT_GURU_MAKS = 200;        // baris setiap semakan
const IMPORT_GURU_SEKALI = 15;       // akaun dicipta setiap panggilan (hash kata laluan mengambil masa)

function janaUsername_(nama, digunakan) {
  const sambung = ['bin', 'binti', 'bt', 'bte', 'a/l', 'a/p', 'anak'];
  const gelaran = ['cikgu', 'encik', 'en', 'puan', 'pn', 'cik', 'ustaz', 'ustazah', 'ustad', 'haji', 'hajah', 'hj', 'hjh', 'dr'];
  const kata = nama.toLowerCase().split(' ')
    .filter(function (w) { return sambung.indexOf(w) < 0; })
    .map(function (w) { return w.replace(/[^a-z0-9]/g, ''); })
    .filter(function (w) { return w && gelaran.indexOf(w) < 0; });
  let asas = (kata.slice(0, 2).join('.') || 'guru').substring(0, 27);
  while (asas.length < 3) asas += '1';
  let u = asas, n = 1;
  while (digunakan[u]) u = asas + (++n);
  return u;
}

// data: { teks, sahkan }. Lajur: Nama (wajib), Username (pilihan), Peranan (pilihan, lalai Guru).
function aksiImportPengguna_(data, konteks) {
  if (typeof data.teks !== 'string' || data.teks.length > 100000) gagal_('VALIDASI', 'Data tiada atau terlalu besar.');
  let baris = data.teks.split(/\r\n|\r|\n/)
    .map(function (t, i) { return { no: i + 1, sel: t.split('\t'), teks: t }; })
    .filter(function (b) { return b.teks.trim() !== ''; });
  if (!baris.length) gagal_('VALIDASI', 'Tiada data.');
  const kepala = baris[0].sel.map(function (x) { return teks_(x).toLowerCase(); });
  const cari = function (senarai) { for (let i = 0; i < kepala.length; i++) if (senarai.indexOf(kepala[i]) >= 0) return i; return -1; };
  let iNama = cari(['nama', 'nama guru', 'nama penuh']), iUser = 1, iPeranan = 2;
  if (iNama >= 0) { iUser = cari(['username', 'id pengguna']); iPeranan = cari(['peranan', 'role']); baris = baris.slice(1); }
  else iNama = 0;
  if (!baris.length) gagal_('VALIDASI', 'Hanya baris tajuk, tiada data guru.');
  if (baris.length > IMPORT_GURU_MAKS) gagal_('VALIDASI', 'Maksimum ' + IMPORT_GURU_MAKS + ' guru sekali.');

  const digunakan = {}, namaAda = {};
  bacaJadual_('pengguna').forEach(function (p) { digunakan[p.username] = true; namaAda[String(p.nama).toLowerCase()] = true; });
  const sah = [], duplikat = [], ralat = [];
  baris.forEach(function (b) {
    const nama = kemasNama_(b.sel[iNama]);
    const gagal = function (senarai, sebab) { senarai.push({ baris: b.no, nama: nama.substring(0, 100), sebab: sebab }); };
    if (nama.length < 2 || nama.length > 100) return gagal(ralat, 'Nama mesti 2 hingga 100 aksara');
    const pr = teks_(iPeranan >= 0 ? b.sel[iPeranan] : '').toLowerCase();
    const peranan = pr === '' || pr === 'guru' ? 'Guru' : (pr === 'admin' ? 'Admin' : '');
    if (!peranan) return gagal(ralat, 'Peranan mesti Guru atau Admin');
    let username = teks_(iUser >= 0 ? b.sel[iUser] : '').toLowerCase();
    if (username && !/^[a-z0-9._]{3,30}$/.test(username)) return gagal(ralat, 'Username tidak sah');
    if (namaAda[nama.toLowerCase()]) return gagal(duplikat, 'Nama ini sudah ada akaun');
    if (username && digunakan[username]) return gagal(duplikat, 'Username sudah digunakan');
    if (!username) username = janaUsername_(nama, digunakan);
    digunakan[username] = true;
    namaAda[nama.toLowerCase()] = true;
    sah.push({ nama: nama, username: username, peranan: peranan });
  });
  const hasil = { sah: sah, duplikat: duplikat, ralat: ralat, akaun: [] };
  if (data.sahkan !== true || !sah.length) return hasil;
  if (sah.length > IMPORT_GURU_SEKALI) gagal_('VALIDASI', 'Maksimum ' + IMPORT_GURU_SEKALI + ' akaun setiap panggilan.');

  const sekarang = new Date();
  tambahBaris_('pengguna', sah.map(function (g) {
    const kata = kataLaluanRawak_(10);
    const salt = garamBaru_();
    hasil.akaun.push({ nama: g.nama, username: g.username, peranan: g.peranan, kata_laluan_sementara: kata });
    return { pengguna_id: id_('P'), nama: g.nama, username: g.username, peranan: g.peranan,
      password_hash: hashKataLaluan_(kata, salt), salt: salt, wajib_tukar_kata_laluan: true, aktif: true,
      last_login: '', created_at: sekarang, is_demo: false };
  }));
  sah.forEach(function (g) { kosongkanGagal_(idHad_(g.username)); });
  catatAudit_(konteks.pengguna.pengguna_id, 'tambah', 'pengguna', '', 'pukal: ' + sah.length + ' akaun');
  return hasil;
}

function aksiResetKataLaluan_(data, konteks) {
  const p = cariPenggunaWajib_(teks_(data.pengguna_id));
  if (p.pengguna_id === konteks.pengguna.pengguna_id) gagal_('VALIDASI', 'Untuk akaun sendiri, guna menu Tukar Kata Laluan.');
  const kata = kataLaluanRawak_(10);
  const salt = garamBaru_();
  kemaskiniBaris_('pengguna', p._baris, { password_hash: hashKataLaluan_(kata, salt), salt: salt, wajib_tukar_kata_laluan: true });
  tamatkanSesiPengguna_(p.pengguna_id);
  kosongkanGagal_(idHad_(p.username));
  catatAudit_(konteks.pengguna.pengguna_id, 'reset_katalaluan', 'pengguna', p.pengguna_id, 'username=' + p.username);
  return { username: p.username, kata_laluan_sementara: kata };
}

// data: { pengguna_id, aktif }. aktif != true bermaksud nyahaktif.
function aksiNyahaktifPengguna_(data, konteks) {
  const p = cariPenggunaWajib_(teks_(data.pengguna_id));
  const aktif = data.aktif === true;
  if (!aktif) {
    if (p.pengguna_id === konteks.pengguna.pengguna_id) gagal_('VALIDASI', 'Anda tidak boleh menyahaktifkan akaun sendiri.');
    if (p.peranan === 'Admin') pastikanAdminLain_(p.pengguna_id);
  }
  kemaskiniBaris_('pengguna', p._baris, { aktif: aktif });
  if (!aktif) tamatkanSesiPengguna_(p.pengguna_id);
  catatAudit_(konteks.pengguna.pengguna_id, 'edit', 'pengguna', p.pengguna_id,
    'username=' + p.username + '; ' + (aktif ? 'diaktifkan' : 'dinyahaktifkan'));
  return { pengguna: penggunaAwam_(cariPenggunaWajib_(p.pengguna_id)) };
}

// ---- Senarai dropdown dan tetapan ----

const SENARAI_BOLEH_UBAH = ['kategori', 'pencapaian', 'pikebm'];

function aksiGetSenarai_(data, konteks) {
  const baris = bacaJadual_('senarai').sort(function (a, b) { return a.urutan - b.urutan; });
  const hasil = {};
  ['kategori', 'peringkat', 'pencapaian', 'jenis_sijil', 'pikebm'].forEach(function (jenis) {
    hasil[jenis] = baris.filter(function (r) { return r.jenis === jenis && r.aktif; }).map(function (r) { return r.nilai; });
  });
  if (konteks.pengguna.peranan === 'Admin') {
    hasil.semua = baris.map(function (r) { return { jenis: r.jenis, nilai: r.nilai, urutan: r.urutan, aktif: r.aktif }; });
  }
  return hasil;
}

// data: { jenis, item: [{ nilai, aktif }] }. Menambah nilai baharu atau menukar status aktif.
// Nilai tidak dipadam atau dinamakan semula supaya rekod lama kekal sah.
function aksiSimpanSenarai_(data, konteks) {
  const jenis = teks_(data.jenis);
  if (SENARAI_BOLEH_UBAH.indexOf(jenis) < 0) gagal_('VALIDASI', 'Senarai ini tidak boleh diubah.');
  if (!Array.isArray(data.item) || !data.item.length || data.item.length > 100) gagal_('VALIDASI', 'Senarai tidak sah.');
  const sedia = bacaJadual_('senarai').filter(function (r) { return r.jenis === jenis; });
  const akhir = {};
  sedia.forEach(function (r) { akhir[r.nilai.toLowerCase()] = { rekod: r, aktif: r.aktif }; });
  const baharu = [];
  let urutan = sedia.reduce(function (n, r) { return Math.max(n, r.urutan); }, 0);
  data.item.forEach(function (it) {
    const nilai = teks_(it && it.nilai);
    if (!nilai || nilai.length > 60) gagal_('VALIDASI', 'Setiap pilihan mesti 1 hingga 60 aksara.');
    const aktif = it.aktif === true;
    const k = nilai.toLowerCase();
    if (akhir[k]) akhir[k].aktif = aktif;
    else {
      akhir[k] = { aktif: aktif };
      baharu.push({ jenis: jenis, nilai: nilai, urutan: ++urutan, aktif: aktif });
      akhir[k].baharu = baharu[baharu.length - 1];
    }
  });
  const kunci = Object.keys(akhir);
  if (!kunci.some(function (k) { return akhir[k].aktif; })) gagal_('VALIDASI', 'Sekurang-kurangnya satu pilihan mesti aktif.');
  const wajib = akhir[PENCAPAIAN_WAJIB.toLowerCase()];
  if (jenis === 'pencapaian' && wajib && !wajib.aktif) gagal_('VALIDASI', '"' + PENCAPAIAN_WAJIB + '" mesti sentiasa aktif.');

  kunci.forEach(function (k) {
    const x = akhir[k];
    if (x.baharu) x.baharu.aktif = x.aktif;
    else if (x.rekod.aktif !== x.aktif) kemaskiniBaris_('senarai', x.rekod._baris, { aktif: x.aktif });
  });
  tambahBaris_('senarai', baharu);
  pasangDropdown_(ss_());
  catatAudit_(konteks.pengguna.pengguna_id, 'edit', 'senarai', jenis, 'baharu=' + baharu.length);
  return aksiGetSenarai_({}, konteks);
}

function aksiGetTetapanAwam_() {
  return { nama_sekolah: getTetapan_('NAMA_SEKOLAH'), tahun_semasa: getTetapan_('TAHUN_SEMASA'),
    penyemak_nama: getTetapan_('PENYEMAK_NAMA'), penyemak_jawatan: getTetapan_('PENYEMAK_JAWATAN') || 'Setiausaha Kokurikulum',
    maks_saiz_mb: Number(getTetapan_('MAKS_SAIZ_MB')) || 5 };
}

function aksiSimpanTetapan_(data, konteks) {
  const nama = teks_(data.nama_sekolah);
  const tahun = teks_(data.tahun_semasa);
  if (nama.length < 2 || nama.length > 120) gagal_('VALIDASI', 'Nama sekolah mesti 2 hingga 120 aksara.');
  if (/^[=+\-@]/.test(nama)) gagal_('VALIDASI', 'Nama sekolah tidak boleh bermula dengan = + - @.');
  if (!/^20\d\d$/.test(tahun)) gagal_('VALIDASI', 'Tahun semasa mesti 4 digit, contoh 2026.');
  const penyemak = ['penyemak_nama', 'penyemak_jawatan'].filter(function (k) { return data[k] !== undefined; })
    .map(function (k) { return [k.toUpperCase(), teksHad_(data[k], 0, 100, k === 'penyemak_nama' ? 'Nama penyemak' : 'Jawatan penyemak')]; });
  penyemak.forEach(function (x) { setTetapan_(x[0], x[1], '"Disemak oleh" pada laporan mingguan'); });
  setTetapan_('NAMA_SEKOLAH', nama);
  setTetapan_('TAHUN_SEMASA', tahun);
  catatAudit_(konteks.pengguna.pengguna_id, 'edit', 'tetapan', '', 'nama sekolah / tahun semasa');
  return aksiGetTetapanAwam_();
}

// ---- Data demo ----

function aksiKosongkanDemo_(data, konteks) {
  if (data.sahkan !== true) gagal_('PERLU_PENGESAHAN', 'Pengesahan diperlukan.');
  const dipadam = clearDemoData(konteks.pengguna.pengguna_id);
  return { dipadam: dipadam, demo_aktif: false };
}

function aksiMuatDemo_(data, konteks) {
  if (data.sahkan !== true) gagal_('PERLU_PENGESAHAN', 'Pengesahan diperlukan.');
  const dimuat = muatDemo();
  catatAudit_(konteks.pengguna.pengguna_id, 'tambah', 'tetapan', '', 'muat data demo');
  return { dimuat: dimuat, demo_aktif: true };
}

// ---- Naik taraf Sheet yang disediakan dengan versi awal ----

/**
 * Jalankan SEKALI dari editor jika setupSystem() pernah dijalankan sebelum keperluan
 * SK Wakanda (Zon, Tempat Keempat/Kelima, Tahun 1-6). Data sebenar tidak disentuh;
 * data demo dimuat semula jika mod demo masih aktif. Selamat dijalankan berulang kali.
 */
function naikTarafSekolah() {
  return denganKunci_(function () {
    const sedia = bacaJadual_('senarai');
    const tambah = [];
    SEED_SENARAI.forEach(function (x) {
      const r = sedia.filter(function (y) { return y.jenis === x[0] && y.nilai === x[1]; })[0];
      if (!r) tambah.push({ jenis: x[0], nilai: x[1], urutan: x[2], aktif: true });
      else if (r.urutan !== x[2]) kemaskiniBaris_('senarai', r._baris, { urutan: x[2] });
    });
    pasangDropdown_(ss_());   // benarkan jenis baharu sebelum baris ditulis
    tambahBaris_('senarai', tambah);
    if (getTetapan_('NAMA_SEKOLAH') === '[Nama Sekolah]') setTetapan_('NAMA_SEKOLAH', 'SK WAKANDA');
    pasangDropdown_(ss_());
    const demoAktif = getTetapan_('DEMO_AKTIF') === 'YA';
    if (demoAktif) { clearDemoData(''); muatDemo(); }
    const mesej = 'Naik taraf selesai. Pilihan ditambah: ' + tambah.length + '. Data demo dimuat semula: ' + (demoAktif ? 'ya' : 'tidak') + '.';
    Logger.log(mesej);
    return { ditambah: tambah.length, demoDimuat: demoAktif, mesej: mesej };
  }, 30000);
}

// =====================================================================
// 6. FASA 3: AKTIVITI DAN PENYERTAAN (F-04, F-05)
// =====================================================================

const PENYERTAAN_MAKS_SEKALI = 300;

function bolehUbah_(konteks, pemilikId) {
  return konteks.pengguna.peranan === 'Admin' || pemilikId === konteks.pengguna.pengguna_id;
}
function pastikanPemilik_(konteks, pemilikId) {
  if (!bolehUbah_(konteks, pemilikId)) gagal_('TIADA_KEBENARAN', 'Hanya orang yang mencipta rekod ini atau Admin boleh mengubahnya.');
}
function isoTarikh_(d) {
  return d instanceof Date ? formatTarikh_(d, 'yyyy-MM-dd') : '';
}
// 'yyyy-MM-dd' yang benar-benar wujud dalam kalendar, atau ''
function tarikhSah_(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(teks_(v));
  if (!m || +m[1] < 2000 || +m[1] > 2100) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return (d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]) ? m[0] : '';
}
function petaIkut_(senarai, kunci) {
  const p = {};
  senarai.forEach(function (x) { p[x[kunci]] = x; });
  return p;
}
function aktifSahaja_(nama) {
  return bacaJadual_(nama).filter(function (r) { return !r.dipadam; });
}
// Semua peringkat (termasuk yang disembunyikan), ikut urutan rendah ke tinggi
function susunanPeringkat_() {
  const s = bacaJadual_('senarai').filter(function (r) { return r.jenis === 'peringkat'; })
    .sort(function (a, b) { return a.urutan - b.urutan; }).map(function (r) { return r.nilai; });
  return s.length ? s : senaraiAktif_('peringkat');
}
function namaPengguna_() {
  const p = {};
  bacaJadual_('pengguna').forEach(function (x) { p[x.pengguna_id] = x.nama; });
  return p;
}

function cariAktiviti_(id) {
  const a = aktifSahaja_('aktiviti').filter(function (x) { return x.aktiviti_id === id; })[0];
  if (!a) gagal_('TIDAK_DIJUMPAI', 'Aktiviti tidak dijumpai.');
  return a;
}
function cariPenyertaan_(id) {
  const p = aktifSahaja_('penyertaan').filter(function (x) { return x.penyertaan_id === id; })[0];
  if (!p) gagal_('TIDAK_DIJUMPAI', 'Rekod penyertaan tidak dijumpai.');
  return p;
}

function aktivitiAwam_(a, konteks, nama) {
  return { aktiviti_id: a.aktiviti_id, nama_aktiviti: a.nama_aktiviti, kategori: a.kategori, peringkat: a.peringkat,
    tarikh_mula: isoTarikh_(a.tarikh_mula), tarikh_tamat: isoTarikh_(a.tarikh_tamat), tahun: a.tahun,
    lokasi: a.lokasi, penganjur: a.penganjur, catatan: a.catatan,
    dicipta_oleh: nama[a.created_by] || '', boleh_ubah: bolehUbah_(konteks, a.created_by) };
}

function aksiListAktiviti_(data, konteks) {
  const nama = namaPengguna_();
  const murid = petaIkut_(bacaJadual_('murid'), 'murid_id');
  const bil = {}, surat = {};
  aktifSahaja_('penyertaan').forEach(function (p) {
    if (murid[p.murid_id]) bil[p.aktiviti_id] = (bil[p.aktiviti_id] || 0) + 1;
  });
  aktifSahaja_('surat_bskk').forEach(function (s) { surat[s.aktiviti_id] = true; });
  const senarai = aktifSahaja_('aktiviti').map(function (a) {
    const o = aktivitiAwam_(a, konteks, nama);
    o.bil_murid = bil[a.aktiviti_id] || 0;
    o.ada_surat = !!surat[a.aktiviti_id];
    return o;
  });
  senarai.sort(function (a, b) { return b.tarikh_mula.localeCompare(a.tarikh_mula) || a.nama_aktiviti.localeCompare(b.nama_aktiviti); });
  return { aktiviti: senarai };
}

function sijilAwam_(s, konteks) {
  return { sijil_id: s.sijil_id, jenis_sijil: s.jenis_sijil, nama_fail: s.nama_fail, saiz_kb: s.saiz_kb,
    boleh_padam: bolehUbah_(konteks, s.uploaded_by) };
}
function suratAwam_(s, konteks) {
  return { surat_id: s.surat_id, tajuk_surat: s.tajuk_surat, no_rujukan: s.no_rujukan, tarikh_surat: isoTarikh_(s.tarikh_surat),
    nama_fail: s.nama_fail, saiz_kb: s.saiz_kb, boleh_padam: bolehUbah_(konteks, s.uploaded_by) };
}
function sijilIkutPenyertaan_(konteks) {
  const p = {};
  aktifSahaja_('sijil').forEach(function (s) {
    (p[s.penyertaan_id] = p[s.penyertaan_id] || []).push(sijilAwam_(s, konteks));
  });
  return p;
}

function aksiGetAktiviti_(data, konteks) {
  const a = cariAktiviti_(teks_(data.aktiviti_id));
  const murid = petaIkut_(bacaJadual_('murid'), 'murid_id');
  const sijil = sijilIkutPenyertaan_(konteks);
  const peserta = aktifSahaja_('penyertaan')
    .filter(function (p) { return p.aktiviti_id === a.aktiviti_id && murid[p.murid_id]; })
    .map(function (p) {
      const m = murid[p.murid_id];
      return { penyertaan_id: p.penyertaan_id, murid_id: m.murid_id, nama: m.nama, kelas: labelKelas_(p.tahun_murid || m.tahun, p.kelas_murid || m.kelas),
        pencapaian: p.pencapaian, catatan: p.catatan, boleh_ubah: bolehUbah_(konteks, p.created_by),
        sijil: sijil[p.penyertaan_id] || [] };
    });
  peserta.sort(function (x, y) { return x.nama.localeCompare(y.nama); });
  return {
    aktiviti: aktivitiAwam_(a, konteks, namaPengguna_()),
    peserta: peserta,
    surat: aktifSahaja_('surat_bskk').filter(function (s) { return s.aktiviti_id === a.aktiviti_id; })
      .map(function (s) { return suratAwam_(s, konteks); })
  };
}

function aksiSimpanAktiviti_(data, konteks) {
  const id = teks_(data.aktiviti_id);
  const lama = id ? cariAktiviti_(id) : null;
  if (lama) pastikanPemilik_(konteks, lama.created_by);

  const nama = teks_(data.nama_aktiviti);
  if (nama.length < 3 || nama.length > 150) gagal_('VALIDASI', 'Nama aktiviti mesti 3 hingga 150 aksara.');
  const kategori = teks_(data.kategori);
  if (senaraiAktif_('kategori').indexOf(kategori) < 0 && !(lama && lama.kategori === kategori)) gagal_('VALIDASI', 'Sila pilih kategori.');
  const peringkat = teks_(data.peringkat);
  if (senaraiAktif_('peringkat').indexOf(peringkat) < 0 && !(lama && lama.peringkat === peringkat)) gagal_('VALIDASI', 'Sila pilih peringkat.');
  const mula = tarikhSah_(data.tarikh_mula);
  if (!mula) gagal_('VALIDASI', 'Tarikh mula tidak sah.');
  const tamat = teks_(data.tarikh_tamat) ? tarikhSah_(data.tarikh_tamat) : mula;
  if (!tamat) gagal_('VALIDASI', 'Tarikh tamat tidak sah.');
  if (tamat < mula) gagal_('VALIDASI', 'Tarikh tamat tidak boleh sebelum tarikh mula.');
  const had = function (v, maks, label) {
    const t = teks_(v);
    if (t.length > maks) gagal_('VALIDASI', label + ' melebihi ' + maks + ' aksara.');
    return t;
  };
  const medan = { nama_aktiviti: nama, kategori: kategori, peringkat: peringkat,
    tarikh_mula: tarikhDari_(mula), tarikh_tamat: tarikhDari_(tamat), tahun: Number(mula.substr(0, 4)),
    lokasi: had(data.lokasi, 150, 'Lokasi'), penganjur: had(data.penganjur, 150, 'Penganjur'), catatan: had(data.catatan, 500, 'Catatan') };

  let aktivitiId = id;
  if (lama) {
    kemaskiniBaris_('aktiviti', lama._baris, medan);
  } else {
    aktivitiId = id_('A');
    medan.aktiviti_id = aktivitiId;
    medan.created_by = konteks.pengguna.pengguna_id;
    medan.created_at = new Date();
    medan.dipadam = false;
    medan.is_demo = konteks.pengguna.is_demo === true;   // rekod percubaan akaun demo turut dikosongkan
    tambahBaris_('aktiviti', [medan]);
  }
  catatAudit_(konteks.pengguna.pengguna_id, lama ? 'edit' : 'tambah', 'aktiviti', aktivitiId, '');
  return { aktiviti_id: aktivitiId };
}

function aksiPadamAktiviti_(data, konteks) {
  const a = cariAktiviti_(teks_(data.aktiviti_id));
  pastikanPemilik_(konteks, a.created_by);
  kemaskiniBaris_('aktiviti', a._baris, { dipadam: true });
  catatAudit_(konteks.pengguna.pengguna_id, 'padam', 'aktiviti', a.aktiviti_id, '');
  return { dipadam: true };
}

function pencapaianSah_(v, lama) {
  const p = teks_(v) || PENCAPAIAN_WAJIB;
  if (senaraiAktif_('pencapaian').indexOf(p) < 0 && p !== lama) gagal_('VALIDASI', 'Pencapaian tidak sah.');
  return p;
}

// data: { aktiviti_id, murid_ids: [], pencapaian }. Murid yang sudah direkod dilangkau dan dilaporkan.
function aksiTambahPenyertaan_(data, konteks) {
  const a = cariAktiviti_(teks_(data.aktiviti_id));
  const ids = Array.isArray(data.murid_ids) ? data.murid_ids : [];
  if (!ids.length) gagal_('VALIDASI', 'Pilih sekurang-kurangnya seorang murid.');
  if (ids.length > PENYERTAAN_MAKS_SEKALI) gagal_('VALIDASI', 'Maksimum ' + PENYERTAAN_MAKS_SEKALI + ' murid sekali simpan.');
  const pencapaian = pencapaianSah_(data.pencapaian);
  const murid = petaIkut_(bacaJadual_('murid'), 'murid_id');
  const sudah = {};
  aktifSahaja_('penyertaan').forEach(function (p) { if (p.aktiviti_id === a.aktiviti_id) sudah[p.murid_id] = true; });

  const baharu = [], duplikat = [], tidakSah = [];
  const sekarang = new Date();
  ids.forEach(function (x) {
    const id = teks_(x);
    const m = Object.prototype.hasOwnProperty.call(murid, id) ? murid[id] : null;
    if (!m || m.status !== 'Aktif') { tidakSah.push(m ? m.nama : id.substring(0, 20)); return; }
    if (sudah[id]) { duplikat.push(m.nama); return; }
    sudah[id] = true;
    baharu.push({ tahun_murid: m.tahun, kelas_murid: m.kelas, penyertaan_id: id_('N'), aktiviti_id: a.aktiviti_id, murid_id: id, pencapaian: pencapaian, catatan: '',
      created_by: konteks.pengguna.pengguna_id, created_at: sekarang, dipadam: false,
      is_demo: konteks.pengguna.is_demo === true || a.is_demo === true || m.is_demo === true });
  });
  if (!baharu.length && duplikat.length) gagal_('DUPLICATE', 'Sudah direkod pada aktiviti ini: ' + duplikat.slice(0, 5).join(', ') + (duplikat.length > 5 ? ' dan lain-lain' : '') + '.');
  if (!baharu.length) gagal_('VALIDASI', 'Tiada murid aktif yang sah dipilih.');
  tambahBaris_('penyertaan', baharu);
  catatAudit_(konteks.pengguna.pengguna_id, 'tambah', 'penyertaan', a.aktiviti_id, 'ditambah=' + baharu.length);
  return { ditambah: baharu.length, duplikat: duplikat, tidak_sah: tidakSah };
}

function aksiKemaskiniPenyertaan_(data, konteks) {
  const p = cariPenyertaan_(teks_(data.penyertaan_id));
  pastikanPemilik_(konteks, p.created_by);
  const catatan = teks_(data.catatan);
  if (catatan.length > 300) gagal_('VALIDASI', 'Catatan melebihi 300 aksara.');
  kemaskiniBaris_('penyertaan', p._baris, { pencapaian: pencapaianSah_(data.pencapaian, p.pencapaian), catatan: catatan });
  catatAudit_(konteks.pengguna.pengguna_id, 'edit', 'penyertaan', p.penyertaan_id, '');
  return { dikemas_kini: true };
}

function aksiPadamPenyertaan_(data, konteks) {
  const p = cariPenyertaan_(teks_(data.penyertaan_id));
  pastikanPemilik_(konteks, p.created_by);
  kemaskiniBaris_('penyertaan', p._baris, { dipadam: true });
  catatAudit_(konteks.pengguna.pengguna_id, 'padam', 'penyertaan', p.penyertaan_id, '');
  return { dipadam: true };
}

// =====================================================================
// 7. FASA 4: SIJIL DAN SURAT BSKK (F-06, F-07)
// =====================================================================

const JENIS_FAIL = {
  'application/pdf': { sambungan: ['pdf'], bait: [0x25, 0x50, 0x44, 0x46] },
  'image/jpeg': { sambungan: ['jpg', 'jpeg'], bait: [0xFF, 0xD8, 0xFF] },
  'image/png': { sambungan: ['png'], bait: [0x89, 0x50, 0x4E, 0x47] }
};

function maksSaizMb_() { return Number(getTetapan_('MAKS_SAIZ_MB')) || 5; }

// Semak mime, sambungan, saiz dan bait pertama. Pulang { bytes, mime, ext, nama, saizKb }.
function sahkanFail_(data) {
  const mime = teks_(data.mime_type);
  if (!Object.prototype.hasOwnProperty.call(JENIS_FAIL, mime)) gagal_('VALIDASI', 'Hanya fail PDF, JPG atau PNG dibenarkan.');
  const nama = teks_(data.nama_fail).replace(/[^A-Za-z0-9 ._()\-]/g, '_').replace(/^[ .=+\-@]+/, '').slice(-100);
  const ext = (nama.split('.').pop() || '').toLowerCase();
  if (nama.indexOf('.') < 0 || JENIS_FAIL[mime].sambungan.indexOf(ext) < 0) gagal_('VALIDASI', 'Nama fail tidak sepadan dengan jenisnya (PDF, JPG atau PNG).');
  const b64 = typeof data.kandungan === 'string' ? data.kandungan : '';
  const maks = maksSaizMb_() * 1024 * 1024;
  if (!b64) gagal_('VALIDASI', 'Tiada fail diterima.');
  if (b64.length > Math.ceil(maks / 3) * 4 + 4) gagal_('VALIDASI', 'Fail melebihi ' + maksSaizMb_() + ' MB.');
  if (!/^[A-Za-z0-9+\/]+={0,2}$/.test(b64)) gagal_('VALIDASI', 'Fail rosak. Cuba pilih semula.');
  let bytes;
  try { bytes = Utilities.base64Decode(b64); } catch (e) { gagal_('VALIDASI', 'Fail rosak. Cuba pilih semula.'); }
  if (bytes.length > maks) gagal_('VALIDASI', 'Fail melebihi ' + maksSaizMb_() + ' MB.');
  const sepadan = JENIS_FAIL[mime].bait.every(function (x, i) { return (bytes[i] & 0xFF) === x; });
  if (!sepadan) gagal_('VALIDASI', 'Kandungan fail bukan ' + ext.toUpperCase() + ' yang sah.');
  return { bytes: bytes, mime: mime, ext: ext === 'jpeg' ? 'jpg' : ext, nama: nama, saizKb: Math.max(1, Math.round(bytes.length / 1024)) };
}

function folderTahun_(kunciInduk, tahun) {
  const induk = DriveApp.getFolderById(getTetapan_(kunciInduk));
  const it = induk.getFoldersByName(String(tahun));
  return it.hasNext() ? it.next() : induk.createFolder(String(tahun));
}

// Fail demo disimpan dalam folder Demo supaya dibuang bersama data demo
function simpanKeDrive_(f, namaSimpan, kunciInduk, tahun, demo) {
  const folder = demo ? folderDemo_() : folderTahun_(kunciInduk, tahun);
  return folder.createFile(Utilities.newBlob(f.bytes, f.mime, namaSimpan));
}

function aksiUploadSijil_(data, konteks) {
  const p = cariPenyertaan_(teks_(data.penyertaan_id));
  const a = cariAktiviti_(p.aktiviti_id);
  const jenis = teks_(data.jenis_sijil);
  if (senaraiAktif_('jenis_sijil').indexOf(jenis) < 0) gagal_('VALIDASI', 'Sila pilih jenis sijil.');
  const f = sahkanFail_(data);
  const demo = konteks.pengguna.is_demo === true || p.is_demo === true;
  const cap = formatTarikh_(new Date(), 'yyyyMMddHHmmss');

  return denganKunci_(function () {
    const lama = aktifSahaja_('sijil').filter(function (s) { return s.penyertaan_id === p.penyertaan_id && s.jenis_sijil === jenis; });
    // Menggantikan sijil orang lain dikira memadamnya
    lama.forEach(function (s) { pastikanPemilik_(konteks, s.uploaded_by); });
    const fail = simpanKeDrive_(f, 'SIJIL_' + jenis + '_' + p.penyertaan_id + '_' + cap + '.' + f.ext, 'FOLDER_SIJIL_ID', a.tahun, demo);
    lama.forEach(function (s) { kemaskiniBaris_('sijil', s._baris, { dipadam: true }); });
    const id = id_('C');
    tambahBaris_('sijil', [{ sijil_id: id, penyertaan_id: p.penyertaan_id, jenis_sijil: jenis, nama_fail: f.nama,
      drive_file_id: fail.getId(), mime_type: f.mime, saiz_kb: f.saizKb, uploaded_by: konteks.pengguna.pengguna_id,
      uploaded_at: new Date(), dipadam: false, is_demo: demo }]);
    catatAudit_(konteks.pengguna.pengguna_id, 'muat_naik', 'sijil', id, jenis + (lama.length ? ' (ganti)' : ''));
    return { sijil_id: id, diganti: lama.length > 0 };
  }, 30000);
}

function aksiUploadSurat_(data, konteks) {
  const a = cariAktiviti_(teks_(data.aktiviti_id));
  const tajuk = teks_(data.tajuk_surat);
  if (tajuk.length < 3 || tajuk.length > 150) gagal_('VALIDASI', 'Tajuk surat mesti 3 hingga 150 aksara.');
  const noRujukan = teks_(data.no_rujukan);
  if (noRujukan.length > 80) gagal_('VALIDASI', 'No. rujukan melebihi 80 aksara.');
  let tarikh = '';
  if (teks_(data.tarikh_surat)) {
    if (!tarikhSah_(data.tarikh_surat)) gagal_('VALIDASI', 'Tarikh surat tidak sah.');
    tarikh = tarikhDari_(tarikhSah_(data.tarikh_surat));
  }
  const f = sahkanFail_(data);
  const demo = konteks.pengguna.is_demo === true || a.is_demo === true;
  const cap = formatTarikh_(new Date(), 'yyyyMMddHHmmss');

  return denganKunci_(function () {
    const fail = simpanKeDrive_(f, 'SURAT_' + a.aktiviti_id + '_' + cap + '.' + f.ext, 'FOLDER_SURAT_ID', a.tahun, demo);
    const id = id_('L');
    tambahBaris_('surat_bskk', [{ surat_id: id, aktiviti_id: a.aktiviti_id, tajuk_surat: tajuk, no_rujukan: noRujukan,
      tarikh_surat: tarikh, nama_fail: f.nama, drive_file_id: fail.getId(), mime_type: f.mime, saiz_kb: f.saizKb,
      uploaded_by: konteks.pengguna.pengguna_id, uploaded_at: new Date(), dipadam: false, is_demo: demo }]);
    catatAudit_(konteks.pengguna.pengguna_id, 'muat_naik', 'surat_bskk', id, '');
    return { surat_id: id };
  }, 30000);
}

// Rekod fail yang masih sah: tidak dipadam dan aktiviti induknya masih wujud
function rekodFail_(jenis, id) {
  const tiada = function () { gagal_('TIDAK_DIJUMPAI', 'Fail tidak dijumpai.'); };
  if (jenis === 'sijil') {
    const s = aktifSahaja_('sijil').filter(function (x) { return x.sijil_id === id; })[0];
    if (!s) tiada();
    cariAktiviti_(cariPenyertaan_(s.penyertaan_id).aktiviti_id);
    return { tab: 'sijil', id: s.sijil_id, rekod: s };
  }
  if (jenis === 'surat') {
    const l = aktifSahaja_('surat_bskk').filter(function (x) { return x.surat_id === id; })[0];
    if (!l) tiada();
    cariAktiviti_(l.aktiviti_id);
    return { tab: 'surat_bskk', id: l.surat_id, rekod: l };
  }
  tiada();
}

// ID fail Drive tidak pernah diterima daripada atau dihantar kepada frontend
function aksiGetFile_(data, konteks) {
  const r = rekodFail_(teks_(data.jenis), teks_(data.id));
  let blob;
  try {
    const fail = DriveApp.getFileById(r.rekod.drive_file_id);
    if (fail.isTrashed()) throw new Error('dalam trash');
    blob = fail.getBlob();
  } catch (e) { gagal_('TIDAK_DIJUMPAI', 'Fail tiada dalam Drive. Hubungi admin.'); }
  denganKunci_(function () { catatAudit_(konteks.pengguna.pengguna_id, 'buka_fail', r.tab, r.id, ''); });
  return { nama_fail: r.rekod.nama_fail, mime_type: r.rekod.mime_type, kandungan: Utilities.base64Encode(blob.getBytes()) };
}

function padamFail_(jenis, id, konteks) {
  const r = rekodFail_(jenis, id);
  pastikanPemilik_(konteks, r.rekod.uploaded_by);
  kemaskiniBaris_(r.tab, r.rekod._baris, { dipadam: true });   // soft delete: fail Drive kekal
  catatAudit_(konteks.pengguna.pengguna_id, 'padam', r.tab, r.id, '');
  return { dipadam: true };
}
function aksiPadamSijil_(data, konteks) { return padamFail_('sijil', teks_(data.sijil_id), konteks); }
function aksiPadamSurat_(data, konteks) { return padamFail_('surat', teks_(data.surat_id), konteks); }

// =====================================================================
// 8. FASA 5: PROFIL, STATISTIK, EKSPORT CSV (F-08, F-09, F-11)
// =====================================================================

// Semua penyertaan yang sah, dipasangkan dengan aktiviti dan murid yang masih wujud
function penglibatan_() {
  const aktiviti = petaIkut_(aktifSahaja_('aktiviti'), 'aktiviti_id');
  const murid = petaIkut_(bacaJadual_('murid'), 'murid_id');
  return aktifSahaja_('penyertaan')
    .filter(function (p) { return aktiviti[p.aktiviti_id] && murid[p.murid_id]; })
    .map(function (p) { // tahun dan kelas murid ikut masa penyertaan, bukan kelas terkini
      const m = murid[p.murid_id];
      return { p: p, a: aktiviti[p.aktiviti_id],
        m: p.kelas_murid ? Object.assign({}, m, { tahun: p.tahun_murid, kelas: p.kelas_murid }) : m };
    });
}

// { murid_id: { bil, tertinggi } }
function ringkasanMurid_() {
  const susunan = susunanPeringkat_();
  const hasil = {};
  penglibatan_().forEach(function (x) {
    const r = hasil[x.m.murid_id] || (hasil[x.m.murid_id] = { bil: 0, tertinggi: '' });
    r.bil++;
    if (susunan.indexOf(x.a.peringkat) > susunan.indexOf(r.tertinggi)) r.tertinggi = x.a.peringkat;
  });
  return hasil;
}

function aksiListMurid_() {
  const ringkas = ringkasanMurid_();
  const murid = bacaJadual_('murid').map(function (m) {
    const o = muridAwam_(m);
    const r = ringkas[m.murid_id];
    o.bil_penyertaan = r ? r.bil : 0;
    o.peringkat_tertinggi = r ? r.tertinggi : '';
    return o;
  });
  murid.sort(function (a, b) { return a.nama.localeCompare(b.nama); });
  return { murid: murid, peringkat: susunanPeringkat_() };
}

function aksiGetMuridProfil_(data, konteks) {
  const m = cariMurid_(teks_(data.murid_id));
  const susunan = susunanPeringkat_();
  const sijil = sijilIkutPenyertaan_(konteks);
  const surat = {};
  aktifSahaja_('surat_bskk').forEach(function (s) {
    (surat[s.aktiviti_id] = surat[s.aktiviti_id] || []).push(suratAwam_(s, konteks));
  });
  const senarai = penglibatan_().filter(function (x) { return x.m.murid_id === m.murid_id; }).map(function (x) {
    return { penyertaan_id: x.p.penyertaan_id, aktiviti_id: x.a.aktiviti_id, nama_aktiviti: x.a.nama_aktiviti,
      kategori: x.a.kategori, peringkat: x.a.peringkat, tarikh_mula: isoTarikh_(x.a.tarikh_mula),
      pencapaian: x.p.pencapaian, catatan: x.p.catatan, boleh_ubah: bolehUbah_(konteks, x.p.created_by),
      sijil: sijil[x.p.penyertaan_id] || [], surat: surat[x.a.aktiviti_id] || [] };
  });
  senarai.sort(function (a, b) { return b.tarikh_mula.localeCompare(a.tarikh_mula); });
  let tertinggi = '';
  const pecahan = susunan.map(function (nama) {
    const n = senarai.filter(function (s) { return s.peringkat === nama; }).length;
    if (n) tertinggi = nama;
    return { peringkat: nama, bilangan: n };
  });
  return { murid: muridAwam_(m), jumlah: senarai.length, peringkat_tertinggi: tertinggi, pecahan: pecahan, penyertaan: senarai };
}

// data: { tahun, kategori, tahun_murid }. Kosong = semua. Peraturan: PRD seksyen 5.
function kiraStatistik_(data) {
  const tahun = /^\d{4}$/.test(teks_(data.tahun)) ? Number(teks_(data.tahun)) : 0;
  const kategori = teks_(data.kategori);
  const tahunMurid = huraiTahun_(data.tahun_murid);
  const rekod = penglibatan_().filter(function (x) {
    return (!tahun || x.a.tahun === tahun) && (!kategori || x.a.kategori === kategori) && (!tahunMurid || x.m.tahun === tahunMurid);
  });
  const kira = function (senarai) {
    const unik = {};
    let pencapaian = 0;
    senarai.forEach(function (x) {
      unik[x.m.murid_id] = true;
      if (x.p.pencapaian !== PENCAPAIAN_WAJIB) pencapaian++;
    });
    return { murid: Object.keys(unik).length, penyertaan: senarai.length, pencapaian: pencapaian };
  };
  const peringkat = susunanPeringkat_().map(function (nama) {
    const o = kira(rekod.filter(function (x) { return x.a.peringkat === nama; }));
    o.peringkat = nama;
    return o;
  });
  const aktiviti = aktifSahaja_('aktiviti');
  const tahunAda = {};
  aktiviti.forEach(function (a) { if (a.tahun) tahunAda[a.tahun] = true; });
  tahunAda[getTetapan_('TAHUN_SEMASA')] = true;
  const muridAktif = bacaJadual_('murid').filter(function (m) { return m.status === 'Aktif' && (!tahunMurid || m.tahun === tahunMurid); });
  return {
    tahun: tahun || '', kategori: kategori, tahun_murid: tahunMurid || '',
    peringkat: peringkat, jumlah: kira(rekod),
    jumlah_murid: muridAktif.length,
    jumlah_aktiviti: aktiviti.filter(function (a) { return (!tahun || a.tahun === tahun) && (!kategori || a.kategori === kategori); }).length,
    senarai_tahun: Object.keys(tahunAda).filter(String).sort().reverse(),
    carta: kiraCarta_(rekod, muridAktif, kira)
  };
}

// Data untuk carta Dashboard dan Statistik. Hanya jumlah, tiada nama murid.
function kiraCarta_(rekod, muridAktif, kira) {
  const ikut = function (fn) { return rekod.filter(fn); };
  const jantina = [['Lelaki', 'L'], ['Perempuan', 'P'], ['Tidak dinyatakan', '']].map(function (j) {
    return { label: j[0], nilai: kira(ikut(function (x) { return (x.m.jantina || '') === j[1]; })).murid };
  });
  const peringkatJantina = susunanPeringkat_().map(function (nama) {
    const di = ikut(function (x) { return x.a.peringkat === nama; });
    return { label: nama,
      lelaki: kira(di.filter(function (x) { return x.m.jantina === 'L'; })).murid,
      perempuan: kira(di.filter(function (x) { return x.m.jantina === 'P'; })).murid };
  });
  const bulanan = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const kategori = {}, pencapaian = {}, kelas = {};
  rekod.forEach(function (x) {
    const bulan = Number(String(isoTarikh_(x.a.tarikh_mula)).substr(5, 2));
    if (bulan >= 1 && bulan <= 12) bulanan[bulan - 1]++;
    kategori[x.a.kategori] = (kategori[x.a.kategori] || 0) + 1;
    if (x.p.pencapaian !== PENCAPAIAN_WAJIB) pencapaian[x.p.pencapaian] = (pencapaian[x.p.pencapaian] || 0) + 1;
    const k = labelKelas_(x.m.tahun, x.m.kelas);
    kelas[k] = (kelas[k] || 0) + 1;
  });
  const senarai = function (peta, susunan) {
    const kunci = susunan.filter(function (k) { return peta[k]; })
      .concat(Object.keys(peta).filter(function (k) { return susunan.indexOf(k) < 0; }));
    return kunci.map(function (k) { return { label: k, nilai: peta[k] }; });
  };
  return {
    jantina: jantina,
    peringkat_jantina: peringkatJantina,
    bulanan: bulanan,
    kategori: senarai(kategori, senaraiAktif_('kategori')),
    pencapaian: senarai(pencapaian, senaraiAktif_('pencapaian')),
    tahun_murid: TAHUN_SENARAI.map(function (n) {
      return { label: n === 'PPKI' ? 'PPKI' : 'Tahun ' + n,
        terlibat: kira(ikut(function (x) { return x.m.tahun === n; })).murid,
        jumlah: muridAktif.filter(function (m) { return m.tahun === n; }).length };
    }),
    kelas: Object.keys(kelas).map(function (k) { return { label: k, nilai: kelas[k] }; })
      .sort(function (a, b) { return b.nilai - a.nilai || a.label.localeCompare(b.label); }).slice(0, 8)
  };
}

function aksiStatistik_(data) { return kiraStatistik_(data); }

// Sel CSV: petik jika perlu; neutralkan formula supaya selamat dibuka dalam Excel
function selCsv_(v) {
  let s = String(v === null || v === undefined ? '' : v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function binaCsv_(baris) {
  return '﻿' + baris.map(function (b) { return b.map(selCsv_).join(','); }).join('\r\n') + '\r\n';
}

// data: { jenis: 'murid' | 'statistik', tahun, kategori, tahun_murid }
function aksiEksportCsv_(data, konteks) {
  const jenis = teks_(data.jenis);
  const hariIni = formatTarikh_(new Date(), 'yyyyMMdd');
  let baris, nama;
  if (jenis === 'murid') {
    const susunan = susunanPeringkat_();
    const kira = {};
    penglibatan_().forEach(function (x) {
      const r = kira[x.m.murid_id] || (kira[x.m.murid_id] = { jumlah: 0, pencapaian: 0, per: {} });
      r.jumlah++;
      if (x.p.pencapaian !== PENCAPAIAN_WAJIB) r.pencapaian++;
      r.per[x.a.peringkat] = (r.per[x.a.peringkat] || 0) + 1;
    });
    baris = [['Nama', 'Tahun', 'Kelas', 'Status', 'Jumlah Penyertaan', 'Jumlah Pencapaian'].concat(susunan)];
    bacaJadual_('murid').sort(function (a, b) { return String(a.tahun).localeCompare(String(b.tahun)) || String(a.kelas).localeCompare(String(b.kelas)) || String(a.nama).localeCompare(String(b.nama)); })
      .forEach(function (m) {
        const r = kira[m.murid_id] || { jumlah: 0, pencapaian: 0, per: {} };
        baris.push([m.nama, m.tahun, m.kelas, m.status, r.jumlah, r.pencapaian]
          .concat(susunan.map(function (p) { return r.per[p] || 0; })));
      });
    nama = 'penglibatan_murid_' + hariIni + '.csv';
  } else if (jenis === 'statistik') {
    const s = kiraStatistik_(data);
    baris = [['Tahun', s.tahun || 'Semua'], ['Kategori', s.kategori || 'Semua'], ['Tahun murid', s.tahun_murid || 'Semua'], [],
      ['Peringkat', 'Murid Unik', 'Penyertaan', 'Pencapaian']];
    s.peringkat.forEach(function (p) { baris.push([p.peringkat, p.murid, p.penyertaan, p.pencapaian]); });
    baris.push(['Jumlah', s.jumlah.murid, s.jumlah.penyertaan, s.jumlah.pencapaian]);
    nama = 'statistik_' + (s.tahun || 'semua') + '_' + hariIni + '.csv';
  } else {
    gagal_('VALIDASI', 'Jenis eksport tidak sah.');
  }
  denganKunci_(function () { catatAudit_(konteks.pengguna.pengguna_id, 'eksport', jenis, '', ''); });
  return { nama_fail: nama, csv: binaCsv_(baris) };
}

// =====================================================================
// 9. FASA 7: LAPORAN EXCEL (susun atur sama seperti Excel pihak sekolah)
// =====================================================================
// Bahagian ini hanya menyediakan DATA. Fail .xlsx dijana dalam pelayar (index.html)
// supaya tiada kebenaran Drive tambahan diperlukan. Hanya nama dan kelas murid
// dihantar (tiada no. KP, jantina atau data lain).

const LAPORAN_PERINGKAT_ = ['Zon', 'Daerah', 'Negeri', 'Kebangsaan', 'Antarabangsa']; // peringkat Sekolah tiada dalam laporan
const LAPORAN_PERINGKAT_MURID_ = ['Daerah', 'Negeri', 'Kebangsaan', 'Antarabangsa'];  // lajur lembaran senarai murid
const LAPORAN_KATEGORI_ = [   // susunan lajur sama seperti Excel
  { kunci: 'Kelab & Persatuan', tajuk: 'KELAB & PERSATUAN' },
  { kunci: 'Sukan & Permainan', tajuk: 'SUKAN & PERMAINAN' },
  { kunci: 'Unit Beruniform', tajuk: 'PASUKAN BADAN BERUNIFORM' }
];
const LAPORAN_KEDUDUKAN_ = { 'Johan': 1, 'Naib Johan': 2, 'Tempat Ketiga': 3, 'Tempat Keempat': 4, 'Tempat Kelima': 5 };
const LAPORAN_LABEL_ = { 'Johan': 'JOHAN', 'Naib Johan': 'NAIB JOHAN', 'Tempat Ketiga': 'KETIGA',
  'Tempat Keempat': 'KEEMPAT', 'Tempat Kelima': 'KELIMA', 'Penyertaan sahaja': 'PENYERTAAN' };

// data: { tahun } (kosong = semua tahun). Hanya Admin.
function aksiDataLaporan_(data, konteks) {
  const tahun = /^\d{4}$/.test(teks_(data.tahun)) ? Number(teks_(data.tahun)) : 0;
  const turutan = LAPORAN_PERINGKAT_.slice().reverse();   // Antarabangsa dahulu, Zon akhir
  const kunciKategori = LAPORAN_KATEGORI_.map(function (k) { return k.kunci; });
  const rekod = penglibatan_().filter(function (x) {
    return turutan.indexOf(x.a.peringkat) >= 0 && (!tahun || x.a.tahun === tahun);
  }).sort(function (a, b) {
    return turutan.indexOf(a.a.peringkat) - turutan.indexOf(b.a.peringkat) ||
      String(a.a.nama_aktiviti).localeCompare(String(b.a.nama_aktiviti)) ||
      String(a.m.nama).localeCompare(String(b.m.nama));
  });

  const sifar = function (n) { const a = []; for (let i = 0; i < n; i++) a.push(0); return a; };
  const pelibatan = {}, pencapaian = {};
  LAPORAN_PERINGKAT_.forEach(function (p) {
    pelibatan[p] = sifar(kunciKategori.length);
    pencapaian[p] = kunciKategori.map(function () { return sifar(5); });
  });

  let luarKategori = 0, tanpaKedudukan = 0;
  const muridPeta = {}, murid = [];
  const senarai = rekod.map(function (x, i) {
    const k = kunciKategori.indexOf(x.a.kategori);
    if (k < 0) luarKategori++;
    else {
      pelibatan[x.a.peringkat][k]++;
      const kedudukan = LAPORAN_KEDUDUKAN_[x.p.pencapaian];
      if (kedudukan) pencapaian[x.a.peringkat][k][kedudukan - 1]++;
      else if (x.p.pencapaian !== PENCAPAIAN_WAJIB) tanpaKedudukan++;
    }
    const lm = LAPORAN_PERINGKAT_MURID_.indexOf(x.a.peringkat);
    if (lm >= 0) {
      let r = muridPeta[x.m.murid_id];
      if (!r) { r = muridPeta[x.m.murid_id] = { nama: x.m.nama, kelas: labelKelas_(x.m.tahun, x.m.kelas), peringkat: sifar(LAPORAN_PERINGKAT_MURID_.length) }; murid.push(r); }
      r.peringkat[lm] = 1;
    }
    return { bil: i + 1, program: x.a.nama_aktiviti, peringkat: x.a.peringkat, nama: x.m.nama, kelas: labelKelas_(x.m.tahun, x.m.kelas),
      pencapaian: LAPORAN_LABEL_[x.p.pencapaian] || String(x.p.pencapaian || '').toUpperCase() };
  });

  const tahunAda = {};
  aktifSahaja_('aktiviti').forEach(function (a) { if (a.tahun) tahunAda[a.tahun] = true; });
  tahunAda[getTetapan_('TAHUN_SEMASA')] = true;

  denganKunci_(function () {
    catatAudit_(konteks.pengguna.pengguna_id, 'eksport', 'laporan', '', 'tahun ' + (tahun || 'semua') + ', ' + senarai.length + ' baris');
  });
  return {
    nama_sekolah: getTetapan_('NAMA_SEKOLAH'), tahun: tahun || '', dijana: formatTarikh_(new Date(), 'yyyyMMdd'),
    peringkat: LAPORAN_PERINGKAT_, peringkat_murid: LAPORAN_PERINGKAT_MURID_,
    kategori: LAPORAN_KATEGORI_.map(function (k) { return k.tajuk; }),
    pelibatan: pelibatan, pencapaian: pencapaian,
    luar_kategori: luarKategori, tanpa_kedudukan: tanpaKedudukan,
    senarai: senarai, murid: murid,
    senarai_tahun: Object.keys(tahunAda).filter(String).sort().reverse()
  };
}
