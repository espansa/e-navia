/**
 * ============================================================================
 * E-NAVIA v2.0 - BACKEND MODULAR MONOLITH (GOOGLE APPS SCRIPT)
 * File: 05_LearningTaskService.gs
 * Fungsi: Modul Pembelajaran, Presensi & Tugas (Tahap 4):
 *         - Dashboard Guru & Beranda Siswa
 *         - Materi Pembelajaran, Lampiran Drive, Salin Multi-Rombel, & Progres Baca
 *         - Jurnal Sesi Mengajar & Presensi Siswa Massal (H/S/I/A)
 *         - Tugas, Pengumpulan Siswa, Penilaian Guru (+ Sheet NILAI), & Komentar
 * ============================================================================
 */

// ============================================================================
// HELPER KONTEKS RBAC, KEPEMILIKAN DATA & NOTIFIKASI
// ============================================================================

/**
 * Mengembalikan profil akademik (guruId / siswaId & kelas aktif) milik user yang login
 */
function resolveLearningContext(auth) {
  const ctx = {
    userId: auth.userId,
    role: auth.role,
    guruId: null,
    siswaId: null,
    activeKelasIds: new Set()
  };

  if (auth.role === 'Guru') {
    const guruByUser = getTableIndex(SHEETS.GURU, 'USER_ID');
    const g = guruByUser.get(auth.userId);
    if (g) ctx.guruId = g.GURU_ID;
  } else if (auth.role === 'Siswa') {
    const siswaByUser = getTableIndex(SHEETS.SISWA, 'USER_ID');
    const s = siswaByUser.get(auth.userId);
    if (s) {
      ctx.siswaId = s.SISWA_ID;
      getTableRows(SHEETS.ANGGOTA_KELAS)
        .filter(a => a.SISWA_ID === s.SISWA_ID && a.STATUS_KEANGGOTAAN === 'Aktif')
        .forEach(a => ctx.activeKelasIds.add(a.KELAS_ID));
    }
  }
  return ctx;
}

/**
 * Validasi akses ketat ke sebuah PENUGASAN_GURU (RBAC + Kepemilikan)
 * mode: 'read' | 'write'
 */
function assertPenugasanAccess(auth, penugasanId, mode) {
  if (!penugasanId) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'ID Penugasan wajib disertakan.');
  }

  const penugasanMap = getTableIndex(SHEETS.PENUGASAN_GURU, 'PENUGASAN_ID');
  const penugasan = penugasanMap.get(penugasanId);
  if (!penugasan || penugasan.STATUS !== 'Aktif') {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Data penugasan pembelajaran tidak ditemukan atau nonaktif.');
  }

  const ctx = resolveLearningContext(auth);

  if (auth.role === 'Admin') {
    return { penugasan, ctx };
  }

  if (auth.role === 'Guru') {
    if (!ctx.guruId || penugasan.GURU_ID !== ctx.guruId) {
      throw new AppError(ERR_CODE.AUTH_FORBIDDEN, 'Anda tidak memiliki akses ke kelas/mata pelajaran ini.');
    }
    return { penugasan, ctx };
  }

  if (auth.role === 'Siswa') {
    if (mode === 'write') {
      throw new AppError(ERR_CODE.AUTH_FORBIDDEN, 'Siswa tidak diizinkan mengubah konten pembelajaran guru.');
    }
    if (!ctx.siswaId || !ctx.activeKelasIds.has(penugasan.KELAS_ID)) {
      throw new AppError(ERR_CODE.AUTH_FORBIDDEN, 'Anda tidak terdaftar di kelas pada mata pelajaran ini.');
    }
    return { penugasan, ctx };
  }

  throw new AppError(ERR_CODE.AUTH_FORBIDDEN, 'Peran tidak dikenali.');
}

/**
 * Mengambil daftar siswa aktif pada sebuah kelas, terurut berdasarkan nama lengkap
 */
function getActiveStudentsInClass(kelasId) {
  const anggota = getTableRows(SHEETS.ANGGOTA_KELAS)
    .filter(a => a.KELAS_ID === kelasId && a.STATUS_KEANGGOTAAN === 'Aktif');
  const siswaMap = getTableIndex(SHEETS.SISWA, 'SISWA_ID');
  const userMap = getTableIndex(SHEETS.USERS, 'USER_ID');

  const result = [];
  anggota.forEach(a => {
    const s = siswaMap.get(a.SISWA_ID);
    if (!s || s.STATUS !== 'Aktif') return;
    const u = userMap.get(s.USER_ID);
    if (!u || u.DELETED_AT || u.STATUS !== 'Aktif') return;
    result.push({
      siswaId: s.SISWA_ID,
      userId: u.USER_ID,
      nis: s.NIS,
      namaLengkap: u.NAMA_LENGKAP,
      jenisKelamin: s.JENIS_KELAMIN || ''
    });
  });

  result.sort((a, b) => a.namaLengkap.localeCompare(b.namaLengkap));
  return result;
}

/**
 * Mengirim notifikasi massal ke seluruh siswa aktif di kelas tertentu
 */
function notifyClassStudents(kelasId, judul, pesan, jenis, refJenis, refId) {
  try {
    const students = getActiveStudentsInClass(kelasId);
    if (students.length === 0) return;

    const ts = nowIso();
    const rows = students.map(s => ({
      NOTIFIKASI_ID: generateId('NTF'),
      USER_ID: s.userId,
      JUDUL: judul,
      PESAN: pesan,
      JENIS: jenis || 'INFO',
      REFERENSI_JENIS: refJenis || '',
      REFERENSI_ID: refId || '',
      STATUS_BACA: 'BELUM_DIBACA',
      DIBACA_AT: '',
      CREATED_AT: ts
    }));
    appendRowsBatch(SHEETS.NOTIFIKASI, rows);
  } catch (e) {
    console.warn('Gagal mengirim notifikasi kelas:', e.message);
  }
}

/**
 * Helper memperkaya daftar penugasan dengan nama mapel, kelas, dan guru
 */
function enrichPenugasanList(penugasanRows) {
  const mapelMap = getTableIndex(SHEETS.MAPEL, 'MAPEL_ID');
  const kelasMap = getTableIndex(SHEETS.KELAS, 'KELAS_ID');
  const guruMap = getTableIndex(SHEETS.GURU, 'GURU_ID');
  const userMap = getTableIndex(SHEETS.USERS, 'USER_ID');

  return penugasanRows.map(p => {
    const m = mapelMap.get(p.MAPEL_ID);
    const k = kelasMap.get(p.KELAS_ID);
    const g = guruMap.get(p.GURU_ID);
    const gu = g ? userMap.get(g.USER_ID) : null;
    return {
      penugasanId: p.PENUGASAN_ID,
      guruId: p.GURU_ID,
      namaGuru: gu ? gu.NAMA_LENGKAP : '-',
      mapelId: p.MAPEL_ID,
      kodeMapel: m ? m.KODE_MAPEL : '-',
      namaMapel: m ? m.NAMA_MAPEL : '-',
      kelasId: p.KELAS_ID,
      namaKelas: k ? k.NAMA_KELAS : '-',
      tingkat: k ? k.TINGKAT : '-',
      kkm: Number(p.KKM || 75),
      bobotPresensi: Number(p.BOBOT_PRESENSI || 10),
      bobotTugas: Number(p.BOBOT_TUGAS || 40),
      bobotAsesmen: Number(p.BOBOT_ASESMEN || 50)
    };
  });
}

// ============================================================================
// 1. DASHBOARD GURU & BERANDA SISWA
// ============================================================================

/**
 * Action: learning.getTeacherDashboard
 */
function handleGetTeacherDashboard(auth) {
  assertRole(auth, ['Guru', 'Admin']);
  const cacheKey = 'GURU_DASH_' + auth.userId;
  const cached = getCachedData(cacheKey);
  if (cached) {
    return { message: 'Ringkasan dashboard guru dimuat (cache).', data: cached };
  }

  const ctx = resolveLearningContext(auth);
  const allPenugasan = getTableRows(SHEETS.PENUGASAN_GURU).filter(p => p.STATUS === 'Aktif');
  const myPenugasan = auth.role === 'Guru'
    ? (ctx.guruId ? allPenugasan.filter(p => p.GURU_ID === ctx.guruId) : [])
    : allPenugasan;

  const myIds = new Set(myPenugasan.map(p => p.PENUGASAN_ID));
  const materi = getTableRows(SHEETS.MATERI).filter(m => !m.DELETED_AT && myIds.has(m.PENUGASAN_ID));
  const sesi = getTableRows(SHEETS.SESI_PEMBELAJARAN).filter(s => myIds.has(s.PENUGASAN_ID));
  const tugas = getTableRows(SHEETS.TUGAS).filter(t => !t.DELETED_AT && myIds.has(t.PENUGASAN_ID));
  const tugasIds = new Set(tugas.map(t => t.TUGAS_ID));
  const pendingSubmissions = getTableRows(SHEETS.PENGUMPULAN).filter(
    sub => tugasIds.has(sub.TUGAS_ID) && sub.STATUS !== 'Dinilai'
  );

  // Hitung siswa aktif per kelas
  const anggotaAktif = getTableRows(SHEETS.ANGGOTA_KELAS).filter(a => a.STATUS_KEANGGOTAAN === 'Aktif');
  const siswaCountByKelas = new Map();
  anggotaAktif.forEach(a => {
    siswaCountByKelas.set(a.KELAS_ID, (siswaCountByKelas.get(a.KELAS_ID) || 0) + 1);
  });

  const enriched = enrichPenugasanList(myPenugasan).map(item => ({
    ...item,
    jumlahSiswa: siswaCountByKelas.get(item.kelasId) || 0,
    jumlahMateri: materi.filter(m => m.PENUGASAN_ID === item.penugasanId).length,
    jumlahSesi: sesi.filter(s => s.PENUGASAN_ID === item.penugasanId).length,
    jumlahTugas: tugas.filter(t => t.PENUGASAN_ID === item.penugasanId).length
  }));

  const payloadData = {
    stats: {
      totalPenugasan: enriched.length,
      totalMateri: materi.length,
      totalSesi: sesi.length,
      totalTugas: tugas.length,
      pendingPenilaian: pendingSubmissions.length
    },
    penugasan: enriched
  };
  setCachedData('GURU_DASH_' + auth.userId, payloadData, APP_CONFIG.CACHE_TTL_DASHBOARD);

  return {
    message: 'Ringkasan dashboard guru berhasil dimuat.',
    data: payloadData
  };
}

/**
 * Action: learning.getStudentHome
 */
function handleGetStudentHome(auth) {
  assertRole(auth, ['Siswa']);
  const cacheKey = 'SISWA_HOME_' + auth.userId;
  const cached = getCachedData(cacheKey);
  if (cached) {
    return { message: 'Beranda belajar dimuat (cache).', data: cached };
  }

  const ctx = resolveLearningContext(auth);
  if (!ctx.siswaId || ctx.activeKelasIds.size === 0) {
    return {
      message: 'Siswa belum terdaftar di kelas aktif.',
      data: {
        kelasNama: 'Belum Ada Kelas',
        stats: { totalMapel: 0, materiSelesai: 0, totalMateri: 0, tugasBelumKumpul: 0, persentaseHadir: 0 },
        penugasan: [],
        upcomingTasks: []
      }
    };
  }

  const kelasMap = getTableIndex(SHEETS.KELAS, 'KELAS_ID');
  const activeKelasNames = Array.from(ctx.activeKelasIds)
    .map(id => (kelasMap.get(id) ? kelasMap.get(id).NAMA_KELAS : ''))
    .filter(Boolean);

  const myPenugasan = getTableRows(SHEETS.PENUGASAN_GURU).filter(
    p => p.STATUS === 'Aktif' && ctx.activeKelasIds.has(p.KELAS_ID)
  );
  const myPenugasanIds = new Set(myPenugasan.map(p => p.PENUGASAN_ID));

  const publishedMateri = getTableRows(SHEETS.MATERI).filter(
    m => !m.DELETED_AT && m.STATUS === 'Published' && myPenugasanIds.has(m.PENUGASAN_ID)
  );
  const myProgres = getTableRows(SHEETS.PROGRES_MATERI).filter(pr => pr.SISWA_ID === ctx.siswaId);
  const selesaiMateriSet = new Set(myProgres.filter(pr => pr.STATUS_BACA === 'SELESAI').map(pr => pr.MATERI_ID));

  const publishedTugas = getTableRows(SHEETS.TUGAS).filter(
    t => !t.DELETED_AT && t.STATUS === 'Published' && myPenugasanIds.has(t.PENUGASAN_ID)
  );
  const mySubs = getTableRows(SHEETS.PENGUMPULAN).filter(s => s.SISWA_ID === ctx.siswaId);
  const submittedTugasSet = new Set(mySubs.map(s => s.TUGAS_ID));

  // Hitung presensi siswa
  const mySesi = getTableRows(SHEETS.SESI_PEMBELAJARAN).filter(s => myPenugasanIds.has(s.PENUGASAN_ID));
  const mySesiIds = new Set(mySesi.map(s => s.SESI_ID));
  const myPresensi = getTableRows(SHEETS.PRESENSI_SISWA).filter(
    p => p.SISWA_ID === ctx.siswaId && mySesiIds.has(p.SESI_ID)
  );
  const hadirCount = myPresensi.filter(p => p.STATUS_HADIR === 'H').length;
  const persentaseHadir = myPresensi.length > 0 ? Math.round((hadirCount / myPresensi.length) * 100) : 100;

  const enriched = enrichPenugasanList(myPenugasan);
  const penugasanMap = new Map(enriched.map(p => [p.penugasanId, p]));

  const upcomingTasks = publishedTugas
    .filter(t => !submittedTugasSet.has(t.TUGAS_ID))
    .sort((a, b) => String(a.BATAS_KUMPUL_AT || '9999').localeCompare(String(b.BATAS_KUMPUL_AT || '9999')))
    .slice(0, 6)
    .map(t => {
      const pInfo = penugasanMap.get(t.PENUGASAN_ID);
      return {
        tugasId: t.TUGAS_ID,
        penugasanId: t.PENUGASAN_ID,
        namaMapel: pInfo ? pInfo.namaMapel : '-',
        judul: t.JUDUL,
        batasKumpulAt: t.BATAS_KUMPUL_AT
      };
    });

  const enrichedWithCounts = enriched.map(item => {
    const mList = publishedMateri.filter(m => m.PENUGASAN_ID === item.penugasanId);
    const mDone = mList.filter(m => selesaiMateriSet.has(m.MATERI_ID)).length;
    const tList = publishedTugas.filter(t => t.PENUGASAN_ID === item.penugasanId);
    const tPending = tList.filter(t => !submittedTugasSet.has(t.TUGAS_ID)).length;
    return {
      ...item,
      totalMateri: mList.length,
      materiSelesai: mDone,
      totalTugas: tList.length,
      tugasBelumKumpul: tPending
    };
  });

  const payloadData = {
    kelasNama: activeKelasNames.join(', ') || '-',
    stats: {
      totalMapel: enriched.length,
      materiSelesai: publishedMateri.filter(m => selesaiMateriSet.has(m.MATERI_ID)).length,
      totalMateri: publishedMateri.length,
      tugasBelumKumpul: publishedTugas.filter(t => !submittedTugasSet.has(t.TUGAS_ID)).length,
      persentaseHadir: persentaseHadir
    },
    penugasan: enrichedWithCounts,
    upcomingTasks: upcomingTasks
  };
  setCachedData('SISWA_HOME_' + auth.userId, payloadData, APP_CONFIG.CACHE_TTL_DASHBOARD);

  return {
    message: 'Beranda belajar siswa berhasil dimuat.',
    data: payloadData
  };
}

// ============================================================================
// 2. MATERI PEMBELAJARAN, LAMPIRAN DRIVE, MULTI-ROMBEL & PROGRES SISWA
// ============================================================================

/**
 * Action: material.listByPenugasan
 */
function handleMaterialListByPenugasan(auth, payload) {
  assertRole(auth, ['Admin', 'Guru', 'Siswa']);
  const penugasanId = String(payload.penugasanId || '').trim();
  const { penugasan, ctx } = assertPenugasanAccess(auth, penugasanId, 'read');

  let materiList = getTableRows(SHEETS.MATERI)
    .filter(m => !m.DELETED_AT && m.PENUGASAN_ID === penugasanId);

  if (auth.role === 'Siswa') {
    materiList = materiList.filter(m => m.STATUS === 'Published');
  }

  const allFiles = getTableRows(SHEETS.FILE_MATERI);
  const allProgres = getTableRows(SHEETS.PROGRES_MATERI);
  const totalSiswaKelas = auth.role !== 'Siswa' ? getActiveStudentsInClass(penugasan.KELAS_ID).length : 0;

  const enriched = materiList.map(m => {
    const files = allFiles
      .filter(f => f.MATERI_ID === m.MATERI_ID)
      .sort((a, b) => Number(a.URUTAN || 0) - Number(b.URUTAN || 0))
      .map(f => ({
        fileId: f.FILE_ID,
        namaFile: f.NAMA_FILE,
        driveFileId: f.DRIVE_FILE_ID,
        mimeType: f.MIME_TYPE,
        ukuranByte: Number(f.UKURAN_BYTE || 0),
        url: String(f.MIME_TYPE) === 'text/url'
          ? f.DRIVE_FILE_ID
          : `https://drive.google.com/file/d/${f.DRIVE_FILE_ID}/view`
      }));

    let myProgress = null;
    let completionStats = null;

    if (auth.role === 'Siswa' && ctx.siswaId) {
      const pr = allProgres.find(p => p.MATERI_ID === m.MATERI_ID && p.SISWA_ID === ctx.siswaId);
      myProgress = pr ? { statusBaca: pr.STATUS_BACA, selesaiAt: pr.SELESAI_AT || '' } : { statusBaca: 'BELUM_DIBACA', selesaiAt: '' };
    } else {
      const doneCount = allProgres.filter(p => p.MATERI_ID === m.MATERI_ID && p.STATUS_BACA === 'SELESAI').length;
      completionStats = {
        selesai: doneCount,
        totalSiswa: totalSiswaKelas,
        persen: totalSiswaKelas > 0 ? Math.round((doneCount / totalSiswaKelas) * 100) : 0
      };
    }

    return {
      materiId: m.MATERI_ID,
      penugasanId: m.PENUGASAN_ID,
      judul: m.JUDUL,
      deskripsi: m.DESKRIPSI || '',
      konten: m.KONTEN || '',
      tanggalPublikasi: m.TANGGAL_PUBLIKASI || '',
      status: m.STATUS,
      createdAt: m.CREATED_AT,
      files: files,
      myProgress: myProgress,
      completionStats: completionStats
    };
  });

  enriched.reverse();
  return {
    message: `Berhasil memuat ${enriched.length} materi pembelajaran.`,
    data: { materi: enriched }
  };
}

/**
 * Action: material.save
 * Tambah atau edit materi + unggah file ke Google Drive atau lampiran tautan URL
 */
function handleMaterialSave(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const penugasanId = String(payload.penugasanId || '').trim();
  const { penugasan } = assertPenugasanAccess(auth, penugasanId, 'write');

  const materiId = String(payload.materiId || '').trim();
  const judul = String(payload.judul || '').trim();
  const deskripsi = String(payload.deskripsi || '').trim();
  const konten = String(payload.konten || '').trim();
  const status = String(payload.status || 'Published').trim() === 'Draft' ? 'Draft' : 'Published';

  if (!judul) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Judul materi wajib diisi.');
  }

  const ts = nowIso();
  let targetMateriId = materiId;
  let wasPublished = false;

  if (materiId) {
    const existing = getTableIndex(SHEETS.MATERI, 'MATERI_ID').get(materiId);
    if (!existing || existing.DELETED_AT || existing.PENUGASAN_ID !== penugasanId) {
      throw new AppError(ERR_CODE.NOT_FOUND, 'Materi tidak ditemukan.');
    }
    wasPublished = existing.STATUS === 'Published';

    updateRowById(SHEETS.MATERI, 'MATERI_ID', materiId, {
      JUDUL: judul,
      DESKRIPSI: deskripsi,
      KONTEN: konten,
      STATUS: status,
      TANGGAL_PUBLIKASI: status === 'Published' && !existing.TANGGAL_PUBLIKASI ? ts : existing.TANGGAL_PUBLIKASI,
      UPDATED_AT: ts
    });
  } else {
    targetMateriId = generateId('MAT');
    appendRowsBatch(SHEETS.MATERI, [{
      MATERI_ID: targetMateriId,
      PENUGASAN_ID: penugasanId,
      JUDUL: judul,
      DESKRIPSI: deskripsi,
      KONTEN: konten,
      TANGGAL_PUBLIKASI: status === 'Published' ? ts : '',
      STATUS: status,
      CREATED_AT: ts,
      UPDATED_AT: ts,
      DELETED_AT: ''
    }]);
  }

  // Simpan lampiran file baru (Base64 ke Drive atau URL)
  const newFiles = [];
  const attachments = Array.isArray(payload.attachments) ? payload.attachments : [];
  const existingFilesCount = getTableRows(SHEETS.FILE_MATERI).filter(f => f.MATERI_ID === targetMateriId).length;

  attachments.forEach((att, idx) => {
    if (att.type === 'URL' && att.url) {
      newFiles.push({
        FILE_ID: generateId('FIL'),
        MATERI_ID: targetMateriId,
        NAMA_FILE: String(att.namaFile || att.url).trim(),
        DRIVE_FILE_ID: String(att.url).trim(),
        MIME_TYPE: 'text/url',
        UKURAN_BYTE: 0,
        URUTAN: existingFilesCount + idx + 1,
        UPLOADED_BY_USER_ID: auth.userId,
        CREATED_AT: ts
      });
    } else if (att.base64Data && att.namaFile) {
      const uploaded = uploadBase64ToDrive(
        'Materi',
        String(att.namaFile).trim(),
        String(att.mimeType || 'application/octet-stream'),
        String(att.base64Data)
      );
      newFiles.push({
        FILE_ID: generateId('FIL'),
        MATERI_ID: targetMateriId,
        NAMA_FILE: uploaded.namaFile,
        DRIVE_FILE_ID: uploaded.driveFileId,
        MIME_TYPE: uploaded.mimeType,
        UKURAN_BYTE: uploaded.ukuranByte,
        URUTAN: existingFilesCount + idx + 1,
        UPLOADED_BY_USER_ID: auth.userId,
        CREATED_AT: ts
      });
    }
  });

  if (newFiles.length > 0) {
    appendRowsBatch(SHEETS.FILE_MATERI, newFiles);
  }

  if (status === 'Published' && !wasPublished) {
    notifyClassStudents(
      penugasan.KELAS_ID,
      `Materi Baru: ${judul}`,
      `Guru telah menerbitkan materi baru "${judul}".`,
      'MATERI',
      'MATERI',
      targetMateriId
    );
  }

  invalidateAdminSummaryCache();
  clearCachedData('GURU_DASH_' + auth.userId);
  writeAuditLog(auth.userId, materiId ? 'UPDATE_MATERI' : 'CREATE_MATERI', 'Learning', 'MATERI', targetMateriId, null, { judul, status }, 'Guru menyimpan materi pembelajaran');

  return {
    message: `Materi "${judul}" berhasil disimpan.`,
    data: { materiId: targetMateriId }
  };
}

/**
 * Action: material.delete
 */
function handleMaterialDelete(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const materiId = String(payload.materiId || '').trim();
  const existing = getTableIndex(SHEETS.MATERI, 'MATERI_ID').get(materiId);
  if (!existing || existing.DELETED_AT) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Materi tidak ditemukan.');
  }

  assertPenugasanAccess(auth, existing.PENUGASAN_ID, 'write');
  softDeleteById(SHEETS.MATERI, 'MATERI_ID', materiId);
  invalidateAdminSummaryCache();
  writeAuditLog(auth.userId, 'DELETE_MATERI', 'Learning', 'MATERI', materiId, null, null, `Menghapus materi "${existing.JUDUL}"`);

  return { message: `Materi "${existing.JUDUL}" berhasil dihapus.`, data: { materiId } };
}

/**
 * Action: material.copyToClasses
 * Salin materi beserta seluruh lampirannya ke kelas lain (Multi-Rombel)
 */
function handleMaterialCopyToClasses(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const materiId = String(payload.materiId || '').trim();
  const targetIds = Array.isArray(payload.targetPenugasanIds) ? payload.targetPenugasanIds : [];

  if (!materiId || targetIds.length === 0) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Pilih minimal satu kelas tujuan penyalinan.');
  }

  const sourceMateri = getTableIndex(SHEETS.MATERI, 'MATERI_ID').get(materiId);
  if (!sourceMateri || sourceMateri.DELETED_AT) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Materi sumber tidak ditemukan.');
  }
  assertPenugasanAccess(auth, sourceMateri.PENUGASAN_ID, 'write');

  const sourceFiles = getTableRows(SHEETS.FILE_MATERI).filter(f => f.MATERI_ID === materiId);
  const ts = nowIso();
  const newMateriRows = [];
  const newFileRows = [];

  targetIds.forEach(tPenugasanId => {
    if (tPenugasanId === sourceMateri.PENUGASAN_ID) return;
    const { penugasan } = assertPenugasanAccess(auth, tPenugasanId, 'write');
    const newMatId = generateId('MAT');

    newMateriRows.push({
      MATERI_ID: newMatId,
      PENUGASAN_ID: tPenugasanId,
      JUDUL: sourceMateri.JUDUL,
      DESKRIPSI: sourceMateri.DESKRIPSI,
      KONTEN: sourceMateri.KONTEN,
      TANGGAL_PUBLIKASI: sourceMateri.STATUS === 'Published' ? ts : '',
      STATUS: sourceMateri.STATUS,
      CREATED_AT: ts,
      UPDATED_AT: ts,
      DELETED_AT: ''
    });

    sourceFiles.forEach(sf => {
      newFileRows.push({
        FILE_ID: generateId('FIL'),
        MATERI_ID: newMatId,
        NAMA_FILE: sf.NAMA_FILE,
        DRIVE_FILE_ID: sf.DRIVE_FILE_ID,
        MIME_TYPE: sf.MIME_TYPE,
        UKURAN_BYTE: sf.UKURAN_BYTE,
        URUTAN: sf.URUTAN,
        UPLOADED_BY_USER_ID: auth.userId,
        CREATED_AT: ts
      });
    });

    if (sourceMateri.STATUS === 'Published') {
      notifyClassStudents(
        penugasan.KELAS_ID,
        `Materi Baru: ${sourceMateri.JUDUL}`,
        `Guru telah menerbitkan materi "${sourceMateri.JUDUL}".`,
        'MATERI',
        'MATERI',
        newMatId
      );
    }
  });

  if (newMateriRows.length > 0) appendRowsBatch(SHEETS.MATERI, newMateriRows);
  if (newFileRows.length > 0) appendRowsBatch(SHEETS.FILE_MATERI, newFileRows);

  invalidateAdminSummaryCache();
  writeAuditLog(auth.userId, 'COPY_MATERI_MULTI', 'Learning', 'MATERI', materiId, null, { copiedCount: newMateriRows.length }, 'Salin materi multi-rombel');

  return {
    message: `Materi berhasil disalin ke ${newMateriRows.length} kelas tujuan.`,
    data: { copiedCount: newMateriRows.length }
  };
}

/**
 * Action: material.updateProgress
 * Siswa menandai materi sebagai DIBACA atau SELESAI
 */
function handleMaterialUpdateProgress(auth, payload) {
  assertRole(auth, ['Siswa']);
  const materiId = String(payload.materiId || '').trim();
  const statusBaca = String(payload.statusBaca || 'SELESAI').trim() === 'DIBACA' ? 'DIBACA' : 'SELESAI';

  const materi = getTableIndex(SHEETS.MATERI, 'MATERI_ID').get(materiId);
  if (!materi || materi.DELETED_AT || materi.STATUS !== 'Published') {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Materi tidak ditemukan.');
  }

  const { ctx } = assertPenugasanAccess(auth, materi.PENUGASAN_ID, 'read');
  const existing = getTableRows(SHEETS.PROGRES_MATERI).find(
    p => p.MATERI_ID === materiId && p.SISWA_ID === ctx.siswaId
  );

  const ts = nowIso();
  if (existing) {
    // Jangan turunkan status SELESAI menjadi DIBACA
    const finalStatus = existing.STATUS_BACA === 'SELESAI' ? 'SELESAI' : statusBaca;
    updateRowById(SHEETS.PROGRES_MATERI, 'PROGRES_ID', existing.PROGRES_ID, {
      STATUS_BACA: finalStatus,
      SELESAI_AT: finalStatus === 'SELESAI' ? (existing.SELESAI_AT || ts) : ''
    });
  } else {
    appendRowsBatch(SHEETS.PROGRES_MATERI, [{
      PROGRES_ID: generateId('PRG'),
      MATERI_ID: materiId,
      SISWA_ID: ctx.siswaId,
      STATUS_BACA: statusBaca,
      PERTAMA_DIBUKA_AT: ts,
      SELESAI_AT: statusBaca === 'SELESAI' ? ts : ''
    }]);
  }

  clearCachedData('SISWA_HOME_' + auth.userId);
  return {
    message: statusBaca === 'SELESAI' ? 'Materi ditandai selesai dipelajari!' : 'Progres baca dicatat.',
    data: { materiId, statusBaca }
  };
}

// ============================================================================
// 3. JURNAL MENGAJAR & PRESENSI SISWA (SESI_PEMBELAJARAN & PRESENSI_SISWA)
// ============================================================================

/**
 * Action: attendance.getClassAttendance
 */
function handleGetClassAttendance(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const penugasanId = String(payload.penugasanId || '').trim();
  const { penugasan } = assertPenugasanAccess(auth, penugasanId, 'read');

  const students = getActiveStudentsInClass(penugasan.KELAS_ID);
  const sessions = getTableRows(SHEETS.SESI_PEMBELAJARAN)
    .filter(s => s.PENUGASAN_ID === penugasanId)
    .sort((a, b) => Number(a.PERTEMUAN_KE || 0) - Number(b.PERTEMUAN_KE || 0));

  const sessionIds = new Set(sessions.map(s => s.SESI_ID));
  const presenceRows = getTableRows(SHEETS.PRESENSI_SISWA).filter(p => sessionIds.has(p.SESI_ID));

  const presenceBySesi = {};
  presenceRows.forEach(p => {
    if (!presenceBySesi[p.SESI_ID]) presenceBySesi[p.SESI_ID] = {};
    presenceBySesi[p.SESI_ID][p.SISWA_ID] = {
      presensiId: p.PRESENSI_ID,
      statusHadir: p.STATUS_HADIR,
      keterangan: p.KETERANGAN || ''
    };
  });

  // Hitung rekap per siswa
  const studentSummary = students.map(st => {
    let h = 0, s = 0, i = 0, a = 0;
    sessions.forEach(ses => {
      const rec = presenceBySesi[ses.SESI_ID]?.[st.siswaId];
      if (!rec) return;
      if (rec.statusHadir === 'H') h++;
      else if (rec.statusHadir === 'S') s++;
      else if (rec.statusHadir === 'I') i++;
      else if (rec.statusHadir === 'A') a++;
    });
    const total = h + s + i + a;
    return {
      ...st,
      rekap: { H: h, S: s, I: i, A: a, total, persenHadir: total > 0 ? Math.round((h / total) * 100) : 100 }
    };
  });

  return {
    message: 'Data jurnal mengajar & presensi berhasil dimuat.',
    data: {
      students: studentSummary,
      sessions: sessions.map(ses => ({
        sesiId: ses.SESI_ID,
        pertemuanKe: Number(ses.PERTEMUAN_KE || 1),
        tanggal: String(ses.TANGGAL || '').slice(0, 10),
        topikJurnal: ses.TOPIK_JURNAL || '',
        catatanKegiatan: ses.CATATAN_KEGIATAN || '',
        statusSesi: ses.STATUS_SESI || 'Selesai',
        presensiMap: presenceBySesi[ses.SESI_ID] || {}
      }))
    }
  };
}

/**
 * Action: attendance.saveSessionWithPresence
 * Menyimpan Jurnal Mengajar + Presensi Siswa massal dalam 1 LockService
 */
function handleSaveSessionWithPresence(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const penugasanId = String(payload.penugasanId || '').trim();
  assertPenugasanAccess(auth, penugasanId, 'write');

  const sesiId = String(payload.sesiId || '').trim();
  const pertemuanKe = Number(payload.pertemuanKe || 1);
  const tanggal = String(payload.tanggal || nowIso().slice(0, 10)).trim();
  const topikJurnal = String(payload.topikJurnal || '').trim();
  const catatanKegiatan = String(payload.catatanKegiatan || '').trim();
  const statusSesi = String(payload.statusSesi || 'Selesai').trim();
  const records = Array.isArray(payload.records) ? payload.records : [];

  if (!topikJurnal) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Topik/materi jurnal pertemuan wajib diisi.');
  }

  const ts = nowIso();
  let targetSesiId = sesiId;

  if (sesiId) {
    const existing = getTableIndex(SHEETS.SESI_PEMBELAJARAN, 'SESI_ID').get(sesiId);
    if (!existing || existing.PENUGASAN_ID !== penugasanId) {
      throw new AppError(ERR_CODE.NOT_FOUND, 'Sesi pembelajaran tidak ditemukan.');
    }
    updateRowById(SHEETS.SESI_PEMBELAJARAN, 'SESI_ID', sesiId, {
      PERTEMUAN_KE: pertemuanKe,
      TANGGAL: tanggal,
      TOPIK_JURNAL: topikJurnal,
      CATATAN_KEGIATAN: catatanKegiatan,
      STATUS_SESI: statusSesi
    });
  } else {
    targetSesiId = generateId('SES');
    appendRowsBatch(SHEETS.SESI_PEMBELAJARAN, [{
      SESI_ID: targetSesiId,
      PENUGASAN_ID: penugasanId,
      PERTEMUAN_KE: pertemuanKe,
      TANGGAL: tanggal,
      TOPIK_JURNAL: topikJurnal,
      CATATAN_KEGIATAN: catatanKegiatan,
      STATUS_SESI: statusSesi,
      CREATED_BY: auth.userId,
      CREATED_AT: ts
    }]);
  }

  // Upsert massal PRESENSI_SISWA dalam 1x LockService
  if (records.length > 0) {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(APP_CONFIG.LOCK_WAIT_MS)) {
      throw new AppError(ERR_CODE.SYSTEM_UNAVAILABLE, 'Server sedang sibuk menyimpan presensi. Silakan coba lagi.');
    }
    try {
      const existingPresence = getTableRows(SHEETS.PRESENSI_SISWA, true)
        .filter(p => p.SESI_ID === targetSesiId);
      const existingBySiswa = new Map(existingPresence.map(p => [p.SISWA_ID, p]));

      const headers = SCHEMA_29_SHEETS[SHEETS.PRESENSI_SISWA];
      const ss = getOperationalSpreadsheet();
      const sheet = ss.getSheetByName(SHEETS.PRESENSI_SISWA);

      const toInsert = [];
      records.forEach(rec => {
        const siswaId = String(rec.siswaId || '').trim();
        if (!siswaId) return;
        const statusHadir = ['H', 'S', 'I', 'A'].includes(rec.statusHadir) ? rec.statusHadir : 'H';
        const ket = String(rec.keterangan || '').trim();

        const ex = existingBySiswa.get(siswaId);
        if (ex) {
          const updated = Object.assign({}, ex, {
            STATUS_HADIR: statusHadir,
            KETERANGAN: ket,
            UPDATED_AT: ts
          });
          const matrix = [headers.map(col => (updated[col] !== undefined && updated[col] !== null ? updated[col] : ''))];
          sheet.getRange(ex._rowIndex, 1, 1, headers.length).setValues(matrix);
        } else {
          toInsert.push({
            PRESENSI_ID: generateId('PRS'),
            SESI_ID: targetSesiId,
            SISWA_ID: siswaId,
            STATUS_HADIR: statusHadir,
            KETERANGAN: ket,
            UPDATED_AT: ts
          });
        }
      });

      if (toInsert.length > 0) {
        const insertMatrix = toInsert.map(obj =>
          headers.map(col => (obj[col] !== undefined && obj[col] !== null ? obj[col] : ''))
        );
        const startRow = sheet.getLastRow() + 1;
        sheet.getRange(startRow, 1, insertMatrix.length, headers.length).setValues(insertMatrix);
      }

      SpreadsheetApp.flush();
      delete _REQUEST_TABLE_CACHE[SHEETS.PRESENSI_SISWA];
    } finally {
      lock.releaseLock();
    }
  }

  clearCachedData('GURU_DASH_' + auth.userId);
  writeAuditLog(auth.userId, sesiId ? 'UPDATE_PRESENSI' : 'CREATE_PRESENSI', 'Attendance', 'SESI_PEMBELAJARAN', targetSesiId, null, { pertemuanKe, topikJurnal, jumlahSiswa: records.length }, 'Guru menyimpan jurnal & presensi kelas');

  return {
    message: `Jurnal pertemuan ke-${pertemuanKe} dan presensi ${records.length} siswa berhasil disimpan.`,
    data: { sesiId: targetSesiId }
  };
}

/**
 * Action: attendance.getMyAttendance (Siswa)
 */
function handleGetMyAttendance(auth, payload) {
  assertRole(auth, ['Siswa']);
  const penugasanId = String(payload.penugasanId || '').trim();
  const { ctx } = assertPenugasanAccess(auth, penugasanId, 'read');

  const sessions = getTableRows(SHEETS.SESI_PEMBELAJARAN)
    .filter(s => s.PENUGASAN_ID === penugasanId)
    .sort((a, b) => Number(a.PERTEMUAN_KE || 0) - Number(b.PERTEMUAN_KE || 0));

  const sessionIds = new Set(sessions.map(s => s.SESI_ID));
  const myPresenceMap = new Map(
    getTableRows(SHEETS.PRESENSI_SISWA)
      .filter(p => p.SISWA_ID === ctx.siswaId && sessionIds.has(p.SESI_ID))
      .map(p => [p.SESI_ID, p])
  );

  let h = 0, s = 0, i = 0, a = 0;
  const history = sessions.map(ses => {
    const p = myPresenceMap.get(ses.SESI_ID);
    const st = p ? p.STATUS_HADIR : '-';
    if (st === 'H') h++;
    else if (st === 'S') s++;
    else if (st === 'I') i++;
    else if (st === 'A') a++;
    return {
      sesiId: ses.SESI_ID,
      pertemuanKe: Number(ses.PERTEMUAN_KE || 1),
      tanggal: String(ses.TANGGAL || '').slice(0, 10),
      topikJurnal: ses.TOPIK_JURNAL || '',
      statusHadir: st,
      keterangan: p ? (p.KETERANGAN || '') : ''
    };
  });

  const total = h + s + i + a;
  return {
    message: 'Rekap presensi pribadi berhasil dimuat.',
    data: {
      summary: { H: h, S: s, I: i, A: a, total, persenHadir: total > 0 ? Math.round((h / total) * 100) : 100 },
      history: history.reverse()
    }
  };
}

// ============================================================================
// 4. TUGAS, PENGUMPULAN SISWA, PENILAIAN GURU & KOMENTAR
// ============================================================================

/**
 * Action: task.listByPenugasan
 */
function handleTaskListByPenugasan(auth, payload) {
  assertRole(auth, ['Admin', 'Guru', 'Siswa']);
  const penugasanId = String(payload.penugasanId || '').trim();
  const { penugasan, ctx } = assertPenugasanAccess(auth, penugasanId, 'read');

  let tasks = getTableRows(SHEETS.TUGAS)
    .filter(t => !t.DELETED_AT && t.PENUGASAN_ID === penugasanId);

  if (auth.role === 'Siswa') {
    tasks = tasks.filter(t => t.STATUS === 'Published');
  }

  const allSubs = getTableRows(SHEETS.PENGUMPULAN);
  const allNilai = getTableRows(SHEETS.NILAI).filter(n => n.SUMBER_JENIS === 'TUGAS');
  const totalSiswaKelas = auth.role !== 'Siswa' ? getActiveStudentsInClass(penugasan.KELAS_ID).length : 0;

  const enriched = tasks.map(t => {
    const tSubs = allSubs.filter(s => s.TUGAS_ID === t.TUGAS_ID);
    let mySubmission = null;
    let myScore = null;
    let stats = null;

    if (auth.role === 'Siswa' && ctx.siswaId) {
      const mine = tSubs.filter(s => s.SISWA_ID === ctx.siswaId);
      if (mine.length > 0) {
        const latest = mine[mine.length - 1];
        mySubmission = {
          pengumpulanId: latest.PENGUMPULAN_ID,
          submisiKe: Number(latest.SUBMISI_KE || 1),
          totalSubmisi: mine.length,
          jawabanTeks: latest.JAWABAN_TEKS || '',
          fileUrlDriveId: latest.FILE_URL_DRIVE_ID || '',
          dikumpulkanAt: latest.DIKUMPULKAN_AT,
          status: latest.STATUS,
          catatanGuru: latest.CATATAN_GURU || ''
        };
      }
      const n = allNilai.find(x => x.SUMBER_ID === t.TUGAS_ID && x.SISWA_ID === ctx.siswaId);
      if (n) {
        myScore = { nilaiAngka: Number(n.NILAI_ANGKA), catatan: n.CATATAN || '', dinilaiAt: n.DINILAI_AT || '' };
      }
    } else {
      const uniqueStudents = new Set(tSubs.map(s => s.SISWA_ID));
      const gradedStudents = new Set(allNilai.filter(n => n.SUMBER_ID === t.TUGAS_ID).map(n => n.SISWA_ID));
      stats = {
        sudahKumpul: uniqueStudents.size,
        sudahDinilai: gradedStudents.size,
        totalSiswa: totalSiswaKelas
      };
    }

    return {
      tugasId: t.TUGAS_ID,
      penugasanId: t.PENUGASAN_ID,
      judul: t.JUDUL,
      deskripsi: t.DESKRIPSI || '',
      petunjuk: t.PETUNJUK || '',
      dibukaAt: t.DIBUKA_AT || '',
      batasKumpulAt: t.BATAS_KUMPUL_AT || '',
      izinkanTerlambat: String(t.IZINKAN_TERLAMBAT).toUpperCase() === 'TRUE',
      maksSubmisi: Number(t.MAKS_SUBMISI || 1),
      status: t.STATUS,
      createdAt: t.CREATED_AT,
      mySubmission: mySubmission,
      myScore: myScore,
      stats: stats
    };
  });

  enriched.reverse();
  return {
    message: `Berhasil memuat ${enriched.length} daftar tugas.`,
    data: { tugas: enriched }
  };
}

/**
 * Action: task.save
 */
function handleTaskSave(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const penugasanId = String(payload.penugasanId || '').trim();
  const { penugasan } = assertPenugasanAccess(auth, penugasanId, 'write');

  const tugasId = String(payload.tugasId || '').trim();
  const judul = String(payload.judul || '').trim();
  const deskripsi = String(payload.deskripsi || '').trim();
  const petunjuk = String(payload.petunjuk || '').trim();
  const dibukaAt = String(payload.dibukaAt || nowIso()).trim();
  const batasKumpulAt = String(payload.batasKumpulAt || '').trim();
  const izinkanTerlambat = payload.izinkanTerlambat ? 'TRUE' : 'FALSE';
  const maksSubmisi = Math.max(1, Number(payload.maksSubmisi || 1));
  const status = String(payload.status || 'Published').trim() === 'Draft' ? 'Draft' : 'Published';

  if (!judul || !batasKumpulAt) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Judul tugas dan batas waktu pengumpulan wajib diisi.');
  }

  const ts = nowIso();
  let targetTugasId = tugasId;
  let wasPublished = false;

  if (tugasId) {
    const existing = getTableIndex(SHEETS.TUGAS, 'TUGAS_ID').get(tugasId);
    if (!existing || existing.DELETED_AT || existing.PENUGASAN_ID !== penugasanId) {
      throw new AppError(ERR_CODE.NOT_FOUND, 'Data tugas tidak ditemukan.');
    }
    wasPublished = existing.STATUS === 'Published';

    updateRowById(SHEETS.TUGAS, 'TUGAS_ID', tugasId, {
      JUDUL: judul,
      DESKRIPSI: deskripsi,
      PETUNJUK: petunjuk,
      DIBUKA_AT: dibukaAt,
      BATAS_KUMPUL_AT: batasKumpulAt,
      IZINKAN_TERLAMBAT: izinkanTerlambat,
      MAKS_SUBMISI: maksSubmisi,
      STATUS: status,
      UPDATED_AT: ts
    });
  } else {
    targetTugasId = generateId('TGS');
    appendRowsBatch(SHEETS.TUGAS, [{
      TUGAS_ID: targetTugasId,
      PENUGASAN_ID: penugasanId,
      JUDUL: judul,
      DESKRIPSI: deskripsi,
      PETUNJUK: petunjuk,
      DIBUKA_AT: dibukaAt,
      BATAS_KUMPUL_AT: batasKumpulAt,
      IZINKAN_TERLAMBAT: izinkanTerlambat,
      MAKS_SUBMISI: maksSubmisi,
      STATUS: status,
      CREATED_AT: ts,
      UPDATED_AT: ts,
      DELETED_AT: ''
    }]);
  }

  if (status === 'Published' && !wasPublished) {
    notifyClassStudents(
      penugasan.KELAS_ID,
      `Tugas Baru: ${judul}`,
      `Batas pengumpulan: ${batasKumpulAt.replace('T', ' ').slice(0, 16)}.`,
      'TUGAS',
      'TUGAS',
      targetTugasId
    );
  }

  invalidateAdminSummaryCache();
  clearCachedData('GURU_DASH_' + auth.userId);
  writeAuditLog(auth.userId, tugasId ? 'UPDATE_TUGAS' : 'CREATE_TUGAS', 'Tasks', 'TUGAS', targetTugasId, null, { judul, batasKumpulAt }, 'Guru menyimpan tugas');

  return {
    message: `Tugas "${judul}" berhasil disimpan.`,
    data: { tugasId: targetTugasId }
  };
}

/**
 * Action: task.delete
 */
function handleTaskDelete(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const tugasId = String(payload.tugasId || '').trim();
  const existing = getTableIndex(SHEETS.TUGAS, 'TUGAS_ID').get(tugasId);
  if (!existing || existing.DELETED_AT) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Data tugas tidak ditemukan.');
  }
  assertPenugasanAccess(auth, existing.PENUGASAN_ID, 'write');
  softDeleteById(SHEETS.TUGAS, 'TUGAS_ID', tugasId);
  invalidateAdminSummaryCache();
  writeAuditLog(auth.userId, 'DELETE_TUGAS', 'Tasks', 'TUGAS', tugasId, null, null, `Menghapus tugas "${existing.JUDUL}"`);
  return { message: `Tugas "${existing.JUDUL}" berhasil dihapus.`, data: { tugasId } };
}

/**
 * Action: task.listSubmissions (Guru melihat pengumpulan seluruh siswa kelas)
 */
function handleTaskListSubmissions(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const tugasId = String(payload.tugasId || '').trim();
  const tugas = getTableIndex(SHEETS.TUGAS, 'TUGAS_ID').get(tugasId);
  if (!tugas || tugas.DELETED_AT) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Tugas tidak ditemukan.');
  }

  const { penugasan } = assertPenugasanAccess(auth, tugas.PENUGASAN_ID, 'read');
  const students = getActiveStudentsInClass(penugasan.KELAS_ID);
  const subs = getTableRows(SHEETS.PENGUMPULAN).filter(s => s.TUGAS_ID === tugasId);
  const nilaiRows = getTableRows(SHEETS.NILAI).filter(
    n => n.SUMBER_JENIS === 'TUGAS' && n.SUMBER_ID === tugasId
  );

  const latestSubBySiswa = new Map();
  subs.forEach(s => {
    latestSubBySiswa.set(s.SISWA_ID, s);
  });
  const nilaiBySiswa = new Map(nilaiRows.map(n => [n.SISWA_ID, n]));

  const rows = students.map(st => {
    const sub = latestSubBySiswa.get(st.siswaId);
    const nil = nilaiBySiswa.get(st.siswaId);
    return {
      siswaId: st.siswaId,
      nis: st.nis,
      namaLengkap: st.namaLengkap,
      pengumpulanId: sub ? sub.PENGUMPULAN_ID : '',
      submisiKe: sub ? Number(sub.SUBMISI_KE || 1) : 0,
      jawabanTeks: sub ? (sub.JAWABAN_TEKS || '') : '',
      fileUrlDriveId: sub ? (sub.FILE_URL_DRIVE_ID || '') : '',
      dikumpulkanAt: sub ? sub.DIKUMPULKAN_AT : '',
      statusKumpul: sub ? sub.STATUS : 'Belum Kumpul',
      catatanGuru: sub ? (sub.CATATAN_GURU || '') : '',
      nilaiAngka: nil ? Number(nil.NILAI_ANGKA) : null
    };
  });

  return {
    message: 'Daftar pengumpulan tugas berhasil dimuat.',
    data: {
      tugas: {
        tugasId: tugas.TUGAS_ID,
        judul: tugas.JUDUL,
        batasKumpulAt: tugas.BATAS_KUMPUL_AT
      },
      submissions: rows
    }
  };
}

/**
 * Action: task.submit (Siswa mengumpulkan jawaban tugas)
 */
function handleTaskSubmit(auth, payload) {
  assertRole(auth, ['Siswa']);
  const tugasId = String(payload.tugasId || '').trim();
  const jawabanTeks = String(payload.jawabanTeks || '').trim();
  const fileAttachment = payload.fileAttachment || null; // { namaFile, mimeType, base64Data }
  const linkUrl = String(payload.linkUrl || '').trim();

  const tugas = getTableIndex(SHEETS.TUGAS, 'TUGAS_ID').get(tugasId);
  if (!tugas || tugas.DELETED_AT || tugas.STATUS !== 'Published') {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Tugas tidak ditemukan atau belum dipublikasikan.');
  }

  const { ctx } = assertPenugasanAccess(auth, tugas.PENUGASAN_ID, 'read');

  if (!jawabanTeks && !fileAttachment && !linkUrl) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Isi jawaban teks, tautan, atau unggah berkas tugas terlebih dahulu.');
  }

  const nowMs = Date.now();
  const deadlineMs = tugas.BATAS_KUMPUL_AT ? new Date(tugas.BATAS_KUMPUL_AT).getTime() : NaN;
  const isLate = !isNaN(deadlineMs) && nowMs > deadlineMs;
  const allowLate = String(tugas.IZINKAN_TERLAMBAT).toUpperCase() === 'TRUE';

  if (isLate && !allowLate) {
    throw new AppError(ERR_CODE.BUSINESS_CONFLICT, 'Batas waktu pengumpulan tugas sudah berakhir dan keterlambatan tidak diizinkan.');
  }

  const prevSubs = getTableRows(SHEETS.PENGUMPULAN).filter(
    s => s.TUGAS_ID === tugasId && s.SISWA_ID === ctx.siswaId
  );
  const maxSubs = Math.max(1, Number(tugas.MAKS_SUBMISI || 1));
  if (prevSubs.length >= maxSubs) {
    throw new AppError(ERR_CODE.BUSINESS_CONFLICT, `Anda telah mencapai batas maksimal pengumpulan (${maxSubs}x).`);
  }

  let fileRef = linkUrl;
  if (fileAttachment && fileAttachment.base64Data && fileAttachment.namaFile) {
    const uploaded = uploadBase64ToDrive(
      'Tugas_Siswa',
      `${auth.username}_${tugasId}_${fileAttachment.namaFile}`,
      String(fileAttachment.mimeType || 'application/octet-stream'),
      String(fileAttachment.base64Data)
    );
    fileRef = `https://drive.google.com/file/d/${uploaded.driveFileId}/view`;
  }

  const ts = nowIso();
  const pengumpulanId = generateId('SUB');
  const statusSub = isLate ? 'Terlambat' : 'Dikumpulkan';

  appendRowsBatch(SHEETS.PENGUMPULAN, [{
    PENGUMPULAN_ID: pengumpulanId,
    TUGAS_ID: tugasId,
    SISWA_ID: ctx.siswaId,
    SUBMISI_KE: prevSubs.length + 1,
    JAWABAN_TEKS: jawabanTeks,
    FILE_URL_DRIVE_ID: fileRef,
    DIKUMPULKAN_AT: ts,
    STATUS: statusSub,
    CATATAN_GURU: '',
    CREATED_AT: ts,
    UPDATED_AT: ts
  }]);

  clearCachedData('SISWA_HOME_' + auth.userId);
  writeAuditLog(auth.userId, 'SUBMIT_TUGAS', 'Tasks', 'PENGUMPULAN', pengumpulanId, null, { tugasId, submisiKe: prevSubs.length + 1, status: statusSub }, 'Siswa mengumpulkan tugas');

  return {
    message: isLate ? 'Tugas berhasil dikumpulkan (status: Terlambat).' : 'Tugas berhasil dikumpulkan!',
    data: { pengumpulanId, status: statusSub }
  };
}

/**
 * Action: task.gradeSubmission (Guru menilai pengumpulan tugas & menulis ke sheet NILAI)
 */
function handleTaskGradeSubmission(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const pengumpulanId = String(payload.pengumpulanId || '').trim();
  const nilaiAngka = Number(payload.nilaiAngka);
  const catatanGuru = String(payload.catatanGuru || '').trim();

  if (isNaN(nilaiAngka) || nilaiAngka < 0 || nilaiAngka > 100) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Nilai harus berupa angka antara 0 sampai 100.');
  }

  const sub = getTableIndex(SHEETS.PENGUMPULAN, 'PENGUMPULAN_ID').get(pengumpulanId);
  if (!sub) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Data pengumpulan siswa tidak ditemukan.');
  }

  const tugas = getTableIndex(SHEETS.TUGAS, 'TUGAS_ID').get(sub.TUGAS_ID);
  if (!tugas || tugas.DELETED_AT) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Tugas terkait tidak ditemukan.');
  }

  const { penugasan } = assertPenugasanAccess(auth, tugas.PENUGASAN_ID, 'write');
  const ts = nowIso();

  updateRowById(SHEETS.PENGUMPULAN, 'PENGUMPULAN_ID', pengumpulanId, {
    STATUS: 'Dinilai',
    CATATAN_GURU: catatanGuru,
    UPDATED_AT: ts
  });

  // Simpan/perbarui skor di sheet NILAI
  const existingNilai = getTableRows(SHEETS.NILAI).find(
    n => n.SUMBER_JENIS === 'TUGAS' && n.SUMBER_ID === tugas.TUGAS_ID && n.SISWA_ID === sub.SISWA_ID
  );

  if (existingNilai) {
    updateRowById(SHEETS.NILAI, 'NILAI_ID', existingNilai.NILAI_ID, {
      NILAI_ANGKA: nilaiAngka,
      PENILAI_USER_ID: auth.userId,
      DINILAI_AT: ts,
      CATATAN: catatanGuru,
      STATUS_PUBLIKASI: 'PUBLISHED',
      PUBLISHED_AT: ts
    });
  } else {
    appendRowsBatch(SHEETS.NILAI, [{
      NILAI_ID: generateId('NIL'),
      SISWA_ID: sub.SISWA_ID,
      PENUGASAN_ID: penugasan.PENUGASAN_ID,
      SUMBER_JENIS: 'TUGAS',
      SUMBER_ID: tugas.TUGAS_ID,
      NILAI_ANGKA: nilaiAngka,
      NILAI_MAKSIMAL: 100,
      BOBOT_PERSEN: Number(penugasan.BOBOT_TUGAS || 40),
      PENILAI_USER_ID: auth.userId,
      DINILAI_AT: ts,
      CATATAN: catatanGuru,
      STATUS_PUBLIKASI: 'PUBLISHED',
      PUBLISHED_AT: ts
    }]);
  }

  // Beri notifikasi ke siswa terkait
  const siswa = getTableIndex(SHEETS.SISWA, 'SISWA_ID').get(sub.SISWA_ID);
  if (siswa) {
    appendRowsBatch(SHEETS.NOTIFIKASI, [{
      NOTIFIKASI_ID: generateId('NTF'),
      USER_ID: siswa.USER_ID,
      JUDUL: `Nilai Tugas Terbit: ${tugas.JUDUL}`,
      PESAN: `Nilai Anda: ${nilaiAngka}/100${catatanGuru ? ' — ' + catatanGuru : ''}`,
      JENIS: 'NILAI',
      REFERENSI_JENIS: 'TUGAS',
      REFERENSI_ID: tugas.TUGAS_ID,
      STATUS_BACA: 'BELUM_DIBACA',
      DIBACA_AT: '',
      CREATED_AT: ts
    }]);
  }

  writeAuditLog(auth.userId, 'GRADE_TUGAS', 'Grading', 'PENGUMPULAN', pengumpulanId, null, { nilaiAngka, siswaId: sub.SISWA_ID }, `Guru menilai tugas "${tugas.JUDUL}"`);

  return {
    message: `Nilai ${nilaiAngka} berhasil disimpan.`,
    data: { pengumpulanId, nilaiAngka }
  };
}

// ============================================================================
// 5. KOMENTAR / DISKUSI PEMBELAJARAN (MATERI & TUGAS)
// ============================================================================

/**
 * Action: comment.list
 */
function handleCommentList(auth, payload) {
  assertRole(auth, ['Admin', 'Guru', 'Siswa']);
  const refJenis = String(payload.refJenis || '').trim().toUpperCase();
  const refId = String(payload.refId || '').trim();

  if (!['MATERI', 'TUGAS'].includes(refJenis) || !refId) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Referensi diskusi tidak valid.');
  }

  const parentEntity = refJenis === 'MATERI'
    ? getTableIndex(SHEETS.MATERI, 'MATERI_ID').get(refId)
    : getTableIndex(SHEETS.TUGAS, 'TUGAS_ID').get(refId);

  if (!parentEntity || parentEntity.DELETED_AT) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Materi atau tugas tidak ditemukan.');
  }

  assertPenugasanAccess(auth, parentEntity.PENUGASAN_ID, 'read');

  const userMap = getTableIndex(SHEETS.USERS, 'USER_ID');
  const userRoles = getTableRows(SHEETS.USER_ROLES).filter(ur => ur.STATUS === 'Aktif');
  const roleMap = getTableIndex(SHEETS.ROLES, 'ROLE_ID');
  const roleByUser = new Map();
  userRoles.forEach(ur => {
    const r = roleMap.get(ur.ROLE_ID);
    if (r) roleByUser.set(ur.USER_ID, r.NAMA_ROLE);
  });

  const comments = getTableRows(SHEETS.KOMENTAR)
    .filter(c => c.REFERENSI_JENIS === refJenis && c.REFERENSI_ID === refId && c.STATUS !== 'Dihapus')
    .map(c => {
      const u = userMap.get(c.USER_ID);
      return {
        komentarId: c.KOMENTAR_ID,
        userId: c.USER_ID,
        namaUser: u ? u.NAMA_LENGKAP : 'Pengguna',
        roleUser: roleByUser.get(c.USER_ID) || 'Siswa',
        isiKomentar: c.ISI_KOMENTAR,
        createdAt: c.CREATED_AT
      };
    });

  return {
    message: 'Diskusi berhasil dimuat.',
    data: { comments }
  };
}

/**
 * Action: comment.add
 */
function handleCommentAdd(auth, payload) {
  assertRole(auth, ['Admin', 'Guru', 'Siswa']);
  const refJenis = String(payload.refJenis || '').trim().toUpperCase();
  const refId = String(payload.refId || '').trim();
  const isiKomentar = String(payload.isiKomentar || '').trim();

  if (!['MATERI', 'TUGAS'].includes(refJenis) || !refId) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Referensi diskusi tidak valid.');
  }
  if (!isiKomentar) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Isi komentar tidak boleh kosong.');
  }

  const parentEntity = refJenis === 'MATERI'
    ? getTableIndex(SHEETS.MATERI, 'MATERI_ID').get(refId)
    : getTableIndex(SHEETS.TUGAS, 'TUGAS_ID').get(refId);

  if (!parentEntity || parentEntity.DELETED_AT) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Materi atau tugas tidak ditemukan.');
  }

  assertPenugasanAccess(auth, parentEntity.PENUGASAN_ID, 'read');

  const ts = nowIso();
  const komentarId = generateId('KMT');
  appendRowsBatch(SHEETS.KOMENTAR, [{
    KOMENTAR_ID: komentarId,
    USER_ID: auth.userId,
    REFERENSI_JENIS: refJenis,
    REFERENSI_ID: refId,
    PARENT_KOMENTAR_ID: String(payload.parentKomentarId || '').trim(),
    ISI_KOMENTAR: isiKomentar,
    STATUS: 'Aktif',
    CREATED_AT: ts,
    UPDATED_AT: ts
  }]);

  return {
    message: 'Komentar berhasil dikirim.',
    data: { komentarId }
  };
}
