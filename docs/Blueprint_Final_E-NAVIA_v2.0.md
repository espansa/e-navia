# DOKUMEN DESAIN INDUK FINAL: E-NAVIA (BLUEPRINT v2.0)
**ESPANSA Network for Academic Vision, Innovation & Achievement**  
*Navigate Knowledge, Create the Future*  
**Institusi:** SMPN 1 Panawangan (ESPANSA)  
**Status Dokumen:** Final & Approved Baseline (Siap Implementasi)

---

## 1. Ringkasan Eksekutif
**E-NAVIA** adalah ekosistem pembelajaran digital terpadu untuk SMPN 1 Panawangan yang menyatukan distribusi materi, presensi dan jurnal mengajar, penugasan, bank soal dan asesmen, kalkulasi nilai berbobot, pemantauan progres belajar, notifikasi, komunikasi pembelajaran, serta administrasi akademik dalam satu platform berbasis peran (*Role-Based Access Control*).

* **Target Pengguna:** Admin, Guru, dan Siswa.
* **Dukungan Perangkat:** Chromebook, laptop, tablet, dan ponsel pintar (*Progressive Web App* / PWA).
* **Arsitektur Sistem:** *Modular Monolith* dengan pemisahan *Frontend* statis (**GitHub Pages**) dan *Backend REST API* (**Google Apps Script**), menggunakan database operasional terstruktur (**Google Spreadsheet 29 Sheet**), **Spreadsheet Arsip terpisah**, serta penyimpanan berkas terproteksi di **Google Drive**.

---

## 2. Identitas, Branding & Standar UI/UX

| Elemen | Keputusan Desain Final |
| :--- | :--- |
| **Nama Aplikasi** | **E-NAVIA** |
| **Kepanjangan** | ESPANSA Network for Academic Vision, Innovation & Achievement |
| **Tagline** | *Navigate Knowledge, Create the Future* |
| **Institusi** | SMPN 1 Panawangan |
| **Monogram** | E-N |
| **Karakter Visual** | Modern, minimalis, profesional, akademik, inovatif |
| **Tipografi** | **Manrope** (Heading/Judul) & **Inter** (Isi teks, label, tabel, antarmuka) |

### 2.1 Palet Warna Resmi
* **Navy Blue (`#142C50`):** Warna utama, *sidebar*, *heading*, dan elemen identitas.
* **Digital Blue (`#258BD8`):** Tombol aksi utama, tautan, dan *highlight* interaktif.
* **Cyan (`#38BBD1`):** Aksen sekunder, status informatif, dan visual pendukung.
* **Gold (`#F2B84B`):** Aksen identitas sekolah dan penekanan khusus.

### 2.2 Standar Antarmuka yang Dipertahankan
* **Layar Login Split-Screen:** Kartu dua kolom responsif dengan panel identitas gradien biru di sisi kiri (memuat logo E-NAVIA berbingkai putih proporsional agar kontras dan tajam) serta formulir masuk yang bersih di sisi kanan.
* **App Shell Konsisten:** *Sidebar* Navy dengan bingkai putih pada logo sudut kiri atas, *topbar* kontekstual (identitas sekolah, tahun pelajaran aktif, lonceng notifikasi, profil), *breadcrumb*, *skeleton loading*, *modal*, dan *toast*.

---

## 3. Peran, Hak Akses (RBAC) & Struktur Navigasi

Pemeriksaan izin wajib dilakukan secara ketat di sisi **Backend/API** pada setiap permintaan, bukan sekadar menyembunyikan menu pada antarmuka.

| Peran | Lingkup Hak Akses & Wewenang |
| :--- | :--- |
| **Admin** | Konfigurasi platform, manajemen pengguna (CRUD & import Excel), tahun ajaran, semester, kelas, kenaikan kelas massal, mata pelajaran, penugasan guru, monitoring pembelajaran, laporan, audit log, keamanan akun (*unlock* & *reset*), serta pengarsipan tahun ajaran. |
| **Guru** | Mengelola kelas & mata pelajaran yang ditugaskan; membuat dan menyalin materi (multi-rombel); mencatat presensi & jurnal mengajar; mengelola tugas; menyusun bank soal (manual & import Excel) serta asesmen; melakukan koreksi; dan memublikasikan nilai. |
| **Siswa** | Mengakses materi sesuai kelas, menandai progres belajar, mengumpulkan tugas, mengerjakan kuis/ujian melalui *Exam Player* anti-curang, memantau transkrip nilai & kehadiran yang telah dipublikasikan, serta mengelola profil dan kata sandi mandiri. |

### 3.1 Struktur Navigasi per Peran
* **Admin (9 Menu):** Dashboard, User Management, Academic Data, Subjects & Assignments, Learning Monitoring, Assessments, Reports, System Settings, Audit & Archive.
* **Guru (8 Menu):** Dashboard, My Classes & Attendance, My Subjects, Materials, Tasks, Question Bank & Assessments, Grading & Gradebook, Learning Reports.
* **Siswa (7 Menu):** Home, Subjects, Learning Materials, Tasks, Quizzes & Exams, Learning Results, Profile.

---

## 4. Arsitektur Teknologi & Alur Data

```text
[Admin / Guru / Siswa]
        │
        ▼ (HTTPS SPA + PWA)
[Frontend: GitHub Pages] ──(Stale-While-Revalidate Cache + SheetJS + Chart.js)
        │
        ▼ (HTTP POST text/plain;charset=utf-8 + HMAC Token)
[Backend: Google Apps Script Web App (10 Modul .gs)]
        ├──► AuthMiddleware (HMAC-SHA256, RBAC, Lockout 5x/15m)
        ├──► DbRepository (Memoized 1x Read, O(1) Index, LockService Batch Write, CacheService)
        ├──► Google Spreadsheet Utama (29 Sheet Operasional - Privat)
        ├──► Google Spreadsheet Arsip (Data Historis Tahunan - Privat)
        └──► Google Drive Storage (Folder Privat Materi & Tugas Siswa)
```

---

## 5. Desain Database Operasional Final (29 Sheet Relasional)

Database operasional menggunakan satu Google Spreadsheet utama yang bersifat privat dengan **29 sheet relasional** (26 *sheet* baseline v1.0 ditambah 3 *sheet* untuk pelacakan progres materi, jurnal sesi pembelajaran, dan presensi siswa).

### Kelompok A: Sistem, Keamanan & Pengguna (6 Sheet)
1. **`PENGATURAN`**  
   `KUNCI (PK), NILAI, JENIS_NILAI, KETERANGAN, UPDATED_AT, UPDATED_BY_USER_ID (FK)`
2. **`USERS`**  
   `USER_ID (PK), USERNAME (UQ), EMAIL, PASSWORD_HASH, PASSWORD_SALT, NAMA_LENGKAP, FOTO_URL, STATUS, FAILED_LOGIN_COUNT, LOCKED_UNTIL, TOKEN_VERSION, WAJIB_GANTI_SANDI, LAST_LOGIN_AT, CREATED_AT, UPDATED_AT, DELETED_AT`
3. **`ROLES`**  
   `ROLE_ID (PK), NAMA_ROLE (UQ), DESKRIPSI, STATUS`
4. **`USER_ROLES`**  
   `USER_ROLE_ID (PK), USER_ID (FK), ROLE_ID (FK), STATUS, ASSIGNED_AT, ASSIGNED_BY_USER_ID (FK)`
5. **`AUDIT_LOG`**  
   `LOG_ID (PK), USER_ID (FK), AKSI, MODUL, REFERENSI_JENIS, REFERENSI_ID, DATA_SEBELUM_JSON, DATA_SESUDAH_JSON, KETERANGAN, CREATED_AT`
6. **`NOTIFIKASI`**  
   `NOTIFIKASI_ID (PK), USER_ID (FK), JUDUL, PESAN, JENIS, REFERENSI_JENIS, REFERENSI_ID, STATUS_BACA, DIBACA_AT, CREATED_AT`

### Kelompok B: Master Akademik & Penugasan (8 Sheet)
7. **`TAHUN_AJARAN`**  
   `TAHUN_ID (PK), NAMA_TAHUN, TANGGAL_MULAI, TANGGAL_SELESAI, STATUS, CREATED_AT`
8. **`SEMESTER`**  
   `SEMESTER_ID (PK), TAHUN_ID (FK), KODE_SEMESTER, NAMA_SEMESTER, TANGGAL_MULAI, TANGGAL_SELESAI, STATUS`
9. **`KELAS`**  
   `KELAS_ID (PK), TAHUN_ID (FK), TINGKAT, NAMA_KELAS, WALI_KELAS_ID (FK), STATUS, CREATED_AT`
10. **`SISWA`**  
    `SISWA_ID (PK), USER_ID (FK, UQ), NIS (UQ), NISN, JENIS_KELAMIN, TEMPAT_LAHIR, TANGGAL_LAHIR, ALAMAT, FOTO_URL, STATUS, CREATED_AT, UPDATED_AT`
11. **`GURU`**  
    `GURU_ID (PK), USER_ID (FK, UQ), NIP, JENIS_GURU, NO_HP, ALAMAT, STATUS, CREATED_AT, UPDATED_AT`
12. **`ANGGOTA_KELAS`**  
    `ANGGOTA_ID (PK), SISWA_ID (FK), KELAS_ID (FK), TAHUN_ID (FK), TANGGAL_MASUK, TANGGAL_KELUAR, STATUS_KEANGGOTAAN, CREATED_AT`
13. **`MAPEL`**  
    `MAPEL_ID (PK), KODE_MAPEL (UQ), NAMA_MAPEL, DESKRIPSI, STATUS, CREATED_AT`
14. **`PENUGASAN_GURU`**  
    `PENUGASAN_ID (PK), GURU_ID (FK), MAPEL_ID (FK), KELAS_ID (FK), TAHUN_ID (FK), SEMESTER_ID (FK), KKM, BOBOT_PRESENSI, BOBOT_TUGAS, BOBOT_ASESMEN, STATUS, CREATED_AT`

### Kelompok C: Pembelajaran, Presensi & Tugas (7 Sheet)
15. **`MATERI`**  
    `MATERI_ID (PK), PENUGASAN_ID (FK), JUDUL, DESKRIPSI, KONTEN, TANGGAL_PUBLIKASI, STATUS, CREATED_AT, UPDATED_AT, DELETED_AT`
16. **`FILE_MATERI`**  
    `FILE_ID (PK), MATERI_ID (FK), NAMA_FILE, DRIVE_FILE_ID, MIME_TYPE, UKURAN_BYTE, URUTAN, UPLOADED_BY_USER_ID (FK), CREATED_AT`
17. **`PROGRES_MATERI`** *(Baru — Pelacakan Ketuntasan Belajar Mandiri)*  
    `PROGRES_ID (PK), MATERI_ID (FK), SISWA_ID (FK), STATUS_BACA, PERTAMA_DIBUKA_AT, SELESAI_AT`
18. **`SESI_PEMBELAJARAN`** *(Baru — Jurnal Mengajar Guru)*  
    `SESI_ID (PK), PENUGASAN_ID (FK), PERTEMUAN_KE, TANGGAL, TOPIK_JURNAL, CATATAN_KEGIATAN, STATUS_SESI, CREATED_BY (FK), CREATED_AT`
19. **`PRESENSI_SISWA`** *(Baru — Kehadiran Siswa per Pertemuan)*  
    `PRESENSI_ID (PK), SESI_ID (FK), SISWA_ID (FK), STATUS_HADIR, KETERANGAN, UPDATED_AT`
20. **`TUGAS`**  
    `TUGAS_ID (PK), PENUGASAN_ID (FK), JUDUL, DESKRIPSI, PETUNJUK, DIBUKA_AT, BATAS_KUMPUL_AT, IZINKAN_TERLAMBAT, MAKS_SUBMISI, STATUS, CREATED_AT, UPDATED_AT, DELETED_AT`
21. **`PENGUMPULAN`**  
    `PENGUMPULAN_ID (PK), TUGAS_ID (FK), SISWA_ID (FK), SUBMISI_KE, JAWABAN_TEKS, FILE_URL_DRIVE_ID, DIKUMPULKAN_AT, STATUS, CATATAN_GURU, CREATED_AT, UPDATED_AT`

### Kelompok D: Bank Soal, Asesmen, Nilai & Diskusi (8 Sheet)
22. **`ASESMEN`**  
    `ASESMEN_ID (PK), PENUGASAN_ID (FK), JUDUL, DESKRIPSI, JENIS_ASESMEN, DURASI_MENIT, DIBUKA_AT, DITUTUP_AT, ACAK_SOAL, ACAK_OPSI, IZINKAN_ULANG, MAKS_PERCOBAAN, STATUS, CREATED_AT, UPDATED_AT, DELETED_AT`
23. **`BANK_SOAL`**  
    `SOAL_ID (PK), MAPEL_ID (FK), PEMILIK_GURU_ID (FK), JENIS_SOAL, PERTANYAAN, KUNCI_JAWABAN, PEMBAHASAN, TINGKAT_KESULITAN, STATUS, CREATED_AT, UPDATED_AT, DELETED_AT`
24. **`OPSI_SOAL`**  
    `OPSI_ID (PK), SOAL_ID (FK), KODE_OPSI, TEKS_OPSI, IS_BENAR, URUTAN, CREATED_AT`
25. **`ASESMEN_SOAL`**  
    `ASESMEN_SOAL_ID (PK), ASESMEN_ID (FK), SOAL_ID (FK), URUTAN, BOBOT, SOAL_SNAPSHOT_JSON, CREATED_AT`
26. **`HASIL_ASESMEN`**  
    `HASIL_ID (PK), ASESMEN_ID (FK), SISWA_ID (FK), PERCOBAAN_KE, MULAI_AT, SELESAI_AT, STATUS_PENGERJAAN, STATUS_KOREKSI, CREATED_AT`
27. **`JAWABAN_ASESMEN`**  
    `JAWABAN_ID (PK), HASIL_ID (FK), ASESMEN_SOAL_ID (FK), JAWABAN_SISWA_JSON, IS_BENAR, SKOR_DIDAPAT, STATUS_KOREKSI, CATATAN_PENILAI, UPDATED_AT`
28. **`NILAI`**  
    `NILAI_ID (PK), SISWA_ID (FK), PENUGASAN_ID (FK), SUMBER_JENIS, SUMBER_ID, NILAI_ANGKA, NILAI_MAKSIMAL, BOBOT_PERSEN, PENILAI_USER_ID (FK), DINILAI_AT, CATATAN, STATUS_PUBLIKASI, PUBLISHED_AT`
29. **`KOMENTAR`**  
    `KOMENTAR_ID (PK), USER_ID (FK), REFERENSI_JENIS, REFERENSI_ID, PARENT_KOMENTAR_ID (FK), ISI_KOMENTAR, STATUS, CREATED_AT, UPDATED_AT`

### Aturan Integritas Relasi Kunci
* **ID Permanen & Soft Delete:** Seluruh entitas menggunakan ID string permanen (bukan nomor baris sheet). Penghapusan entitas induk mengisi `DELETED_AT` agar riwayat nilai dan pengumpulan tidak terputus.
* **Keanggotaan Kelas Tunggal:** Satu siswa hanya boleh memiliki satu status `AKTIF` pada `ANGGOTA_KELAS` dalam satu `TAHUN_ID` yang sama.
* **Snapshot Soal Asesmen:** Saat soal ditambahkan ke asesmen, struktur soal dan opsi dibekukan dalam `SOAL_SNAPSHOT_JSON` pada `ASESMEN_SOAL` sehingga penyuntingan bank soal di masa depan tidak merusak integritas ujian yang sudah berjalan.

---

## 6. Spesifikasi API, Autentikasi & Keamanan

### 6.1 Kontrak Komunikasi JSON
* **Metode:** `HTTP POST` tunggal ke Web App URL Apps Script dengan header `Content-Type: text/plain;charset=utf-8` (bebas blokir *CORS Preflight*).
* **Payload Request:** `{ "action": "<modul.aksi>", "token": "<HMAC_TOKEN>", "requestId": "<UUID>", "payload": { ... } }`
* **Payload Response:** `{ "success": true, "code": "OK_200", "message": "...", "data": { ... }, "meta": { "serverTime": "...", "executionMs": 320 } }`

### 6.2 Kode Error Terstandar
* `AUTH_401`: Token tidak valid, kedaluwarsa, atau telah dicabut (`TOKEN_VERSION` berubah).
* `AUTH_403`: Pelanggaran hak akses RBAC atau kepemilikan kelas/mapel.
* `AUTH_423`: Akun terkunci sementara selama 15 menit setelah 5 kali kegagalan login.
* `VAL_400`: Kegagalan validasi input atau pelanggaran integritas relasi data.
* `BIZ_409`: Konflik aturan bisnis (melewati tenggat tugas, melebihi `MAKS_PERCOBAAN`, atau waktu ujian habis).
* `SYS_503`: Batas tunggu `LockService` terlampaui atau gangguan kuota layanan Google.

### 6.3 Kebijakan Kriptografi & Sesi
* **Password Hashing:** Kombinasi `PASSWORD_SALT` acak 32 karakter + HMAC-SHA256 berlapis (1.000 iterasi). Tidak ada sandi *plaintext*.
* **Stateless Signed Token:** Token sesi ditandatangani dengan `HMAC_SECRET` (disimpan eksklusif di `ScriptProperties`), memuat `{ uid, role, ver, iat, exp }` dengan masa berlaku **8 jam**. Validasi token berjalan dalam kompleksitas $O(1)$ dan otomatis gugur bila `TOKEN_VERSION` pada `USERS` dinaikkan (saat *logout*, ganti sandi, atau penonaktifan akun).
* **Pemulihan Sandi:** Reset oleh Admin menghasilkan sandi sementara dengan flag `WAJIB_GANTI_SANDI = TRUE`, yang memaksa pengguna membuat sandi pribadi baru pada layar pertama setelah masuk.

---

## 7. Struktur Kode Backend & Frontend

### 7.1 Backend Google Apps Script (10 Modul `.gs`)
```text
apps-script-backend/
├── 00_Config.gs                  # Konstanta 29 sheet, kode error, pembaca ScriptProperties
├── 01_MainRouter.gs              # doPost(e), global error handler, routing action
├── 02_AuthMiddleware.gs          # Verifikasi HMAC token, RBAC guard, lockout 5x/15m, hashing
├── 03_DbRepository.gs            # Memoized 1x reader, O(1) index, LockService batch writer, CacheService
├── 04_UserAcademicService.gs     # Users, Roles, Siswa, Guru, Tapel, Semester, Kelas, Mapel, Penugasan, Import Excel
├── 05_LearningTaskService.gs     # Materi, FileMateri, ProgresMateri, SesiPembelajaran, PresensiSiswa, Tugas, Pengumpulan, Komentar
├── 06_AssessmentService.gs       # BankSoal, OpsiSoal, Asesmen, Snapshot JSON, Exam Player Sync, Auto-Grading
├── 07_GradingAnalyticsService.gs # Kalkulasi Nilai Berbobot, Publikasi Nilai, Transkrip, KPI & Rekap Laporan
├── 08_AdminArchiveService.gs     # Pengaturan, Notifikasi, AuditLog, Prosedur Pengarsipan Atomik
└── 09_DriveAndSetup.gs           # Struktur folder Google Drive, upload file, skrip inisialisasi 29 sheet
```

### 7.2 Frontend GitHub Pages (SPA + PWA Modular)
```text
e-navia-frontend/
├── index.html                    # Kerangka utama SPA (Tailwind CSS, Manrope & Inter, Chart.js, SheetJS)
├── manifest.json                 # Konfigurasi PWA (installable di Chromebook & HP)
├── sw.js                         # Service Worker caching aset statis
├── assets/
│   └── Logo E-NAVIA.png          # Logo resmi sekolah
├── css/
│   └── app.css                   # Design system tokens, animasi skeleton, print stylesheet
└── js/
    ├── core/
    │   ├── config.js             # Endpoint API & identitas sekolah
    │   ├── apiClient.js          # Fetch wrapper, auto-inject token, Stale-While-Revalidate cache
    │   ├── store.js              # State management global
    │   └── router.js             # Hash/State router dengan Role Route Guard & Breadcrumb
    ├── components/
    │   ├── uiKit.js              # Modal, Drawer, Toast, Badge, EmptyState, Skeleton, ConfirmDialog
    │   ├── dataTable.js          # Tabel reusable (pencarian, filter, paginasi, ekspor XLSX/CSV)
    │   └── mediaViewer.js        # Smart Embed YouTube & Google Drive
    └── modules/
        ├── authView.js           # Layar Login Split-Screen, Wajib Ganti Sandi, Profil Mandiri
        ├── adminView.js          # Dashboard, Users+Import Excel, Akademik, Mapel, Monitoring, Laporan, Audit & Arsip
        ├── guruView.js           # Dashboard, Kelas & Presensi, Mapel, Materi Multi-Rombel, Tugas, Bank Soal+Import, Penilaian
        └── siswaView.js          # Beranda, Mapel, Materi+Progres, Tugas, Exam Player Anti-Curang, Hasil Belajar, Profil
```

---

## 8. Aturan Operasional, Performa & Pengarsipan

1. **Optimasi Performa & Kuota Google:**
   * Seluruh operasi baca menggunakan **1x `getDataRange().getValues()` per sheet per request** dan seluruh operasi tulis massal menggunakan **1x `setValues()`** di dalam `LockService`.
   * *Frontend* menerapkan pola *Stale-While-Revalidate* dengan `sessionStorage` dan *Backend* menggunakan `CacheService` (TTL 120 detik) untuk ringkasan dashboard agar waktu muat halaman di bawah 0,5 detik.
2. **SOP Pengarsipan Akhir Tahun Ajaran (6 Langkah Atomik):**
   * **Langkah 1:** Aktifkan mode pemeliharaan (`SYSTEM_MAINTENANCE = TRUE`).
   * **Langkah 2:** Buat salinan *backup* penuh Spreadsheet Operasional ke folder Drive `/E-NAVIA_STORAGE/Backup_Pra_Arsip/`.
   * **Langkah 3:** Salin seluruh baris transaksi yang terkait dengan `TAHUN_ID` yang ditutup ke **Spreadsheet Arsip** dengan mempertahankan ID asli. Data master (`USERS`, `SISWA`, `GURU`, `MAPEL`, `BANK_SOAL`) tetap tinggal di database operasional.
   * **Langkah 4:** Validasi *checksum* jumlah baris dan Primary Key antara sumber dan arsip. Jika selisih $\neq 0$, proses dibatalkan (*rollback*).
   * **Langkah 5:** Hapus baris yang telah tervalidasi dari Spreadsheet Operasional agar kapasitas sel tetap ringan ($< 150.000$ sel per tahun).
   * **Langkah 6:** Catat transaksi ke `AUDIT_LOG` dan nonaktifkan mode pemeliharaan.
3. **Jadwal Backup Otomatis:**
   * *Time-Driven Trigger* mingguan (setiap Minggu pukul 02.00 WIB) untuk mencadangkan Spreadsheet Operasional dan Arsip ke Google Drive dengan retensi 12 salinan terakhir.