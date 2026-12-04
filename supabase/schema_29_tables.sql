-- ============================================================================
-- E-NAVIA v2.0 - SKEMA DATABASE RELASIONAL SUPABASE POSTGRESQL (29 TABEL)
-- Mengacu penuh pada SCHEMA_29_SHEETS di backend/00_Config.gs
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- KELOMPOK A: SISTEM, KEAMANAN & PENGGUNA (6 TABEL)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.pengaturan (
  kunci TEXT PRIMARY KEY,
  nilai TEXT DEFAULT '',
  jenis_nilai TEXT DEFAULT 'STRING',
  keterangan TEXT DEFAULT '',
  updated_at TEXT DEFAULT '',
  updated_by_user_id TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.users (
  user_id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  email TEXT DEFAULT '',
  password_hash TEXT NOT NULL,
  password_salt TEXT DEFAULT '',
  nama_lengkap TEXT NOT NULL,
  foto_url TEXT DEFAULT '',
  status TEXT DEFAULT 'Aktif',
  failed_login_count INTEGER DEFAULT 0,
  locked_until TEXT DEFAULT '',
  token_version INTEGER DEFAULT 1,
  wajib_ganti_sandi TEXT DEFAULT 'TRUE',
  last_login_at TEXT DEFAULT '',
  created_at TEXT DEFAULT '',
  updated_at TEXT DEFAULT '',
  deleted_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.roles (
  role_id TEXT PRIMARY KEY,
  nama_role TEXT UNIQUE NOT NULL,
  deskripsi TEXT DEFAULT '',
  status TEXT DEFAULT 'Aktif'
);

CREATE TABLE IF NOT EXISTS public.user_roles (
  user_role_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES public.roles(role_id) ON DELETE CASCADE,
  status TEXT DEFAULT 'Aktif',
  assigned_at TEXT DEFAULT '',
  assigned_by_user_id TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.audit_log (
  log_id TEXT PRIMARY KEY,
  user_id TEXT DEFAULT '',
  aksi TEXT NOT NULL,
  modul TEXT DEFAULT '',
  referensi_jenis TEXT DEFAULT '',
  referensi_id TEXT DEFAULT '',
  data_sebelum_json TEXT DEFAULT '',
  data_sesudah_json TEXT DEFAULT '',
  keterangan TEXT DEFAULT '',
  created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.notifikasi (
  notifikasi_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  judul TEXT NOT NULL,
  pesan TEXT DEFAULT '',
  jenis TEXT DEFAULT 'INFO',
  referensi_jenis TEXT DEFAULT '',
  referensi_id TEXT DEFAULT '',
  status_baca TEXT DEFAULT 'BELUM_DIBACA',
  dibaca_at TEXT DEFAULT '',
  created_at TEXT DEFAULT ''
);

-- ============================================================================
-- KELOMPOK B: MASTER AKADEMIK & PENUGASAN (8 TABEL)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.tahun_ajaran (
  tahun_id TEXT PRIMARY KEY,
  nama_tahun TEXT NOT NULL,
  tanggal_mulai TEXT DEFAULT '',
  tanggal_selesai TEXT DEFAULT '',
  status TEXT DEFAULT 'Aktif',
  created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.semester (
  semester_id TEXT PRIMARY KEY,
  tahun_id TEXT NOT NULL REFERENCES public.tahun_ajaran(tahun_id) ON DELETE CASCADE,
  kode_semester TEXT NOT NULL,
  nama_semester TEXT NOT NULL,
  tanggal_mulai TEXT DEFAULT '',
  tanggal_selesai TEXT DEFAULT '',
  status TEXT DEFAULT 'Aktif'
);

CREATE TABLE IF NOT EXISTS public.kelas (
  kelas_id TEXT PRIMARY KEY,
  tahun_id TEXT NOT NULL REFERENCES public.tahun_ajaran(tahun_id) ON DELETE CASCADE,
  tingkat TEXT NOT NULL,
  nama_kelas TEXT NOT NULL,
  wali_kelas_id TEXT DEFAULT '',
  status TEXT DEFAULT 'Aktif',
  created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.siswa (
  siswa_id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  nis TEXT UNIQUE NOT NULL,
  nisn TEXT DEFAULT '',
  jenis_kelamin TEXT DEFAULT '',
  tempat_lahir TEXT DEFAULT '',
  tanggal_lahir TEXT DEFAULT '',
  alamat TEXT DEFAULT '',
  foto_url TEXT DEFAULT '',
  status TEXT DEFAULT 'Aktif',
  created_at TEXT DEFAULT '',
  updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.guru (
  guru_id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  nip TEXT DEFAULT '',
  jenis_guru TEXT DEFAULT 'Guru Mapel',
  no_hp TEXT DEFAULT '',
  alamat TEXT DEFAULT '',
  status TEXT DEFAULT 'Aktif',
  created_at TEXT DEFAULT '',
  updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.anggota_kelas (
  anggota_id TEXT PRIMARY KEY,
  siswa_id TEXT NOT NULL REFERENCES public.siswa(siswa_id) ON DELETE CASCADE,
  kelas_id TEXT NOT NULL REFERENCES public.kelas(kelas_id) ON DELETE CASCADE,
  tahun_id TEXT NOT NULL REFERENCES public.tahun_ajaran(tahun_id) ON DELETE CASCADE,
  tanggal_masuk TEXT DEFAULT '',
  tanggal_keluar TEXT DEFAULT '',
  status_keanggotaan TEXT DEFAULT 'Aktif',
  created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.mapel (
  mapel_id TEXT PRIMARY KEY,
  kode_mapel TEXT UNIQUE NOT NULL,
  nama_mapel TEXT NOT NULL,
  deskripsi TEXT DEFAULT '',
  status TEXT DEFAULT 'Aktif',
  created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.penugasan_guru (
  penugasan_id TEXT PRIMARY KEY,
  guru_id TEXT NOT NULL REFERENCES public.guru(guru_id) ON DELETE CASCADE,
  mapel_id TEXT NOT NULL REFERENCES public.mapel(mapel_id) ON DELETE CASCADE,
  kelas_id TEXT NOT NULL REFERENCES public.kelas(kelas_id) ON DELETE CASCADE,
  tahun_id TEXT NOT NULL REFERENCES public.tahun_ajaran(tahun_id) ON DELETE CASCADE,
  semester_id TEXT NOT NULL REFERENCES public.semester(semester_id) ON DELETE CASCADE,
  kkm NUMERIC DEFAULT 75,
  bobot_presensi NUMERIC DEFAULT 10,
  bobot_tugas NUMERIC DEFAULT 40,
  bobot_asesmen NUMERIC DEFAULT 50,
  status TEXT DEFAULT 'Aktif',
  created_at TEXT DEFAULT ''
);

-- ============================================================================
-- KELOMPOK C: PEMBELAJARAN, PRESENSI & TUGAS (7 TABEL)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.materi (
  materi_id TEXT PRIMARY KEY,
  penugasan_id TEXT NOT NULL REFERENCES public.penugasan_guru(penugasan_id) ON DELETE CASCADE,
  judul TEXT NOT NULL,
  deskripsi TEXT DEFAULT '',
  konten TEXT DEFAULT '',
  tanggal_publikasi TEXT DEFAULT '',
  status TEXT DEFAULT 'Published',
  created_at TEXT DEFAULT '',
  updated_at TEXT DEFAULT '',
  deleted_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.file_materi (
  file_id TEXT PRIMARY KEY,
  materi_id TEXT NOT NULL REFERENCES public.materi(materi_id) ON DELETE CASCADE,
  nama_file TEXT NOT NULL,
  drive_file_id TEXT DEFAULT '',
  mime_type TEXT DEFAULT '',
  ukuran_byte BIGINT DEFAULT 0,
  urutan INTEGER DEFAULT 1,
  uploaded_by_user_id TEXT DEFAULT '',
  created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.progres_materi (
  progres_id TEXT PRIMARY KEY,
  materi_id TEXT NOT NULL REFERENCES public.materi(materi_id) ON DELETE CASCADE,
  siswa_id TEXT NOT NULL REFERENCES public.siswa(siswa_id) ON DELETE CASCADE,
  status_baca TEXT DEFAULT 'DIBACA',
  pertama_dibuka_at TEXT DEFAULT '',
  selesai_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.sesi_pembelajaran (
  sesi_id TEXT PRIMARY KEY,
  penugasan_id TEXT NOT NULL REFERENCES public.penugasan_guru(penugasan_id) ON DELETE CASCADE,
  pertemuan_ke INTEGER DEFAULT 1,
  tanggal TEXT DEFAULT '',
  topik_jurnal TEXT NOT NULL,
  catatan_kegiatan TEXT DEFAULT '',
  status_sesi TEXT DEFAULT 'Selesai',
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.presensi_siswa (
  presensi_id TEXT PRIMARY KEY,
  sesi_id TEXT NOT NULL REFERENCES public.sesi_pembelajaran(sesi_id) ON DELETE CASCADE,
  siswa_id TEXT NOT NULL REFERENCES public.siswa(siswa_id) ON DELETE CASCADE,
  status_hadir TEXT DEFAULT 'H',
  keterangan TEXT DEFAULT '',
  updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.tugas (
  tugas_id TEXT PRIMARY KEY,
  penugasan_id TEXT NOT NULL REFERENCES public.penugasan_guru(penugasan_id) ON DELETE CASCADE,
  judul TEXT NOT NULL,
  deskripsi TEXT DEFAULT '',
  petunjuk TEXT DEFAULT '',
  dibuka_at TEXT DEFAULT '',
  batas_kumpul_at TEXT DEFAULT '',
  izinkan_terlambat TEXT DEFAULT 'FALSE',
  maks_submisi INTEGER DEFAULT 1,
  status TEXT DEFAULT 'Published',
  created_at TEXT DEFAULT '',
  updated_at TEXT DEFAULT '',
  deleted_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.pengumpulan (
  pengumpulan_id TEXT PRIMARY KEY,
  tugas_id TEXT NOT NULL REFERENCES public.tugas(tugas_id) ON DELETE CASCADE,
  siswa_id TEXT NOT NULL REFERENCES public.siswa(siswa_id) ON DELETE CASCADE,
  submisi_ke INTEGER DEFAULT 1,
  jawaban_teks TEXT DEFAULT '',
  file_url_drive_id TEXT DEFAULT '',
  dikumpulkan_at TEXT DEFAULT '',
  status TEXT DEFAULT 'Dikumpulkan',
  catatan_guru TEXT DEFAULT '',
  created_at TEXT DEFAULT '',
  updated_at TEXT DEFAULT ''
);

-- ============================================================================
-- KELOMPOK D: BANK SOAL, ASESMEN, NILAI & DISKUSI (8 TABEL)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.asesmen (
  asesmen_id TEXT PRIMARY KEY,
  penugasan_id TEXT NOT NULL REFERENCES public.penugasan_guru(penugasan_id) ON DELETE CASCADE,
  judul TEXT NOT NULL,
  deskripsi TEXT DEFAULT '',
  jenis_asesmen TEXT DEFAULT 'Kuis',
  durasi_menit INTEGER DEFAULT 30,
  dibuka_at TEXT DEFAULT '',
  ditutup_at TEXT DEFAULT '',
  acak_soal TEXT DEFAULT 'TRUE',
  acak_opsi TEXT DEFAULT 'TRUE',
  izinkan_ulang TEXT DEFAULT 'FALSE',
  maks_percobaan INTEGER DEFAULT 1,
  status TEXT DEFAULT 'Published',
  created_at TEXT DEFAULT '',
  updated_at TEXT DEFAULT '',
  deleted_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.bank_soal (
  soal_id TEXT PRIMARY KEY,
  mapel_id TEXT NOT NULL REFERENCES public.mapel(mapel_id) ON DELETE CASCADE,
  pemilik_guru_id TEXT DEFAULT '',
  jenis_soal TEXT DEFAULT 'PG',
  pertanyaan TEXT NOT NULL,
  kunci_jawaban TEXT DEFAULT '',
  pembahasan TEXT DEFAULT '',
  tingkat_kesulitan TEXT DEFAULT 'Sedang',
  status TEXT DEFAULT 'Aktif',
  created_at TEXT DEFAULT '',
  updated_at TEXT DEFAULT '',
  deleted_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.opsi_soal (
  opsi_id TEXT PRIMARY KEY,
  soal_id TEXT NOT NULL REFERENCES public.bank_soal(soal_id) ON DELETE CASCADE,
  kode_opsi TEXT NOT NULL,
  teks_opsi TEXT NOT NULL,
  is_benar TEXT DEFAULT 'FALSE',
  urutan INTEGER DEFAULT 1,
  created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.asesmen_soal (
  asesmen_soal_id TEXT PRIMARY KEY,
  asesmen_id TEXT NOT NULL REFERENCES public.asesmen(asesmen_id) ON DELETE CASCADE,
  soal_id TEXT NOT NULL REFERENCES public.bank_soal(soal_id) ON DELETE CASCADE,
  urutan INTEGER DEFAULT 1,
  bobot NUMERIC DEFAULT 10,
  soal_snapshot_json TEXT NOT NULL,
  created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.hasil_asesmen (
  hasil_id TEXT PRIMARY KEY,
  asesmen_id TEXT NOT NULL REFERENCES public.asesmen(asesmen_id) ON DELETE CASCADE,
  siswa_id TEXT NOT NULL REFERENCES public.siswa(siswa_id) ON DELETE CASCADE,
  percobaan_ke INTEGER DEFAULT 1,
  mulai_at TEXT DEFAULT '',
  selesai_at TEXT DEFAULT '',
  status_pengerjaan TEXT DEFAULT 'SEDANG_DIKERJAKAN',
  status_koreksi TEXT DEFAULT 'BELUM_SELESAI',
  created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.jawaban_asesmen (
  jawaban_id TEXT PRIMARY KEY,
  hasil_id TEXT NOT NULL REFERENCES public.hasil_asesmen(hasil_id) ON DELETE CASCADE,
  asesmen_soal_id TEXT NOT NULL REFERENCES public.asesmen_soal(asesmen_soal_id) ON DELETE CASCADE,
  jawaban_siswa_json TEXT DEFAULT '""',
  is_benar TEXT DEFAULT '',
  skor_didapat NUMERIC DEFAULT 0,
  status_koreksi TEXT DEFAULT 'BELUM_KOREKSI',
  catatan_penilai TEXT DEFAULT '',
  updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.nilai (
  nilai_id TEXT PRIMARY KEY,
  siswa_id TEXT NOT NULL REFERENCES public.siswa(siswa_id) ON DELETE CASCADE,
  penugasan_id TEXT NOT NULL REFERENCES public.penugasan_guru(penugasan_id) ON DELETE CASCADE,
  sumber_jenis TEXT NOT NULL,
  sumber_id TEXT NOT NULL,
  nilai_angka NUMERIC DEFAULT 0,
  nilai_maksimal NUMERIC DEFAULT 100,
  bobot_persen NUMERIC DEFAULT 0,
  penilai_user_id TEXT DEFAULT '',
  dinilai_at TEXT DEFAULT '',
  catatan TEXT DEFAULT '',
  status_publikasi TEXT DEFAULT 'DRAFT',
  published_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.komentar (
  komentar_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  referensi_jenis TEXT NOT NULL,
  referensi_id TEXT NOT NULL,
  parent_komentar_id TEXT DEFAULT '',
  isi_komentar TEXT NOT NULL,
  status TEXT DEFAULT 'Aktif',
  created_at TEXT DEFAULT '',
  updated_at TEXT DEFAULT ''
);

-- ============================================================================
-- INDEKS PERFORMA
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_users_username ON public.users(lower(username));
CREATE INDEX IF NOT EXISTS idx_user_roles_uid ON public.user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_anggota_kelas_cls ON public.anggota_kelas(kelas_id, status_keanggotaan);
CREATE INDEX IF NOT EXISTS idx_anggota_kelas_sis ON public.anggota_kelas(siswa_id, status_keanggotaan);
CREATE INDEX IF NOT EXISTS idx_penugasan_guru_gid ON public.penugasan_guru(guru_id, status);
CREATE INDEX IF NOT EXISTS idx_penugasan_guru_cid ON public.penugasan_guru(kelas_id, status);
CREATE INDEX IF NOT EXISTS idx_materi_pen ON public.materi(penugasan_id);
CREATE INDEX IF NOT EXISTS idx_file_materi_mat ON public.file_materi(materi_id);
CREATE INDEX IF NOT EXISTS idx_progres_materi_mat_sis ON public.progres_materi(materi_id, siswa_id);
CREATE INDEX IF NOT EXISTS idx_sesi_pen ON public.sesi_pembelajaran(penugasan_id);
CREATE INDEX IF NOT EXISTS idx_presensi_sesi ON public.presensi_siswa(sesi_id, siswa_id);
CREATE INDEX IF NOT EXISTS idx_tugas_pen ON public.tugas(penugasan_id);
CREATE INDEX IF NOT EXISTS idx_pengumpulan_tgs_sis ON public.pengumpulan(tugas_id, siswa_id);
CREATE INDEX IF NOT EXISTS idx_bank_soal_mapel ON public.bank_soal(mapel_id);
CREATE INDEX IF NOT EXISTS idx_opsi_soal_sid ON public.opsi_soal(soal_id);
CREATE INDEX IF NOT EXISTS idx_asesmen_pen ON public.asesmen(penugasan_id);
CREATE INDEX IF NOT EXISTS idx_asesmen_soal_aid ON public.asesmen_soal(asesmen_id);
CREATE INDEX IF NOT EXISTS idx_hasil_asesmen_aid_sis ON public.hasil_asesmen(asesmen_id, siswa_id);
CREATE INDEX IF NOT EXISTS idx_jawaban_asesmen_hid ON public.jawaban_asesmen(hasil_id);
CREATE INDEX IF NOT EXISTS idx_nilai_pen_sis ON public.nilai(penugasan_id, siswa_id);
CREATE INDEX IF NOT EXISTS idx_notifikasi_uid ON public.notifikasi(user_id, status_baca);
CREATE INDEX IF NOT EXISTS idx_komentar_ref ON public.komentar(referensi_jenis, referensi_id);

-- ============================================================================
-- FUNGSI RPC KEAMANAN AUTENTIKASI (PGCRYPTO BCRYPT + LOCKOUT 5X / 15 MENIT)
-- ============================================================================

DROP FUNCTION IF EXISTS public.enavia_hash_password(TEXT);
CREATE OR REPLACE FUNCTION public.enavia_hash_password(plain_password TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  RETURN crypt(plain_password, gen_salt('bf', 10));
END;
$$;

DROP FUNCTION IF EXISTS public.enavia_login(TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.enavia_login(p_identifier TEXT, p_password TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_ident TEXT := lower(trim(coalesce(p_identifier, '')));
  v_user RECORD;
  v_role TEXT := 'Siswa';
  v_now TIMESTAMPTZ := now();
  v_lock_until TIMESTAMPTZ;
  v_new_failed INTEGER;
  v_sisa_menit INTEGER;
  v_token TEXT;
  v_log_id TEXT;
BEGIN
  IF v_ident = '' OR coalesce(p_password, '') = '' THEN
    RETURN jsonb_build_object('success', false, 'code', 'VAL_400', 'message', 'Username/NIP/NIS dan kata sandi wajib diisi.', 'data', null);
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE coalesce(deleted_at::text, '') = ''
    AND (lower(trim(username)) = v_ident OR lower(trim(email)) = v_ident)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'AUTH_401', 'message', 'Username atau kata sandi salah.', 'data', null);
  END IF;

  IF v_user.status <> 'Aktif' THEN
    RETURN jsonb_build_object('success', false, 'code', 'AUTH_403', 'message', 'Akun Anda tidak aktif. Silakan hubungi Administrator.', 'data', null);
  END IF;

  v_new_failed := coalesce(v_user.failed_login_count, 0);

  IF coalesce(v_user.locked_until::text, '') <> '' THEN
    v_lock_until := v_user.locked_until::timestamptz;
    IF v_now < v_lock_until THEN
      v_sisa_menit := ceil(extract(epoch FROM (v_lock_until - v_now)) / 60.0)::integer;
      RETURN jsonb_build_object(
        'success', false,
        'code', 'AUTH_423',
        'message', format('Akun dikunci sementara akibat terlalu banyak percobaan gagal. Coba lagi dalam %s menit atau hubungi Admin.', v_sisa_menit),
        'data', null
      );
    ELSE
      v_new_failed := 0;
    END IF;
  END IF;

  IF crypt(p_password, v_user.password_hash) <> v_user.password_hash THEN
    v_new_failed := v_new_failed + 1;
    v_log_id := 'LOG-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 13));

    IF v_new_failed >= 5 THEN
      UPDATE public.users
      SET failed_login_count = v_new_failed, locked_until = v_now + interval '15 minutes', updated_at = v_now
      WHERE user_id = v_user.user_id;

      INSERT INTO public.audit_log(log_id, user_id, aksi, modul, referensi_jenis, referensi_id, keterangan, created_at)
      VALUES (v_log_id, v_user.user_id, 'ACCOUNT_LOCKED', 'Identity', 'USERS', v_user.user_id, 'Akun terkunci 15 menit akibat 5x salah sandi', v_now);

      RETURN jsonb_build_object(
        'success', false,
        'code', 'AUTH_423',
        'message', 'Kata sandi salah 5 kali. Akun dikunci sementara selama 15 menit.',
        'data', null
      );
    ELSE
      UPDATE public.users
      SET failed_login_count = v_new_failed, updated_at = v_now
      WHERE user_id = v_user.user_id;

      INSERT INTO public.audit_log(log_id, user_id, aksi, modul, referensi_jenis, referensi_id, keterangan, created_at)
      VALUES (v_log_id, v_user.user_id, 'LOGIN_FAILED', 'Identity', 'USERS', v_user.user_id, 'Percobaan login dengan sandi salah', v_now);

      RETURN jsonb_build_object(
        'success', false,
        'code', 'AUTH_401',
        'message', format('Username atau kata sandi salah. Sisa percobaan: %s kali.', 5 - v_new_failed),
        'data', null
      );
    END IF;
  END IF;

  SELECT r.nama_role INTO v_role
  FROM public.user_roles ur
  JOIN public.roles r ON r.role_id = ur.role_id
  WHERE ur.user_id = v_user.user_id AND ur.status = 'Aktif'
  LIMIT 1;
  v_role := coalesce(v_role, 'Siswa');

  UPDATE public.users
  SET failed_login_count = 0, locked_until = NULL, last_login_at = v_now, updated_at = v_now
  WHERE user_id = v_user.user_id;

  v_log_id := 'LOG-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 13));
  INSERT INTO public.audit_log(log_id, user_id, aksi, modul, referensi_jenis, referensi_id, keterangan, created_at)
  VALUES (v_log_id, v_user.user_id, 'LOGIN_SUCCESS', 'Identity', 'USERS', v_user.user_id, 'Login berhasil (Supabase)', v_now);

  v_token := replace(replace(encode(convert_to(jsonb_build_object(
    'uid', v_user.user_id,
    'usr', v_user.username,
    'role', v_role,
    'ver', coalesce(v_user.token_version, 1),
    'exp', extract(epoch FROM (now() + interval '8 hours'))::bigint
  )::text, 'UTF8'), 'base64'), E'\n', ''), E'\r', '');

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK_200',
    'message', format('Selamat datang, %s!', v_user.nama_lengkap),
    'data', jsonb_build_object(
      'token', 'SB.' || v_token,
      'user', jsonb_build_object(
        'userId', v_user.user_id,
        'username', v_user.username,
        'nama', v_user.nama_lengkap,
        'email', coalesce(v_user.email, ''),
        'role', v_role,
        'fotoUrl', coalesce(v_user.foto_url, ''),
        'wajibGantiSandi', upper(coalesce(v_user.wajib_ganti_sandi, 'FALSE')) = 'TRUE'
      )
    )
  );
END;
$$;

DROP FUNCTION IF EXISTS public.enavia_change_password(TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.enavia_change_password(p_user_id TEXT, p_old_password TEXT, p_new_password TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user RECORD;
  v_role TEXT := 'Siswa';
  v_new_ver INTEGER;
  v_now TIMESTAMPTZ := now();
  v_token TEXT;
  v_log_id TEXT;
BEGIN
  IF length(coalesce(p_new_password, '')) < 6 THEN
    RETURN jsonb_build_object('success', false, 'code', 'VAL_400', 'message', 'Kata sandi baru minimal harus 6 karakter.', 'data', null);
  END IF;

  SELECT * INTO v_user FROM public.users WHERE user_id = p_user_id AND coalesce(deleted_at::text, '') = '' LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'RES_404', 'message', 'Data akun tidak ditemukan.', 'data', null);
  END IF;

  IF crypt(p_old_password, v_user.password_hash) <> v_user.password_hash THEN
    RETURN jsonb_build_object('success', false, 'code', 'VAL_400', 'message', 'Kata sandi lama tidak sesuai.', 'data', null);
  END IF;

  v_new_ver := coalesce(v_user.token_version, 1) + 1;

  UPDATE public.users
  SET password_hash = crypt(p_new_password, gen_salt('bf', 10)),
      token_version = v_new_ver,
      wajib_ganti_sandi = 'FALSE',
      updated_at = v_now
  WHERE user_id = p_user_id;

  SELECT r.nama_role INTO v_role
  FROM public.user_roles ur
  JOIN public.roles r ON r.role_id = ur.role_id
  WHERE ur.user_id = p_user_id AND ur.status = 'Aktif'
  LIMIT 1;
  v_role := coalesce(v_role, 'Siswa');

  v_log_id := 'LOG-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 13));
  INSERT INTO public.audit_log(log_id, user_id, aksi, modul, referensi_jenis, referensi_id, keterangan, created_at)
  VALUES (v_log_id, p_user_id, 'CHANGE_PASSWORD', 'Identity', 'USERS', p_user_id, 'Pengguna mengganti kata sandi', v_now);

  v_token := replace(replace(encode(convert_to(jsonb_build_object(
    'uid', v_user.user_id,
    'usr', v_user.username,
    'role', v_role,
    'ver', v_new_ver,
    'exp', extract(epoch FROM (now() + interval '8 hours'))::bigint
  )::text, 'UTF8'), 'base64'), E'\n', ''), E'\r', '');

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK_200',
    'message', 'Kata sandi berhasil diperbarui.',
    'data', jsonb_build_object('token', 'SB.' || v_token, 'wajibGantiSandi', false)
  );
END;
$$;

-- ============================================================================
-- DATA AWAL (SEED IDEMPOTENT)
-- ============================================================================

INSERT INTO public.roles (role_id, nama_role, deskripsi, status) VALUES
  ('ROL-ADMIN', 'Admin', 'Administrator penuh sistem E-NAVIA', 'Aktif'),
  ('ROL-GURU', 'Guru', 'Pendidik pengampu mata pelajaran & kelas', 'Aktif'),
  ('ROL-SISWA', 'Siswa', 'Peserta didik SMPN 1 Panawangan', 'Aktif')
ON CONFLICT (role_id) DO NOTHING;

INSERT INTO public.pengaturan (kunci, nilai, jenis_nilai, keterangan, updated_at, updated_by_user_id) VALUES
  ('NAMA_SEKOLAH', 'SMPN 1 Panawangan', 'STRING', 'Nama resmi institusi', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'SYSTEM'),
  ('SYSTEM_MAINTENANCE', 'FALSE', 'BOOLEAN', 'Kunci akses saat pengarsipan/pemeliharaan', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'SYSTEM'),
  ('SCHEMA_VERSION', '2.0.0', 'STRING', 'Versi skema database 29 tabel', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'SYSTEM'),
  ('DEFAULT_KKM', '75', 'NUMBER', 'Standar ketuntasan minimal default', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'SYSTEM')
ON CONFLICT (kunci) DO NOTHING;

INSERT INTO public.tahun_ajaran (tahun_id, nama_tahun, tanggal_mulai, tanggal_selesai, status, created_at) VALUES
  ('TAP-20262027', '2026/2027', '2026-07-13', '2027-06-25', 'Aktif', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
ON CONFLICT (tahun_id) DO NOTHING;

INSERT INTO public.semester (semester_id, tahun_id, kode_semester, nama_semester, tanggal_mulai, tanggal_selesai, status) VALUES
  ('SEM-20261', 'TAP-20262027', 'GANJIL', 'Semester Ganjil', '2026-07-13', '2026-12-19', 'Aktif'),
  ('SEM-20262', 'TAP-20262027', 'GENAP', 'Semester Genap', '2027-01-04', '2027-06-25', 'Nonaktif')
ON CONFLICT (semester_id) DO NOTHING;

INSERT INTO public.users (
  user_id, username, email, password_hash, password_salt, nama_lengkap,
  status, failed_login_count, token_version, wajib_ganti_sandi, created_at, updated_at
) VALUES (
  'USR-ADMIN001', 'admin', 'admin@smpn1panawangan.sch.id',
  crypt('admin123', gen_salt('bf', 10)), '',
  'Administrator Utama ESPANSA', 'Aktif', 0, 1, 'TRUE',
  to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
) ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.user_roles (user_role_id, user_id, role_id, status, assigned_at, assigned_by_user_id) VALUES
  ('URL-ADMIN001', 'USR-ADMIN001', 'ROL-ADMIN', 'Aktif', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'SYSTEM')
ON CONFLICT (user_role_id) DO NOTHING;

-- ============================================================================
-- HAK AKSES API SUPABASE (ANON & AUTHENTICATED)
-- ============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated;
