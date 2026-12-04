/**
 * ============================================================================
 * E-NAVIA v2.0 - BACKEND MODULAR MONOLITH (GOOGLE APPS SCRIPT)
 * File: 00_Config.gs
 * Fungsi: Konstanta nama 29 sheet, definisi skema header kolom, kode error
 *         standar, konfigurasi keamanan, dan pembaca Script Properties.
 * ============================================================================
 */

const APP_CONFIG = {
  APP_NAME: 'E-NAVIA',
  APP_VERSION: '2.0.0',
  INSTITUTION: 'SMPN 1 Panawangan',
  TIMEZONE: 'Asia/Jakarta',
  SESSION_TTL_SECONDS: 8 * 60 * 60, // 8 Jam
  LOCKOUT_MAX_ATTEMPTS: 5,
  LOCKOUT_DURATION_MINUTES: 15,
  HASH_ITERATIONS: 1000,
  LOCK_WAIT_MS: 15000,
  CACHE_TTL_TOKEN_VER: 300, // 5 Menit
  CACHE_TTL_DASHBOARD: 120  // 2 Menit
};

/**
 * Kode Error Terstandar E-NAVIA v2.0
 */
const ERR_CODE = {
  OK: 'OK_200',
  AUTH_UNAUTHORIZED: 'AUTH_401',
  AUTH_FORBIDDEN: 'AUTH_403',
  AUTH_LOCKED: 'AUTH_423',
  VALIDATION_ERROR: 'VAL_400',
  NOT_FOUND: 'RES_404',
  BUSINESS_CONFLICT: 'BIZ_409',
  SYSTEM_UNAVAILABLE: 'SYS_503',
  INTERNAL_ERROR: 'SYS_500'
};

/**
 * Daftar Konstanta Nama 29 Sheet Operasional
 */
const SHEETS = {
  // Kelompok A: Sistem, Keamanan & Pengguna (6 Sheet)
  PENGATURAN: 'PENGATURAN',
  USERS: 'USERS',
  ROLES: 'ROLES',
  USER_ROLES: 'USER_ROLES',
  AUDIT_LOG: 'AUDIT_LOG',
  NOTIFIKASI: 'NOTIFIKASI',

  // Kelompok B: Master Akademik & Penugasan (8 Sheet)
  TAHUN_AJARAN: 'TAHUN_AJARAN',
  SEMESTER: 'SEMESTER',
  KELAS: 'KELAS',
  SISWA: 'SISWA',
  GURU: 'GURU',
  ANGGOTA_KELAS: 'ANGGOTA_KELAS',
  MAPEL: 'MAPEL',
  PENUGASAN_GURU: 'PENUGASAN_GURU',

  // Kelompok C: Pembelajaran, Presensi & Tugas (7 Sheet)
  MATERI: 'MATERI',
  FILE_MATERI: 'FILE_MATERI',
  PROGRES_MATERI: 'PROGRES_MATERI',
  SESI_PEMBELAJARAN: 'SESI_PEMBELAJARAN',
  PRESENSI_SISWA: 'PRESENSI_SISWA',
  TUGAS: 'TUGAS',
  PENGUMPULAN: 'PENGUMPULAN',

  // Kelompok D: Bank Soal, Asesmen, Nilai & Diskusi (8 Sheet)
  ASESMEN: 'ASESMEN',
  BANK_SOAL: 'BANK_SOAL',
  OPSI_SOAL: 'OPSI_SOAL',
  ASESMEN_SOAL: 'ASESMEN_SOAL',
  HASIL_ASESMEN: 'HASIL_ASESMEN',
  JAWABAN_ASESMEN: 'JAWABAN_ASESMEN',
  NILAI: 'NILAI',
  KOMENTAR: 'KOMENTAR'
};

/**
 * Definisi Lengkap Header Kolom untuk 29 Sheet Operasional
 * Mengacu penuh pada Blueprint Final E-NAVIA v2.0
 */
const SCHEMA_29_SHEETS = {
  // A. Sistem, Keamanan & Pengguna
  PENGATURAN: [
    'KUNCI', 'NILAI', 'JENIS_NILAI', 'KETERANGAN', 'UPDATED_AT', 'UPDATED_BY_USER_ID'
  ],
  USERS: [
    'USER_ID', 'USERNAME', 'EMAIL', 'PASSWORD_HASH', 'PASSWORD_SALT',
    'NAMA_LENGKAP', 'FOTO_URL', 'STATUS', 'FAILED_LOGIN_COUNT', 'LOCKED_UNTIL',
    'TOKEN_VERSION', 'WAJIB_GANTI_SANDI', 'LAST_LOGIN_AT', 'CREATED_AT',
    'UPDATED_AT', 'DELETED_AT'
  ],
  ROLES: [
    'ROLE_ID', 'NAMA_ROLE', 'DESKRIPSI', 'STATUS'
  ],
  USER_ROLES: [
    'USER_ROLE_ID', 'USER_ID', 'ROLE_ID', 'STATUS', 'ASSIGNED_AT', 'ASSIGNED_BY_USER_ID'
  ],
  AUDIT_LOG: [
    'LOG_ID', 'USER_ID', 'AKSI', 'MODUL', 'REFERENSI_JENIS', 'REFERENSI_ID',
    'DATA_SEBELUM_JSON', 'DATA_SESUDAH_JSON', 'KETERANGAN', 'CREATED_AT'
  ],
  NOTIFIKASI: [
    'NOTIFIKASI_ID', 'USER_ID', 'JUDUL', 'PESAN', 'JENIS',
    'REFERENSI_JENIS', 'REFERENSI_ID', 'STATUS_BACA', 'DIBACA_AT', 'CREATED_AT'
  ],

  // B. Master Akademik & Penugasan
  TAHUN_AJARAN: [
    'TAHUN_ID', 'NAMA_TAHUN', 'TANGGAL_MULAI', 'TANGGAL_SELESAI', 'STATUS', 'CREATED_AT'
  ],
  SEMESTER: [
    'SEMESTER_ID', 'TAHUN_ID', 'KODE_SEMESTER', 'NAMA_SEMESTER',
    'TANGGAL_MULAI', 'TANGGAL_SELESAI', 'STATUS'
  ],
  KELAS: [
    'KELAS_ID', 'TAHUN_ID', 'TINGKAT', 'NAMA_KELAS', 'WALI_KELAS_ID', 'STATUS', 'CREATED_AT'
  ],
  SISWA: [
    'SISWA_ID', 'USER_ID', 'NIS', 'NISN', 'JENIS_KELAMIN', 'TEMPAT_LAHIR',
    'TANGGAL_LAHIR', 'ALAMAT', 'FOTO_URL', 'STATUS', 'CREATED_AT', 'UPDATED_AT'
  ],
  GURU: [
    'GURU_ID', 'USER_ID', 'NIP', 'JENIS_GURU', 'NO_HP', 'ALAMAT',
    'STATUS', 'CREATED_AT', 'UPDATED_AT'
  ],
  ANGGOTA_KELAS: [
    'ANGGOTA_ID', 'SISWA_ID', 'KELAS_ID', 'TAHUN_ID',
    'TANGGAL_MASUK', 'TANGGAL_KELUAR', 'STATUS_KEANGGOTAAN', 'CREATED_AT'
  ],
  MAPEL: [
    'MAPEL_ID', 'KODE_MAPEL', 'NAMA_MAPEL', 'DESKRIPSI', 'STATUS', 'CREATED_AT'
  ],
  PENUGASAN_GURU: [
    'PENUGASAN_ID', 'GURU_ID', 'MAPEL_ID', 'KELAS_ID', 'TAHUN_ID', 'SEMESTER_ID',
    'KKM', 'BOBOT_PRESENSI', 'BOBOT_TUGAS', 'BOBOT_ASESMEN', 'STATUS', 'CREATED_AT'
  ],

  // C. Pembelajaran, Presensi & Tugas
  MATERI: [
    'MATERI_ID', 'PENUGASAN_ID', 'JUDUL', 'DESKRIPSI', 'KONTEN',
    'TANGGAL_PUBLIKASI', 'STATUS', 'CREATED_AT', 'UPDATED_AT', 'DELETED_AT'
  ],
  FILE_MATERI: [
    'FILE_ID', 'MATERI_ID', 'NAMA_FILE', 'DRIVE_FILE_ID', 'MIME_TYPE',
    'UKURAN_BYTE', 'URUTAN', 'UPLOADED_BY_USER_ID', 'CREATED_AT'
  ],
  PROGRES_MATERI: [
    'PROGRES_ID', 'MATERI_ID', 'SISWA_ID', 'STATUS_BACA',
    'PERTAMA_DIBUKA_AT', 'SELESAI_AT'
  ],
  SESI_PEMBELAJARAN: [
    'SESI_ID', 'PENUGASAN_ID', 'PERTEMUAN_KE', 'TANGGAL', 'TOPIK_JURNAL',
    'CATATAN_KEGIATAN', 'STATUS_SESI', 'CREATED_BY', 'CREATED_AT'
  ],
  PRESENSI_SISWA: [
    'PRESENSI_ID', 'SESI_ID', 'SISWA_ID', 'STATUS_HADIR', 'KETERANGAN', 'UPDATED_AT'
  ],
  TUGAS: [
    'TUGAS_ID', 'PENUGASAN_ID', 'JUDUL', 'DESKRIPSI', 'PETUNJUK',
    'DIBUKA_AT', 'BATAS_KUMPUL_AT', 'IZINKAN_TERLAMBAT', 'MAKS_SUBMISI',
    'STATUS', 'CREATED_AT', 'UPDATED_AT', 'DELETED_AT'
  ],
  PENGUMPULAN: [
    'PENGUMPULAN_ID', 'TUGAS_ID', 'SISWA_ID', 'SUBMISI_KE', 'JAWABAN_TEKS',
    'FILE_URL_DRIVE_ID', 'DIKUMPULKAN_AT', 'STATUS', 'CATATAN_GURU',
    'CREATED_AT', 'UPDATED_AT'
  ],

  // D. Bank Soal, Asesmen, Nilai & Diskusi
  ASESMEN: [
    'ASESMEN_ID', 'PENUGASAN_ID', 'JUDUL', 'DESKRIPSI', 'JENIS_ASESMEN',
    'DURASI_MENIT', 'DIBUKA_AT', 'DITUTUP_AT', 'ACAK_SOAL', 'ACAK_OPSI',
    'IZINKAN_ULANG', 'MAKS_PERCOBAAN', 'STATUS', 'CREATED_AT', 'UPDATED_AT', 'DELETED_AT'
  ],
  BANK_SOAL: [
    'SOAL_ID', 'MAPEL_ID', 'PEMILIK_GURU_ID', 'JENIS_SOAL', 'PERTANYAAN',
    'KUNCI_JAWABAN', 'PEMBAHASAN', 'TINGKAT_KESULITAN', 'STATUS',
    'CREATED_AT', 'UPDATED_AT', 'DELETED_AT'
  ],
  OPSI_SOAL: [
    'OPSI_ID', 'SOAL_ID', 'KODE_OPSI', 'TEKS_OPSI', 'IS_BENAR', 'URUTAN', 'CREATED_AT'
  ],
  ASESMEN_SOAL: [
    'ASESMEN_SOAL_ID', 'ASESMEN_ID', 'SOAL_ID', 'URUTAN', 'BOBOT',
    'SOAL_SNAPSHOT_JSON', 'CREATED_AT'
  ],
  HASIL_ASESMEN: [
    'HASIL_ID', 'ASESMEN_ID', 'SISWA_ID', 'PERCOBAAN_KE', 'MULAI_AT',
    'SELESAI_AT', 'STATUS_PENGERJAAN', 'STATUS_KOREKSI', 'CREATED_AT'
  ],
  JAWABAN_ASESMEN: [
    'JAWABAN_ID', 'HASIL_ID', 'ASESMEN_SOAL_ID', 'JAWABAN_SISWA_JSON',
    'IS_BENAR', 'SKOR_DIDAPAT', 'STATUS_KOREKSI', 'CATATAN_PENILAI', 'UPDATED_AT'
  ],
  NILAI: [
    'NILAI_ID', 'SISWA_ID', 'PENUGASAN_ID', 'SUMBER_JENIS', 'SUMBER_ID',
    'NILAI_ANGKA', 'NILAI_MAKSIMAL', 'BOBOT_PERSEN', 'PENILAI_USER_ID',
    'DINILAI_AT', 'CATATAN', 'STATUS_PUBLIKASI', 'PUBLISHED_AT'
  ],
  KOMENTAR: [
    'KOMENTAR_ID', 'USER_ID', 'REFERENSI_JENIS', 'REFERENSI_ID',
    'PARENT_KOMENTAR_ID', 'ISI_KOMENTAR', 'STATUS', 'CREATED_AT', 'UPDATED_AT'
  ]
};

/**
 * Daftar Sheet Transaksional yang dipindahkan ke Spreadsheet Arsip
 * saat prosedur pengarsipan akhir tahun ajaran dijalankan.
 */
const ARCHIVABLE_SHEETS = [
  SHEETS.ANGGOTA_KELAS,
  SHEETS.PENUGASAN_GURU,
  SHEETS.MATERI,
  SHEETS.FILE_MATERI,
  SHEETS.PROGRES_MATERI,
  SHEETS.SESI_PEMBELAJARAN,
  SHEETS.PRESENSI_SISWA,
  SHEETS.TUGAS,
  SHEETS.PENGUMPULAN,
  SHEETS.ASESMEN,
  SHEETS.ASESMEN_SOAL,
  SHEETS.HASIL_ASESMEN,
  SHEETS.JAWABAN_ASESMEN,
  SHEETS.NILAI,
  SHEETS.KOMENTAR
];

/**
 * Membaca konfigurasi rahasia & ID infrastruktur dari Script Properties.
 * Rahasia tidak pernah ditanam secara hardcode di dalam kode sumber.
 */
function getEnvConfig() {
  const props = PropertiesService.getScriptProperties();
  const env = {
    SPREADSHEET_ID: props.getProperty('SPREADSHEET_ID') || '',
    ARCHIVE_SPREADSHEET_ID: props.getProperty('ARCHIVE_SPREADSHEET_ID') || '',
    DRIVE_ROOT_FOLDER_ID: props.getProperty('DRIVE_ROOT_FOLDER_ID') || '',
    HMAC_SECRET: props.getProperty('HMAC_SECRET') || ''
  };

  if (!env.SPREADSHEET_ID) {
    throw new AppError(
      ERR_CODE.SYSTEM_UNAVAILABLE,
      'Script Property SPREADSHEET_ID belum dikonfigurasi di Project Settings.'
    );
  }
  if (!env.HMAC_SECRET || env.HMAC_SECRET.length < 16) {
    throw new AppError(
      ERR_CODE.SYSTEM_UNAVAILABLE,
      'Script Property HMAC_SECRET belum dikonfigurasi (minimal 16 karakter).'
    );
  }
  return env;
}

/**
 * Kelas Error Terstruktur untuk seluruh lapisan backend
 */
class AppError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'AppError';
    this.code = code || ERR_CODE.INTERNAL_ERROR;
    this.details = details || null;
  }
}

/**
 * Helper stempel waktu ISO-8601 zona waktu WIB (+07:00)
 */
function nowIso() {
  return Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
}