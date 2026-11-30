/**
 * KODE.GS — CS Order: backend input, data, bukti transfer, dan LOGIN (opsional)
 *
 * LOGIN NONAKTIF secara bawaan (AUTH_ENABLED = false): semua fitur berjalan tanpa login.
 * Untuk mengaktifkan login: ubah AUTH_ENABLED menjadi true (dan LOGIN_ENABLED di index.html),
 * lalu ikuti langkah PASANG di bawah. Bagian login di bawah ini diabaikan selama nonaktif.
 *
 * ============================ PASANG (SEKALI) ============================
 * 1. Buka spreadsheet tujuan > Extensions > Apps Script, paste kode ini.
 * 2. Isi SPREADSHEET_ID (data order) dan AUTH_SPREADSHEET_ID (spreadsheet PRIVAT
 *    khusus pengguna & log, hanya boleh dibuka oleh Anda).
 * 3. Pilih fungsi "authorize" di dropdown > Run > Allow (izin Drive & Spreadsheet).
 * 4. Buat akun admin utama TANPA menulis sandi di kode:
 *      Project Settings (ikon roda gigi) > Script properties > Add script property:
 *        OWNER_USERNAME  = username (huruf kecil, mis. "tri")
 *        OWNER_NAME      = nama yang tampil & tercatat di kolom NAMA CS/CRM
 *        OWNER_PASSWORD  = sandi SEMENTARA (min. 8 karakter)
 *      lalu pilih fungsi "setupOwner" > Run. Sandi sementara otomatis dihapus dari
 *      properti. Saat login pertama Anda WAJIB mengganti sandi.
 * 5. Deploy > New deployment > Web app (atau Manage deployments > Edit > New version)
 *      Execute as : Me      Who has access : Anyone
 *    (akses "Anyone" aman karena SEMUA data & aksi kini wajib token login)
 *
 * ============================ KELOLA AKUN (sementara) ============================
 * Sampai menu Pengguna tersedia, akun dikelola dari editor lewat Script properties:
 *   Tambah staf : NEW_USERNAME, NEW_NAME, NEW_ROLE (user / admin), NEW_DIVISI (CS / CRM),
 *                 NEW_PASSWORD (sementara)  > Run "createUser"
 *   Reset sandi : RESET_USERNAME, RESET_PASSWORD (sementara)  > Run "resetPassword"
 * Properti sandi dihapus otomatis setelah dipakai. Jangan hapus properti PEPPER dan
 * TOKEN_SECRET (dibuat otomatis); kalau terhapus, semua sandi harus direset.
 *
 * Semua permintaan memakai POST dengan body JSON: { action, token, ...parameter }.
 * Hanya "login" dan "ping" yang boleh tanpa token.
 */

// ===================== KONFIGURASI =====================
const SPREADSHEET_ID = ""; // spreadsheet data order (kosongkan jika script terikat)
const SHEET_NAME = "DATA ORDER"; // sheet order (dibuat otomatis jika belum ada)
const TIMEZONE = "Asia/Jakarta";

const AUTH_ENABLED = false; // true = wajib login (butuh spreadsheet pengguna & langkah setupOwner)
const AUTH_SPREADSHEET_ID = ""; // spreadsheet PRIVAT: pengguna & log
const USERS_SHEET = "USERS";
const LOG_SHEET = "LOG";

const SESSION_DAYS = 7; // lama sesi login
const MIN_PASSWORD_LEN = 8;
const MAX_FAILED = 5; // batas salah sandi berturut-turut
const LOCK_MINUTES = 15; // lama terkunci setelah melewati batas
const HASH_ROUNDS = 300; // putaran hash sandi (naikkan jika login masih terasa cepat)

const PHOTO_ROOT_NAME = "BUKTI ORDER JOSSVIT"; // folder utama foto di Drive (dibuat otomatis)
const MAX_PHOTO_BASE64 = 6 * 1024 * 1024;
const MAX_ROWS_PER_REQUEST = 200;
const MAX_FIELD_LEN = 1000;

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

const USER_HEADERS = [
  "ID",
  "USERNAME",
  "NAMA",
  "ROLE",
  "DIVISI",
  "STATUS",
  "PASS_HASH",
  "SALT",
  "MUST_CHANGE",
  "TOKEN_VERSION",
  "CREATED_AT",
  "CREATED_BY",
  "LAST_LOGIN",
  "LOGIN_COUNT",
  "LAST_DEVICE",
  "FAILED_COUNT",
  "PASS_CHANGED_AT",
];
const LOG_HEADERS = [
  "WAKTU",
  "USER_ID",
  "USERNAME",
  "NAMA",
  "AKSI",
  "DETAIL",
  "PERANGKAT",
];

/** Jalankan SEKALI dari editor untuk memberi izin akses dan menyiapkan sheet pengguna. */
function authorize() {
  DriveApp.getRootFolder();
  PropertiesService.getScriptProperties().deleteProperty("SHEET_READY"); // paksa pengecekan sheet sekali lagi
  getSheet_();
  if (AUTH_ENABLED) {
    ensureAuthSheets_();
    ensureSecrets_();
    Logger.log(
      "Izin OK. Lanjut: isi Script properties OWNER_*, jalankan setupOwner, lalu deploy versi baru.",
    );
  } else {
    Logger.log(
      "Izin OK. Sekarang deploy versi baru (Deploy > Manage deployments > Edit > New version).",
    );
  }
}

// ===================== UTIL UMUM =====================
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

// Tambahkan lama proses di server (ms) ke respons, untuk melihat di mana waktu terpakai
function withMs_(obj, t0) {
  obj.ms = Date.now() - t0;
  return obj;
}

function nowStr_() {
  return Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd HH:mm:ss");
}

function getSecret_(name) {
  const props = PropertiesService.getScriptProperties();
  let v = props.getProperty(name);
  if (!v) {
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      v = props.getProperty(name);
      if (!v) {
        v = Utilities.getUuid() + Utilities.getUuid();
        props.setProperty(name, v);
      }
    } finally {
      try {
        lock.releaseLock();
      } catch (x) {}
    }
  }
  return v;
}

function ensureSecrets_() {
  getSecret_("PEPPER");
  getSecret_("TOKEN_SECRET");
}

function bytesToHex_(bytes) {
  return bytes
    .map(function (b) {
      const v = (b < 0 ? b + 256 : b).toString(16);
      return v.length < 2 ? "0" + v : v;
    })
    .join("");
}

function safeEqual_(a, b) {
  a = String(a);
  b = String(b);
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ===================== SHEET ORDER =====================
function sheetFlag_() {
  return "1|" + SPREADSHEET_ID + "|" + SHEET_NAME;
}

// Jalur cepat: hanya membuka spreadsheet & sheet. Pengecekan kolom/header dilakukan SEKALI
// (ditandai di Script properties), bukan di setiap permintaan.
function getSheet_() {
  const ss = SPREADSHEET_ID
    ? SpreadsheetApp.openById(SPREADSHEET_ID)
    : SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  let created = false;
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    created = true;
  }

  const props = PropertiesService.getScriptProperties();
  if (created || props.getProperty("SHEET_READY") !== sheetFlag_()) {
    prepareSheet_(sh);
    props.setProperty("SHEET_READY", sheetFlag_());
  }
  return sh;
}

function prepareSheet_(sh) {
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
    const hc = sh.getRange(1, HEADERS.length);
    if (!hc.getValue())
      hc.setValue(HEADERS[HEADERS.length - 1]).setFontWeight("bold");
  }
}

// ===================== SHEET PENGGUNA & LOG (PRIVAT) =====================
function getAuthSS_() {
  return SpreadsheetApp.openById(AUTH_SPREADSHEET_ID);
}

function ensureAuthSheets_() {
  const ss = getAuthSS_();
  [
    [USERS_SHEET, USER_HEADERS],
    [LOG_SHEET, LOG_HEADERS],
  ].forEach(function (x) {
    let sh = ss.getSheetByName(x[0]);
    if (!sh) sh = ss.insertSheet(x[0]);
    if (sh.getMaxColumns() < x[1].length) {
      sh.insertColumnsAfter(
        sh.getMaxColumns(),
        x[1].length - sh.getMaxColumns(),
      );
    }
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, x[1].length).setValues([x[1]]).setFontWeight("bold");
      sh.setFrozenRows(1);
    }
  });
}

function getUsersSheet_() {
  const ss = getAuthSS_();
  let sh = ss.getSheetByName(USERS_SHEET);
  if (!sh) {
    ensureAuthSheets_();
    sh = ss.getSheetByName(USERS_SHEET);
  }
  return sh;
}

// Daftar pengguna (di-cache singkat; cache dihapus setiap ada perubahan)
function getUsers_(fresh) {
  const cache = CacheService.getScriptCache();
  if (!fresh) {
    const c = cache.get("users_v1");
    if (c) {
      try {
        return JSON.parse(c);
      } catch (e) {}
    }
  }
  const sh = getUsersSheet_();
  const last = sh.getLastRow();
  const out = [];
  if (last >= 2) {
    const vals = sh.getRange(2, 1, last - 1, USER_HEADERS.length).getValues();
    vals.forEach(function (r, i) {
      const u = { _row: i + 2 };
      USER_HEADERS.forEach(function (h, k) {
        u[h] = r[k];
      });
      if (!u.ID) return;
      u.TOKEN_VERSION = Number(u.TOKEN_VERSION) || 0;
      u.LOGIN_COUNT = Number(u.LOGIN_COUNT) || 0;
      u.FAILED_COUNT = Number(u.FAILED_COUNT) || 0;
      out.push(u);
    });
  }
  try {
    cache.put("users_v1", JSON.stringify(out), 600);
  } catch (e) {}
  return out;
}

// Ubah satu pengguna di dalam kunci: mutator(u) mengembalikan teks error atau null
function modifyUser_(id, mutator) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const u = getUsers_(true).filter(function (x) {
      return x.ID === id;
    })[0];
    if (!u) return { ok: false, error: "Pengguna tidak ditemukan." };
    const err = mutator(u);
    if (err) return { ok: false, error: err };
    const sh = getUsersSheet_();
    sh.getRange(u._row, 1, 1, USER_HEADERS.length).setValues([
      USER_HEADERS.map(function (h) {
        return u[h];
      }),
    ]);
    CacheService.getScriptCache().remove("users_v1");
    return { ok: true, user: u };
  } finally {
    try {
      lock.releaseLock();
    } catch (x) {}
  }
}

function publicUser_(u) {
  return {
    id: u.ID,
    username: u.USERNAME,
    nama: u.NAMA,
    role: u.ROLE,
    divisi: u.DIVISI,
    mustChange: u.MUST_CHANGE === "YA",
  };
}

function addUser_(o) {
  const username = String(o.username || "")
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) {
    throw new Error(
      "Username 3-30 karakter: huruf kecil, angka, titik, strip, atau underscore.",
    );
  }
  const nama = String(o.nama || "").trim();
  if (!nama) throw new Error("Nama wajib diisi.");
  const role = String(o.role || "")
    .trim()
    .toLowerCase();
  if (["owner", "admin", "user"].indexOf(role) < 0)
    throw new Error("Peran harus owner, admin, atau user.");
  let divisi = String(o.divisi || "")
    .trim()
    .toUpperCase();
  if (role === "user" && ["CS", "CRM"].indexOf(divisi) < 0)
    throw new Error("Divisi user harus CS atau CRM.");
  if (!divisi) divisi = "ADMIN";
  const pw = String(o.password || "");
  if (pw.length < MIN_PASSWORD_LEN)
    throw new Error("Sandi minimal " + MIN_PASSWORD_LEN + " karakter.");

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const users = getUsers_(true);
    if (
      users.some(function (u) {
        return String(u.USERNAME).toLowerCase() === username;
      })
    ) {
      throw new Error("Username sudah dipakai.");
    }
    const salt = newSalt_();
    const row = {
      ID: "u_" + Utilities.getUuid().replace(/-/g, "").slice(0, 12),
      USERNAME: username,
      NAMA: nama,
      ROLE: role,
      DIVISI: divisi,
      STATUS: "AKTIF",
      PASS_HASH: hashPassword_(pw, salt),
      SALT: salt,
      MUST_CHANGE: "YA",
      TOKEN_VERSION: 1,
      CREATED_AT: nowStr_(),
      CREATED_BY: String(o.createdBy || ""),
      LAST_LOGIN: "",
      LOGIN_COUNT: 0,
      LAST_DEVICE: "",
      FAILED_COUNT: 0,
      PASS_CHANGED_AT: "",
    };
    const sh = getUsersSheet_();
    const r = sh.getLastRow() + 1;
    const rng = sh.getRange(r, 1, 1, USER_HEADERS.length);
    rng.setNumberFormat("@"); // teks murni: hash/salt/ID tidak diubah jadi angka atau tanggal
    rng.setValues([
      USER_HEADERS.map(function (h) {
        return row[h];
      }),
    ]);
    CacheService.getScriptCache().remove("users_v1");
    return row;
  } finally {
    try {
      lock.releaseLock();
    } catch (x) {}
  }
}

function logEvent_(who, action, detail, device) {
  if (!AUTH_ENABLED) return;
  try {
    who = who || {};
    const ss = getAuthSS_();
    let sh = ss.getSheetByName(LOG_SHEET);
    if (!sh) {
      ensureAuthSheets_();
      sh = ss.getSheetByName(LOG_SHEET);
    }
    const r = sh.getLastRow() + 1;
    const rng = sh.getRange(r, 1, 1, LOG_HEADERS.length);
    rng.setNumberFormat("@");
    rng.setValues([
      [
        nowStr_(),
        who.ID || "",
        who.USERNAME || "",
        who.NAMA || "",
        action,
        String(detail || "").slice(0, 300),
        String(device || "").slice(0, 160),
      ],
    ]);
  } catch (e) {
    /* log tidak boleh membuat permintaan gagal */
  }
}

// ===================== HASH SANDI & TOKEN SESI =====================
function newSalt_() {
  return Utilities.getUuid().replace(/-/g, "");
}

// HMAC-SHA256 berputar, memakai kunci rahasia (PEPPER) yang HANYA ada di Script properties
function hashPassword_(password, salt) {
  const key = Utilities.newBlob(getSecret_("PEPPER") + ":" + salt).getBytes();
  const pw = Utilities.newBlob(String(password)).getBytes();
  let sig = Utilities.computeHmacSha256Signature(pw, key);
  for (let i = 1; i < HASH_ROUNDS; i++) {
    sig = Utilities.computeHmacSha256Signature(sig.concat(pw), key);
  }
  return bytesToHex_(sig);
}

function sign_(data) {
  return Utilities.base64EncodeWebSafe(
    Utilities.computeHmacSha256Signature(data, getSecret_("TOKEN_SECRET")),
  );
}

function makeToken_(u) {
  const now = Date.now();
  const payload = {
    u: u.ID,
    v: Number(u.TOKEN_VERSION) || 0,
    iat: now,
    exp: now + SESSION_DAYS * 86400000,
  };
  const b64 = Utilities.base64EncodeWebSafe(JSON.stringify(payload));
  return { token: b64 + "." + sign_(b64), exp: payload.exp };
}

function authenticate_(token) {
  const bad = {
    ok: false,
    code: "AUTH",
    error: "Sesi tidak valid atau sudah berakhir. Silakan login lagi.",
  };
  const parts = String(token || "").split(".");
  if (parts.length !== 2) return bad;
  if (!safeEqual_(sign_(parts[0]), parts[1])) return bad;
  let p;
  try {
    p = JSON.parse(
      Utilities.newBlob(
        Utilities.base64DecodeWebSafe(parts[0]),
      ).getDataAsString(),
    );
  } catch (e) {
    return bad;
  }
  if (!p || !p.exp || Date.now() > p.exp) return bad;
  const u = getUsers_(false).filter(function (x) {
    return x.ID === p.u;
  })[0];
  if (!u || u.STATUS !== "AKTIF" || (Number(u.TOKEN_VERSION) || 0) !== p.v)
    return bad;
  return { ok: true, user: u, exp: p.exp };
}

// ===================== LOGIN & AKUN =====================
function login_(b) {
  const uname = String(b.username || "")
    .trim()
    .toLowerCase();
  const pw = String(b.password || "");
  const device = String(b.device || "").slice(0, 160);
  if (!uname || !pw) return { ok: false, error: "Isi username dan sandi." };
  if (pw.length > 200)
    return { ok: false, error: "Username atau sandi salah." };

  const cache = CacheService.getScriptCache();
  const fkey = "f_" + uname.replace(/[^a-z0-9._-]/g, "").slice(0, 40);
  const fails = Number(cache.get(fkey) || 0);
  if (fails >= MAX_FAILED) {
    logEvent_(
      { USERNAME: uname },
      "LOGIN_BLOCKED",
      "terkunci sementara",
      device,
    );
    return {
      ok: false,
      error:
        "Terlalu banyak percobaan gagal. Coba lagi sekitar " +
        LOCK_MINUTES +
        " menit lagi.",
    };
  }

  const user = getUsers_(false).filter(function (x) {
    return String(x.USERNAME).toLowerCase() === uname;
  })[0];
  let okPw = false;
  if (user)
    okPw = safeEqual_(
      hashPassword_(pw, String(user.SALT)),
      String(user.PASS_HASH),
    );
  else hashPassword_(pw, "x".repeat(32)); // samakan waktu proses agar username tidak bisa ditebak

  if (!okPw) {
    cache.put(fkey, String(fails + 1), LOCK_MINUTES * 60);
    if (user) {
      modifyUser_(user.ID, function (m) {
        m.FAILED_COUNT = (Number(m.FAILED_COUNT) || 0) + 1;
        return null;
      });
      logEvent_(user, "LOGIN_FAIL", "sandi salah", device);
    } else {
      logEvent_(
        { USERNAME: uname },
        "LOGIN_FAIL",
        "username tidak dikenal",
        device,
      );
    }
    return { ok: false, error: "Username atau sandi salah." };
  }
  if (user.STATUS !== "AKTIF") {
    logEvent_(user, "LOGIN_DITOLAK", "akun nonaktif", device);
    return { ok: false, error: "Akun dinonaktifkan. Hubungi admin utama." };
  }

  cache.remove(fkey);
  const res = modifyUser_(user.ID, function (m) {
    m.LAST_LOGIN = nowStr_();
    m.LOGIN_COUNT = (Number(m.LOGIN_COUNT) || 0) + 1;
    m.LAST_DEVICE = device;
    m.FAILED_COUNT = 0;
    return null;
  });
  if (!res.ok) return { ok: false, error: "Gagal memproses login. Coba lagi." };
  logEvent_(res.user, "LOGIN_OK", "", device);
  const t = makeToken_(res.user);
  return { ok: true, token: t.token, exp: t.exp, user: publicUser_(res.user) };
}

function changePassword_(b, auth) {
  const user = auth.user;
  const oldPw = String(b.oldPassword || "");
  const newPw = String(b.newPassword || "");
  if (newPw.length < MIN_PASSWORD_LEN)
    return {
      ok: false,
      error: "Sandi baru minimal " + MIN_PASSWORD_LEN + " karakter.",
    };
  if (newPw.length > 100)
    return {
      ok: false,
      error: "Sandi baru terlalu panjang (maks. 100 karakter).",
    };
  if (newPw === oldPw)
    return { ok: false, error: "Sandi baru harus berbeda dari sandi lama." };
  if (newPw.toLowerCase() === String(user.USERNAME).toLowerCase())
    return { ok: false, error: "Sandi tidak boleh sama dengan username." };

  const cache = CacheService.getScriptCache();
  const key = "cp_" + user.ID;
  const fails = Number(cache.get(key) || 0);
  if (fails >= MAX_FAILED)
    return {
      ok: false,
      error:
        "Terlalu banyak percobaan. Coba lagi sekitar " +
        LOCK_MINUTES +
        " menit lagi.",
    };

  let wrong = false;
  const res = modifyUser_(user.ID, function (u) {
    if (
      !safeEqual_(hashPassword_(oldPw, String(u.SALT)), String(u.PASS_HASH))
    ) {
      wrong = true;
      return "Sandi lama salah.";
    }
    const salt = newSalt_();
    u.SALT = salt;
    u.PASS_HASH = hashPassword_(newPw, salt);
    u.MUST_CHANGE = "TIDAK";
    u.TOKEN_VERSION = (Number(u.TOKEN_VERSION) || 0) + 1; // semua sesi lama otomatis tidak berlaku
    u.PASS_CHANGED_AT = nowStr_();
    return null;
  });
  if (!res.ok) {
    if (wrong) {
      cache.put(key, String(fails + 1), LOCK_MINUTES * 60);
      logEvent_(user, "GANTI_SANDI_GAGAL", "sandi lama salah", "");
    }
    return { ok: false, error: res.error };
  }
  cache.remove(key);
  logEvent_(res.user, "GANTI_SANDI", "", "");
  const t = makeToken_(res.user); // perangkat ini tetap login dengan token baru
  return { ok: true, token: t.token, exp: t.exp, user: publicUser_(res.user) };
}

// ===================== BANTUAN DARI EDITOR (sandi lewat Script properties) =====================
function readProps_(names) {
  const props = PropertiesService.getScriptProperties();
  const o = {};
  names.forEach(function (n) {
    o[n] = String(props.getProperty(n) || "").trim();
  });
  return o;
}

function clearProps_(names) {
  const props = PropertiesService.getScriptProperties();
  names.forEach(function (n) {
    props.deleteProperty(n);
  });
}

/** Buat admin utama (sekali). Isi OWNER_USERNAME, OWNER_NAME, OWNER_PASSWORD di Script properties. */
function setupOwner() {
  ensureAuthSheets_();
  ensureSecrets_();
  const names = ["OWNER_USERNAME", "OWNER_NAME", "OWNER_PASSWORD"];
  const p = readProps_(names);
  if (!p.OWNER_USERNAME || !p.OWNER_NAME || !p.OWNER_PASSWORD) {
    throw new Error(
      "Isi dulu OWNER_USERNAME, OWNER_NAME, dan OWNER_PASSWORD di Project Settings > Script properties.",
    );
  }
  if (
    getUsers_(true).some(function (u) {
      return u.ROLE === "owner";
    })
  ) {
    throw new Error(
      "Admin utama sudah ada. Untuk reset sandi pakai resetPassword.",
    );
  }
  const row = addUser_({
    username: p.OWNER_USERNAME,
    nama: p.OWNER_NAME,
    role: "owner",
    divisi: "ADMIN",
    password: p.OWNER_PASSWORD,
    createdBy: "setup",
  });
  clearProps_(names); // sandi sementara tidak tersimpan lagi
  logEvent_(row, "AKUN_DIBUAT", "admin utama (setup)", "");
  Logger.log(
    'Admin utama "' +
      row.USERNAME +
      '" dibuat. Login lalu ganti sandi sementara Anda.',
  );
}

/** Tambah staf. Isi NEW_USERNAME, NEW_NAME, NEW_ROLE (user/admin), NEW_DIVISI (CS/CRM), NEW_PASSWORD. */
function createUser() {
  ensureAuthSheets_();
  const names = [
    "NEW_USERNAME",
    "NEW_NAME",
    "NEW_ROLE",
    "NEW_DIVISI",
    "NEW_PASSWORD",
  ];
  const p = readProps_(names);
  const role = (p.NEW_ROLE || "user").toLowerCase();
  if (role === "owner") throw new Error("Peran owner hanya lewat setupOwner.");
  const row = addUser_({
    username: p.NEW_USERNAME,
    nama: p.NEW_NAME,
    role: role,
    divisi: p.NEW_DIVISI,
    password: p.NEW_PASSWORD,
    createdBy: "editor",
  });
  clearProps_(names);
  logEvent_(
    row,
    "AKUN_DIBUAT",
    "peran " + row.ROLE + ", divisi " + row.DIVISI,
    "",
  );
  Logger.log(
    'Akun "' +
      row.USERNAME +
      '" dibuat. Pengguna wajib mengganti sandi sementara saat login pertama.',
  );
}

/** Reset sandi. Isi RESET_USERNAME dan RESET_PASSWORD (sementara). */
function resetPassword() {
  const names = ["RESET_USERNAME", "RESET_PASSWORD"];
  const p = readProps_(names);
  if (!p.RESET_USERNAME || p.RESET_PASSWORD.length < MIN_PASSWORD_LEN) {
    throw new Error(
      "Isi RESET_USERNAME dan RESET_PASSWORD (min. " +
        MIN_PASSWORD_LEN +
        " karakter) di Script properties.",
    );
  }
  const target = getUsers_(true).filter(function (u) {
    return String(u.USERNAME).toLowerCase() === p.RESET_USERNAME.toLowerCase();
  })[0];
  if (!target) throw new Error("Username tidak ditemukan.");
  const res = modifyUser_(target.ID, function (u) {
    const salt = newSalt_();
    u.SALT = salt;
    u.PASS_HASH = hashPassword_(p.RESET_PASSWORD, salt);
    u.MUST_CHANGE = "YA";
    u.TOKEN_VERSION = (Number(u.TOKEN_VERSION) || 0) + 1; // paksa keluar dari semua perangkat
    u.FAILED_COUNT = 0;
    u.PASS_CHANGED_AT = nowStr_();
    return null;
  });
  if (!res.ok) throw new Error(res.error);
  CacheService.getScriptCache().remove(
    "f_" +
      String(target.USERNAME)
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, "")
        .slice(0, 40),
  );
  clearProps_(names);
  logEvent_(res.user, "SANDI_DIRESET", "oleh editor", "");
  Logger.log(
    'Sandi "' +
      res.user.USERNAME +
      '" direset. Pengguna wajib menggantinya saat login.',
  );
}

// ===================== ENDPOINT =====================
function ping_() {
  return { ok: true, message: "Server aktif" };
}

// GET = cek server. Saat login NONAKTIF, GET juga melayani aksi baca cara lama (dump/row/photo/status)
// agar salinan index.html versi lama di perangkat lain tetap berjalan. Saat login aktif, GET hanya ping.
function doGet(e) {
  if (AUTH_ENABLED) return json_(ping_());
  const t0 = Date.now();
  const p = (e && e.parameter) || {};
  try {
    switch (String(p.action || "ping")) {
      case "dump":
        return json_(withMs_(dumpCols_(p), t0));
      case "row":
        return json_(withMs_(getRow_(p), t0));
      case "photo":
        return json_(withMs_(getPhoto_(p.id), t0));
      case "ping":
      case "status": {
        const sh = getSheet_();
        return json_(
          withMs_(
            {
              ok: true,
              message: 'Terhubung ke sheet "' + sh.getName() + '"',
              lastRow: sh.getLastRow(),
            },
            t0,
          ),
        );
      }
      default:
        return json_({ ok: false, error: "Aksi tidak dikenal." });
    }
  } catch (err) {
    return json_({
      ok: false,
      error: "Terjadi kesalahan di server: " + String(err),
    });
  }
}

function doPost(e) {
  const t0 = Date.now();
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: "Permintaan tidak valid." });
  }
  try {
    const action = String(
      body.action || (!AUTH_ENABLED && Array.isArray(body.rows) ? "rows" : ""),
    ); // kiriman versi lama: {rows:[...]}
    if (action === "ping") return json_(ping_()); // ringan: tanpa membuka spreadsheet (untuk "pemanasan")

    let user = null,
      auth = null;
    if (AUTH_ENABLED) {
      if (action === "login") return json_(login_(body));
      auth = authenticate_(body.token);
      if (!auth.ok) return json_(auth);
      user = auth.user;
      if (
        user.MUST_CHANGE === "YA" &&
        ["me", "changePassword", "logout"].indexOf(action) < 0
      ) {
        return json_({
          ok: false,
          code: "MUST_CHANGE",
          error: "Ganti sandi sementara Anda terlebih dahulu.",
        });
      }
    } else if (
      ["login", "me", "changePassword", "logout"].indexOf(action) > -1
    ) {
      return json_({
        ok: false,
        error: "Login tidak diaktifkan di server ini.",
      });
    }

    switch (action) {
      case "me":
        return json_({ ok: true, user: publicUser_(user), exp: auth.exp });
      case "changePassword":
        return json_(changePassword_(body, auth));
      case "logout":
        logEvent_(user, "LOGOUT", "", "");
        return json_({ ok: true });
      case "status": {
        const sh = getSheet_();
        return json_(
          withMs_(
            {
              ok: true,
              message: 'Terhubung ke sheet "' + sh.getName() + '"',
              lastRow: sh.getLastRow(),
            },
            t0,
          ),
        );
      }
      case "dump":
        return json_(withMs_(dumpCols_(body), t0));
      case "row":
        return json_(withMs_(getRow_(body), t0));
      case "photo":
        return json_(withMs_(getPhoto_(body.id), t0));
      case "upload":
        return json_(withMs_(uploadPhoto_(body, user), t0));
      case "rows":
        return json_(withMs_(addRows_(body, user), t0));
      default:
        return json_({ ok: false, error: "Aksi tidak dikenal." });
    }
  } catch (err) {
    return json_({
      ok: false,
      error: "Terjadi kesalahan di server: " + String(err),
    });
  }
}

// ===================== INDEKS LOKAL: AMBIL KOLOM TERTENTU =====================
/**
 * Ambil hanya kolom yang diminta untuk rentang baris tertentu.
 * Semakin sedikit kolom -> semakin cepat. Kolom bersebelahan dibaca dalam satu panggilan.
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

function fmtCell_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TIMEZONE, "dd/MM/yyyy");
  return v === null || v === undefined ? "" : v;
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
  props.getKeys().forEach(function (k) {
    if (k.indexOf("MF_") === 0) props.deleteProperty(k);
  }); // folder bulan lama tidak berlaku
  return root;
}

// Folder bulan (BUKTI ORDER JOSSVIT/yyyy-MM): ID-nya disimpan, jadi upload tidak perlu mencari folder di Drive lagi
function getMonthFolder_(tanggal) {
  const m = String(tanggal || "").match(/^(\d{4})-(\d{2})/);
  const name = m
    ? m[1] + "-" + m[2]
    : Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM");
  const props = PropertiesService.getScriptProperties();
  const key = "MF_" + name;
  const savedId = props.getProperty(key);
  if (savedId) {
    try {
      return DriveApp.getFolderById(savedId);
    } catch (e) {
      /* hilang: cari atau buat ulang */
    }
  }
  const root = getPhotoRoot_();
  const it = root.getFoldersByName(name);
  const folder = it.hasNext() ? it.next() : root.createFolder(name);
  props.setProperty(key, folder.getId());
  return folder;
}

function safeName_(s) {
  return String(s || "")
    .replace(/[^\w\-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 60);
}

// Simpan 1 foto ke Drive, kembalikan id & url
function uploadPhoto_(b, user) {
  const data = String(b.data || "");
  if (!data) return { ok: false, error: "Data foto kosong." };
  if (data.length > MAX_PHOTO_BASE64)
    return { ok: false, error: "Ukuran foto terlalu besar." };
  const mime = String(b.mime || "image/jpeg");
  if (mime.indexOf("image/") !== 0)
    return { ok: false, error: "File harus berupa gambar." };

  const folder = getMonthFolder_(b.tanggal);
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
  logEvent_(user, "UPLOAD_BUKTI", base + "." + ext, "");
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

// ===================== TAMBAH ORDER =====================
function addRows_(body, user) {
  const orders = body.rows || [];
  if (!orders.length) return { ok: false, error: "Tidak ada data." };
  if (orders.length > MAX_ROWS_PER_REQUEST)
    return {
      ok: false,
      error: "Maksimal " + MAX_ROWS_PER_REQUEST + " order per kiriman.",
    };

  const isOwner = !!user && user.ROLE === "owner";
  const tm = {};
  const tA = Date.now();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  const tB = Date.now();
  let startRow;
  try {
    const sh = getSheet_();
    const tC = Date.now();
    startRow = sh.getLastRow() + 1;

    const values = orders.map(function (o) {
      return HEADERS.map(function (h) {
        const v = o[h];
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
        // Nama penginput & divisi SELALU dari akun yang login (admin utama boleh mengisi sendiri)
        if (h === "NAMA CS/CRM") {
          const given = String(v === undefined || v === null ? "" : v).trim();
          return !user || (isOwner && given)
            ? given.slice(0, MAX_FIELD_LEN)
            : String(user.NAMA);
        }
        if (h === "DIVISI") {
          const given = String(v === undefined || v === null ? "" : v).trim();
          return !user || (isOwner && given)
            ? given.slice(0, MAX_FIELD_LEN)
            : String(user.DIVISI);
        }
        return v === undefined || v === null
          ? ""
          : String(v).slice(0, MAX_FIELD_LEN);
      });
    });

    // Format dulu: kolom teks dibuat teks murni (angka 0 di depan terjaga, dan isi yang diawali "="
    // tidak dijalankan sebagai rumus), kolom angka tetap angka, tanggal dd/MM/yyyy.
    const fmt = HEADERS.map(function (h) {
      return h === "TANGGAL"
        ? "dd/MM/yyyy"
        : NUM_COLS.indexOf(h) > -1
          ? "0"
          : "@";
    });
    const formats = values.map(function () {
      return fmt;
    });
    const write = function () {
      const range = sh.getRange(startRow, 1, values.length, HEADERS.length);
      range.setNumberFormats(formats);
      range.setValues(values);
    };
    try {
      write();
    } catch (e) {
      // Jika baris di sheet habis, tambah baris lalu ulangi (tanpa biaya tambahan di jalur normal)
      const need = startRow + values.length - 1,
        max = sh.getMaxRows();
      if (need <= max) throw e;
      sh.insertRowsAfter(max, need - max + 200);
      write();
    }
    tm.lock = tB - tA;
    tm.open = tC - tB;
    tm.write = Date.now() - tC;
  } finally {
    try {
      lock.releaseLock();
    } catch (x) {}
  }
  logEvent_(
    user,
    "INPUT_ORDER",
    orders.length +
      " order, baris " +
      startRow +
      "-" +
      (startRow + orders.length - 1),
    "",
  );
  return { ok: true, added: orders.length, startRow: startRow, t: tm };
}

function parseDate_(v) {
  // Format dari index.html: yyyy-mm-dd
  const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date();
}
