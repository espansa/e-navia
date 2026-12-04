/**
 * ============================================================================
 * E-NAVIA v2.0 - BACKEND MODULAR MONOLITH (GOOGLE APPS SCRIPT)
 * File: 07_GradingAnalyticsService.gs
 * Fungsi: Modul Buku Nilai, Kalkulasi Nilai Akhir Berbobot & Transkrip Siswa (Tahap 5):
 *         - Kalkulasi komponen Presensi + Tugas + Asesmen sesuai bobot PENUGASAN_GURU
 *         - Simpan & Publikasi Nilai Akhir ke sheet NILAI (DRAFT / PUBLISHED)
 *         - Transkrip Nilai & Hasil Belajar Siswa
 * ============================================================================
 */

/**
 * Helper menghitung komponen nilai (Presensi, Tugas, Asesmen, Nilai Akhir) per siswa pada suatu penugasan
 */
function computePenugasanGradebookRows(penugasan) {
  const students = getActiveStudentsInClass(penugasan.KELAS_ID);
  const bp = Number(penugasan.BOBOT_PRESENSI || 10);
  const bt = Number(penugasan.BOBOT_TUGAS || 40);
  const ba = Number(penugasan.BOBOT_ASESMEN || 50);
  const kkm = Number(penugasan.KKM || 75);

  // 1. Presensi: SESI_PEMBELAJARAN & PRESENSI_SISWA
  const sessions = getTableRows(SHEETS.SESI_PEMBELAJARAN).filter(s => s.PENUGASAN_ID === penugasan.PENUGASAN_ID);
  const sessionIds = new Set(sessions.map(s => s.SESI_ID));
  const presenceRows = getTableRows(SHEETS.PRESENSI_SISWA).filter(p => sessionIds.has(p.SESI_ID));

  // 2. Nilai Tugas & Asesmen dari sheet NILAI
  const tugasAktifIds = new Set(
    getTableRows(SHEETS.TUGAS)
      .filter(t => !t.DELETED_AT && t.PENUGASAN_ID === penugasan.PENUGASAN_ID && t.STATUS === 'Published')
      .map(t => t.TUGAS_ID)
  );
  const asesmenAktifIds = new Set(
    getTableRows(SHEETS.ASESMEN)
      .filter(a => !a.DELETED_AT && a.PENUGASAN_ID === penugasan.PENUGASAN_ID && a.STATUS === 'Published')
      .map(a => a.ASESMEN_ID)
  );

  const allNilai = getTableRows(SHEETS.NILAI).filter(n => n.PENUGASAN_ID === penugasan.PENUGASAN_ID);

  return students.map(st => {
    // Hitung Presensi
    const myPres = presenceRows.filter(p => p.SISWA_ID === st.siswaId);
    const hadir = myPres.filter(p => p.STATUS_HADIR === 'H').length;
    const nilaiPresensi = myPres.length > 0 ? Math.round((hadir / myPres.length) * 100) : 100;

    // Hitung Rata-rata Tugas (terhadap tugas yang sudah dinilai atau semua tugas)
    const myTugasNilai = allNilai.filter(
      n => n.SISWA_ID === st.siswaId && n.SUMBER_JENIS === 'TUGAS' && tugasAktifIds.has(n.SUMBER_ID)
    );
    const nilaiTugas = myTugasNilai.length > 0
      ? Math.round(myTugasNilai.reduce((acc, n) => acc + Number(n.NILAI_ANGKA || 0), 0) / myTugasNilai.length)
      : 0;

    // Hitung Rata-rata Asesmen
    const myAsesmenNilai = allNilai.filter(
      n => n.SISWA_ID === st.siswaId && n.SUMBER_JENIS === 'ASESMEN' && asesmenAktifIds.has(n.SUMBER_ID)
    );
    const nilaiAsesmen = myAsesmenNilai.length > 0
      ? Math.round(myAsesmenNilai.reduce((acc, n) => acc + Number(n.NILAI_ANGKA || 0), 0) / myAsesmenNilai.length)
      : 0;

    // Kalkulasi Nilai Akhir Berbobot
    const nilaiAkhir = Math.round((nilaiPresensi * bp + nilaiTugas * bt + nilaiAsesmen * ba) / 100);
    const savedFinal = allNilai.find(
      n => n.SISWA_ID === st.siswaId && n.SUMBER_JENIS === 'NILAI_AKHIR' && n.SUMBER_ID === penugasan.PENUGASAN_ID
    );

    return {
      siswaId: st.siswaId,
      userId: st.userId,
      nis: st.nis,
      namaLengkap: st.namaLengkap,
      nilaiPresensi: nilaiPresensi,
      nilaiTugas: nilaiTugas,
      jumlahTugasDinilai: myTugasNilai.length,
      totalTugas: tugasAktifIds.size,
      nilaiAsesmen: nilaiAsesmen,
      jumlahAsesmenDinilai: myAsesmenNilai.length,
      totalAsesmen: asesmenAktifIds.size,
      nilaiAkhir: nilaiAkhir,
      tuntas: nilaiAkhir >= kkm,
      statusPublikasi: savedFinal ? savedFinal.STATUS_PUBLIKASI : 'DRAFT',
      publishedAt: savedFinal ? (savedFinal.PUBLISHED_AT || '') : ''
    };
  });
}

/**
 * Action: grading.getGradebook (Guru & Admin)
 */
function handleGradingGetGradebook(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const penugasanId = String(payload.penugasanId || '').trim();
  const { penugasan } = assertPenugasanAccess(auth, penugasanId, 'read');

  const rows = computePenugasanGradebookRows(penugasan);
  const publishedCount = rows.filter(r => r.statusPublikasi === 'PUBLISHED').length;

  return {
    message: 'Buku nilai berhasil dimuat.',
    data: {
      config: {
        penugasanId: penugasan.PENUGASAN_ID,
        kkm: Number(penugasan.KKM || 75),
        bobotPresensi: Number(penugasan.BOBOT_PRESENSI || 10),
        bobotTugas: Number(penugasan.BOBOT_TUGAS || 40),
        bobotAsesmen: Number(penugasan.BOBOT_ASESMEN || 50),
        isPublished: rows.length > 0 && publishedCount === rows.length
      },
      rows: rows
    }
  };
}

/**
 * Action: grading.publishFinalGrades (Guru & Admin)
 * Menyimpan atau memublikasikan Nilai Akhir Berbobot ke sheet NILAI (DRAFT / PUBLISHED)
 */
function handleGradingPublishFinalGrades(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const penugasanId = String(payload.penugasanId || '').trim();
  const statusPublikasi = String(payload.statusPublikasi || 'PUBLISHED').trim().toUpperCase() === 'DRAFT' ? 'DRAFT' : 'PUBLISHED';

  const { penugasan } = assertPenugasanAccess(auth, penugasanId, 'write');
  const computedRows = computePenugasanGradebookRows(penugasan);
  if (computedRows.length === 0) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Belum ada siswa aktif di kelas ini.');
  }

  const ts = nowIso();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(APP_CONFIG.LOCK_WAIT_MS)) {
    throw new AppError(ERR_CODE.SYSTEM_UNAVAILABLE, 'Server sedang sibuk menyimpan buku nilai. Silakan coba lagi.');
  }

  try {
    const existingAll = getTableRows(SHEETS.NILAI, true).filter(
      n => n.PENUGASAN_ID === penugasanId && n.SUMBER_JENIS === 'NILAI_AKHIR' && n.SUMBER_ID === penugasanId
    );
    const existingBySiswa = new Map(existingAll.map(n => [n.SISWA_ID, n]));
    const headers = SCHEMA_29_SHEETS[SHEETS.NILAI];
    const ss = getOperationalSpreadsheet();
    const sheet = ss.getSheetByName(SHEETS.NILAI);
    const toInsert = [];

    computedRows.forEach(r => {
      const ex = existingBySiswa.get(r.siswaId);
      if (ex) {
        const updated = Object.assign({}, ex, {
          NILAI_ANGKA: r.nilaiAkhir,
          PENILAI_USER_ID: auth.userId,
          DINILAI_AT: ts,
          STATUS_PUBLIKASI: statusPublikasi,
          PUBLISHED_AT: statusPublikasi === 'PUBLISHED' ? ts : ''
        });
        const matrix = [headers.map(col => (updated[col] !== undefined && updated[col] !== null ? updated[col] : ''))];
        sheet.getRange(ex._rowIndex, 1, 1, headers.length).setValues(matrix);
      } else {
        toInsert.push({
          NILAI_ID: generateId('NIL'),
          SISWA_ID: r.siswaId,
          PENUGASAN_ID: penugasanId,
          SUMBER_JENIS: 'NILAI_AKHIR',
          SUMBER_ID: penugasanId,
          NILAI_ANGKA: r.nilaiAkhir,
          NILAI_MAKSIMAL: 100,
          BOBOT_PERSEN: 100,
          PENILAI_USER_ID: auth.userId,
          DINILAI_AT: ts,
          CATATAN: r.tuntas ? 'Tuntas KKM' : 'Belum Tuntas KKM',
          STATUS_PUBLIKASI: statusPublikasi,
          PUBLISHED_AT: statusPublikasi === 'PUBLISHED' ? ts : ''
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
    delete _REQUEST_TABLE_CACHE[SHEETS.NILAI];
  } finally {
    lock.releaseLock();
  }

  if (statusPublikasi === 'PUBLISHED') {
    const mapel = getTableIndex(SHEETS.MAPEL, 'MAPEL_ID').get(penugasan.MAPEL_ID);
    const namaMapel = mapel ? mapel.NAMA_MAPEL : 'Mata Pelajaran';
    notifyClassStudents(
      penugasan.KELAS_ID,
      `Nilai Akhir Terbit: ${namaMapel}`,
      `Guru telah memublikasikan Nilai Akhir ${namaMapel}. Cek halaman Hasil Belajar.`,
      'NILAI',
      'PENUGASAN',
      penugasanId
    );
  }

  writeAuditLog(
    auth.userId,
    statusPublikasi === 'PUBLISHED' ? 'PUBLISH_NILAI_AKHIR' : 'SAVE_DRAFT_NILAI',
    'Grading',
    'PENUGASAN_GURU',
    penugasanId,
    null,
    { statusPublikasi, totalSiswa: computedRows.length },
    `Guru menyimpan buku nilai (${statusPublikasi})`
  );

  return {
    message: statusPublikasi === 'PUBLISHED'
      ? `Nilai Akhir ${computedRows.length} siswa berhasil dipublikasikan!`
      : `Draf Nilai Akhir ${computedRows.length} siswa berhasil disimpan.`,
    data: { statusPublikasi, totalSiswa: computedRows.length }
  };
}

/**
 * Action: grading.getStudentTranscript (Siswa)
 * Mengembalikan Transkrip Nilai Siswa (nilai tugas, asesmen, kehadiran, & Nilai Akhir PUBLISHED)
 */
function handleGradingGetStudentTranscript(auth) {
  assertRole(auth, ['Siswa']);
  const ctx = resolveLearningContext(auth);
  if (!ctx.siswaId || ctx.activeKelasIds.size === 0) {
    return {
      message: 'Siswa belum memiliki kelas aktif.',
      data: { rataRataTerbit: 0, totalMapel: 0, mapelTuntas: 0, subjects: [] }
    };
  }

  const myPenugasan = getTableRows(SHEETS.PENUGASAN_GURU).filter(
    p => p.STATUS === 'Aktif' && ctx.activeKelasIds.has(p.KELAS_ID)
  );
  const enrichedPenugasan = enrichPenugasanList(myPenugasan);

  const allNilai = getTableRows(SHEETS.NILAI).filter(n => n.SISWA_ID === ctx.siswaId);
  const allTugas = getTableRows(SHEETS.TUGAS).filter(t => !t.DELETED_AT);
  const tugasMap = new Map(allTugas.map(t => [t.TUGAS_ID, t.JUDUL]));
  const allAsesmen = getTableRows(SHEETS.ASESMEN).filter(a => !a.DELETED_AT);
  const asesmenMap = new Map(allAsesmen.map(a => [a.ASESMEN_ID, a.JUDUL]));

  const allSessions = getTableRows(SHEETS.SESI_PEMBELAJARAN);
  const myPresence = getTableRows(SHEETS.PRESENSI_SISWA).filter(p => p.SISWA_ID === ctx.siswaId);

  let sumPublished = 0;
  let countPublished = 0;
  let mapelTuntas = 0;

  const subjects = enrichedPenugasan.map(p => {
    const pNilai = allNilai.filter(n => n.PENUGASAN_ID === p.penugasanId);

    const tugasItems = pNilai
      .filter(n => n.SUMBER_JENIS === 'TUGAS')
      .map(n => ({ judul: tugasMap.get(n.SUMBER_ID) || 'Tugas', nilai: Number(n.NILAI_ANGKA), catatan: n.CATATAN || '' }));

    const asesmenItems = pNilai
      .filter(n => n.SUMBER_JENIS === 'ASESMEN')
      .map(n => ({ judul: asesmenMap.get(n.SUMBER_ID) || 'Asesmen', nilai: Number(n.NILAI_ANGKA) }));

    const sesiIds = new Set(allSessions.filter(s => s.PENUGASAN_ID === p.penugasanId).map(s => s.SESI_ID));
    const presList = myPresence.filter(pr => sesiIds.has(pr.SESI_ID));
    const hadir = presList.filter(pr => pr.STATUS_HADIR === 'H').length;
    const persenHadir = presList.length > 0 ? Math.round((hadir / presList.length) * 100) : 100;

    const finalRow = pNilai.find(
      n => n.SUMBER_JENIS === 'NILAI_AKHIR' && n.SUMBER_ID === p.penugasanId && n.STATUS_PUBLIKASI === 'PUBLISHED'
    );
    const nilaiAkhir = finalRow ? Number(finalRow.NILAI_ANGKA) : null;
    const tuntas = nilaiAkhir !== null ? nilaiAkhir >= p.kkm : null;

    if (nilaiAkhir !== null) {
      sumPublished += nilaiAkhir;
      countPublished++;
      if (tuntas) mapelTuntas++;
    }

    return {
      penugasanId: p.penugasanId,
      kodeMapel: p.kodeMapel,
      namaMapel: p.namaMapel,
      namaGuru: p.namaGuru,
      kkm: p.kkm,
      bobot: { presensi: p.bobotPresensi, tugas: p.bobotTugas, asesmen: p.bobotAsesmen },
      persenHadir: persenHadir,
      tugasItems: tugasItems,
      asesmenItems: asesmenItems,
      nilaiAkhir: nilaiAkhir,
      tuntas: tuntas,
      statusPublikasi: finalRow ? 'PUBLISHED' : 'MENUNGGU'
    };
  });

  return {
    message: 'Transkrip nilai siswa berhasil dimuat.',
    data: {
      rataRataTerbit: countPublished > 0 ? Math.round(sumPublished / countPublished) : 0,
      totalMapel: subjects.length,
      mapelTuntas: mapelTuntas,
      countPublished: countPublished,
      subjects: subjects
    }
  };
}
