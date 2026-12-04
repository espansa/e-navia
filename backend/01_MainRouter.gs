/**
 * ============================================================================
 * E-NAVIA v2.0 - BACKEND MODULAR MONOLITH (GOOGLE APPS SCRIPT)
 * File: 01_MainRouter.gs
 * Fungsi: Titik masuk HTTP (doGet & doPost), parser JSON text/plain,
 *         global error handler, pencatat executionMs, dan pemetaan action.
 * ============================================================================
 */

/**
 * Endpoint GET untuk pemeriksaan status server (Health Check)
 */
function doGet(e) {
  return buildJsonOutput({
    success: true,
    code: ERR_CODE.OK,
    message: `${APP_CONFIG.APP_NAME} API v${APP_CONFIG.APP_VERSION} aktif.`,
    data: {
      institution: APP_CONFIG.INSTITUTION,
      version: APP_CONFIG.APP_VERSION,
      status: 'ONLINE'
    },
    meta: {
      serverTime: nowIso(),
      executionMs: 0
    }
  });
}

/**
 * Titik masuk utama seluruh permintaan Frontend GitHub Pages.
 * Menggunakan POST dengan Content-Type: text/plain;charset=utf-8
 * agar terbebas dari blokir CORS Preflight (OPTIONS).
 */
function doPost(e) {
  const startTime = new Date().getTime();
  let requestId = 'req-' + startTime;

  // Reset memoization cache setiap awal request baru
  resetRequestCache();

  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Body permintaan kosong.');
    }

    let body;
    try {
      body = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Format JSON permintaan tidak valid.');
    }

    const action = String(body.action || '').trim();
    const token = String(body.token || '').trim();
    const payload = body.payload || {};
    if (body.requestId) {
      requestId = String(body.requestId);
    }

    if (!action) {
      throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Parameter "action" wajib diisi.');
    }

    // Eksekusi routing ke service yang sesuai
    const result = dispatchAction(action, token, payload, requestId);

    return buildJsonOutput({
      success: true,
      code: ERR_CODE.OK,
      message: result.message || 'Permintaan berhasil diproses.',
      data: result.data !== undefined ? result.data : result,
      meta: {
        requestId: requestId,
        serverTime: nowIso(),
        executionMs: new Date().getTime() - startTime
      }
    });

  } catch (err) {
    const isAppErr = err instanceof AppError;
    const errCode = isAppErr ? err.code : ERR_CODE.INTERNAL_ERROR;
    const errMsg = isAppErr ? err.message : ('Terjadi kesalahan sistem: ' + err.message);

    // Catat error teknis ke Stackdriver / Apps Script Execution Log
    console.error(`[${requestId}] ${errCode}: ${err.message}`, err.stack || '');

    return buildJsonOutput({
      success: false,
      code: errCode,
      message: errMsg,
      data: isAppErr ? err.details : null,
      meta: {
        requestId: requestId,
        serverTime: nowIso(),
        executionMs: new Date().getTime() - startTime
      }
    });
  }
}

/**
 * Pemetaan terpusat dari nama action ke fungsi handler dengan validasi RBAC
 */
function dispatchAction(action, token, payload, requestId) {
  // 1. Rute Publik (Tanpa Token)
  if (action === 'system.ping') {
    return {
      message: 'Pong!',
      data: { version: APP_CONFIG.APP_VERSION, time: nowIso() }
    };
  }

  if (action === 'auth.login') {
    return handleAuthLogin(payload);
  }

  // 2. Rute Terproteksi (Wajib Token Valid)
  const auth = requireAuth(token);

  // Cek mode pemeliharaan sistem (hanya Admin yang tetap boleh mengakses)
  if (auth.role !== 'Admin' && isSystemInMaintenance()) {
    throw new AppError(
      ERR_CODE.SYSTEM_UNAVAILABLE,
      'Sistem E-NAVIA sedang dalam pemeliharaan atau pengarsipan tahun ajaran. Silakan coba beberapa saat lagi.'
    );
  }

  // 3. Dispatch berdasarkan modul
  switch (action) {
    // --- Modul Autentikasi & Profil ---
    case 'auth.me':
      return { data: auth };

    case 'auth.logout':
      return handleAuthLogout(auth);

    case 'auth.changePassword':
      return handleChangePassword(auth, payload);

    // --- Modul Bootstrap Awal Dashboard ---
    case 'app.bootstrap':
      return handleAppBootstrap(auth);

    // --- Modul Dashboard & Manajemen Pengguna (Tahap 2) ---
    case 'admin.getDashboardSummary':
      return handleAdminDashboardSummary(auth);

    case 'users.list':
      return handleUsersList(auth, payload);

    case 'users.save':
      return handleUsersSave(auth, payload);

    case 'users.importBatch':
      return handleUsersImportBatch(auth, payload);

    case 'users.toggleStatus':
      return handleUsersToggleStatus(auth, payload);

    case 'users.unlockAccount':
      return handleUsersUnlockAccount(auth, payload);

    case 'users.resetPassword':
      return handleUsersResetPassword(auth, payload);

    // --- Modul Master Akademik & Penugasan Guru (Tahap 3) ---
    case 'academic.getMaster':
      return handleAcademicGetMaster(auth);

    case 'academic.saveTapel':
      clearCachedData('BOOT_PERIOD');
      return handleAcademicSaveTapel(auth, payload);

    case 'academic.saveSemester':
      clearCachedData('BOOT_PERIOD');
      return handleAcademicSaveSemester(auth, payload);

    case 'academic.saveKelas':
      return handleAcademicSaveKelas(auth, payload);

    case 'academic.assignSiswaKelas':
      return handleAcademicAssignSiswaKelas(auth, payload);

    case 'academic.promoteBatch':
      return handleAcademicPromoteBatch(auth, payload);

    case 'subject.saveMapel':
      return handleSubjectSaveMapel(auth, payload);

    case 'subject.savePenugasan':
      return handleSubjectSavePenugasan(auth, payload);

    case 'subject.listMyPenugasan':
      return handleSubjectListMyPenugasan(auth);

    // --- Modul Pembelajaran, Presensi & Tugas (Tahap 4) ---
    case 'learning.getTeacherDashboard':
      return handleGetTeacherDashboard(auth);

    case 'learning.getStudentHome':
      return handleGetStudentHome(auth);

    case 'material.listByPenugasan':
      return handleMaterialListByPenugasan(auth, payload);

    case 'material.save':
      return handleMaterialSave(auth, payload);

    case 'material.delete':
      return handleMaterialDelete(auth, payload);

    case 'material.copyToClasses':
      return handleMaterialCopyToClasses(auth, payload);

    case 'material.updateProgress':
      return handleMaterialUpdateProgress(auth, payload);

    case 'attendance.getClassAttendance':
      return handleGetClassAttendance(auth, payload);

    case 'attendance.saveSessionWithPresence':
      return handleSaveSessionWithPresence(auth, payload);

    case 'attendance.getMyAttendance':
      return handleGetMyAttendance(auth, payload);

    case 'task.listByPenugasan':
      return handleTaskListByPenugasan(auth, payload);

    case 'task.save':
      return handleTaskSave(auth, payload);

    case 'task.delete':
      return handleTaskDelete(auth, payload);

    case 'task.listSubmissions':
      return handleTaskListSubmissions(auth, payload);

    case 'task.submit':
      return handleTaskSubmit(auth, payload);

    case 'task.gradeSubmission':
      return handleTaskGradeSubmission(auth, payload);

    case 'comment.list':
      return handleCommentList(auth, payload);

    case 'comment.add':
      return handleCommentAdd(auth, payload);

    // --- Modul Bank Soal, Asesmen & Buku Nilai (Tahap 5) ---
    case 'question.list':
      return handleQuestionList(auth, payload);

    case 'question.save':
      return handleQuestionSave(auth, payload);

    case 'question.delete':
      return handleQuestionDelete(auth, payload);

    case 'question.importBatch':
      return handleQuestionImportBatch(auth, payload);

    case 'assessment.listByPenugasan':
      return handleAssessmentListByPenugasan(auth, payload);

    case 'assessment.save':
      return handleAssessmentSave(auth, payload);

    case 'assessment.delete':
      return handleAssessmentDelete(auth, payload);

    case 'assessment.startAttempt':
      return handleAssessmentStartAttempt(auth, payload);

    case 'assessment.syncAnswers':
      return handleAssessmentSyncAnswers(auth, payload);

    case 'assessment.submitAttempt':
      return handleAssessmentSubmitAttempt(auth, payload);

    case 'assessment.listResultsForTeacher':
      return handleAssessmentListResultsForTeacher(auth, payload);

    case 'assessment.gradeEssayAnswer':
      return handleAssessmentGradeEssayAnswer(auth, payload);

    case 'grading.getGradebook':
      return handleGradingGetGradebook(auth, payload);

    case 'grading.publishFinalGrades':
      return handleGradingPublishFinalGrades(auth, payload);

    case 'grading.getStudentTranscript':
      return handleGradingGetStudentTranscript(auth);

    // --- Modul Analitik, Notifikasi, Laporan & Pengarsipan (Tahap 6) ---
    case 'settings.list':
      return handleSettingsList(auth);

    case 'settings.save':
      return handleSettingsSave(auth, payload);

    case 'audit.list':
      return handleAuditList(auth, payload);

    case 'notification.list':
      return handleNotificationList(auth);

    case 'notification.markRead':
      return handleNotificationMarkRead(auth, payload);

    case 'report.getAnalyticsDashboard':
      return handleReportAnalyticsDashboard(auth);

    case 'report.getWaliKelasRecap':
      return handleReportWaliKelasRecap(auth, payload);

    case 'archive.runOneClick':
      return handleArchiveRunOneClick(auth, payload);

    case 'archive.runManualBackup':
      return handleArchiveManualBackup(auth);

    case 'archive.setupWeeklyTrigger':
      return handleArchiveSetupWeeklyTrigger(auth);

    default:
      throw new AppError(
        ERR_CODE.NOT_FOUND,
        `Action "${action}" tidak dikenali atau modul belum diaktifkan.`
      );
  }
}

/**
 * Memeriksa status flag SYSTEM_MAINTENANCE di sheet PENGATURAN
 */
function isSystemInMaintenance() {
  try {
    const cached = getCachedData('SYS_MAINTENANCE');
    if (cached !== null) return cached === 'TRUE';

    const rows = getTableRows(SHEETS.PENGATURAN);
    const found = rows.find(r => r.KUNCI === 'SYSTEM_MAINTENANCE');
    const isMaint = found && String(found.NILAI).toUpperCase() === 'TRUE';
    setCachedData('SYS_MAINTENANCE', isMaint ? 'TRUE' : 'FALSE', 60);
    return isMaint;
  } catch (e) {
    return false;
  }
}

/**
 * Bootstrap awal (1x panggil) memuat profil user, periode akademik aktif,
 * dan ringkasan notifikasi belum dibaca.
 */
function handleAppBootstrap(auth) {
  let period = getCachedData('BOOT_PERIOD');
  if (!period) {
    const tapelRows = getTableRows(SHEETS.TAHUN_AJARAN);
    const semRows = getTableRows(SHEETS.SEMESTER);
    period = {
      activeTapel: tapelRows.find(t => t.STATUS === 'Aktif') || null,
      activeSemester: semRows.find(s => s.STATUS === 'Aktif') || null
    };
    setCachedData('BOOT_PERIOD', period, APP_CONFIG.CACHE_TTL_DASHBOARD);
  }

  const notifRows = getTableRows(SHEETS.NOTIFIKASI);
  const unreadNotifs = notifRows.filter(
    n => n.USER_ID === auth.userId && String(n.STATUS_BACA).toUpperCase() !== 'DIBACA'
  );

  return {
    message: 'Data bootstrap berhasil dimuat.',
    data: {
      user: auth,
      activeTapel: period.activeTapel,
      activeSemester: period.activeSemester,
      unreadNotificationCount: unreadNotifs.length,
      recentNotifications: unreadNotifs.slice(-10).reverse()
    }
  };
}

/**
 * Pembentuk respons HTTP JSON standar Apps Script
 */
function buildJsonOutput(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}