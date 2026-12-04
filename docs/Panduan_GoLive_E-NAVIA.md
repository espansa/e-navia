# Panduan Go-Live & Pembersihan Data Uji — E-NAVIA v2.0
**SMPN 1 Panawangan (ESPANSA)**

Dokumen ini merupakan panduan operasional sebelum peluncuran resmi platform pembelajaran digital **E-NAVIA v2.0** untuk seluruh Guru dan Siswa SMPN 1 Panawangan.

---

## 1. Checklist Infrastruktur & Deployment Produksi

- [ ] **Google Apps Script (Backend 10 Modul `.gs`):**
  Pastikan seluruh 10 file di folder `backend/` telah disalin ke proyek Google Apps Script:
  `00_Config.gs`, `01_MainRouter.gs`, `02_AuthMiddleware.gs`, `03_DbRepository.gs`, `04_UserAcademicService.gs`, `05_LearningTaskService.gs`, `06_AssessmentService.gs`, `07_GradingAnalyticsService.gs`, `08_AdminArchiveService.gs`, `09_DriveAndSetup.gs`.
- [ ] **Script Properties (4 Kunci Wajib):**
  Periksa di **Project Settings > Script Properties**:
  - `SPREADSHEET_ID` (ID `E-NAVIA_DB_OPERASIONAL`)
  - `ARCHIVE_SPREADSHEET_ID` (ID `E-NAVIA_DB_ARSIP`)
  - `DRIVE_ROOT_FOLDER_ID` (ID folder `E-NAVIA_STORAGE`)
  - `HMAC_SECRET` (string acak minimal 32 karakter; jangan pernah dibagikan)
- [ ] **Deploy Web App (`/exec`):**
  - **Execute as:** `Me` (akun pengelola Google Workspace/Gmail)
  - **Who has access:** `Anyone`
  - Salin URL `/exec` hasil *deployment*.
- [ ] **Tanam URL API di Frontend (`index.html`):**
  - Buka `index.html` baris ~268, isi `const DEFAULT_API_URL = 'https://script.google.com/macros/s/.../exec';`.
  - *Push* `index.html`, `manifest.json`, `sw.js`, dan `assets/` ke repositori GitHub Pages.
- [ ] **Verifikasi PWA:**
  - Buka URL GitHub Pages di Chrome (Chromebook/Laptop/Android), pastikan muncul tombol **Install App / Add to Home Screen** (`manifest.json` & `sw.js` aktif).

---

## 2. Pengujian Pra-Rilis (QA & Simulasi)

1. **Uji Keamanan & RBAC:**
   - Login dengan akun salah sandi 5x berturut-turut -> pastikan muncul error `AUTH_423` (akun terkunci 15 menit) dan Admin dapat membuka kunci dari menu **Manajemen Pengguna**.
   - Pastikan akun Siswa/Guru tidak dapat memanggil *action* Admin (tertolak dengan `AUTH_403`).
2. **Uji Simulasi Kelas (Load Test 32–36 Perangkat):**
   - Uji input presensi serentak oleh beberapa guru dan pengerjaan kuis (*Exam Player*) oleh 1 rombel (32–36 siswa) untuk memastikan `LockService` dan *auto-sync* 30 detik berjalan mulus tanpa *timeout*.
3. **Uji Pemulihan (*Restore Drill*):**
   - Masuk sebagai Admin > **Laporan & Arsip > Pengaturan & Arsip**.
   - Klik **Backup Manual Sekarang** dan **Aktifkan Trigger Mingguan** (Minggu pukul 02.00 WIB).
   - Pastikan file cadangan muncul di Google Drive `E-NAVIA_STORAGE/Backup_Otomatis/`.

---

## 3. SOP Pembersihan Data Uji Sebelum Peluncuran Resmi

Sebelum memasukkan data nyata guru dan siswa, bersihkan data uji coba dari `E-NAVIA_DB_OPERASIONAL` dengan aman:

1. **Jalankan Backup Terlebih Dahulu:** Klik **Backup Manual Sekarang** sebagai cadangan kondisi awal.
2. **Sheet yang TIDAK BOLEH Dihapus:**
   - `ROLES` (`ROL-ADMIN`, `ROL-GURU`, `ROL-SISWA`)
   - `PENGATURAN` (`NAMA_SEKOLAH`, `SYSTEM_MAINTENANCE = FALSE`, `SCHEMA_VERSION`, `DEFAULT_KKM`)
   - Baris akun Super Admin utama pada `USERS` dan `USER_ROLES` (pastikan sandi Super Admin sudah diganti dari sandi bawaan!).
3. **Sheet Data Uji yang Dibersihkan (Hapus baris data mulai baris ke-2, pertahankan header baris ke-1):**
   - Akun uji coba di `USERS`, `USER_ROLES`, `SISWA`, `GURU` (kecuali Super Admin).
   - Data uji di `KELAS`, `ANGGOTA_KELAS`, `MAPEL`, `PENUGASAN_GURU`.
   - Seluruh transaksi uji di `MATERI`, `FILE_MATERI`, `PROGRES_MATERI`, `SESI_PEMBELAJARAN`, `PRESENSI_SISWA`, `TUGAS`, `PENGUMPULAN`, `ASESMEN`, `BANK_SOAL`, `OPSI_SOAL`, `ASESMEN_SOAL`, `HASIL_ASESMEN`, `JAWABAN_ASESMEN`, `NILAI`, `KOMENTAR`, `NOTIFIKASI`, `AUDIT_LOG`.
4. **Reset Periode Aktif:** Pastikan `TAHUN_AJARAN` dan `SEMESTER` aktif sudah sesuai tahun pelajaran berjalan.

---

## 4. Langkah Go-Live Produksi

1. Login sebagai **Admin** -> buka **Manajemen Pengguna**.
2. Tambahkan akun **Guru** satu per satu atau siapkan data NIP & Nama Lengkap.
3. Gunakan fitur **Import Excel Siswa (`.xlsx`)** untuk mengimpor seluruh siswa kelas 7, 8, dan 9 secara massal (maks. 300 siswa per unggahan).
4. Buka **Data Akademik** -> buat rombel kelas (mis. `7A`–`9H`), tetapkan **Wali Kelas**, dan masukkan siswa ke kelas masing-masing.
5. Buka **Mapel & Penugasan** -> daftarkan seluruh mata pelajaran resmi dan buat **Penugasan Guru Mengajar** beserta KKM & bobot nilai.
6. Bagikan tautan GitHub Pages E-NAVIA kepada Guru dan Siswa (ingatkan bahwa saat login pertama kali mereka akan diminta membuat kata sandi pribadi baru).
