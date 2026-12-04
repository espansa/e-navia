/**
 * ============================================================================
 * E-NAVIA v2.0 - BACKEND MODULAR MONOLITH (GOOGLE APPS SCRIPT)
 * File: 09_DriveAndSetup.gs
 * Fungsi: Skrip inisialisasi otomatis 29 sheet operasional + sheet arsip,
 *         seeding data awal (Roles, Pengaturan, Super Admin), dan helper Drive.
 * ============================================================================
 */

/**
 * LANGKAH 1: Jalankan fungsi ini terlebih dahulu dari editor Apps Script
 * untuk memastikan keempat Script Properties sudah terbaca dengan benar.
 */
function testScriptProperties() {
  const env = getEnvConfig();
  Logger.log('=== PEMERIKSAAN SCRIPT PROPERTIES E-NAVIA v2.0 ===');
  Logger.log('SPREADSHEET_ID         : ' + (env.SPREADSHEET_ID ? 'OK (' + env.SPREADSHEET_ID.slice(0, 8) + '...)' : 'KOSONG'));
  Logger.log('ARCHIVE_SPREADSHEET_ID : ' + (env.ARCHIVE_SPREADSHEET_ID ? 'OK (' + env.ARCHIVE_SPREADSHEET_ID.slice(0, 8) + '...)' : 'KOSONG'));
  Logger.log('DRIVE_ROOT_FOLDER_ID   : ' + (env.DRIVE_ROOT_FOLDER_ID ? 'OK (' + env.DRIVE_ROOT_FOLDER_ID.slice(0, 8) + '...)' : 'KOSONG'));
  Logger.log('HMAC_SECRET            : ' + (env.HMAC_SECRET.length >= 16 ? 'OK (' + env.HMAC_SECRET.length + ' karakter)' : 'TERLALU PENDEK'));
}

/**
 * LANGKAH 2: Jalankan fungsi ini SEKALI dari editor Apps Script untuk membentuk
 * ke-29 sheet operasional, sheet arsip, folder Drive, dan akun Super Admin awal.
 * Aman dijalankan ulang (Idempotent: tidak menghapus data yang sudah ada).
 */
function setupDatabaseV2() {
  const env = getEnvConfig();
  const ss = SpreadsheetApp.openById(env.SPREADSHEET_ID);
  const sheetNames = Object.keys(SCHEMA_29_SHEETS);

  Logger.log(`Memulai inisialisasi ${sheetNames.length} sheet pada E-NAVIA_DB_OPERASIONAL...`);

  // 1. Bentuk seluruh 29 Sheet Operasional beserta header terformat
  sheetNames.forEach(name => {
    ensureSheetWithHeader(ss, name, SCHEMA_29_SHEETS[name]);
  });

  // Hapus sheet bawaan "Sheet1" jika ada dan kosong
  const defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
    ss.deleteSheet(defaultSheet);
  }

  // 2. Bentuk struktur Sheet pada Spreadsheet Arsip (jika ID sudah diisi)
  if (env.ARCHIVE_SPREADSHEET_ID) {
    const archiveSs = SpreadsheetApp.openById(env.ARCHIVE_SPREADSHEET_ID);
    ARCHIVABLE_SHEETS.forEach(name => {
      ensureSheetWithHeader(archiveSs, name, SCHEMA_29_SHEETS[name]);
    });
    const archDefault = archiveSs.getSheetByName('Sheet1');
    if (archDefault && archiveSs.getSheets().length > 1 && archDefault.getLastRow() === 0) {
      archiveSs.deleteSheet(archDefault);
    }
    Logger.log(`Berhasil menyiapkan ${ARCHIVABLE_SHEETS.length} sheet pada E-NAVIA_DB_ARSIP.`);
  }

  // 3. Siapkan hierarki subfolder pada Google Drive Root Folder
  if (env.DRIVE_ROOT_FOLDER_ID) {
    ensureDriveSubfolders(env.DRIVE_ROOT_FOLDER_ID);
  }

  // 4. Seeding Data Awal (Roles, Pengaturan, Tahun Ajaran, Super Admin)
  seedInitialData();

  Logger.log('=== INISIALISASI E-NAVIA v2.0 SELESAI 100% ===');
}

/**
 * Memastikan sheet tersedia dengan baris header Navy (#142C50) dan beku (freeze row 1)
 */
function ensureSheetWithHeader(spreadsheet, sheetName, headers) {
  let sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(sheetName);
  }

  if (sheet.getLastRow() === 0) {
    const headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange.setValues([headers]);
    headerRange
      .setBackground('#142C50')
      .setFontColor('#FFFFFF')
      .setFontWeight('bold')
      .setHorizontalAlignment('left');
    sheet.setFrozenRows(1);
  }
}

/**
 * Memastikan subfolder penyimpanan terstruktur di dalam E-NAVIA_STORAGE
 */
function ensureDriveSubfolders(rootFolderId) {
  const root = DriveApp.getFolderById(rootFolderId);
  const requiredFolders = ['Materi', 'Tugas_Siswa', 'Backup_Otomatis', 'Backup_Pra_Arsip'];

  requiredFolders.forEach(folderName => {
    const existing = root.getFoldersByName(folderName);
    if (!existing.hasNext()) {
      root.createFolder(folderName);
      Logger.log(`Folder Drive dibuat: E-NAVIA_STORAGE/${folderName}`);
    }
  });
}

/**
 * Mengisi data awal wajib (hanya jika tabel terkait masih kosong)
 */
function seedInitialData() {
  resetRequestCache();
  const timestamp = nowIso();

  // A. Seed ROLES
  if (getTableRows(SHEETS.ROLES).length === 0) {
    appendRowsBatch(SHEETS.ROLES, [
      { ROLE_ID: 'ROL-ADMIN', NAMA_ROLE: 'Admin', DESKRIPSI: 'Administrator penuh sistem E-NAVIA', STATUS: 'Aktif' },
      { ROLE_ID: 'ROL-GURU', NAMA_ROLE: 'Guru', DESKRIPSI: 'Pendidik pengampu mata pelajaran & kelas', STATUS: 'Aktif' },
      { ROLE_ID: 'ROL-SISWA', NAMA_ROLE: 'Siswa', DESKRIPSI: 'Peserta didik SMPN 1 Panawangan', STATUS: 'Aktif' }
    ]);
    Logger.log('Seed ROLES berhasil (Admin, Guru, Siswa).');
  }

  // B. Seed PENGATURAN
  if (getTableRows(SHEETS.PENGATURAN).length === 0) {
    appendRowsBatch(SHEETS.PENGATURAN, [
      { KUNCI: 'NAMA_SEKOLAH', NILAI: 'SMPN 1 Panawangan', JENIS_NILAI: 'STRING', KETERANGAN: 'Nama resmi institusi', UPDATED_AT: timestamp, UPDATED_BY_USER_ID: 'SYSTEM' },
      { KUNCI: 'SYSTEM_MAINTENANCE', NILAI: 'FALSE', JENIS_NILAI: 'BOOLEAN', KETERANGAN: 'Kunci akses saat pengarsipan/pemeliharaan', UPDATED_AT: timestamp, UPDATED_BY_USER_ID: 'SYSTEM' },
      { KUNCI: 'SCHEMA_VERSION', NILAI: '2.0.0', JENIS_NILAI: 'STRING', KETERANGAN: 'Versi skema database 29 sheet', UPDATED_AT: timestamp, UPDATED_BY_USER_ID: 'SYSTEM' },
      { KUNCI: 'DEFAULT_KKM', NILAI: '75', JENIS_NILAI: 'NUMBER', KETERANGAN: 'Standar ketuntasan minimal default', UPDATED_AT: timestamp, UPDATED_BY_USER_ID: 'SYSTEM' }
    ]);
    Logger.log('Seed PENGATURAN berhasil.');
  }

  // C. Seed TAHUN_AJARAN & SEMESTER Aktif Awal
  if (getTableRows(SHEETS.TAHUN_AJARAN).length === 0) {
    const tapelId = 'TAP-20262027';
    appendRowsBatch(SHEETS.TAHUN_AJARAN, [{
      TAHUN_ID: tapelId,
      NAMA_TAHUN: '2026/2027',
      TANGGAL_MULAI: '2026-07-13',
      TANGGAL_SELESAI: '2027-06-25',
      STATUS: 'Aktif',
      CREATED_AT: timestamp
    }]);

    appendRowsBatch(SHEETS.SEMESTER, [
      { SEMESTER_ID: 'SEM-20261', TAHUN_ID: tapelId, KODE_SEMESTER: 'GANJIL', NAMA_SEMESTER: 'Semester Ganjil', TANGGAL_MULAI: '2026-07-13', TANGGAL_SELESAI: '2026-12-19', STATUS: 'Aktif' },
      { SEMESTER_ID: 'SEM-20262', TAHUN_ID: tapelId, KODE_SEMESTER: 'GENAP', NAMA_SEMESTER: 'Semester Genap', TANGGAL_MULAI: '2027-01-04', TANGGAL_SELESAI: '2027-06-25', STATUS: 'Nonaktif' }
    ]);
    Logger.log('Seed TAHUN_AJARAN (2026/2027) & SEMESTER berhasil.');
  }

  // D. Seed Akun Super Admin Awal (Username: admin | Password awal: admin123)
  if (getTableRows(SHEETS.USERS).length === 0) {
    const adminUserId = 'USR-ADMIN001';
    const salt = generateSalt();
    const passHash = hashPasswordWithSalt('admin123', salt);

    appendRowsBatch(SHEETS.USERS, [{
      USER_ID: adminUserId,
      USERNAME: 'admin',
      EMAIL: 'admin@smpn1panawangan.sch.id',
      PASSWORD_HASH: passHash,
      PASSWORD_SALT: salt,
      NAMA_LENGKAP: 'Administrator Utama ESPANSA',
      FOTO_URL: '',
      STATUS: 'Aktif',
      FAILED_LOGIN_COUNT: 0,
      LOCKED_UNTIL: '',
      TOKEN_VERSION: 1,
      WAJIB_GANTI_SANDI: 'TRUE',
      LAST_LOGIN_AT: '',
      CREATED_AT: timestamp,
      UPDATED_AT: timestamp,
      DELETED_AT: ''
    }]);

    appendRowsBatch(SHEETS.USER_ROLES, [{
      USER_ROLE_ID: generateId('URL'),
      USER_ID: adminUserId,
      ROLE_ID: 'ROL-ADMIN',
      STATUS: 'Aktif',
      ASSIGNED_AT: timestamp,
      ASSIGNED_BY_USER_ID: 'SYSTEM'
    }]);

    Logger.log('Seed Super Admin berhasil! Username: "admin" | Password awal: "admin123" (Wajib ganti sandi saat login pertama).');
  }
}

/**
 * Helper Unggah Berkas Base64 dari Frontend ke Subfolder Privat Google Drive
 */
function uploadBase64ToDrive(subFolderName, fileName, mimeType, base64Data) {
  const env = getEnvConfig();
  if (!env.DRIVE_ROOT_FOLDER_ID) {
    throw new AppError(ERR_CODE.SYSTEM_UNAVAILABLE, 'DRIVE_ROOT_FOLDER_ID belum dikonfigurasi.');
  }

  const root = DriveApp.getFolderById(env.DRIVE_ROOT_FOLDER_ID);
  const folders = root.getFoldersByName(subFolderName);
  const targetFolder = folders.hasNext() ? folders.next() : root.createFolder(subFolderName);

  const decodedBytes = Utilities.base64Decode(base64Data);
  const blob = Utilities.newBlob(decodedBytes, mimeType, fileName);
  const file = targetFolder.createFile(blob);

  return {
    driveFileId: file.getId(),
    namaFile: file.getName(),
    mimeType: file.getMimeType(),
    ukuranByte: file.getSize(),
    url: file.getUrl()
  };
}