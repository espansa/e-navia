# Aturan Pengembangan E-NAVIA v2.0 (SMPN 1 Panawangan)

## 1. Sumber Kebenaran Utama
- Selalu baca `docs/Blueprint_Final_E-NAVIA_v2.0.md` dan `docs/Checklist_Eksekusi_E-NAVIA_v2.0.md` sebelum membuat rencana atau mengubah kode.
- Skema database adalah **29 sheet operasional** pada Google Spreadsheet. Jangan mengubah nama sheet atau urutan kolom header yang sudah didefinisikan di `backend/00_Config.gs`.

## 2. Prinsip Arsitektur & Keamanan
- Frontend (GitHub Pages) berkomunikasi ke Backend (Google Apps Script) hanya via `HTTP POST` dengan `Content-Type: text/plain;charset=utf-8` (bebas CORS).
- Pemeriksaan RBAC (`assertRole`) wajib dilakukan di backend untuk setiap endpoint.
- Gunakan `getTableRows()` (memoized 1x read), `getTableIndex()` (O(1)), `appendRowsBatch()`, dan `updateRowById()` dari `03_DbRepository.gs`.
- JANGAN PERNAH menuliskan `HMAC_SECRET`, `SPREADSHEET_ID`, atau kredensial asli ke dalam kode sumber atau commit Git.

## 3. Aturan Perlindungan Kode Existing
- Fitur **Tahap 0–3** (Login Split-Screen, Wajib Ganti Sandi, Dashboard Admin, Manajemen Pengguna + Import Excel Siswa, Data Akademik, Mapel & Penugasan Guru) sudah berjalan dan terverifikasi.
- Dilarang menghapus atau menimpa fungsi view yang sudah berjalan saat menambahkan modul Tahap 4–7.
- Pertahankan palet warna resmi: Navy (`#142C50`), Digital Blue (`#258BD8`), Cyan (`#38BBD1`), Gold (`#F2B84B`), font Manrope & Inter.

## 4. Prosedur Setiap Selesai Tahap
- Perbarui status centang `[x]` pada `docs/Checklist_Eksekusi_E-NAVIA_v2.0.md`.
- Berikan ringkasan file yang diubah, daftar action API baru, dan langkah verifikasi.