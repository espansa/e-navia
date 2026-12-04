/**
 * ============================================================================
 * E-NAVIA v2.0 - BACKEND MODULAR MONOLITH (GOOGLE APPS SCRIPT)
 * File: 06_AssessmentService.gs
 * Fungsi: Modul Bank Soal, Asesmen & Exam Player (Tahap 5):
 *         - CRUD BANK_SOAL & OPSI_SOAL + Import Soal Excel (.xlsx)
 *         - CRUD ASESMEN + Snapshot Permanen SOAL_SNAPSHOT_JSON (ASESMEN_SOAL)
 *         - Exam Player (startAttempt, syncAnswers, submitAttempt) + Anti-Curang
 *         - Auto-Grading Pilihan Ganda & Koreksi Manual Esai
 * ============================================================================
 */

// ============================================================================
// HELPER INTERNAL BANK SOAL & ASESMEN
// ============================================================================

function shuffleArrayCopy(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Menyinkronkan skor total sebuah HASIL_ASESMEN ke sheet NILAI (skala 0-100)
 */
function syncAssessmentScoreToNilai(asesmen, penugasan, hasilId, siswaId, penilaiUserId) {
  const asesmenSoalRows = getTableRows(SHEETS.ASESMEN_SOAL).filter(s => s.ASESMEN_ID === asesmen.ASESMEN_ID);
  const jawabanRows = getTableRows(SHEETS.JAWABAN_ASESMEN).filter(j => j.HASIL_ID === hasilId);

  const totalBobot = asesmenSoalRows.reduce((acc, s) => acc + Number(s.BOBOT || 1), 0) || 1;
  const totalSkor = jawabanRows.reduce((acc, j) => acc + Number(j.SKOR_DIDAPAT || 0), 0);
  const nilaiSkala100 = Math.round((totalSkor / totalBobot) * 100);

  const ts = nowIso();
  const existingNilai = getTableRows(SHEETS.NILAI).find(
    n => n.SUMBER_JENIS === 'ASESMEN' && n.SUMBER_ID === asesmen.ASESMEN_ID && n.SISWA_ID === siswaId
  );

  if (existingNilai) {
    // Jika siswa mengulang, simpan nilai terbaik atau terbaru (di sini ambil terbaru/terbaik)
    const bestNilai = Math.max(Number(existingNilai.NILAI_ANGKA || 0), nilaiSkala100);
    updateRowById(SHEETS.NILAI, 'NILAI_ID', existingNilai.NILAI_ID, {
      NILAI_ANGKA: bestNilai,
      PENILAI_USER_ID: penilaiUserId || 'SYSTEM',
      DINILAI_AT: ts,
      STATUS_PUBLIKASI: 'PUBLISHED',
      PUBLISHED_AT: ts
    });
  } else {
    appendRowsBatch(SHEETS.NILAI, [{
      NILAI_ID: generateId('NIL'),
      SISWA_ID: siswaId,
      PENUGASAN_ID: penugasan.PENUGASAN_ID,
      SUMBER_JENIS: 'ASESMEN',
      SUMBER_ID: asesmen.ASESMEN_ID,
      NILAI_ANGKA: nilaiSkala100,
      NILAI_MAKSIMAL: 100,
      BOBOT_PERSEN: Number(penugasan.BOBOT_ASESMEN || 50),
      PENILAI_USER_ID: penilaiUserId || 'SYSTEM',
      DINILAI_AT: ts,
      CATATAN: `Asesmen: ${asesmen.JUDUL}`,
      STATUS_PUBLIKASI: 'PUBLISHED',
      PUBLISHED_AT: ts
    }]);
  }

  return nilaiSkala100;
}

// ============================================================================
// 1. BANK SOAL & IMPORT EXCEL (BANK_SOAL & OPSI_SOAL)
// ============================================================================

/**
 * Action: question.list
 */
function handleQuestionList(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const ctx = resolveLearningContext(auth);
  const mapelId = String(payload.mapelId || '').trim();

  let questions = getTableRows(SHEETS.BANK_SOAL).filter(q => !q.DELETED_AT);
  if (mapelId) {
    questions = questions.filter(q => q.MAPEL_ID === mapelId);
  }
  if (auth.role === 'Guru' && ctx.guruId) {
    questions = questions.filter(q => q.PEMILIK_GURU_ID === ctx.guruId);
  }

  const allOpsi = getTableRows(SHEETS.OPSI_SOAL);
  const opsiBySoal = new Map();
  allOpsi.forEach(o => {
    if (!opsiBySoal.has(o.SOAL_ID)) opsiBySoal.set(o.SOAL_ID, []);
    opsiBySoal.get(o.SOAL_ID).push({
      opsiId: o.OPSI_ID,
      kodeOpsi: o.KODE_OPSI,
      teksOpsi: o.TEKS_OPSI,
      isBenar: String(o.IS_BENAR).toUpperCase() === 'TRUE',
      urutan: Number(o.URUTAN || 0)
    });
  });

  const enriched = questions.map(q => {
    const opsi = (opsiBySoal.get(q.SOAL_ID) || []).sort((a, b) => a.urutan - b.urutan);
    return {
      soalId: q.SOAL_ID,
      mapelId: q.MAPEL_ID,
      pemilikGuruId: q.PEMILIK_GURU_ID,
      jenisSoal: q.JENIS_SOAL,
      pertanyaan: q.PERTANYAAN,
      kunciJawaban: q.KUNCI_JAWABAN || '',
      pembahasan: q.PEMBAHASAN || '',
      tingkatKesulitan: q.TINGKAT_KESULITAN || 'Sedang',
      status: q.STATUS,
      createdAt: q.CREATED_AT,
      opsi: opsi
    };
  });

  enriched.reverse();
  return {
    message: `Berhasil memuat ${enriched.length} butir soal.`,
    data: { questions: enriched }
  };
}

/**
 * Action: question.save
 */
function handleQuestionSave(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const ctx = resolveLearningContext(auth);

  const soalId = String(payload.soalId || '').trim();
  const mapelId = String(payload.mapelId || '').trim();
  const jenisSoal = String(payload.jenisSoal || 'PG').trim().toUpperCase() === 'ESAI' ? 'ESAI' : 'PG';
  const pertanyaan = String(payload.pertanyaan || '').trim();
  const kunciJawaban = String(payload.kunciJawaban || '').trim().toUpperCase();
  const pembahasan = String(payload.pembahasan || '').trim();
  const tingkatKesulitan = String(payload.tingkatKesulitan || 'Sedang').trim();
  const opsiList = Array.isArray(payload.opsi) ? payload.opsi : [];

  if (!mapelId || !pertanyaan) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Mata pelajaran dan teks pertanyaan wajib diisi.');
  }
  if (jenisSoal === 'PG' && opsiList.length < 2) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Soal Pilihan Ganda minimal memiliki 2 pilihan jawaban.');
  }

  const ts = nowIso();
  let targetSoalId = soalId;

  if (soalId) {
    const existing = getTableIndex(SHEETS.BANK_SOAL, 'SOAL_ID').get(soalId);
    if (!existing || existing.DELETED_AT) {
      throw new AppError(ERR_CODE.NOT_FOUND, 'Soal tidak ditemukan.');
    }
    if (auth.role === 'Guru' && existing.PEMILIK_GURU_ID !== ctx.guruId) {
      throw new AppError(ERR_CODE.AUTH_FORBIDDEN, 'Anda tidak dapat mengedit soal milik guru lain.');
    }
    updateRowById(SHEETS.BANK_SOAL, 'SOAL_ID', soalId, {
      MAPEL_ID: mapelId,
      JENIS_SOAL: jenisSoal,
      PERTANYAAN: pertanyaan,
      KUNCI_JAWABAN: jenisSoal === 'PG' ? kunciJawaban : String(payload.kunciJawaban || '').trim(),
      PEMBAHASAN: pembahasan,
      TINGKAT_KESULITAN: tingkatKesulitan,
      UPDATED_AT: ts
    });
  } else {
    targetSoalId = generateId('SOL');
    appendRowsBatch(SHEETS.BANK_SOAL, [{
      SOAL_ID: targetSoalId,
      MAPEL_ID: mapelId,
      PEMILIK_GURU_ID: ctx.guruId || auth.userId,
      JENIS_SOAL: jenisSoal,
      PERTANYAAN: pertanyaan,
      KUNCI_JAWABAN: jenisSoal === 'PG' ? kunciJawaban : String(payload.kunciJawaban || '').trim(),
      PEMBAHASAN: pembahasan,
      TINGKAT_KESULITAN: tingkatKesulitan,
      STATUS: 'Aktif',
      CREATED_AT: ts,
      UPDATED_AT: ts,
      DELETED_AT: ''
    }]);
  }

  // Simpan opsi untuk PG (jika edit, tambahkan/perbarui opsi yang ada)
  if (jenisSoal === 'PG') {
    const existingOpsi = getTableRows(SHEETS.OPSI_SOAL).filter(o => o.SOAL_ID === targetSoalId);
    const existingByKode = new Map(existingOpsi.map(o => [String(o.KODE_OPSI).toUpperCase(), o]));
    const newOpsiRows = [];

    opsiList.forEach((op, idx) => {
      const kode = String(op.kodeOpsi || String.fromCharCode(65 + idx)).trim().toUpperCase();
      const teks = String(op.teksOpsi || '').trim();
      if (!teks) return;
      const isBenar = (kode === kunciJawaban || op.isBenar === true) ? 'TRUE' : 'FALSE';

      const exOp = existingByKode.get(kode);
      if (exOp) {
        updateRowById(SHEETS.OPSI_SOAL, 'OPSI_ID', exOp.OPSI_ID, {
          TEKS_OPSI: teks,
          IS_BENAR: isBenar,
          URUTAN: idx + 1
        });
      } else {
        newOpsiRows.push({
          OPSI_ID: generateId('OPS'),
          SOAL_ID: targetSoalId,
          KODE_OPSI: kode,
          TEKS_OPSI: teks,
          IS_BENAR: isBenar,
          URUTAN: idx + 1,
          CREATED_AT: ts
        });
      }
    });

    if (newOpsiRows.length > 0) {
      appendRowsBatch(SHEETS.OPSI_SOAL, newOpsiRows);
    }
  }

  writeAuditLog(auth.userId, soalId ? 'UPDATE_SOAL' : 'CREATE_SOAL', 'Assessment', 'BANK_SOAL', targetSoalId, null, { jenisSoal, mapelId }, 'Guru menyimpan butir soal');

  return {
    message: 'Butir soal berhasil disimpan ke Bank Soal.',
    data: { soalId: targetSoalId }
  };
}

/**
 * Action: question.delete
 */
function handleQuestionDelete(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const ctx = resolveLearningContext(auth);
  const soalId = String(payload.soalId || '').trim();

  const existing = getTableIndex(SHEETS.BANK_SOAL, 'SOAL_ID').get(soalId);
  if (!existing || existing.DELETED_AT) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Soal tidak ditemukan.');
  }
  if (auth.role === 'Guru' && existing.PEMILIK_GURU_ID !== ctx.guruId) {
    throw new AppError(ERR_CODE.AUTH_FORBIDDEN, 'Anda tidak dapat menghapus soal milik guru lain.');
  }

  softDeleteById(SHEETS.BANK_SOAL, 'SOAL_ID', soalId);
  return { message: 'Soal berhasil dihapus dari Bank Soal.', data: { soalId } };
}

/**
 * Action: question.importBatch
 * Import massal soal PG & Esai dari Excel (.xlsx) dalam 2x appendRowsBatch()
 */
function handleQuestionImportBatch(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const ctx = resolveLearningContext(auth);
  const mapelId = String(payload.mapelId || '').trim();
  const rows = Array.isArray(payload.rows) ? payload.rows : [];

  if (!mapelId) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Mata pelajaran wajib dipilih.');
  }
  if (rows.length === 0) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Data soal dari Excel kosong.');
  }
  if (rows.length > 200) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Maksimal 200 butir soal per unggahan.');
  }

  const ts = nowIso();
  const newSoalRows = [];
  const newOpsiRows = [];
  let skipped = 0;

  rows.forEach(r => {
    const pertanyaan = String(r.pertanyaan || '').trim();
    if (!pertanyaan) {
      skipped++;
      return;
    }

    const jenis = String(r.jenisSoal || 'PG').trim().toUpperCase() === 'ESAI' ? 'ESAI' : 'PG';
    const kunci = String(r.kunciJawaban || '').trim().toUpperCase();
    const soalId = generateId('SOL');

    newSoalRows.push({
      SOAL_ID: soalId,
      MAPEL_ID: mapelId,
      PEMILIK_GURU_ID: ctx.guruId || auth.userId,
      JENIS_SOAL: jenis,
      PERTANYAAN: pertanyaan,
      KUNCI_JAWABAN: jenis === 'PG' ? kunci : String(r.kunciJawaban || '').trim(),
      PEMBAHASAN: String(r.pembahasan || '').trim(),
      TINGKAT_KESULITAN: String(r.tingkatKesulitan || 'Sedang').trim(),
      STATUS: 'Aktif',
      CREATED_AT: ts,
      UPDATED_AT: ts,
      DELETED_AT: ''
    });

    if (jenis === 'PG') {
      const opsiPairs = [
        ['A', r.opsiA], ['B', r.opsiB], ['C', r.opsiC], ['D', r.opsiD], ['E', r.opsiE]
      ];
      let urut = 1;
      opsiPairs.forEach(([kode, teks]) => {
        const cleanTeks = String(teks || '').trim();
        if (!cleanTeks) return;
        newOpsiRows.push({
          OPSI_ID: generateId('OPS'),
          SOAL_ID: soalId,
          KODE_OPSI: kode,
          TEKS_OPSI: cleanTeks,
          IS_BENAR: kode === kunci ? 'TRUE' : 'FALSE',
          URUTAN: urut++,
          CREATED_AT: ts
        });
      });
    }
  });

  if (newSoalRows.length === 0) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Tidak ada soal valid yang dapat diimpor.');
  }

  appendRowsBatch(SHEETS.BANK_SOAL, newSoalRows);
  if (newOpsiRows.length > 0) {
    appendRowsBatch(SHEETS.OPSI_SOAL, newOpsiRows);
  }

  writeAuditLog(auth.userId, 'IMPORT_SOAL_BATCH', 'Assessment', 'BANK_SOAL', mapelId, null, { imported: newSoalRows.length, skipped }, 'Import massal bank soal Excel');

  return {
    message: `Berhasil mengimpor ${newSoalRows.length} soal ke Bank Soal.${skipped > 0 ? ` (${skipped} dilewati)` : ''}`,
    data: { imported: newSoalRows.length, skipped }
  };
}

// ============================================================================
// 2. ASESMEN & SNAPSHOT SOAL (ASESMEN & ASESMEN_SOAL)
// ============================================================================

/**
 * Action: assessment.listByPenugasan
 */
function handleAssessmentListByPenugasan(auth, payload) {
  assertRole(auth, ['Admin', 'Guru', 'Siswa']);
  const penugasanId = String(payload.penugasanId || '').trim();
  const { penugasan, ctx } = assertPenugasanAccess(auth, penugasanId, 'read');

  let list = getTableRows(SHEETS.ASESMEN)
    .filter(a => !a.DELETED_AT && a.PENUGASAN_ID === penugasanId);

  if (auth.role === 'Siswa') {
    list = list.filter(a => a.STATUS === 'Published');
  }

  const allAsesmenSoal = getTableRows(SHEETS.ASESMEN_SOAL);
  const allHasil = getTableRows(SHEETS.HASIL_ASESMEN);
  const allNilai = getTableRows(SHEETS.NILAI).filter(n => n.SUMBER_JENIS === 'ASESMEN');
  const totalSiswa = auth.role !== 'Siswa' ? getActiveStudentsInClass(penugasan.KELAS_ID).length : 0;

  const enriched = list.map(a => {
    const soalCount = allAsesmenSoal.filter(s => s.ASESMEN_ID === a.ASESMEN_ID).length;
    const hasilList = allHasil.filter(h => h.ASESMEN_ID === a.ASESMEN_ID);

    let myHistory = null;
    let stats = null;

    if (auth.role === 'Siswa' && ctx.siswaId) {
      const mine = hasilList.filter(h => h.SISWA_ID === ctx.siswaId);
      const ongoing = mine.find(h => h.STATUS_PENGERJAAN === 'SEDANG_DIKERJAKAN');
      const finished = mine.filter(h => h.STATUS_PENGERJAAN === 'SELESAI');
      const myNilai = allNilai.find(n => n.SUMBER_ID === a.ASESMEN_ID && n.SISWA_ID === ctx.siswaId);
      const maxTry = Math.max(1, Number(a.MAKS_PERCOBAAN || 1));
      const allowRetry = String(a.IZINKAN_ULANG).toUpperCase() === 'TRUE';

      myHistory = {
        percobaanDipakai: finished.length,
        maksPercobaan: allowRetry ? maxTry : 1,
        hasOngoing: Boolean(ongoing),
        canStart: Boolean(ongoing) || finished.length < (allowRetry ? maxTry : 1),
        nilaiAngka: myNilai ? Number(myNilai.NILAI_ANGKA) : null,
        statusKoreksi: finished.length > 0 ? finished[finished.length - 1].STATUS_KOREKSI : ''
      };
    } else {
      const uniqueParticipants = new Set(hasilList.filter(h => h.STATUS_PENGERJAAN === 'SELESAI').map(h => h.SISWA_ID));
      const needManual = hasilList.filter(h => h.STATUS_PENGERJAAN === 'SELESAI' && h.STATUS_KOREKSI !== 'SELESAI').length;
      stats = {
        pesertaSelesai: uniqueParticipants.size,
        totalSiswa: totalSiswa,
        menungguKoreksi: needManual
      };
    }

    return {
      asesmenId: a.ASESMEN_ID,
      penugasanId: a.PENUGASAN_ID,
      judul: a.JUDUL,
      deskripsi: a.DESKRIPSI || '',
      jenisAsesmen: a.JENIS_ASESMEN || 'Kuis',
      durasiMenit: Number(a.DURASI_MENIT || 30),
      dibukaAt: a.DIBUKA_AT || '',
      ditutupAt: a.DITUTUP_AT || '',
      acakSoal: String(a.ACAK_SOAL).toUpperCase() === 'TRUE',
      acakOpsi: String(a.ACAK_OPSI).toUpperCase() === 'TRUE',
      izinkanUlang: String(a.IZINKAN_ULANG).toUpperCase() === 'TRUE',
      maksPercobaan: Number(a.MAKS_PERCOBAAN || 1),
      status: a.STATUS,
      jumlahSoal: soalCount,
      myHistory: myHistory,
      stats: stats
    };
  });

  enriched.reverse();
  return {
    message: `Berhasil memuat ${enriched.length} asesmen.`,
    data: { asesmen: enriched }
  };
}

/**
 * Action: assessment.save
 * Membuat/memperbarui asesmen beserta snapshot soal permanen ke ASESMEN_SOAL
 */
function handleAssessmentSave(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const penugasanId = String(payload.penugasanId || '').trim();
  const { penugasan } = assertPenugasanAccess(auth, penugasanId, 'write');

  const asesmenId = String(payload.asesmenId || '').trim();
  const judul = String(payload.judul || '').trim();
  const deskripsi = String(payload.deskripsi || '').trim();
  const jenisAsesmen = String(payload.jenisAsesmen || 'Kuis').trim();
  const durasiMenit = Math.max(1, Number(payload.durasiMenit || 30));
  const dibukaAt = String(payload.dibukaAt || nowIso()).trim();
  const ditutupAt = String(payload.ditutupAt || '').trim();
  const acakSoal = payload.acakSoal ? 'TRUE' : 'FALSE';
  const acakOpsi = payload.acakOpsi ? 'TRUE' : 'FALSE';
  const izinkanUlang = payload.izinkanUlang ? 'TRUE' : 'FALSE';
  const maksPercobaan = Math.max(1, Number(payload.maksPercobaan || 1));
  const status = String(payload.status || 'Published').trim() === 'Draft' ? 'Draft' : 'Published';
  const items = Array.isArray(payload.items) ? payload.items : []; // [{ soalId, bobot }]

  if (!judul || !ditutupAt) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Judul asesmen dan batas waktu tutup wajib diisi.');
  }

  const ts = nowIso();
  let targetAsesmenId = asesmenId;
  let wasPublished = false;

  if (asesmenId) {
    const existing = getTableIndex(SHEETS.ASESMEN, 'ASESMEN_ID').get(asesmenId);
    if (!existing || existing.DELETED_AT || existing.PENUGASAN_ID !== penugasanId) {
      throw new AppError(ERR_CODE.NOT_FOUND, 'Asesmen tidak ditemukan.');
    }
    wasPublished = existing.STATUS === 'Published';

    updateRowById(SHEETS.ASESMEN, 'ASESMEN_ID', asesmenId, {
      JUDUL: judul,
      DESKRIPSI: deskripsi,
      JENIS_ASESMEN: jenisAsesmen,
      DURASI_MENIT: durasiMenit,
      DIBUKA_AT: dibukaAt,
      DITUTUP_AT: ditutupAt,
      ACAK_SOAL: acakSoal,
      ACAK_OPSI: acakOpsi,
      IZINKAN_ULANG: izinkanUlang,
      MAKS_PERCOBAAN: maksPercobaan,
      STATUS: status,
      UPDATED_AT: ts
    });
  } else {
    if (items.length === 0) {
      throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Pilih minimal 1 butir soal dari Bank Soal.');
    }
    targetAsesmenId = generateId('ASM');
    appendRowsBatch(SHEETS.ASESMEN, [{
      ASESMEN_ID: targetAsesmenId,
      PENUGASAN_ID: penugasanId,
      JUDUL: judul,
      DESKRIPSI: deskripsi,
      JENIS_ASESMEN: jenisAsesmen,
      DURASI_MENIT: durasiMenit,
      DIBUKA_AT: dibukaAt,
      DITUTUP_AT: ditutupAt,
      ACAK_SOAL: acakSoal,
      ACAK_OPSI: acakOpsi,
      IZINKAN_ULANG: izinkanUlang,
      MAKS_PERCOBAAN: maksPercobaan,
      STATUS: status,
      CREATED_AT: ts,
      UPDATED_AT: ts,
      DELETED_AT: ''
    }]);
  }

  // Simpan snapshot soal hanya jika belum ada peserta yang mengerjakan
  if (items.length > 0) {
    const hasParticipants = getTableRows(SHEETS.HASIL_ASESMEN).some(h => h.ASESMEN_ID === targetAsesmenId);
    if (!hasParticipants) {
      const soalMap = getTableIndex(SHEETS.BANK_SOAL, 'SOAL_ID');
      const allOpsi = getTableRows(SHEETS.OPSI_SOAL);
      const existingAsesmenSoal = new Set(
        getTableRows(SHEETS.ASESMEN_SOAL)
          .filter(s => s.ASESMEN_ID === targetAsesmenId)
          .map(s => s.SOAL_ID)
      );

      const snapshotRows = [];
      items.forEach((item, idx) => {
        if (existingAsesmenSoal.has(item.soalId)) return;
        const s = soalMap.get(item.soalId);
        if (!s || s.DELETED_AT) return;

        const opsi = allOpsi
          .filter(o => o.SOAL_ID === s.SOAL_ID)
          .sort((a, b) => Number(a.URUTAN || 0) - Number(b.URUTAN || 0))
          .map(o => ({
            kodeOpsi: o.KODE_OPSI,
            teksOpsi: o.TEKS_OPSI,
            isBenar: String(o.IS_BENAR).toUpperCase() === 'TRUE'
          }));

        const snapshotObj = {
          soalId: s.SOAL_ID,
          jenisSoal: s.JENIS_SOAL,
          pertanyaan: s.PERTANYAAN,
          kunciJawaban: s.KUNCI_JAWABAN || '',
          pembahasan: s.PEMBAHASAN || '',
          opsi: opsi
        };

        snapshotRows.push({
          ASESMEN_SOAL_ID: generateId('ASO'),
          ASESMEN_ID: targetAsesmenId,
          SOAL_ID: s.SOAL_ID,
          URUTAN: idx + 1,
          BOBOT: Math.max(1, Number(item.bobot || 1)),
          SOAL_SNAPSHOT_JSON: JSON.stringify(snapshotObj),
          CREATED_AT: ts
        });
      });

      if (snapshotRows.length > 0) {
        appendRowsBatch(SHEETS.ASESMEN_SOAL, snapshotRows);
      }
    }
  }

  if (status === 'Published' && !wasPublished) {
    notifyClassStudents(
      penugasan.KELAS_ID,
      `Asesmen Baru: ${judul}`,
      `${jenisAsesmen} (${durasiMenit} menit) dibuka hingga ${ditutupAt.replace('T', ' ').slice(0, 16)}.`,
      'ASESMEN',
      'ASESMEN',
      targetAsesmenId
    );
  }

  invalidateAdminSummaryCache();
  writeAuditLog(auth.userId, asesmenId ? 'UPDATE_ASESMEN' : 'CREATE_ASESMEN', 'Assessment', 'ASESMEN', targetAsesmenId, null, { judul, durasiMenit }, 'Guru menyimpan asesmen');

  return {
    message: `Asesmen "${judul}" berhasil disimpan.`,
    data: { asesmenId: targetAsesmenId }
  };
}

/**
 * Action: assessment.delete
 */
function handleAssessmentDelete(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const asesmenId = String(payload.asesmenId || '').trim();
  const existing = getTableIndex(SHEETS.ASESMEN, 'ASESMEN_ID').get(asesmenId);
  if (!existing || existing.DELETED_AT) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Asesmen tidak ditemukan.');
  }
  assertPenugasanAccess(auth, existing.PENUGASAN_ID, 'write');
  softDeleteById(SHEETS.ASESMEN, 'ASESMEN_ID', asesmenId);
  invalidateAdminSummaryCache();
  return { message: `Asesmen "${existing.JUDUL}" berhasil dihapus.`, data: { asesmenId } };
}

// ============================================================================
// 3. EXAM PLAYER (MULAI, AUTO-SYNC, SUBMIT & AUTO-GRADING)
// ============================================================================

/**
 * Action: assessment.startAttempt (Siswa)
 */
function handleAssessmentStartAttempt(auth, payload) {
  assertRole(auth, ['Siswa']);
  const asesmenId = String(payload.asesmenId || '').trim();
  const asesmen = getTableIndex(SHEETS.ASESMEN, 'ASESMEN_ID').get(asesmenId);
  if (!asesmen || asesmen.DELETED_AT || asesmen.STATUS !== 'Published') {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Asesmen tidak ditemukan atau belum dibuka.');
  }

  const { ctx } = assertPenugasanAccess(auth, asesmen.PENUGASAN_ID, 'read');

  const nowMs = Date.now();
  const openMs = asesmen.DIBUKA_AT ? new Date(asesmen.DIBUKA_AT).getTime() : NaN;
  const closeMs = asesmen.DITUTUP_AT ? new Date(asesmen.DITUTUP_AT).getTime() : NaN;

  if (!isNaN(openMs) && nowMs < openMs) {
    throw new AppError(ERR_CODE.BUSINESS_CONFLICT, 'Asesmen belum dibuka sesuai jadwal.');
  }
  if (!isNaN(closeMs) && nowMs > closeMs) {
    throw new AppError(ERR_CODE.BUSINESS_CONFLICT, 'Batas waktu pelaksanaan asesmen telah berakhir.');
  }

  const durasiDetik = Math.max(1, Number(asesmen.DURASI_MENIT || 30)) * 60;
  const myAttempts = getTableRows(SHEETS.HASIL_ASESMEN).filter(
    h => h.ASESMEN_ID === asesmenId && h.SISWA_ID === ctx.siswaId
  );

  let activeHasil = myAttempts.find(h => h.STATUS_PENGERJAAN === 'SEDANG_DIKERJAKAN');
  let sisaDetik = durasiDetik;

  if (activeHasil) {
    const startMs = new Date(activeHasil.MULAI_AT).getTime();
    const elapsedSec = Math.floor((nowMs - startMs) / 1000);
    sisaDetik = Math.max(0, durasiDetik - elapsedSec);
  } else {
    const finishedCount = myAttempts.filter(h => h.STATUS_PENGERJAAN === 'SELESAI').length;
    const allowRetry = String(asesmen.IZINKAN_ULANG).toUpperCase() === 'TRUE';
    const maxTry = allowRetry ? Math.max(1, Number(asesmen.MAKS_PERCOBAAN || 1)) : 1;

    if (finishedCount >= maxTry) {
      throw new AppError(ERR_CODE.BUSINESS_CONFLICT, `Anda telah mencapai batas maksimal percobaan (${maxTry}x).`);
    }

    const ts = nowIso();
    const hasilId = generateId('HSL');
    activeHasil = {
      HASIL_ID: hasilId,
      ASESMEN_ID: asesmenId,
      SISWA_ID: ctx.siswaId,
      PERCOBAAN_KE: myAttempts.length + 1,
      MULAI_AT: ts,
      SELESAI_AT: '',
      STATUS_PENGERJAAN: 'SEDANG_DIKERJAKAN',
      STATUS_KOREKSI: 'BELUM_SELESAI',
      CREATED_AT: ts
    };
    appendRowsBatch(SHEETS.HASIL_ASESMEN, [activeHasil]);
  }

  // Ambil soal dari snapshot permanen & sanitasi kunci jawaban!
  let soalRows = getTableRows(SHEETS.ASESMEN_SOAL)
    .filter(s => s.ASESMEN_ID === asesmenId)
    .sort((a, b) => Number(a.URUTAN || 0) - Number(b.URUTAN || 0));

  if (String(asesmen.ACAK_SOAL).toUpperCase() === 'TRUE') {
    soalRows = shuffleArrayCopy(soalRows);
  }

  const acakOpsi = String(asesmen.ACAK_OPSI).toUpperCase() === 'TRUE';
  const questions = soalRows.map(s => {
    const snap = JSON.parse(s.SOAL_SNAPSHOT_JSON || '{}');
    let opsi = (snap.opsi || []).map(o => ({
      kodeOpsi: o.kodeOpsi,
      teksOpsi: o.teksOpsi
      // Sengaja tidak menyertakan isBenar
    }));
    if (acakOpsi && opsi.length > 0) {
      opsi = shuffleArrayCopy(opsi);
    }
    return {
      asesmenSoalId: s.ASESMEN_SOAL_ID,
      jenisSoal: snap.jenisSoal || 'PG',
      pertanyaan: snap.pertanyaan || '',
      bobot: Number(s.BOBOT || 1),
      opsi: opsi
    };
  });

  // Muat jawaban yang mungkin sudah tersinkron sebelumnya
  const savedAnswers = {};
  getTableRows(SHEETS.JAWABAN_ASESMEN)
    .filter(j => j.HASIL_ID === activeHasil.HASIL_ID)
    .forEach(j => {
      try {
        savedAnswers[j.ASESMEN_SOAL_ID] = JSON.parse(j.JAWABAN_SISWA_JSON || '""');
      } catch (e) {
        savedAnswers[j.ASESMEN_SOAL_ID] = j.JAWABAN_SISWA_JSON || '';
      }
    });

  return {
    message: 'Sesi ujian siap dimulai.',
    data: {
      hasilId: activeHasil.HASIL_ID,
      judul: asesmen.JUDUL,
      jenisAsesmen: asesmen.JENIS_ASESMEN,
      durasiMenit: Number(asesmen.DURASI_MENIT || 30),
      sisaDetik: sisaDetik,
      questions: questions,
      savedAnswers: savedAnswers
    }
  };
}

/**
 * Helper upsert jawaban siswa dalam 1x LockService
 */
function upsertStudentExamAnswers(hasilId, answersObj) {
  const entries = Object.entries(answersObj || {});
  if (entries.length === 0) return;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(APP_CONFIG.LOCK_WAIT_MS)) {
    throw new AppError(ERR_CODE.SYSTEM_UNAVAILABLE, 'Server sedang sibuk menyimpan jawaban. Coba sesaat lagi.');
  }

  try {
    const existing = getTableRows(SHEETS.JAWABAN_ASESMEN, true).filter(j => j.HASIL_ID === hasilId);
    const bySoalId = new Map(existing.map(j => [j.ASESMEN_SOAL_ID, j]));

    const headers = SCHEMA_29_SHEETS[SHEETS.JAWABAN_ASESMEN];
    const ss = getOperationalSpreadsheet();
    const sheet = ss.getSheetByName(SHEETS.JAWABAN_ASESMEN);
    const ts = nowIso();
    const toInsert = [];

    entries.forEach(([asesmenSoalId, ansVal]) => {
      const jsonVal = JSON.stringify(ansVal ?? '');
      const ex = bySoalId.get(asesmenSoalId);
      if (ex) {
        const updated = Object.assign({}, ex, { JAWABAN_SISWA_JSON: jsonVal, UPDATED_AT: ts });
        const matrix = [headers.map(col => (updated[col] !== undefined && updated[col] !== null ? updated[col] : ''))];
        sheet.getRange(ex._rowIndex, 1, 1, headers.length).setValues(matrix);
      } else {
        toInsert.push({
          JAWABAN_ID: generateId('JWB'),
          HASIL_ID: hasilId,
          ASESMEN_SOAL_ID: asesmenSoalId,
          JAWABAN_SISWA_JSON: jsonVal,
          IS_BENAR: '',
          SKOR_DIDAPAT: 0,
          STATUS_KOREKSI: 'BELUM_KOREKSI',
          CATATAN_PENILAI: '',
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
    delete _REQUEST_TABLE_CACHE[SHEETS.JAWABAN_ASESMEN];
  } finally {
    lock.releaseLock();
  }
}

/**
 * Action: assessment.syncAnswers (Siswa auto-sync berkala)
 */
function handleAssessmentSyncAnswers(auth, payload) {
  assertRole(auth, ['Siswa']);
  const hasilId = String(payload.hasilId || '').trim();
  const answers = payload.answers || {};

  const ctx = resolveLearningContext(auth);
  const hasil = getTableIndex(SHEETS.HASIL_ASESMEN, 'HASIL_ID').get(hasilId);
  if (!hasil || hasil.SISWA_ID !== ctx.siswaId) {
    throw new AppError(ERR_CODE.AUTH_FORBIDDEN, 'Sesi ujian tidak valid.');
  }
  if (hasil.STATUS_PENGERJAAN !== 'SEDANG_DIKERJAKAN') {
    throw new AppError(ERR_CODE.BUSINESS_CONFLICT, 'Sesi ujian sudah selesai.');
  }

  upsertStudentExamAnswers(hasilId, answers);
  return { message: 'Jawaban tersinkronisasi.', data: { syncedAt: nowIso() } };
}

/**
 * Action: assessment.submitAttempt (Siswa selesai ujian & Auto-Grading PG)
 */
function handleAssessmentSubmitAttempt(auth, payload) {
  assertRole(auth, ['Siswa']);
  const hasilId = String(payload.hasilId || '').trim();
  const answers = payload.answers || {};

  const ctx = resolveLearningContext(auth);
  const hasil = getTableIndex(SHEETS.HASIL_ASESMEN, 'HASIL_ID').get(hasilId);
  if (!hasil || hasil.SISWA_ID !== ctx.siswaId) {
    throw new AppError(ERR_CODE.AUTH_FORBIDDEN, 'Sesi ujian tidak valid.');
  }
  if (hasil.STATUS_PENGERJAAN === 'SELESAI') {
    return { message: 'Ujian sudah dikumpulkan sebelumnya.', data: { hasilId } };
  }

  const asesmen = getTableIndex(SHEETS.ASESMEN, 'ASESMEN_ID').get(hasil.ASESMEN_ID);
  const penugasan = getTableIndex(SHEETS.PENUGASAN_GURU, 'PENUGASAN_ID').get(asesmen.PENUGASAN_ID);

  // Simpan jawaban terakhir terlebih dahulu
  upsertStudentExamAnswers(hasilId, answers);

  // Auto-Grading PG dari SOAL_SNAPSHOT_JSON
  const soalRows = getTableRows(SHEETS.ASESMEN_SOAL).filter(s => s.ASESMEN_ID === asesmen.ASESMEN_ID);
  const soalMap = new Map(soalRows.map(s => [s.ASESMEN_SOAL_ID, s]));
  const jawabanRows = getTableRows(SHEETS.JAWABAN_ASESMEN, true).filter(j => j.HASIL_ID === hasilId);
  const jawabanByAsesmenSoal = new Map(jawabanRows.map(j => [j.ASESMEN_SOAL_ID, j]));

  let hasEssayPending = false;
  const ts = nowIso();

  // Pastikan semua soal ada baris JAWABAN_ASESMEN & ter-grade untuk PG
  const missingJawaban = [];
  soalRows.forEach(s => {
    const snap = JSON.parse(s.SOAL_SNAPSHOT_JSON || '{}');
    const jenis = snap.jenisSoal || 'PG';
    const bobot = Number(s.BOBOT || 1);
    const j = jawabanByAsesmenSoal.get(s.ASESMEN_SOAL_ID);

    let studentAns = '';
    if (j) {
      try { studentAns = JSON.parse(j.JAWABAN_SISWA_JSON || '""'); } catch (e) { studentAns = j.JAWABAN_SISWA_JSON || ''; }
    }

    if (jenis === 'PG') {
      const cleanAns = String(studentAns || '').trim().toUpperCase();
      const kunci = String(snap.kunciJawaban || '').trim().toUpperCase();
      const isCorrect = cleanAns !== '' && cleanAns === kunci;
      const skor = isCorrect ? bobot : 0;

      if (j) {
        updateRowById(SHEETS.JAWABAN_ASESMEN, 'JAWABAN_ID', j.JAWABAN_ID, {
          IS_BENAR: isCorrect ? 'TRUE' : 'FALSE',
          SKOR_DIDAPAT: skor,
          STATUS_KOREKSI: 'TERKOREKSI',
          UPDATED_AT: ts
        });
      } else {
        missingJawaban.push({
          JAWABAN_ID: generateId('JWB'),
          HASIL_ID: hasilId,
          ASESMEN_SOAL_ID: s.ASESMEN_SOAL_ID,
          JAWABAN_SISWA_JSON: '""',
          IS_BENAR: 'FALSE',
          SKOR_DIDAPAT: 0,
          STATUS_KOREKSI: 'TERKOREKSI',
          CATATAN_PENILAI: '',
          UPDATED_AT: ts
        });
      }
    } else {
      hasEssayPending = true;
      if (j) {
        updateRowById(SHEETS.JAWABAN_ASESMEN, 'JAWABAN_ID', j.JAWABAN_ID, {
          STATUS_KOREKSI: 'MENUNGGU_KOREKSI',
          UPDATED_AT: ts
        });
      } else {
        missingJawaban.push({
          JAWABAN_ID: generateId('JWB'),
          HASIL_ID: hasilId,
          ASESMEN_SOAL_ID: s.ASESMEN_SOAL_ID,
          JAWABAN_SISWA_JSON: '""',
          IS_BENAR: '',
          SKOR_DIDAPAT: 0,
          STATUS_KOREKSI: 'MENUNGGU_KOREKSI',
          CATATAN_PENILAI: '',
          UPDATED_AT: ts
        });
      }
    }
  });

  if (missingJawaban.length > 0) {
    appendRowsBatch(SHEETS.JAWABAN_ASESMEN, missingJawaban);
  }

  const statusKoreksi = hasEssayPending ? 'MENUNGGU_KOREKSI' : 'SELESAI';
  updateRowById(SHEETS.HASIL_ASESMEN, 'HASIL_ID', hasilId, {
    SELESAI_AT: ts,
    STATUS_PENGERJAAN: 'SELESAI',
    STATUS_KOREKSI: statusKoreksi
  });

  const nilaiSkala100 = syncAssessmentScoreToNilai(asesmen, penugasan, hasilId, ctx.siswaId, 'SYSTEM');
  writeAuditLog(auth.userId, 'SUBMIT_ASESMEN', 'Assessment', 'HASIL_ASESMEN', hasilId, null, { nilaiSkala100, statusKoreksi }, 'Siswa menyelesaikan asesmen');

  return {
    message: hasEssayPending
      ? 'Ujian berhasil dikumpulkan! Soal esai menunggu koreksi guru.'
      : `Ujian selesai! Skor Pilihan Ganda Anda: ${nilaiSkala100}/100.`,
    data: { hasilId, nilaiSkala100, statusKoreksi }
  };
}

// ============================================================================
// 4. KOREKSI GURU & PENILAIAN ESAI
// ============================================================================

/**
 * Action: assessment.listResultsForTeacher
 */
function handleAssessmentListResultsForTeacher(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const asesmenId = String(payload.asesmenId || '').trim();
  const asesmen = getTableIndex(SHEETS.ASESMEN, 'ASESMEN_ID').get(asesmenId);
  if (!asesmen || asesmen.DELETED_AT) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Asesmen tidak ditemukan.');
  }

  const { penugasan } = assertPenugasanAccess(auth, asesmen.PENUGASAN_ID, 'read');
  const students = getActiveStudentsInClass(penugasan.KELAS_ID);
  const hasilRows = getTableRows(SHEETS.HASIL_ASESMEN).filter(h => h.ASESMEN_ID === asesmenId);
  const soalRows = getTableRows(SHEETS.ASESMEN_SOAL)
    .filter(s => s.ASESMEN_ID === asesmenId)
    .sort((a, b) => Number(a.URUTAN || 0) - Number(b.URUTAN || 0));
  const soalMap = new Map(soalRows.map(s => [s.ASESMEN_SOAL_ID, { ...s, snap: JSON.parse(s.SOAL_SNAPSHOT_JSON || '{}') }]));
  const totalBobot = soalRows.reduce((acc, s) => acc + Number(s.BOBOT || 1), 0) || 1;

  const allJawaban = getTableRows(SHEETS.JAWABAN_ASESMEN);
  const latestHasilBySiswa = new Map();
  hasilRows.forEach(h => latestHasilBySiswa.set(h.SISWA_ID, h));

  const results = students.map(st => {
    const h = latestHasilBySiswa.get(st.siswaId);
    if (!h) {
      return {
        siswaId: st.siswaId,
        nis: st.nis,
        namaLengkap: st.namaLengkap,
        hasilId: '',
        statusPengerjaan: 'BELUM_MULAI',
        statusKoreksi: '-',
        nilaiSkala100: null,
        answers: []
      };
    }

    const jList = allJawaban
      .filter(j => j.HASIL_ID === h.HASIL_ID)
      .map(j => {
        const s = soalMap.get(j.ASESMEN_SOAL_ID);
        let ans = '';
        try { ans = JSON.parse(j.JAWABAN_SISWA_JSON || '""'); } catch (e) { ans = j.JAWABAN_SISWA_JSON || ''; }
        return {
          jawabanId: j.JAWABAN_ID,
          jenisSoal: s ? s.snap.jenisSoal : 'PG',
          pertanyaan: s ? s.snap.pertanyaan : '',
          bobot: s ? Number(s.BOBOT || 1) : 1,
          kunciJawaban: s ? s.snap.kunciJawaban : '',
          jawabanSiswa: ans,
          isBenar: j.IS_BENAR === 'TRUE',
          skorDidapat: Number(j.SKOR_DIDAPAT || 0),
          statusKoreksi: j.STATUS_KOREKSI,
          catatanPenilai: j.CATATAN_PENILAI || ''
        };
      });

    const totalSkor = jList.reduce((acc, j) => acc + j.skorDidapat, 0);
    const nilaiSkala100 = h.STATUS_PENGERJAAN === 'SELESAI' ? Math.round((totalSkor / totalBobot) * 100) : null;

    return {
      siswaId: st.siswaId,
      nis: st.nis,
      namaLengkap: st.namaLengkap,
      hasilId: h.HASIL_ID,
      percobaanKe: Number(h.PERCOBAAN_KE || 1),
      statusPengerjaan: h.STATUS_PENGERJAAN,
      statusKoreksi: h.STATUS_KOREKSI,
      nilaiSkala100: nilaiSkala100,
      answers: jList
    };
  });

  return {
    message: 'Daftar hasil asesmen siswa berhasil dimuat.',
    data: {
      asesmen: { asesmenId: asesmen.ASESMEN_ID, judul: asesmen.JUDUL, totalBobot },
      results
    }
  };
}

/**
 * Action: assessment.gradeEssayAnswer (Guru koreksi manual esai)
 */
function handleAssessmentGradeEssayAnswer(auth, payload) {
  assertRole(auth, ['Guru', 'Admin']);
  const jawabanId = String(payload.jawabanId || '').trim();
  const skorDidapat = Number(payload.skorDidapat);
  const catatanPenilai = String(payload.catatanPenilai || '').trim();

  const jawaban = getTableIndex(SHEETS.JAWABAN_ASESMEN, 'JAWABAN_ID').get(jawabanId);
  if (!jawaban) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Jawaban siswa tidak ditemukan.');
  }

  const hasil = getTableIndex(SHEETS.HASIL_ASESMEN, 'HASIL_ID').get(jawaban.HASIL_ID);
  const asesmen = getTableIndex(SHEETS.ASESMEN, 'ASESMEN_ID').get(hasil.ASESMEN_ID);
  const { penugasan } = assertPenugasanAccess(auth, asesmen.PENUGASAN_ID, 'write');

  const asesmenSoal = getTableIndex(SHEETS.ASESMEN_SOAL, 'ASESMEN_SOAL_ID').get(jawaban.ASESMEN_SOAL_ID);
  const maxBobot = asesmenSoal ? Number(asesmenSoal.BOBOT || 1) : 100;
  if (isNaN(skorDidapat) || skorDidapat < 0 || skorDidapat > maxBobot) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, `Skor harus antara 0 sampai bobot soal (${maxBobot}).`);
  }

  const ts = nowIso();
  updateRowById(SHEETS.JAWABAN_ASESMEN, 'JAWABAN_ID', jawabanId, {
    SKOR_DIDAPAT: skorDidapat,
    IS_BENAR: skorDidapat >= maxBobot ? 'TRUE' : 'FALSE',
    STATUS_KOREKSI: 'TERKOREKSI',
    CATATAN_PENILAI: catatanPenilai,
    UPDATED_AT: ts
  });

  // Cek apakah masih ada jawaban lain pada HASIL_ID yang menunggu koreksi
  const siblingJawaban = getTableRows(SHEETS.JAWABAN_ASESMEN, true).filter(j => j.HASIL_ID === hasil.HASIL_ID);
  const stillPending = siblingJawaban.some(j => j.STATUS_KOREKSI === 'MENUNGGU_KOREKSI');
  if (!stillPending && hasil.STATUS_KOREKSI !== 'SELESAI') {
    updateRowById(SHEETS.HASIL_ASESMEN, 'HASIL_ID', hasil.HASIL_ID, { STATUS_KOREKSI: 'SELESAI' });
  }

  const nilaiSkala100 = syncAssessmentScoreToNilai(asesmen, penugasan, hasil.HASIL_ID, hasil.SISWA_ID, auth.userId);
  writeAuditLog(auth.userId, 'GRADE_ESAI', 'Grading', 'JAWABAN_ASESMEN', jawabanId, null, { skorDidapat, nilaiSkala100 }, 'Guru mengoreksi jawaban esai');

  return {
    message: `Skor esai disimpan. Nilai total asesmen siswa: ${nilaiSkala100}/100.`,
    data: { jawabanId, nilaiSkala100 }
  };
}
