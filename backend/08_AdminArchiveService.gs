/**
 * ============================================================================
 * E-NAVIA v2.0 - BACKEND MODULAR MONOLITH (GOOGLE APPS SCRIPT)
 * File: 08_AdminArchiveService.gs
 * Fungsi: Analitik, Notifikasi, Laporan, Pengaturan, Audit Log,
 *         One-Click Archive (6 Langkah Atomik) & Backup Mingguan Otomatis.
 * ============================================================================
 */

const ARCHIVE_PK_MAP = {
  ANGGOTA_KELAS: 'ANGGOTA_ID',
  PENUGASAN_GURU: 'PENUGASAN_ID',
  MATERI: 'MATERI_ID',
  FILE_MATERI: 'FILE_ID',
  PROGRES_MATERI: 'PROGRES_ID',
  SESI_PEMBELAJARAN: 'SESI_ID',
  PRESENSI_SISWA: 'PRESENSI_ID',
  TUGAS: 'TUGAS_ID',
  PENGUMPULAN: 'PENGUMPULAN_ID',
  ASESMEN: 'ASESMEN_ID',
  ASESMEN_SOAL: 'ASESMEN_SOAL_ID',
  HASIL_ASESMEN: 'HASIL_ID',
  JAWABAN_ASESMEN: 'JAWABAN_ID',
  NILAI: 'NILAI_ID',
  KOMENTAR: 'KOMENTAR_ID'
};

// ============================================================================
// 1. PENGATURAN SISTEM (PENGATURAN) & AUDIT LOG
// ============================================================================

/**
 * Action: settings.list
 */
function handleSettingsList(auth) {
  assertRole(auth, ['Admin']);
  const rows = getTableRows(SHEETS.PENGATURAN).map(r => ({
    kunci: r.KUNCI,
    nilai: r.NILAI,
    jenisNilai: r.JENIS_NILAI,
    keterangan: r.KETERANGAN || '',
    updatedAt: r.UPDATED_AT || ''
  }));
  return { message: 'Pengaturan sistem berhasil dimuat.', data: { settings: rows } };
}

/**
 * Action: settings.save
 */
function handleSettingsSave(auth, payload) {
  assertRole(auth, ['Admin']);
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Data pengaturan kosong.');
  }

  const ts = nowIso();
  items.forEach(item => {
    const kunci = String(item.kunci || '').trim().toUpperCase();
    const nilai = String(item.nilai !== undefined ? item.nilai : '').trim();
    if (!kunci) return;

    const existing = getTableIndex(SHEETS.PENGATURAN, 'KUNCI').get(kunci);
    if (existing) {
      updateRowById(SHEETS.PENGATURAN, 'KUNCI', kunci, {
        NILAI: nilai,
        UPDATED_AT: ts,
        UPDATED_BY_USER_ID: auth.userId
      });
    } else {
      appendRowsBatch(SHEETS.PENGATURAN, [{
        KUNCI: kunci,
        NILAI: nilai,
        JENIS_NILAI: 'STRING',
        KETERANGAN: String(item.keterangan || ''),
        UPDATED_AT: ts,
        UPDATED_BY_USER_ID: auth.userId
      }]);
    }

    if (kunci === 'SYSTEM_MAINTENANCE') {
      clearCachedData('SYS_MAINTENANCE');
    }
  });

  writeAuditLog(auth.userId, 'UPDATE_SETTINGS', 'System', 'PENGATURAN', 'BATCH', null, { count: items.length }, 'Admin memperbarui pengaturan sistem');
  return { message: 'Pengaturan sistem berhasil disimpan.', data: { updated: items.length } };
}

/**
 * Action: audit.list
 */
function handleAuditList(auth, payload) {
  assertRole(auth, ['Admin']);
  const modul = String(payload.modul || '').trim();
  const q = String(payload.query || '').trim().toLowerCase();
  const limit = Math.min(300, Math.max(10, Number(payload.limit || 100)));

  const userMap = getTableIndex(SHEETS.USERS, 'USER_ID');
  let logs = getTableRows(SHEETS.AUDIT_LOG).slice().reverse();

  if (modul) {
    logs = logs.filter(l => String(l.MODUL || '') === modul);
  }
  if (q) {
    logs = logs.filter(l => {
      const u = userMap.get(l.USER_ID);
      const hay = `${l.AKSI} ${l.MODUL} ${l.KETERANGAN} ${u ? u.NAMA_LENGKAP : l.USER_ID}`.toLowerCase();
      return hay.includes(q);
    });
  }

  const sliced = logs.slice(0, limit).map(l => {
    const u = userMap.get(l.USER_ID);
    return {
      logId: l.LOG_ID,
      userId: l.USER_ID,
      namaUser: u ? u.NAMA_LENGKAP : (l.USER_ID || 'SYSTEM'),
      aksi: l.AKSI,
      modul: l.MODUL,
      referensiJenis: l.REFERENSI_JENIS || '',
      referensiId: l.REFERENSI_ID || '',
      keterangan: l.KETERANGAN || '',
      createdAt: l.CREATED_AT
    };
  });

  return { message: `Berhasil memuat ${sliced.length} catatan audit.`, data: { logs: sliced } };
}

// ============================================================================
// 2. SISTEM NOTIFIKASI (NOTIFIKASI)
// ============================================================================

/**
 * Action: notification.list
 */
function handleNotificationList(auth) {
  assertRole(auth, ['Admin', 'Guru', 'Siswa']);
  const mine = getTableRows(SHEETS.NOTIFIKASI)
    .filter(n => n.USER_ID === auth.userId)
    .reverse();

  const unreadCount = mine.filter(n => String(n.STATUS_BACA).toUpperCase() !== 'DIBACA').length;

  return {
    message: 'Notifikasi berhasil dimuat.',
    data: {
      unreadCount: unreadCount,
      notifications: mine.slice(0, 30).map(n => ({
        notifikasiId: n.NOTIFIKASI_ID,
        judul: n.JUDUL,
        pesan: n.PESAN,
        jenis: n.JENIS,
        statusBaca: n.STATUS_BACA,
        createdAt: n.CREATED_AT
      }))
    }
  };
}

/**
 * Action: notification.markRead
 */
function handleNotificationMarkRead(auth, payload) {
  assertRole(auth, ['Admin', 'Guru', 'Siswa']);
  const notifikasiId = String(payload.notifikasiId || '').trim();
  const markAll = Boolean(payload.markAll);
  const ts = nowIso();

  if (markAll) {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(APP_CONFIG.LOCK_WAIT_MS)) {
      throw new AppError(ERR_CODE.SYSTEM_UNAVAILABLE, 'Server sedang sibuk. Coba sesaat lagi.');
    }
    try {
      const rows = getTableRows(SHEETS.NOTIFIKASI, true);
      const headers = SCHEMA_29_SHEETS[SHEETS.NOTIFIKASI];
      const sheet = getOperationalSpreadsheet().getSheetByName(SHEETS.NOTIFIKASI);

      rows.forEach(n => {
        if (n.USER_ID === auth.userId && String(n.STATUS_BACA).toUpperCase() !== 'DIBACA') {
          const updated = Object.assign({}, n, { STATUS_BACA: 'DIBACA', DIBACA_AT: ts });
          const matrix = [headers.map(col => (updated[col] !== undefined && updated[col] !== null ? updated[col] : ''))];
          sheet.getRange(n._rowIndex, 1, 1, headers.length).setValues(matrix);
        }
      });
      SpreadsheetApp.flush();
      delete _REQUEST_TABLE_CACHE[SHEETS.NOTIFIKASI];
    } finally {
      lock.releaseLock();
    }
    return { message: 'Semua notifikasi ditandai sudah dibaca.', data: { unreadCount: 0 } };
  }

  if (notifikasiId) {
    const target = getTableIndex(SHEETS.NOTIFIKASI, 'NOTIFIKASI_ID').get(notifikasiId);
    if (!target || target.USER_ID !== auth.userId) {
      throw new AppError(ERR_CODE.NOT_FOUND, 'Notifikasi tidak ditemukan.');
    }
    updateRowById(SHEETS.NOTIFIKASI, 'NOTIFIKASI_ID', notifikasiId, {
      STATUS_BACA: 'DIBACA',
      DIBACA_AT: ts
    });
  }

  return { message: 'Notifikasi ditandai sudah dibaca.', data: { ok: true } };
}

// ============================================================================
// 3. ANALITIK KPI & REKAP WALI KELAS LINTAS MAPEL
// ============================================================================

/**
 * Action: report.getAnalyticsDashboard (Admin)
 */
function handleReportAnalyticsDashboard(auth) {
  assertRole(auth, ['Admin']);

  const cached = getCachedData('ADMIN_ANALYTICS_CHART');
  if (cached) {
    return { message: 'Data analitik dimuat (cache).', data: cached };
  }

  const kelasList = getTableRows(SHEETS.KELAS).filter(k => k.STATUS === 'Aktif');
  const anggotaAktif = getTableRows(SHEETS.ANGGOTA_KELAS).filter(a => a.STATUS_KEANGGOTAAN === 'Aktif');
  const countByKelas = new Map();
  anggotaAktif.forEach(a => countByKelas.set(a.KELAS_ID, (countByKelas.get(a.KELAS_ID) || 0) + 1));

  const studentsPerClass = kelasList.map(k => ({
    kelasId: k.KELAS_ID,
    namaKelas: k.NAMA_KELAS,
    jumlahSiswa: countByKelas.get(k.KELAS_ID) || 0
  }));

  const materiCount = getTableRows(SHEETS.MATERI).filter(m => !m.DELETED_AT).length;
  const sesiCount = getTableRows(SHEETS.SESI_PEMBELAJARAN).length;
  const tugasCount = getTableRows(SHEETS.TUGAS).filter(t => !t.DELETED_AT).length;
  const asesmenCount = getTableRows(SHEETS.ASESMEN).filter(a => !a.DELETED_AT).length;

  // Rata-rata nilai akhir per mapel
  const mapelMap = getTableIndex(SHEETS.MAPEL, 'MAPEL_ID');
  const penugasanMap = getTableIndex(SHEETS.PENUGASAN_GURU, 'PENUGASAN_ID');
  const finalNilai = getTableRows(SHEETS.NILAI).filter(n => n.SUMBER_JENIS === 'NILAI_AKHIR');
  const nilaiSumByMapel = new Map();
  const nilaiCntByMapel = new Map();

  finalNilai.forEach(n => {
    const p = penugasanMap.get(n.PENUGASAN_ID);
    if (!p) return;
    nilaiSumByMapel.set(p.MAPEL_ID, (nilaiSumByMapel.get(p.MAPEL_ID) || 0) + Number(n.NILAI_ANGKA || 0));
    nilaiCntByMapel.set(p.MAPEL_ID, (nilaiCntByMapel.get(p.MAPEL_ID) || 0) + 1);
  });

  const avgByMapel = Array.from(nilaiSumByMapel.keys()).map(mId => {
    const m = mapelMap.get(mId);
    return {
      namaMapel: m ? m.NAMA_MAPEL : mId,
      rataRata: Math.round(nilaiSumByMapel.get(mId) / nilaiCntByMapel.get(mId))
    };
  });

  const payloadData = {
    studentsPerClass: studentsPerClass,
    contentActivity: {
      materi: materiCount,
      sesi: sesiCount,
      tugas: tugasCount,
      asesmen: asesmenCount
    },
    avgByMapel: avgByMapel
  };

  setCachedData('ADMIN_ANALYTICS_CHART', payloadData, APP_CONFIG.CACHE_TTL_DASHBOARD);
  return { message: 'Data analitik sekolah berhasil dimuat.', data: payloadData };
}

/**
 * Action: report.getWaliKelasRecap (Admin & Guru Wali Kelas)
 */
function handleReportWaliKelasRecap(auth, payload) {
  assertRole(auth, ['Admin', 'Guru']);
  const kelasId = String(payload.kelasId || '').trim();
  const ctx = resolveLearningContext(auth);

  const allKelas = getTableRows(SHEETS.KELAS).filter(k => k.STATUS === 'Aktif');
  const allowedKelas = auth.role === 'Admin'
    ? allKelas
    : allKelas.filter(k => k.WALI_KELAS_ID === ctx.guruId);

  if (allowedKelas.length === 0) {
    return {
      message: 'Tidak ada kelas wali yang tersedia.',
      data: { availableClasses: [], selectedKelas: null, subjects: [], students: [] }
    };
  }

  const targetKelas = kelasId
    ? allowedKelas.find(k => k.KELAS_ID === kelasId)
    : allowedKelas[0];

  if (!targetKelas) {
    throw new AppError(ERR_CODE.AUTH_FORBIDDEN, 'Anda bukan Wali Kelas pada kelas yang dipilih.');
  }

  const penugasanKelas = getTableRows(SHEETS.PENUGASAN_GURU).filter(
    p => p.STATUS === 'Aktif' && p.KELAS_ID === targetKelas.KELAS_ID
  );
  const mapelMap = getTableIndex(SHEETS.MAPEL, 'MAPEL_ID');
  const students = getActiveStudentsInClass(targetKelas.KELAS_ID);

  const subjects = penugasanKelas.map(p => {
    const m = mapelMap.get(p.MAPEL_ID);
    return {
      penugasanId: p.PENUGASAN_ID,
      kodeMapel: m ? m.KODE_MAPEL : '-',
      namaMapel: m ? m.NAMA_MAPEL : '-',
      kkm: Number(p.KKM || 75)
    };
  });

  // Hitung matriks nilai lintas mapel
  const gradebookByPenugasan = {};
  penugasanKelas.forEach(p => {
    const rows = computePenugasanGradebookRows(p);
    gradebookByPenugasan[p.PENUGASAN_ID] = new Map(rows.map(r => [r.siswaId, r]));
  });

  const matrixStudents = students.map(st => {
    const scores = {};
    let sum = 0;
    let cnt = 0;
    let sumHadir = 0;

    subjects.forEach(sub => {
      const rec = gradebookByPenugasan[sub.penugasanId]?.get(st.siswaId);
      const val = rec ? rec.nilaiAkhir : 0;
      const had = rec ? rec.nilaiPresensi : 100;
      scores[sub.penugasanId] = { nilaiAkhir: val, tuntas: val >= sub.kkm, persenHadir: had };
      sum += val;
      sumHadir += had;
      cnt++;
    });

    return {
      siswaId: st.siswaId,
      nis: st.nis,
      namaLengkap: st.namaLengkap,
      scores: scores,
      rataRataUmum: cnt > 0 ? Math.round(sum / cnt) : 0,
      rataRataHadir: cnt > 0 ? Math.round(sumHadir / cnt) : 100
    };
  });

  return {
    message: `Rekap Wali Kelas ${targetKelas.NAMA_KELAS} berhasil dimuat.`,
    data: {
      availableClasses: allowedKelas.map(k => ({ kelasId: k.KELAS_ID, namaKelas: k.NAMA_KELAS })),
      selectedKelas: { kelasId: targetKelas.KELAS_ID, namaKelas: targetKelas.NAMA_KELAS },
      subjects: subjects,
      students: matrixStudents
    }
  };
}

// ============================================================================
// 4. PROSEDUR ONE-CLICK ARCHIVE (6 LANGKAH ATOMIK) & BACKUP OTOMATIS
// ============================================================================

function setMaintenanceFlag(isOn, userId) {
  const val = isOn ? 'TRUE' : 'FALSE';
  const existing = getTableIndex(SHEETS.PENGATURAN, 'KUNCI').get('SYSTEM_MAINTENANCE');
  if (existing) {
    updateRowById(SHEETS.PENGATURAN, 'KUNCI', 'SYSTEM_MAINTENANCE', {
      NILAI: val,
      UPDATED_AT: nowIso(),
      UPDATED_BY_USER_ID: userId || 'SYSTEM'
    });
  }
  setCachedData('SYS_MAINTENANCE', val, 600);
}

/**
 * Action: archive.runOneClick (Admin)
 * SOP 6 Langkah Atomik Pengarsipan Akhir Tahun Ajaran
 */
function handleArchiveRunOneClick(auth, payload) {
  assertRole(auth, ['Admin']);
  const tahunId = String(payload.tahunId || '').trim();
  if (!tahunId) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Tahun Ajaran tujuan arsip wajib dipilih.');
  }

  const env = getEnvConfig();
  if (!env.ARCHIVE_SPREADSHEET_ID) {
    throw new AppError(ERR_CODE.SYSTEM_UNAVAILABLE, 'ARCHIVE_SPREADSHEET_ID belum dikonfigurasi di Script Properties.');
  }
  if (!env.DRIVE_ROOT_FOLDER_ID) {
    throw new AppError(ERR_CODE.SYSTEM_UNAVAILABLE, 'DRIVE_ROOT_FOLDER_ID belum dikonfigurasi di Script Properties.');
  }

  const tapel = getTableIndex(SHEETS.TAHUN_AJARAN, 'TAHUN_ID').get(tahunId);
  if (!tapel) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Tahun Ajaran tidak ditemukan.');
  }
  if (tapel.STATUS === 'Aktif') {
    throw new AppError(ERR_CODE.BUSINESS_CONFLICT, 'Tidak dapat mengarsipkan Tahun Ajaran yang berstatus Aktif. Aktifkan Tahun Ajaran baru terlebih dahulu.');
  }

  // LANGKAH 1: Aktifkan SYSTEM_MAINTENANCE = TRUE
  setMaintenanceFlag(true, auth.userId);

  try {
    // LANGKAH 2: Backup Penuh Pra-Arsip ke Google Drive
    const root = DriveApp.getFolderById(env.DRIVE_ROOT_FOLDER_ID);
    const praFolders = root.getFoldersByName('Backup_Pra_Arsip');
    const praFolder = praFolders.hasNext() ? praFolders.next() : root.createFolder('Backup_Pra_Arsip');
    const stamp = Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, 'yyyyMMdd_HHmmss');
    const safeTapelName = String(tapel.NAMA_TAHUN).replace(/[\/\\]/g, '-');
    DriveApp.getFileById(env.SPREADSHEET_ID).makeCopy(`PRA_ARSIP_${safeTapelName}_${stamp}`, praFolder);

    // Identifikasi graf relasi ID milik tahunId
    const anggotaRows = getTableRows(SHEETS.ANGGOTA_KELAS, true).filter(a => a.TAHUN_ID === tahunId);
    const penugasanRows = getTableRows(SHEETS.PENUGASAN_GURU, true).filter(p => p.TAHUN_ID === tahunId);
    const penugasanIds = new Set(penugasanRows.map(p => p.PENUGASAN_ID));

    const materiRows = getTableRows(SHEETS.MATERI, true).filter(m => penugasanIds.has(m.PENUGASAN_ID));
    const materiIds = new Set(materiRows.map(m => m.MATERI_ID));

    const sesiRows = getTableRows(SHEETS.SESI_PEMBELAJARAN, true).filter(s => penugasanIds.has(s.PENUGASAN_ID));
    const sesiIds = new Set(sesiRows.map(s => s.SESI_ID));

    const tugasRows = getTableRows(SHEETS.TUGAS, true).filter(t => penugasanIds.has(t.PENUGASAN_ID));
    const tugasIds = new Set(tugasRows.map(t => t.TUGAS_ID));

    const asesmenRows = getTableRows(SHEETS.ASESMEN, true).filter(a => penugasanIds.has(a.PENUGASAN_ID));
    const asesmenIds = new Set(asesmenRows.map(a => a.ASESMEN_ID));

    const hasilRows = getTableRows(SHEETS.HASIL_ASESMEN, true).filter(h => asesmenIds.has(h.ASESMEN_ID));
    const hasilIds = new Set(hasilRows.map(h => h.HASIL_ID));

    const rowsToArchiveBySheet = {
      ANGGOTA_KELAS: anggotaRows,
      PENUGASAN_GURU: penugasanRows,
      MATERI: materiRows,
      FILE_MATERI: getTableRows(SHEETS.FILE_MATERI, true).filter(f => materiIds.has(f.MATERI_ID)),
      PROGRES_MATERI: getTableRows(SHEETS.PROGRES_MATERI, true).filter(p => materiIds.has(p.MATERI_ID)),
      SESI_PEMBELAJARAN: sesiRows,
      PRESENSI_SISWA: getTableRows(SHEETS.PRESENSI_SISWA, true).filter(p => sesiIds.has(p.SESI_ID)),
      TUGAS: tugasRows,
      PENGUMPULAN: getTableRows(SHEETS.PENGUMPULAN, true).filter(p => tugasIds.has(p.TUGAS_ID)),
      ASESMEN: asesmenRows,
      ASESMEN_SOAL: getTableRows(SHEETS.ASESMEN_SOAL, true).filter(s => asesmenIds.has(s.ASESMEN_ID)),
      HASIL_ASESMEN: hasilRows,
      JAWABAN_ASESMEN: getTableRows(SHEETS.JAWABAN_ASESMEN, true).filter(j => hasilIds.has(j.HASIL_ID)),
      NILAI: getTableRows(SHEETS.NILAI, true).filter(n => penugasanIds.has(n.PENUGASAN_ID)),
      KOMENTAR: getTableRows(SHEETS.KOMENTAR, true).filter(
        c => (c.REFERENSI_JENIS === 'MATERI' && materiIds.has(c.REFERENSI_ID)) ||
             (c.REFERENSI_JENIS === 'TUGAS' && tugasIds.has(c.REFERENSI_ID))
      )
    };

    const archiveSs = SpreadsheetApp.openById(env.ARCHIVE_SPREADSHEET_ID);
    const opSs = getOperationalSpreadsheet();
    let totalArchived = 0;

    // LANGKAH 3 & 4: Salin ke Arsip & Validasi Checksum sebelum hapus dari Operasional
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(APP_CONFIG.LOCK_WAIT_MS)) {
      throw new AppError(ERR_CODE.SYSTEM_UNAVAILABLE, 'Gagal mengunci database untuk pengarsipan.');
    }

    try {
      ARCHIVABLE_SHEETS.forEach(sheetName => {
        const targetRows = rowsToArchiveBySheet[sheetName] || [];
        if (targetRows.length === 0) return;

        const headers = SCHEMA_29_SHEETS[sheetName];
        const pkCol = ARCHIVE_PK_MAP[sheetName];
        ensureSheetWithHeader(archiveSs, sheetName, headers);

        const archSheet = archiveSs.getSheetByName(sheetName);
        const existingArchLastRow = archSheet.getLastRow();
        const existingArchIds = new Set();
        if (existingArchLastRow > 1) {
          const pkIdx = headers.indexOf(pkCol);
          const archVals = archSheet.getRange(2, pkIdx + 1, existingArchLastRow - 1, 1).getValues();
          archVals.forEach(v => existingArchIds.add(String(v[0])));
        }

        const uniqueToCopy = targetRows.filter(r => !existingArchIds.has(String(r[pkCol])));
        if (uniqueToCopy.length > 0) {
          const copyMatrix = uniqueToCopy.map(obj =>
            headers.map(col => (obj[col] !== undefined && obj[col] !== null ? obj[col] : ''))
          );
          archSheet.getRange(archSheet.getLastRow() + 1, 1, copyMatrix.length, headers.length).setValues(copyMatrix);
          SpreadsheetApp.flush();
        }

        // LANGKAH 4: Validasi Checksum PK & Jumlah Baris di Spreadsheet Arsip
        const verifyLastRow = archSheet.getLastRow();
        const pkIdx = headers.indexOf(pkCol);
        const verifiedSet = new Set();
        if (verifyLastRow > 1) {
          archSheet.getRange(2, pkIdx + 1, verifyLastRow - 1, 1).getValues().forEach(v => verifiedSet.add(String(v[0])));
        }
        const missing = targetRows.filter(r => !verifiedSet.has(String(r[pkCol])));
        if (missing.length !== 0) {
          throw new AppError(ERR_CODE.INTERNAL_ERROR, `Validasi checksum gagal pada sheet ${sheetName} (${missing.length} baris tidak cocok). Proses dibatalkan.`);
        }

        // LANGKAH 5: Hapus baris tervalidasi dari Spreadsheet Operasional
        const archivedPkSet = new Set(targetRows.map(r => String(r[pkCol])));
        const allOpRows = getTableRows(sheetName, true);
        const remainingRows = allOpRows.filter(r => !archivedPkSet.has(String(r[pkCol])));

        const opSheet = opSs.getSheetByName(sheetName);
        if (opSheet.getLastRow() > 1) {
          opSheet.getRange(2, 1, opSheet.getLastRow() - 1, headers.length).clearContent();
        }
        if (remainingRows.length > 0) {
          const remMatrix = remainingRows.map(obj =>
            headers.map(col => (obj[col] !== undefined && obj[col] !== null ? obj[col] : ''))
          );
          opSheet.getRange(2, 1, remMatrix.length, headers.length).setValues(remMatrix);
        }
        SpreadsheetApp.flush();
        delete _REQUEST_TABLE_CACHE[sheetName];
        totalArchived += targetRows.length;
      });
    } finally {
      lock.releaseLock();
    }

    // LANGKAH 6: Catat Audit Log & Bersihkan Cache
    writeAuditLog(
      auth.userId, 'ONE_CLICK_ARCHIVE', 'Archive', 'TAHUN_AJARAN', tahunId,
      null, { totalArchived, namaTahun: tapel.NAMA_TAHUN },
      `Pengarsipan atomik Tahun Ajaran ${tapel.NAMA_TAHUN} selesai (${totalArchived} baris dipindahkan)`
    );
    invalidateAdminSummaryCache();
    clearCachedData('ADMIN_ANALYTICS_CHART');

    return {
      message: `Pengarsipan Tahun Ajaran ${tapel.NAMA_TAHUN} selesai! ${totalArchived} baris transaksi dipindahkan & tervalidasi checksum.`,
      data: { totalArchived }
    };
  } finally {
    // Pastikan SYSTEM_MAINTENANCE selalu dimatikan kembali
    setMaintenanceFlag(false, auth.userId);
  }
}

/**
 * Fungsi Standalone untuk Trigger Mingguan Otomatis (Retensi 12 Salinan)
 */
function runWeeklyBackup() {
  const env = getEnvConfig();
  if (!env.DRIVE_ROOT_FOLDER_ID) return;

  const root = DriveApp.getFolderById(env.DRIVE_ROOT_FOLDER_ID);
  const folders = root.getFoldersByName('Backup_Otomatis');
  const backupFolder = folders.hasNext() ? folders.next() : root.createFolder('Backup_Otomatis');

  const stamp = Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, 'yyyyMMdd_HHmmss');
  DriveApp.getFileById(env.SPREADSHEET_ID).makeCopy(`BACKUP_OPERASIONAL_${stamp}`, backupFolder);
  if (env.ARCHIVE_SPREADSHEET_ID) {
    DriveApp.getFileById(env.ARCHIVE_SPREADSHEET_ID).makeCopy(`BACKUP_ARSIP_${stamp}`, backupFolder);
  }

  // Jaga retensi maksimal 12 salinan terakhir per jenis
  ['BACKUP_OPERASIONAL_', 'BACKUP_ARSIP_'].forEach(prefix => {
    const files = [];
    const it = backupFolder.getFiles();
    while (it.hasNext()) {
      const f = it.next();
      if (f.getName().startsWith(prefix)) files.push(f);
    }
    files.sort((a, b) => b.getDateCreated().getTime() - a.getDateCreated().getTime());
    if (files.length > 12) {
      files.slice(12).forEach(oldFile => oldFile.setTrashed(true));
    }
  });
}

/**
 * Action: archive.runManualBackup (Admin)
 */
function handleArchiveManualBackup(auth) {
  assertRole(auth, ['Admin']);
  runWeeklyBackup();
  writeAuditLog(auth.userId, 'MANUAL_BACKUP', 'Archive', 'DRIVE', 'Backup_Otomatis', null, null, 'Admin menjalankan backup manual ke Google Drive');
  return { message: 'Backup penuh ke folder Google Drive/Backup_Otomatis berhasil dijalankan.', data: { ok: true } };
}

/**
 * Action: archive.setupWeeklyTrigger (Admin)
 */
function handleArchiveSetupWeeklyTrigger(auth) {
  assertRole(auth, ['Admin']);
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(t => {
    if (t.getHandlerFunction() === 'runWeeklyBackup') {
      ScriptApp.deleteTrigger(t);
    }
  });

  ScriptApp.newTrigger('runWeeklyBackup')
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(2)
    .create();

  writeAuditLog(auth.userId, 'SETUP_BACKUP_TRIGGER', 'Archive', 'TRIGGER', 'runWeeklyBackup', null, null, 'Trigger backup mingguan (Minggu 02:00 WIB) diaktifkan');
  return { message: 'Trigger backup mingguan otomatis (setiap Minggu pukul 02.00 WIB) berhasil diaktifkan.', data: { active: true } };
}
