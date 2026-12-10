'use strict';
/**
 * Mock ringkas perkhidmatan Google Apps Script (dalam memori) untuk menguji Code.gs di Node.
 * Bukan pengganti ujian sebenar pada Google, tetapi cukup untuk menguji logik, idempotency,
 * data demo, auth dan semakan role. Had mock disenaraikan di hujung fail.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const TZ_OFFSET_MS = 8 * 3600 * 1000; // Asia/Kuala_Lumpur = UTC+8 (tiada DST)

function pad(n, l) { return String(n).padStart(l || 2, '0'); }

function buatMock(opts) {
  opts = opts || {};
  const jam = { ofset: 0 };           // untuk memajukan masa dalam ujian
  const sekarang = () => Date.now() + jam.ofset;

  class FakeDate extends Date {
    constructor(...a) { if (a.length === 0) super(sekarang()); else super(...a); }
    static now() { return sekarang(); }
  }

  // ---------- Utilities ----------
  const Utilities = {
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    Charset: { UTF_8: 'UTF_8' },
    getUuid: () => crypto.randomUUID(),
    computeDigest(alg, data) {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
      return Array.from(crypto.createHash('sha256').update(buf).digest()).map(b => (b > 127 ? b - 256 : b));
    },
    formatDate(d, tz, corak) {
      const t = new Date(d.getTime() + TZ_OFFSET_MS);
      const m = { yyyy: t.getUTCFullYear(), MM: pad(t.getUTCMonth() + 1), dd: pad(t.getUTCDate()),
        HH: pad(t.getUTCHours()), mm: pad(t.getUTCMinutes()), ss: pad(t.getUTCSeconds()) };
      return corak.replace(/yyyy|MM|dd|HH|mm|ss/g, k => m[k]);
    },
    parseDate(teks, tz, corak) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(teks);
      if (!m) throw new Error('parseDate: format tidak disokong ' + teks);
      return new FakeDate(Date.UTC(+m[1], +m[2] - 1, +m[3]) - TZ_OFFSET_MS);
    },
    newBlob(data, mime, nama) { return buatBlob(Buffer.from(data, 'utf8'), mime, nama || ''); },
    base64Encode: (x) => Buffer.from(x).toString('base64'),
    base64Decode: (x) => Array.from(Buffer.from(x, 'base64')).map(b => (b > 127 ? b - 256 : b)),
    sleep() {}
  };

  function buatBlob(bytes, mime, nama) {
    return {
      _bytes: bytes, _mime: mime, _nama: nama,
      setName(n) { this._nama = n; return this; }, getName() { return this._nama; },
      getContentType() { return this._mime; }, getBytes() { return Array.from(this._bytes); },
      getDataAsString() { return this._bytes.toString('utf8'); }
    };
  }

  // ---------- Spreadsheet ----------
  const log = { dialog: [], formulaDitulis: [], logger: [] };

  class Range {
    constructor(sh, r, c, nr, nc) { this.sh = sh; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
    _fmt(i, j) { return this.sh._fmt[(this.c + j) + ''] || 'General'; }
    getValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) row.push(this.sh._get(this.r + i, this.c + j));
        out.push(row);
      }
      return out;
    }
    getValue() { return this.sh._get(this.r, this.c); }
    setValues(v) {
      if (v.length !== this.nr || (v[0] && v[0].length !== this.nc)) {
        throw new Error('setValues: dimensi tidak sepadan ' + v.length + 'x' + (v[0] && v[0].length) + ' vs ' + this.nr + 'x' + this.nc);
      }
      for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sh._set(this.r + i, this.c + j, v[i][j]);
      return this;
    }
    setValue(x) {
      for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sh._set(this.r + i, this.c + j, x);
      return this;
    }
    clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sh._del(this.r + i, this.c + j); return this; }
    setFontWeight(w) { this.sh._gaya.push({ jenis: 'weight', r: this.r, c: this.c, nilai: w }); return this; }
    setBackground(b) { this.sh._gaya.push({ jenis: 'bg', r: this.r, c: this.c, nilai: b }); return this; }
    setFontColor(b) { this.sh._gaya.push({ jenis: 'color', r: this.r, c: this.c, nilai: b }); return this; }
    setNumberFormat(f) { for (let j = 0; j < this.nc; j++) this.sh._fmt[(this.c + j) + ''] = f; return this; }
    setDataValidation(rule) {
      for (let j = 0; j < this.nc; j++) this.sh._validasi[(this.c + j) + ''] = rule;
      return this;
    }
  }

  class Sheet {
    constructor(ss, nama) {
      this.ss = ss; this._nama = nama; this._sel = new Map(); this._maxRows = 1000; this._maxCols = 26;
      this._fmt = {}; this._validasi = {}; this._gaya = []; this._beku = 0; this._lebar = {}; this._perlindungan = [];
    }
    getName() { return this._nama; }
    _k(r, c) { return r + ':' + c; }
    _get(r, c) { const x = this._sel.get(this._k(r, c)); return x === undefined ? '' : x.nilai; }
    _set(r, c, v) {
      if (r > this._maxRows || c > this._maxCols) throw new Error('Di luar had sheet ' + this._nama + ' (' + r + ',' + c + ')');
      let nilai = v;
      const format = this._fmt[c + ''] || 'General';
      if (typeof v === 'string' && format !== '@') {
        if (v.startsWith("'")) nilai = v.substring(1);                  // awalan ' = teks
        else if (v.startsWith('=')) { log.formulaDitulis.push({ sheet: this._nama, r, c, v }); nilai = '#FORMULA:' + v; }
      }
      if (v === null || v === undefined) nilai = '';
      if (nilai === '') this._sel.delete(this._k(r, c)); else this._sel.set(this._k(r, c), { nilai, format });
    }
    _del(r, c) { this._sel.delete(this._k(r, c)); }
    getLastRow() { let m = 0; for (const k of this._sel.keys()) m = Math.max(m, +k.split(':')[0]); return m; }
    getLastColumn() { let m = 0; for (const k of this._sel.keys()) m = Math.max(m, +k.split(':')[1]); return m; }
    getMaxRows() { return this._maxRows; }
    getMaxColumns() { return this._maxCols; }
    getRange(r, c, nr, nc) {
      if (typeof r !== 'number') throw new Error('Mock: hanya getRange(baris, lajur, ...) disokong');
      return new Range(this, r, c, nr || 1, nc || 1);
    }
    setFrozenRows(n) { this._beku = n; }
    setColumnWidth(c, w) { this._lebar[c] = w; }
    insertRowsAfter(after, n) { this._maxRows += n; }
    deleteRows(mula, n) {
      if (this._maxRows - n <= this._beku) throw new Error("You can't delete all the non-frozen rows on a sheet.");
      const baru = new Map();
      for (const [k, v] of this._sel) {
        const [r, c] = k.split(':').map(Number);
        if (r >= mula && r < mula + n) continue;
        baru.set(this._k(r > mula ? r - n : r, c), v);
      }
      this._sel = baru; this._maxRows -= n;
    }
    deleteRow(r) { this.deleteRows(r, 1); }
    getProtections() { return this._perlindungan.slice(); }
    protect() {
      const p = { warningOnly: false, setDescription(d) { this.desc = d; return this; }, setWarningOnly(w) { this.warningOnly = w; return this; } };
      this._perlindungan.push(p); return p;
    }
  }

  const spreadsheet = {
    _sheets: [], _tz: 'UTC',
    getId: () => 'SHEET-ID-1', getUrl: () => 'https://docs.google.com/spreadsheets/d/SHEET-ID-1/edit',
    getSheets() { return this._sheets.slice(); },
    getSheetByName(n) { return this._sheets.filter(s => s._nama === n)[0] || null; },
    insertSheet(n) { const s = new Sheet(this, n); this._sheets.push(s); return s; },
    deleteSheet(s) { this._sheets = this._sheets.filter(x => x !== s); },
    setSpreadsheetTimeZone(tz) { this._tz = tz; },
    getSpreadsheetTimeZone() { return this._tz; }
  };
  // Hamparan baharu bermula dengan satu tab lalai kosong
  spreadsheet._sheets.push(new Sheet(spreadsheet, opts.namaTabLalai || 'Sheet1'));

  const SpreadsheetApp = {
    getActiveSpreadsheet: () => spreadsheet,
    ProtectionType: { SHEET: 'SHEET', RANGE: 'RANGE' },
    newDataValidation() {
      const r = { senarai: null, benarkanTidakSah: true };
      const b = {
        requireValueInList(s) { r.senarai = s.slice(); return b; },
        setAllowInvalid(x) { r.benarkanTidakSah = x; return b; },
        build() { return r; }
      };
      return b;
    },
    getUi() {
      return { alert: (...a) => { log.dialog.push(a); return 'OK'; }, ButtonSet: { OK: 'OK' } };
    }
  };

  // ---------- Drive ----------
  const drive = { id: 0, folders: {}, files: {} };
  function nextId(p) { return p + (++drive.id).toString().padStart(5, '0'); }

  function buatFile(nama, bytes, mime, induk) {
    const f = {
      _id: nextId('FILE'), _nama: nama, _bytes: bytes, _mime: mime, _trashed: false, _induk: induk, _dibuat: new FakeDate(sekarang() + drive.id),
      getId() { return this._id; }, getName() { return this._nama; }, setName(n) { this._nama = n; return this; },
      isTrashed() { return this._trashed; }, setTrashed(t) { this._trashed = t; return this; },
      getSize() { return this._bytes.length; }, getDateCreated() { return this._dibuat; },
      getBlob() { return buatBlob(this._bytes, this._mime, this._nama); },
      getAs(mime2) {
        if (mime2 === 'application/pdf') return buatBlob(Buffer.from('%PDF-1.4\n% mock pdf dari ' + this._nama + '\n%%EOF'), 'application/pdf', this._nama + '.pdf');
        throw new Error('getAs tidak disokong');
      },
      makeCopy(nama2, folder) { return buatFile(nama2, this._bytes, this._mime, folder || this._induk); }
    };
    drive.files[f._id] = f;
    return f;
  }
  function buatFolder(nama, induk) {
    const f = {
      _id: nextId('FOLDER'), _nama: nama, _trashed: false, _induk: induk,
      getId() { return this._id; }, getName() { return this._nama; },
      isTrashed() { return this._trashed; }, setTrashed(t) { this._trashed = t; return this; },
      createFolder(n) { return buatFolder(n, this); },
      getFoldersByName(n) { return iter(Object.values(drive.folders).filter(x => x._induk === this && x._nama === n && !x._trashed)); },
      getFiles() { return iter(Object.values(drive.files).filter(x => x._induk === this && !x._trashed)); },
      createFile(blob) {
        if (!blob || !blob._bytes) throw new Error('createFile: perlukan blob');
        return buatFile(blob._nama, blob._bytes, blob._mime, this);
      }
    };
    drive.folders[f._id] = f;
    return f;
  }
  function iter(arr) { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; }

  const rootFolder = { _id: 'ROOT' };
  const DriveApp = {
    createFolder: (n) => buatFolder(n, rootFolder),
    getFolderById(id) { if (!drive.folders[id]) throw new Error('Tidak dijumpai: ' + id); return drive.folders[id]; },
    getFileById(id) {
      if (id === 'SHEET-ID-1') return buatFile('Kokurikulum DB', Buffer.from('sheet'), 'application/vnd.google-apps.spreadsheet', rootFolder);
      if (!drive.files[id]) throw new Error('Tidak dijumpai: ' + id);
      return drive.files[id];
    }
  };

  const DocumentApp = {
    create(nama) {
      if (opts.tiadaDocumentApp) throw new Error('DocumentApp tiada kebenaran');
      const f = buatFile(nama, Buffer.from('doc ' + nama), 'application/vnd.google-apps.document', rootFolder);
      return { getId: () => f._id, getBody: () => ({ appendParagraph: () => {} }), saveAndClose() {} };
    }
  };

  // ---------- Cache, Lock, Script, Content ----------
  const cacheData = new Map();
  const CacheService = {
    getScriptCache: () => ({
      get(k) { const x = cacheData.get(k); if (!x) return null; if (x.tamat <= sekarang()) { cacheData.delete(k); return null; } return x.v; },
      put(k, v, saat) { cacheData.set(k, { v: String(v), tamat: sekarang() + (saat || 600) * 1000 }); },
      remove(k) { cacheData.delete(k); }
    })
  };

  const kunciStat = { dipegang: false, jumlahAmbil: 0, bersarangCuba: 0 };
  const LockService = {
    getScriptLock: () => ({
      waitLock() {
        if (kunciStat.dipegang) { kunciStat.bersarangCuba++; throw new Error('Mock: waitLock semasa kunci sudah dipegang (bersarang atau serentak)'); }
        kunciStat.dipegang = true; kunciStat.jumlahAmbil++;
      },
      releaseLock() { kunciStat.dipegang = false; },
      hasLock: () => kunciStat.dipegang
    })
  };

  const pemicu = [];
  const ScriptApp = {
    WeekDay: { SUNDAY: 'SUNDAY' },
    getProjectTriggers: () => pemicu.map(p => ({ getHandlerFunction: () => p.fn })),
    newTrigger(fn) {
      const p = { fn };
      const b = { timeBased: () => b, onWeekDay: (d) => { p.hari = d; return b; }, atHour: (h) => { p.jam = h; return b; }, inTimezone: (z) => { p.tz = z; return b; },
        create() { pemicu.push(p); return p; } };
      return b;
    }
  };

  const ContentService = {
    MimeType: { JSON: 'JSON', TEXT: 'TEXT' },
    createTextOutput(t) { return { _teks: t, setMimeType(m) { this._mime = m; return this; }, getContent() { return this._teks; } }; }
  };

  const Logger = { log: (...a) => { log.logger.push(a.join(' ')); } };

  // ---------- Konteks vm ----------
  const sandbox = {
    Utilities, SpreadsheetApp, DriveApp, DocumentApp, CacheService, LockService, ScriptApp, ContentService, Logger,
    Date: FakeDate, JSON, Math, Object, Array, String, Number, Boolean, Error, parseInt, parseFloat, isNaN, RegExp, Map, Set, console
  };
  const ctx = vm.createContext(sandbox);
  const kod = fs.readFileSync(opts.kodPath || path.join(__dirname, '..', 'Code.gs'), 'utf8');
  vm.runInContext(kod, ctx, { filename: 'Code.gs' });

  const run = (ekspresi) => vm.runInContext(ekspresi, ctx);

  // Panggil doPost seperti Apps Script
  function api(action, data, token) {
    const res = run('doPost(' + JSON.stringify({ postData: { contents: JSON.stringify({ action, token, data }) } }) + ')');
    return JSON.parse(res.getContent());
  }
  function apiMentah(teks) {
    const res = run('doPost(' + JSON.stringify({ postData: { contents: teks } }) + ')');
    return JSON.parse(res.getContent());
  }

  return {
    ctx, run, api, apiMentah, spreadsheet, drive, log, kunciStat, cacheData, pemicu, jam,
    sheet: (n) => spreadsheet.getSheetByName(n),
    // baca tab sebagai objek (guna fungsi Code.gs sendiri)
    jadual: (n) => run('bacaJadual_(' + JSON.stringify(n) + ')'),
    tetapan: (k) => run('getTetapan_(' + JSON.stringify(k) + ')')
  };
}

module.exports = { buatMock };

/* HAD MOCK (sengaja tidak dimodelkan):
 * - Kependaman, kuota dan had masa Apps Script; kebenaran/OAuth.
 * - Pertindihan serentak sebenar (kunci hanya mengesan waitLock bersarang).
 * - Pemformatan Sheets sebenar: penukaran automatik nombor/tarikh/boolean semasa setValues,
 *   dan kelakuan data validation dalam UI.
 * - DocumentApp sebenar (mock hanya pulangkan blob PDF palsu); laluan fallback pdfRingkas_ diuji berasingan.
 */
