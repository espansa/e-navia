/**
 * ============================================================================
 * E-NAVIA v2.0 - BACKEND MODULAR MONOLITH (GOOGLE APPS SCRIPT)
 * File: 03_DbRepository.gs
 * Fungsi: Memoized Sheet Reader (1x baca per sheet/request), O(1) Map Indexer,
 *         LockService Batch Writer, Soft Delete, Audit Logger, & CacheService.
 * ============================================================================
 */

// Cache memori tingkat request (di-reset pada setiap eksekusi doPost)
let _SS_INSTANCE = null;
let _REQUEST_TABLE_CACHE = {};

function resetRequestCache() {
  _SS_INSTANCE = null;
  _REQUEST_TABLE_CACHE = {};
}

/**
 * Membuka Spreadsheet Operasional maksimal 1 kali per request
 */
function getOperationalSpreadsheet() {
  if (!_SS_INSTANCE) {
    const env = getEnvConfig();
    _SS_INSTANCE = SpreadsheetApp.openById(env.SPREADSHEET_ID);
  }
  return _SS_INSTANCE;
}

/**
 * Membaca seluruh baris dari sebuah sheet sebagai array of objects.
 * Menggunakan memoization agar 1 sheet hanya dibaca 1x dari Google Sheets per request.
 */
function getTableRows(sheetName, forceRefresh) {
  if (!forceRefresh && _REQUEST_TABLE_CACHE[sheetName]) {
    return _REQUEST_TABLE_CACHE[sheetName];
  }

  const ss = getOperationalSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    throw new AppError(
      ERR_CODE.SYSTEM_UNAVAILABLE,
      `Sheet "${sheetName}" tidak ditemukan. Pastikan setupDatabaseV2() telah dijalankan.`
    );
  }

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol === 0) {
    _REQUEST_TABLE_CACHE[sheetName] = [];
    return [];
  }

  const rawValues = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = rawValues[0].map(h => String(h).trim());
  const rows = [];

  for (let i = 1; i < rawValues.length; i++) {
    const rowArr = rawValues[i];
    // Lewati baris yang benar-benar kosong
    if (rowArr[0] === '' && rowArr[1] === '') continue;

    const obj = { _rowIndex: i + 1 };
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = rowArr[c];
    }
    rows.push(obj);
  }

  _REQUEST_TABLE_CACHE[sheetName] = rows;
  return rows;
}

/**
 * Membangun Map Indeks O(1) berdasarkan kolom kunci tertentu
 */
function getTableIndex(sheetName, keyColumn, forceRefresh) {
  const rows = getTableRows(sheetName, forceRefresh);
  const map = new Map();
  for (let i = 0; i < rows.length; i++) {
    const keyVal = rows[i][keyColumn];
    if (keyVal !== '' && keyVal !== undefined && keyVal !== null) {
      map.set(String(keyVal), rows[i]);
    }
  }
  return map;
}

/**
 * Menambahkan 1 atau banyak baris sekaligus menggunakan LockService + Batch setValues()
 */
function appendRowsBatch(sheetName, rowObjects) {
  if (!Array.isArray(rowObjects) || rowObjects.length === 0) return 0;

  const headers = SCHEMA_29_SHEETS[sheetName];
  if (!headers) {
    throw new AppError(ERR_CODE.INTERNAL_ERROR, `Skema untuk sheet "${sheetName}" tidak terdaftar.`);
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(APP_CONFIG.LOCK_WAIT_MS)) {
    throw new AppError(
      ERR_CODE.SYSTEM_UNAVAILABLE,
      'Server sedang memproses antrean simpan data lain. Silakan coba beberapa detik lagi.'
    );
  }

  try {
    const ss = getOperationalSpreadsheet();
    const sheet = ss.getSheetByName(sheetName);
    const matrix = rowObjects.map(obj =>
      headers.map(col => (obj[col] !== undefined && obj[col] !== null ? obj[col] : ''))
    );

    const startRow = sheet.getLastRow() + 1;
    sheet.getRange(startRow, 1, matrix.length, headers.length).setValues(matrix);
    SpreadsheetApp.flush();

    // Kosongkan cache request agar pembacaan berikutnya mendapat data terbaru
    delete _REQUEST_TABLE_CACHE[sheetName];
    return matrix.length;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Memperbarui 1 baris berdasarkan Primary Key dengan LockService
 */
function updateRowById(sheetName, pkColumn, pkValue, patchObj) {
  const headers = SCHEMA_29_SHEETS[sheetName];
  if (!headers) {
    throw new AppError(ERR_CODE.INTERNAL_ERROR, `Skema untuk sheet "${sheetName}" tidak terdaftar.`);
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(APP_CONFIG.LOCK_WAIT_MS)) {
    throw new AppError(
      ERR_CODE.SYSTEM_UNAVAILABLE,
      'Server sedang sibuk memproses pembaruan data. Silakan ulangi.'
    );
  }

  try {
    const rows = getTableRows(sheetName, true);
    const target = rows.find(r => String(r[pkColumn]) === String(pkValue));
    if (!target) {
      throw new AppError(ERR_CODE.NOT_FOUND, `Data dengan ${pkColumn}="${pkValue}" tidak ditemukan.`);
    }

    const updatedObj = Object.assign({}, target, patchObj);
    const rowMatrix = [headers.map(col => (updatedObj[col] !== undefined && updatedObj[col] !== null ? updatedObj[col] : ''))];

    const ss = getOperationalSpreadsheet();
    const sheet = ss.getSheetByName(sheetName);
    sheet.getRange(target._rowIndex, 1, 1, headers.length).setValues(rowMatrix);
    SpreadsheetApp.flush();

    delete _REQUEST_TABLE_CACHE[sheetName];
    return updatedObj;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Soft Delete: Menandai kolom DELETED_AT tanpa menghapus fisik baris
 */
function softDeleteById(sheetName, pkColumn, pkValue) {
  return updateRowById(sheetName, pkColumn, pkValue, {
    STATUS: 'Nonaktif',
    DELETED_AT: nowIso(),
    UPDATED_AT: nowIso()
  });
}

/**
 * Pencatat Audit Trail standar ke sheet AUDIT_LOG
 */
function writeAuditLog(userId, aksi, modul, refJenis, refId, beforeObj, afterObj, keterangan) {
  try {
    appendRowsBatch(SHEETS.AUDIT_LOG, [{
      LOG_ID: generateId('LOG'),
      USER_ID: userId || 'SYSTEM',
      AKSI: aksi,
      MODUL: modul,
      REFERENSI_JENIS: refJenis || '',
      REFERENSI_ID: refId || '',
      DATA_SEBELUM_JSON: beforeObj ? JSON.stringify(beforeObj) : '',
      DATA_SESUDAH_JSON: afterObj ? JSON.stringify(afterObj) : '',
      KETERANGAN: keterangan || '',
      CREATED_AT: nowIso()
    }]);
  } catch (e) {
    // Jangan gagalkan transaksi utama hanya karena gagal menulis log audit
    console.warn('Gagal menulis AUDIT_LOG:', e.message);
  }
}

/**
 * Generator ID Unik Permanen (bebas ketergantungan nomor baris)
 */
function generateId(prefix) {
  const rand = Utilities.getUuid().replace(/-/g, '').substring(0, 8).toUpperCase();
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  return `${prefix}-${ts}${rand}`;
}

/**
 * Pembungkus CacheService untuk data ringkas (< 100KB)
 */
function getCachedData(key) {
  try {
    const raw = CacheService.getScriptCache().get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function setCachedData(key, value, ttlSeconds) {
  try {
    const serialized = JSON.stringify(value);
    if (serialized.length < 95000) {
      CacheService.getScriptCache().put(key, serialized, ttlSeconds || 120);
    }
  } catch (e) {
    // Abaikan jika melebihi batas ukuran CacheService
  }
}

function clearCachedData(key) {
  try {
    CacheService.getScriptCache().remove(key);
  } catch (e) {
    // Abaikan
  }
}