/**
 * KODE.GS — Backend input, tampil data, dan bukti transfer order JOSSVIT
 *
 * Cara pakai:
 * 1. Buka spreadsheet tujuan > Extensions > Apps Script, paste kode ini.
 * 2. (Opsional) Isi SPREADSHEET_ID jika script TIDAK dibuat dari dalam spreadsheet.
 * 3. Ubah SHEET_NAME sesuai nama sheet tujuan.
 * 4. PENTING (sekali saja, karena sekarang memakai Google Drive):
 *    pilih fungsi "authorize" di dropdown editor > klik Run > Review permissions > Allow.
 *    (Fungsi yang namanya berakhiran "_" disembunyikan dari dropdown, makanya namanya tanpa "_".)
 * 5. Deploy > New deployment > Web app (atau Manage deployments > Edit > New version)
 *    - Execute as : Me
 *    - Who has access : Anyone
 * 6. Salin URL Web App (berakhiran /exec) ke index.html.
 *
 * Endpoint:
 *  - GET  ?action=ping                          -> tes koneksi
 *  - GET  ?action=list&page=1&pageSize=50
 *         &q=kata&from=yyyy-mm-dd&to=yyyy-mm-dd  -> data terbaru lebih dulu, per halaman
 *  - GET  ?action=photo&id=FILE_ID               -> ambil foto bukti (base64) untuk ditampilkan
 *  - GET  ?action=dump&cols=A|B&start=2&limit=2000 -> ambil beberapa kolom saja (untuk indeks pencarian lokal)
 *  - GET  ?action=row&row=N                      -> ambil satu baris lengkap (detail order)
 *  - POST {action:'upload', ...}                 -> upload 1 foto bukti ke Drive
 *  - POST {rows:[...]}                           -> tambah order
 */

const SPREADSHEET_ID = "1gHWZC7SvrAjoITGqG0maC8TwPSsbmTXikrWOV3TUMnE"; // kosongkan jika script terikat (bound) ke spreadsheet
const SHEET_NAME = "DATA ORDER"; // nama sheet tujuan (dibuat otomatis jika belum ada)
const TIMEZONE = "Asia/Jakarta";

const PHOTO_ROOT_NAME = "BUKTI ORDER JOSSVIT"; // nama folder utama di Drive (dibuat otomatis)
const MAX_PHOTO_BASE64 = 6 * 1024 * 1024; // batas ukuran foto (setelah dikompres di browser jauh di bawah ini)

const HEADERS = [
  "TANGGAL",
  "SUMBER IKLAN",
  "NAMA",
  "NO.HP",
  "PROVINSI",
  "KOTA",
  "KECAMATAN",
  "ALAMAT",
  "NAMA PRODUK",
  "KODE POS",
  "JV100",
  "JV200",
  "NX30",
  "NX60",
  "XF30",
  "XF60",
  "HARGA PRODUK",
  "ONGKIR",
  "POT. ONGKIR",
  "TOTAL PEMBAYARAN",
  "METODE PEMBAYARAN",
  "EKSPEDISI",
  "PLATFORM",
  "NAMA CS/CRM",
  "DIVISI",
  "KET CUST",
  "BUKTI",
];

// Kolom yang harus tersimpan sebagai teks (agar angka 0 di depan / format tidak berubah)
const TEXT_COLS = ["NO.HP", "KODE POS"];
// Kolom angka (disimpan sebagai angka persis seperti input)
const NUM_COLS = [
  "JV100",
  "JV200",
  "NX30",
  "NX60",
  "XF30",
  "XF60",
  "HARGA PRODUK",
  "ONGKIR",
  "POT. ONGKIR",
  "TOTAL PEMBAYARAN",
];

// Kolom yang ikut dicari saat memakai kotak "Cari"
const SEARCH_FIRST_COLS = 7; // kolom A..G (tanggal s/d kecamatan)
const SEARCH_CS_COL = HEADERS.indexOf("NAMA CS/CRM") + 1; // + nama CS

const MAX_PAGE_SIZE = 200;

/** Jalankan SEKALI dari editor untuk memberi izin akses Drive. */
function authorize() {
  DriveApp.getRootFolder();
  getSheet_();
  Logger.log("Izin OK. Sekarang deploy versi baru.");
}

function getSheet_() {
  const ss = SPREADSHEET_ID
    ? SpreadsheetApp.openById(SPREADSHEET_ID)
    : SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);

  // Pastikan jumlah kolom cukup (kolom BUKTI = kolom ke-27)
  if (sh.getMaxColumns() < HEADERS.length) {
    sh.insertColumnsAfter(
      sh.getMaxColumns(),
      HEADERS.length - sh.getMaxColumns(),
    );
  }

  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, HEADERS.length)
      .setValues([HEADERS])
      .setFontWeight("bold");
    sh.setFrozenRows(1);
  } else {
    // Sheet lama: tambahkan header BUKTI otomatis bila belum ada
    const hc = sh.getRange(1, HEADERS.length);
    if (!hc.getValue())
      hc.setValue(HEADERS[HEADERS.length - 1]).setFontWeight("bold");
  }
  return sh;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

// ===================== GET =====================
function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    if (p.action === "list") return json_(listRows_(p));
    if (p.action === "photo") return json_(getPhoto_(p.id));
    if (p.action === "dump") return json_(dumpCols_(p));
    if (p.action === "row") return json_(getRow_(p));

    const sh = getSheet_();
    return json_({
      ok: true,
      message: 'Terhubung ke sheet "' + sh.getName() + '"',
      lastRow: sh.getLastRow(),
    });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

/**
 * Ambil data per halaman, terbaru (baris paling bawah) tampil lebih dulu.
 * Tanpa filter  : hanya membaca satu halaman saja -> cepat berapa pun jumlah barisnya.
 * Dengan filter : hanya membaca kolom pencarian, lalu mengambil baris halaman terpilih.
 */
function listRows_(p) {
  const sh = getSheet_();
  const last = sh.getLastRow();
  const n = last - 1; // jumlah baris data (tanpa header)

  let pageSize = parseInt(p.pageSize, 10) || 50;
  pageSize = Math.max(5, Math.min(MAX_PAGE_SIZE, pageSize));
  let page = Math.max(1, parseInt(p.page, 10) || 1);

  const q = String(p.q || "")
    .trim()
    .toLowerCase();
  const qDigits = q.replace(/\D/g, "");
  const from = String(p.from || "").trim(); // yyyy-mm-dd
  const to = String(p.to || "").trim(); // yyyy-mm-dd
  const filtered = !!(q || from || to);

  if (n <= 0) {
    return {
      ok: true,
      headers: HEADERS,
      rows: [],
      total: 0,
      page: 1,
      pageSize: pageSize,
      pages: 1,
      filtered: filtered,
    };
  }

  let rowNums = []; // nomor baris sheet untuk halaman ini (terbaru dulu)
  let total;

  if (!filtered) {
    total = n;
    const pages0 = Math.max(1, Math.ceil(total / pageSize));
    page = Math.min(page, pages0);
    const endRow = last - (page - 1) * pageSize;
    const startRow = Math.max(2, endRow - pageSize + 1);
    for (let r = endRow; r >= startRow; r--) rowNums.push(r);
  } else {
    // Baca hanya kolom pencarian
    const a = sh.getRange(2, 1, n, SEARCH_FIRST_COLS).getValues();
    const cs = sh.getRange(2, SEARCH_CS_COL, n, 1).getValues();

    const matches = [];
    for (let i = n - 1; i >= 0; i--) {
      // dari bawah (terbaru)
      const row = a[i];

      if (from || to) {
        const d = toDate_(row[0]);
        if (!d) continue;
        const ds = Utilities.formatDate(d, TIMEZONE, "yyyy-MM-dd");
        if (from && ds < from) continue;
        if (to && ds > to) continue;
      }

      if (q) {
        let hit = false;
        for (let c = 1; c < SEARCH_FIRST_COLS && !hit; c++) {
          const cell = String(row[c] === null ? "" : row[c]).toLowerCase();
          if (cell.indexOf(q) > -1) {
            hit = true;
          } else if (c === 3 && qDigits.length >= 3) {
            // cocokkan nomor HP tanpa memedulikan awalan 0 / 62 / +62
            const phone = cell.replace(/\D/g, "");
            const tail = qDigits.replace(/^(62|0)/, "");
            if (tail.length >= 3 && phone.indexOf(tail) > -1) hit = true;
          }
        }
        if (!hit && String(cs[i][0]).toLowerCase().indexOf(q) > -1) hit = true;
        if (!hit) continue;
      }

      matches.push(i + 2); // nomor baris sheet
    }

    total = matches.length;
    const pages1 = Math.max(1, Math.ceil(total / pageSize));
    page = Math.min(page, pages1);
    rowNums = matches.slice((page - 1) * pageSize, page * pageSize);
  }

  const pages = Math.max(1, Math.ceil(total / pageSize));
  const out = readRows_(sh, rowNums);
  return {
    ok: true,
    headers: HEADERS,
    rows: out,
    total: total,
    page: page,
    pageSize: pageSize,
    pages: pages,
    filtered: filtered,
  };
}

// Baca baris-baris tertentu; baris yang berurutan dibaca dalam satu panggilan
function readRows_(sh, rowNums) {
  const result = [];
  let i = 0;
  while (i < rowNums.length) {
    // rowNums menurun (terbaru dulu): cari rentang berurutan
    let j = i;
    while (j + 1 < rowNums.length && rowNums[j + 1] === rowNums[j] - 1) j++;
    const top = rowNums[j]; // baris terkecil dalam rentang
    const count = j - i + 1;
    const vals = sh.getRange(top, 1, count, HEADERS.length).getValues();
    for (let k = vals.length - 1; k >= 0; k--) {
      // balik agar terbaru dulu
      result.push({ row: top + k, v: vals[k].map(fmtCell_) });
    }
    i = j + 1;
  }
  return result;
}

function fmtCell_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TIMEZONE, "dd/MM/yyyy");
  return v === null || v === undefined ? "" : v;
}

// Terima Date, "dd/MM/yyyy", atau "yyyy-MM-dd"
function toDate_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  const s = String(v || "").trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return null;
}

// ===================== INDEKS LOKAL: AMBIL KOLOM TERTENTU =====================
/**
 * Ambil hanya kolom yang diminta untuk rentang baris tertentu.
 * Semakin sedikit kolom -> semakin cepat. Kolom yang bersebelahan dibaca dalam satu panggilan.
 * Hasil berbentuk per-kolom: { "NAMA": [..], "NO.HP": [..] } mulai dari baris "start".
 */
function dumpCols_(p) {
  const sh = getSheet_();
  const last = sh.getLastRow();

  const seen = {};
  const names = String(p.cols || "")
    .split("|")
    .map(function (x) {
      return x.trim();
    })
    .filter(function (x) {
      if (!x || seen[x]) return false;
      seen[x] = true;
      return true;
    });
  if (!names.length) return { ok: false, error: "Kolom belum dipilih." };

  const items = names.map(function (n) {
    return { n: n, c: HEADERS.indexOf(n) + 1 };
  });
  for (let i = 0; i < items.length; i++) {
    if (items[i].c < 1)
      return { ok: false, error: "Kolom tidak dikenal: " + items[i].n };
  }

  const start = Math.max(2, parseInt(p.start, 10) || 2);
  const limit = Math.min(5000, Math.max(1, parseInt(p.limit, 10) || 2000));
  const end = Math.min(last, start + limit - 1);

  const data = {};
  names.forEach(function (n) {
    data[n] = [];
  });

  if (end >= start) {
    const count = end - start + 1;
    items.sort(function (a, b) {
      return a.c - b.c;
    });
    let i = 0;
    while (i < items.length) {
      let j = i;
      while (j + 1 < items.length && items[j + 1].c === items[j].c + 1) j++;
      const block = sh
        .getRange(start, items[i].c, count, j - i + 1)
        .getValues();
      for (let k = i; k <= j; k++) {
        const off = k - i;
        data[items[k].n] = block.map(function (r) {
          return fmtCell_(r[off]);
        });
      }
      i = j + 1;
    }
  }
  return { ok: true, last: last, start: start, data: data };
}

// Satu baris lengkap (untuk tampilan detail)
function getRow_(p) {
  const sh = getSheet_();
  const r = parseInt(p.row, 10);
  if (!(r >= 2 && r <= sh.getLastRow()))
    return { ok: false, error: "Baris tidak valid." };
  const values = sh
    .getRange(r, 1, 1, HEADERS.length)
    .getValues()[0]
    .map(fmtCell_);
  return { ok: true, row: r, headers: HEADERS, values: values };
}

// ===================== FOTO BUKTI (Google Drive) =====================
function getPhotoRoot_() {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty("PHOTO_ROOT_ID");
  if (savedId) {
    try {
      const f = DriveApp.getFolderById(savedId);
      if (!f.isTrashed()) return f;
    } catch (e) {
      /* folder hilang, buat ulang */
    }
  }
  const it = DriveApp.getFoldersByName(PHOTO_ROOT_NAME);
  const root = it.hasNext()
    ? it.next()
    : DriveApp.createFolder(PHOTO_ROOT_NAME);
  props.setProperty("PHOTO_ROOT_ID", root.getId());
  return root;
}

function getMonthFolder_(root, tanggal) {
  const m = String(tanggal || "").match(/^(\d{4})-(\d{2})/);
  const name = m
    ? m[1] + "-" + m[2]
    : Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM");
  const it = root.getFoldersByName(name);
  return it.hasNext() ? it.next() : root.createFolder(name);
}

function safeName_(s) {
  return String(s || "")
    .replace(/[^\w\-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 60);
}

// Simpan 1 foto ke Drive, kembalikan id & url
function uploadPhoto_(b) {
  const data = String(b.data || "");
  if (!data) return { ok: false, error: "Data foto kosong." };
  if (data.length > MAX_PHOTO_BASE64)
    return { ok: false, error: "Ukuran foto terlalu besar." };
  const mime = String(b.mime || "image/jpeg");
  if (mime.indexOf("image/") !== 0)
    return { ok: false, error: "File harus berupa gambar." };

  const root = getPhotoRoot_();
  const folder = getMonthFolder_(root, b.tanggal);
  const tgl =
    String(b.tanggal || "").replace(/-/g, "") ||
    Utilities.formatDate(new Date(), TIMEZONE, "yyyyMMdd");
  const base =
    [tgl, safeName_(b.nama), safeName_(b.hp)].filter(String).join("_") ||
    "bukti";
  const ext = mime === "image/png" ? "png" : "jpg";
  const blob = Utilities.newBlob(
    Utilities.base64Decode(data),
    mime,
    base + "." + ext,
  );
  const file = folder.createFile(blob);
  return {
    ok: true,
    id: file.getId(),
    url: "https://drive.google.com/file/d/" + file.getId() + "/view",
  };
}

// Ambil foto (hanya yang berada di dalam folder BUKTI ORDER JOSSVIT)
function getPhoto_(id) {
  id = String(id || "").trim();
  if (!/^[\w-]{10,}$/.test(id))
    return { ok: false, error: "ID foto tidak valid." };
  const root = getPhotoRoot_();
  const file = DriveApp.getFileById(id);
  const parents = file.getParents();
  let allowed = false;
  if (parents.hasNext()) {
    const monthFolder = parents.next();
    const gp = monthFolder.getParents();
    if (gp.hasNext() && gp.next().getId() === root.getId()) allowed = true;
  }
  if (!allowed)
    return { ok: false, error: "File tidak ditemukan di folder bukti." };
  return {
    ok: true,
    mime: file.getMimeType(),
    data: Utilities.base64Encode(file.getBlob().getBytes()),
    url: "https://drive.google.com/file/d/" + id + "/view",
  };
}

// ===================== POST =====================
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.action === "upload") return json_(uploadPhoto_(body));
    return json_(addRows_(body));
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function addRows_(body) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);

    const orders = body.rows || [];
    if (!orders.length) return { ok: false, error: "Tidak ada data." };

    const sh = getSheet_();
    const startRow = sh.getLastRow() + 1;

    const values = orders.map(function (o) {
      return HEADERS.map(function (h) {
        let v = o[h];
        if (h === "TANGGAL") return parseDate_(v);
        if (NUM_COLS.indexOf(h) > -1) {
          const n = Number(
            String(v === undefined || v === null ? "" : v).replace(
              /[^\d.-]/g,
              "",
            ),
          );
          return isNaN(n) ? 0 : n;
        }
        return v === undefined || v === null ? "" : String(v);
      });
    });

    // Format kolom teks SEBELUM menulis agar tidak diubah otomatis oleh Sheets
    TEXT_COLS.forEach(function (c) {
      const idx = HEADERS.indexOf(c) + 1;
      sh.getRange(startRow, idx, values.length, 1).setNumberFormat("@");
    });
    sh.getRange(startRow, 1, values.length, 1).setNumberFormat("dd/MM/yyyy");

    sh.getRange(startRow, 1, values.length, HEADERS.length).setValues(values);

    return { ok: true, added: values.length, startRow: startRow };
  } catch (err) {
    return { ok: false, error: String(err) };
  } finally {
    try {
      lock.releaseLock();
    } catch (x) {}
  }
}

function parseDate_(v) {
  // Format dari index.html: yyyy-mm-dd
  const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date();
}
