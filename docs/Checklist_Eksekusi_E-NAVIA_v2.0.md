# Master Checklist Eksekusi E-NAVIA v2.0
**SMPN 1 Panawangan (ESPANSA)**

> **Catatan Progres Terakhir (26 November 2026):**
> * **Status Selesai & Terverifikasi:** Tahap 0, Tahap 1, Tahap 2, dan Tahap 3 (Dashboard Admin, Manajemen Pengguna + Import Excel Siswa, Data Akademik, serta Mapel & Penugasan Guru sudah berjalan normal).
> * **Target Sesi Berikutnya:** **Tahap 4 — Modul Pembelajaran, Presensi & Tugas** (`05_LearningTaskService.gs` + tampilan Guru & Siswa di `index.html`).

---

## Tahap 0: Persiapan Lingkungan & Infrastruktur (Selesai)
* [x] **Backup Prototipe Lama:** Cadangan prototipe 11 *sheet* dan kode lama diamankan.
* [x] **Buat 2 File Google Spreadsheet Baru:** `E-NAVIA_DB_OPERASIONAL` (29 *sheet* aktif) dan `E-NAVIA_DB_ARSIP` (data historis).
* [x] **Buat Folder Root Google Drive:** Folder privat `E-NAVIA_STORAGE` untuk file materi, tugas siswa, dan *backup*.
* [x] **Siapkan Proyek Google Apps Script:** Konfigurasi 4 *Script Properties* (`SPREADSHEET_ID`, `ARCHIVE_SPREADSHEET_ID`, `DRIVE_ROOT_FOLDER_ID`, `HMAC_SECRET`).

---

## Tahap 1: Fondasi Backend Apps Script & Inisialisasi 29 Sheet (Selesai)
* [x] **`00_Config.gs`:** Konstanta 29 *sheet*, skema header kolom, kode error standar, dan pembaca `ScriptProperties`.
* [x] **`01_MainRouter.gs`:** Titik masuk `doPost(e)`, parser JSON `text/plain`, *global error handler*, pencatat `requestId`, dan pemetaan *action*.
* [x] **`02_AuthMiddleware.gs`:** *Hashing* sandi (HMAC-SHA256 + *salt* 1.000 iterasi), token sesi 8 jam, `TOKEN_VERSION`, *lockout* 5x gagal/15 menit, dan RBAC.
* [x] **`03_DbRepository.gs`:** *Memoized Sheet Reader* (1x baca per *sheet* per *request*), indeks $O(1)$, *Batch Writer* `setValues()` dengan `LockService`, dan `CacheService`.
* [x] **`09_DriveAndSetup.gs`:** Fungsi `setupDatabaseV2()` membentuk 29 *sheet* + akun Super Admin awal serta helper unggah Google Drive.
* [x] **Uji Inisialisasi & Deploy Web App:** 29 *sheet* terbentuk dan Web App `/exec` aktif.

---

## Tahap 2: Core Frontend SPA, Autentikasi & Manajemen Pengguna (Selesai)
* [x] **Kerangka Utama SPA (`index.html`):** Tailwind CSS, Manrope & Inter, SheetJS, Layar Login *Split-Screen*, App Shell responsif, Modal & Toast.
* [x] **Autentikasi & Keamanan Mandiri:** Login HMAC-SHA256, dialog **Wajib Ganti Sandi**, serta fitur **Ubah Kata Sandi Mandiri** di menu Profil.
* [x] **Dashboard Admin:** Statistik KPI sekolah, peringatan akun terkunci, dan 10 aktivitas Audit Log terbaru.
* [x] **Modul Manajemen Pengguna (`04_UserAcademicService.gs`):** CRUD Admin/Guru/Siswa, **Import Massal Siswa Excel (`.xlsx`)**, Reset Password, Toggle Status, dan Unlock Akun.

---

## Tahap 3: Modul Master Akademik & Penugasan Guru (Selesai & Terverifikasi)
* [x] **Manajemen Tahun Ajaran & Semester:** CRUD `TAHUN_AJARAN` & `SEMESTER` dengan pengaktifan periode tunggal.
* [x] **Manajemen Kelas & Wali Kelas:** CRUD `KELAS` (tingkat 7, 8, 9) beserta penetapan Wali Kelas.
* [x] **Keanggotaan Kelas & Kenaikan Massal:** Penempatan siswa ke kelas (validasi 1 kelas aktif/tahun) dan fitur **Kenaikan Kelas Massal**.
* [x] **Mapel & Penugasan Guru:** CRUD `MAPEL` dan `PENUGASAN_GURU` (Guru + Mapel + Kelas + KKM + Bobot Presensi/Tugas/Asesmen = 100%).

---

## Tahap 4: Modul Pembelajaran, Presensi & Tugas (Berikutnya)
* [ ] **Materi Pembelajaran (`05_LearningTaskService.gs`):** CRUD `MATERI`, unggah/tautan dokumen Google Drive (`FILE_MATERI`), serta fitur **Salin Materi ke Kelas Lain (Multi-Rombel)**.
* [ ] **Pelacakan Progres Siswa (`PROGRES_MATERI`):** Tombol tandai selesai belajar bagi siswa dan indikator persentase ketuntasan materi.
* [ ] **Presensi & Jurnal Mengajar:** Pencatatan `SESI_PEMBELAJARAN` (jurnal topik pertemuan) sekaligus input status kehadiran `PRESENSI_SISWA` (`H`, `S`, `I`, `A`) per kelas.
* [ ] **Tugas & Pengumpulan:** CRUD `TUGAS` (tenggat waktu, izin terlambat, maks submisi), unggah jawaban/file siswa (`PENGUMPULAN`), penilaian + catatan guru, serta fitur **Komentar/Diskusi (`KOMENTAR`)**.

---

## Tahap 5: Modul Bank Soal, Asesmen & Buku Nilai
* [ ] **Bank Soal (`06_AssessmentService.gs`):** CRUD `BANK_SOAL` & `OPSI_SOAL` per mapel/guru, dilengkapi fitur **Import Soal dari Excel (`.xlsx`)** dan pratinjau butir soal.
* [ ] **Pengaturan Asesmen & Snapshot:** CRUD `ASESMEN` (durasi, jadwal buka/tutup, acak soal/opsi, batas percobaan) yang menyalin soal ke `ASESMEN_SOAL` sebagai *snapshot* permanen.
* [ ] **Exam Player Anti-Curang (Siswa):** *Countdown timer* server-side, pengacakan soal & opsi per siswa, *auto-save* ke `localStorage` + *auto-sync* berkala, serta peringatan pindah tab.
* [ ] **Koreksi & Buku Nilai (`07_GradingAnalyticsService.gs`):** Koreksi otomatis Pilihan Ganda, koreksi manual esai, kalkulasi **Nilai Akhir Berbobot** (`NILAI`), publikasi nilai (`DRAFT`/`PUBLISHED`), dan Transkrip Nilai Siswa.

---

## Tahap 6: Analitik, Notifikasi, Laporan & Pengarsipan
* [ ] **Dashboard KPI & Learning Analytics:** Grafik interaktif Chart.js untuk Admin, Guru, dan Siswa.
* [ ] **Sistem Notifikasi (`NOTIFIKASI`):** Lonceng notifikasi di *header* untuk tugas baru, penilaian terbit, dan pengumuman.
* [ ] **Laporan & Rekapitulasi:** Rekap nilai & kehadiran per mapel, **Rekap Wali Kelas** lintas mapel, serta ekspor Excel (`.xlsx`) / CSV.
* [ ] **Audit Log, Pengaturan & Pengarsipan (`08_AdminArchiveService.gs`):** Penelusuran `AUDIT_LOG`, konfigurasi `PENGATURAN`, **One-Click Archive** (6 langkah atomik ke `E-NAVIA_DB_ARSIP`), dan *trigger* *backup* mingguan.

---

## Tahap 7: Pengujian Menyeluruh (QA) & Peluncuran Resmi
* [ ] **Uji Keamanan & RBAC:** Verifikasi batasan akses peran dan mekanisme *lockout* 5x salah sandi.
* [ ] **Uji Simulasi Kelas (Load Test):** Simulasi 32–36 perangkat serentak untuk menguji `LockService` dan *batch write*.
* [ ] **Uji Pemulihan (*Restore Drill*):** Uji pengembalian data dari *backup* dan pencarian data arsip.
* [ ] **Go-Live Produksi:** Bersihkan data uji, impor data nyata guru & siswa SMPN 1 Panawangan, dan terbitkan panduan singkat penggunaan.