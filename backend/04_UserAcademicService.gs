/**
 * ============================================================================
 * E-NAVIA v2.0 - BACKEND MODULAR MONOLITH (GOOGLE APPS SCRIPT)
 * File: 04_UserAcademicService.gs
 * Fungsi: Manajemen Pengguna (Admin, Guru, Siswa), Import Massal Excel Siswa,
 *         Reset Password, Toggle Status, Unlock Account, & KPI Dashboard Admin.
 * ============================================================================
 */

/**
 * Helper validasi peran ketat di level service
 */
function assertRole(auth, allowedRoles) {
  if (!auth || !allowedRoles.includes(auth.role)) {
    throw new AppError(
      ERR_CODE.AUTH_FORBIDDEN,
      `Akses ditolak. Fitur ini hanya untuk peran: ${allowedRoles.join(', ')}.`
    );
  }
}

/**
 * Menghasilkan kata sandi sementara 6 karakter alfanumerik yang mudah dibaca
 */
function generateTempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < 6; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

/**
 * Membersihkan cache ringkasan dashboard admin saat terjadi mutasi data
 */
function invalidateAdminSummaryCache() {
  clearCachedData('ADMIN_DASH_SUMMARY');
}

/**
 * Action: admin.getDashboardSummary
 * Mengembalikan statistik utama sekolah & 10 aktivitas Audit Log terbaru
 */
function handleAdminDashboardSummary(auth) {
  assertRole(auth, ['Admin']);

  const cached = getCachedData('ADMIN_DASH_SUMMARY');
  if (cached) {
    return { message: 'Ringkasan dashboard dimuat (cache).', data: cached };
  }

  const users = getTableRows(SHEETS.USERS).filter(u => !u.DELETED_AT);
  const userRoles = getTableRows(SHEETS.USER_ROLES).filter(ur => ur.STATUS === 'Aktif');
  const roleMap = getTableIndex(SHEETS.ROLES, 'ROLE_ID');
  const kelas = getTableRows(SHEETS.KELAS).filter(k => k.STATUS === 'Aktif');
  const mapel = getTableRows(SHEETS.MAPEL).filter(m => m.STATUS === 'Aktif');
  const materi = getTableRows(SHEETS.MATERI).filter(m => !m.DELETED_AT);
  const tugas = getTableRows(SHEETS.TUGAS).filter(t => !t.DELETED_AT);
  const asesmen = getTableRows(SHEETS.ASESMEN).filter(a => !a.DELETED_AT);
  const auditLogs = getTableRows(SHEETS.AUDIT_LOG);

  const userRoleLookup = new Map();
  userRoles.forEach(ur => {
    const r = roleMap.get(ur.ROLE_ID);
    if (r) userRoleLookup.set(ur.USER_ID, r.NAMA_ROLE);
  });

  const userNameMap = new Map();
  let totalAdmin = 0, totalGuru = 0, totalSiswa = 0, totalTerkunci = 0;
  const nowMs = Date.now();

  users.forEach(u => {
    userNameMap.set(u.USER_ID, u.NAMA_LENGKAP);
    const role = userRoleLookup.get(u.USER_ID) || 'Siswa';
    if (u.STATUS === 'Aktif') {
      if (role === 'Admin') totalAdmin++;
      else if (role === 'Guru') totalGuru++;
      else totalSiswa++;
    }
    if (u.LOCKED_UNTIL) {
      const lockMs = new Date(u.LOCKED_UNTIL).getTime();
      if (!isNaN(lockMs) && lockMs > nowMs) totalTerkunci++;
    }
  });

  const recentAudit = auditLogs.slice(-10).reverse().map(log => ({
    logId: log.LOG_ID,
    userId: log.USER_ID,
    namaUser: userNameMap.get(log.USER_ID) || log.USER_ID,
    aksi: log.AKSI,
    modul: log.MODUL,
    keterangan: log.KETERANGAN,
    createdAt: log.CREATED_AT
  }));

  const summary = {
    stats: {
      totalSiswa: totalSiswa,
      totalGuru: totalGuru,
      totalAdmin: totalAdmin,
      totalPengguna: users.length,
      totalTerkunci: totalTerkunci,
      totalKelas: kelas.length,
      totalMapel: mapel.length,
      totalMateri: materi.length,
      totalTugas: tugas.length,
      totalAsesmen: asesmen.length
    },
    recentAudit: recentAudit
  };

  setCachedData('ADMIN_DASH_SUMMARY', summary, APP_CONFIG.CACHE_TTL_DASHBOARD);
  return { message: 'Ringkasan dashboard berhasil dimuat.', data: summary };
}

/**
 * Action: users.list
 * Menampilkan daftar pengguna tergabung dengan Role, profil Siswa/Guru, & status Lockout
 */
function handleUsersList(auth, payload) {
  assertRole(auth, ['Admin']);

  const users = getTableRows(SHEETS.USERS).filter(u => !u.DELETED_AT);
  const userRoles = getTableRows(SHEETS.USER_ROLES).filter(ur => ur.STATUS === 'Aktif');
  const roleMap = getTableIndex(SHEETS.ROLES, 'ROLE_ID');
  const siswaByUser = getTableIndex(SHEETS.SISWA, 'USER_ID');
  const guruByUser = getTableIndex(SHEETS.GURU, 'USER_ID');

  // Bangun peta kelas aktif siswa
  const anggotaKelas = getTableRows(SHEETS.ANGGOTA_KELAS).filter(a => a.STATUS_KEANGGOTAAN === 'Aktif');
  const kelasMap = getTableIndex(SHEETS.KELAS, 'KELAS_ID');
  const kelasBySiswa = new Map();
  anggotaKelas.forEach(a => {
    const k = kelasMap.get(a.KELAS_ID);
    if (k) kelasBySiswa.set(a.SISWA_ID, k.NAMA_KELAS);
  });

  const roleByUser = new Map();
  userRoles.forEach(ur => {
    const r = roleMap.get(ur.ROLE_ID);
    if (r) roleByUser.set(ur.USER_ID, r.NAMA_ROLE);
  });

  const nowMs = Date.now();
  const list = users.map(u => {
    const role = roleByUser.get(u.USER_ID) || 'Siswa';
    const siswa = siswaByUser.get(u.USER_ID) || null;
    const guru = guruByUser.get(u.USER_ID) || null;
    const lockMs = u.LOCKED_UNTIL ? new Date(u.LOCKED_UNTIL).getTime() : 0;
    const isLocked = !isNaN(lockMs) && lockMs > nowMs;

    return {
      userId: u.USER_ID,
      username: u.USERNAME,
      namaLengkap: u.NAMA_LENGKAP,
      email: u.EMAIL || '',
      role: role,
      status: u.STATUS,
      isLocked: isLocked,
      lockedUntil: isLocked ? u.LOCKED_UNTIL : '',
      failedLoginCount: Number(u.FAILED_LOGIN_COUNT || 0),
      wajibGantiSandi: String(u.WAJIB_GANTI_SANDI).toUpperCase() === 'TRUE',
      lastLoginAt: u.LAST_LOGIN_AT || '',
      createdAt: u.CREATED_AT || '',
      nis: siswa ? siswa.NIS : '',
      nisn: siswa ? siswa.NISN : '',
      jenisKelamin: siswa ? siswa.JENIS_KELAMIN : '',
      kelasNama: siswa ? (kelasBySiswa.get(siswa.SISWA_ID) || '-') : '-',
      nip: guru ? guru.NIP : '',
      noHp: guru ? guru.NO_HP : ''
    };
  });

  // Urutkan terbaru di atas
  list.reverse();

  return {
    message: `Berhasil memuat ${list.length} data pengguna.`,
    data: { users: list, total: list.length }
  };
}

/**
 * Action: users.save
 * Menambah atau memperbarui akun Admin / Guru / Siswa beserta profil akademiknya
 */
function handleUsersSave(auth, payload) {
  assertRole(auth, ['Admin']);

  const userId = String(payload.userId || '').trim();
  const username = String(payload.username || '').trim();
  const namaLengkap = String(payload.namaLengkap || '').trim();
  const email = String(payload.email || '').trim();
  const roleName = String(payload.role || 'Siswa').trim();
  const plainPassword = String(payload.password || '').trim();
  const nis = String(payload.nis || username).trim();
  const nisn = String(payload.nisn || '').trim();
  const jenisKelamin = String(payload.jenisKelamin || '').trim();
  const nip = String(payload.nip || username).trim();
  const noHp = String(payload.noHp || '').trim();

  if (!username || !namaLengkap) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Username/NIP/NIS dan Nama Lengkap wajib diisi.');
  }

  const roles = getTableRows(SHEETS.ROLES);
  const targetRole = roles.find(r => r.NAMA_ROLE === roleName && r.STATUS === 'Aktif');
  if (!targetRole) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, `Peran "${roleName}" tidak valid.`);
  }

  const existingUsers = getTableRows(SHEETS.USERS).filter(u => !u.DELETED_AT);
  const timestamp = nowIso();

  // --- MODE EDIT ---
  if (userId) {
    const duplicate = existingUsers.find(
      u => u.USER_ID !== userId && String(u.USERNAME).toLowerCase() === username.toLowerCase()
    );
    if (duplicate) {
      throw new AppError(ERR_CODE.BUSINESS_CONFLICT, `Username "${username}" sudah digunakan akun lain.`);
    }

    const patch = {
      USERNAME: username,
      NAMA_LENGKAP: namaLengkap,
      EMAIL: email,
      UPDATED_AT: timestamp
    };

    if (plainPassword) {
      if (plainPassword.length < 6) {
        throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Kata sandi baru minimal 6 karakter.');
      }
      const newSalt = generateSalt();
      patch.PASSWORD_SALT = newSalt;
      patch.PASSWORD_HASH = hashPasswordWithSalt(plainPassword, newSalt);
      patch.WAJIB_GANTI_SANDI = 'TRUE';
    }

    updateRowById(SHEETS.USERS, 'USER_ID', userId, patch);

    // Perbarui profil Siswa / Guru jika ada
    if (roleName === 'Siswa') {
      const siswaMap = getTableIndex(SHEETS.SISWA, 'USER_ID');
      const existingSiswa = siswaMap.get(userId);
      if (existingSiswa) {
        updateRowById(SHEETS.SISWA, 'SISWA_ID', existingSiswa.SISWA_ID, {
          NIS: nis,
          NISN: nisn,
          JENIS_KELAMIN: jenisKelamin,
          UPDATED_AT: timestamp
        });
      }
    } else if (roleName === 'Guru') {
      const guruMap = getTableIndex(SHEETS.GURU, 'USER_ID');
      const existingGuru = guruMap.get(userId);
      if (existingGuru) {
        updateRowById(SHEETS.GURU, 'GURU_ID', existingGuru.GURU_ID, {
          NIP: nip,
          NO_HP: noHp,
          UPDATED_AT: timestamp
        });
      }
    }

    invalidateAdminSummaryCache();
    writeAuditLog(auth.userId, 'UPDATE_USER', 'Users', 'USERS', userId, null, { username, namaLengkap, roleName }, 'Admin memperbarui data pengguna');
    return { message: `Data pengguna "${namaLengkap}" berhasil diperbarui.`, data: { userId } };
  }

  // --- MODE TAMBAH BARU ---
  const duplicate = existingUsers.find(
    u => String(u.USERNAME).toLowerCase() === username.toLowerCase()
  );
  if (duplicate) {
    throw new AppError(ERR_CODE.BUSINESS_CONFLICT, `Username/NIP/NIS "${username}" sudah terdaftar.`);
  }

  const finalPassword = plainPassword || '123456';
  if (finalPassword.length < 6) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Kata sandi minimal 6 karakter.');
  }

  const newUserId = generateId('USR');
  const salt = generateSalt();
  const passHash = hashPasswordWithSalt(finalPassword, salt);

  appendRowsBatch(SHEETS.USERS, [{
    USER_ID: newUserId,
    USERNAME: username,
    EMAIL: email || `${username}@smpn1panawangan.sch.id`,
    PASSWORD_HASH: passHash,
    PASSWORD_SALT: salt,
    NAMA_LENGKAP: namaLengkap,
    FOTO_URL: '',
    STATUS: 'Aktif',
    FAILED_LOGIN_COUNT: 0,
    LOCKED_UNTIL: '',
    TOKEN_VERSION: 1,
    WAJIB_GANTI_SANDI: 'TRUE',
    LAST_LOGIN_AT: '',
    CREATED_AT: timestamp,
    UPDATED_AT: timestamp,
    DELETED_AT: ''
  }]);

  appendRowsBatch(SHEETS.USER_ROLES, [{
    USER_ROLE_ID: generateId('URL'),
    USER_ID: newUserId,
    ROLE_ID: targetRole.ROLE_ID,
    STATUS: 'Aktif',
    ASSIGNED_AT: timestamp,
    ASSIGNED_BY_USER_ID: auth.userId
  }]);

  if (roleName === 'Siswa') {
    appendRowsBatch(SHEETS.SISWA, [{
      SISWA_ID: generateId('SIS'),
      USER_ID: newUserId,
      NIS: nis,
      NISN: nisn,
      JENIS_KELAMIN: jenisKelamin,
      TEMPAT_LAHIR: '',
      TANGGAL_LAHIR: '',
      ALAMAT: '',
      FOTO_URL: '',
      STATUS: 'Aktif',
      CREATED_AT: timestamp,
      UPDATED_AT: timestamp
    }]);
  } else if (roleName === 'Guru') {
    appendRowsBatch(SHEETS.GURU, [{
      GURU_ID: generateId('GRU'),
      USER_ID: newUserId,
      NIP: nip,
      JENIS_GURU: 'Guru Mapel',
      NO_HP: noHp,
      ALAMAT: '',
      STATUS: 'Aktif',
      CREATED_AT: timestamp,
      UPDATED_AT: timestamp
    }]);
  }

  invalidateAdminSummaryCache();
  writeAuditLog(auth.userId, 'CREATE_USER', 'Users', 'USERS', newUserId, null, { username, namaLengkap, roleName }, 'Admin menambahkan pengguna baru');

  return {
    message: `Akun ${roleName} "${namaLengkap}" berhasil dibuat.`,
    data: { userId: newUserId }
  };
}

/**
 * Action: users.importBatch
 * Import massal data siswa dari file Excel (.xlsx) dengan batch write 1x setValues()
 */
function handleUsersImportBatch(auth, payload) {
  assertRole(auth, ['Admin']);

  const rows = Array.isArray(payload.rows) ? payload.rows : [];
  if (rows.length === 0) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Data import siswa kosong.');
  }
  if (rows.length > 300) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Maksimal 300 siswa per unggahan agar proses tetap cepat dan stabil.');
  }

  const existingUsers = getTableRows(SHEETS.USERS).filter(u => !u.DELETED_AT);
  const existingUsernames = new Set(existingUsers.map(u => String(u.USERNAME).trim().toLowerCase()));
  const existingSiswa = getTableRows(SHEETS.SISWA);
  const existingNisSet = new Set(existingSiswa.map(s => String(s.NIS).trim().toLowerCase()));

  const timestamp = nowIso();
  const newUsers = [];
  const newUserRoles = [];
  const newSiswa = [];
  let skipped = 0;

  rows.forEach(item => {
    const nis = String(item.nis || '').trim();
    const nama = String(item.namaLengkap || item.nama || '').trim();
    if (!nis || !nama) {
      skipped++;
      return;
    }

    const key = nis.toLowerCase();
    if (existingUsernames.has(key) || existingNisSet.has(key)) {
      skipped++;
      return;
    }

    existingUsernames.add(key);
    existingNisSet.add(key);

    const userId = generateId('USR');
    const siswaId = generateId('SIS');
    const rawPass = String(item.password || '123456').trim() || '123456';
    const salt = generateSalt();
    const passHash = hashPasswordWithSalt(rawPass, salt);

    newUsers.push({
      USER_ID: userId,
      USERNAME: nis,
      EMAIL: String(item.email || `${nis}@smpn1panawangan.sch.id`).trim(),
      PASSWORD_HASH: passHash,
      PASSWORD_SALT: salt,
      NAMA_LENGKAP: nama,
      FOTO_URL: '',
      STATUS: 'Aktif',
      FAILED_LOGIN_COUNT: 0,
      LOCKED_UNTIL: '',
      TOKEN_VERSION: 1,
      WAJIB_GANTI_SANDI: 'TRUE',
      LAST_LOGIN_AT: '',
      CREATED_AT: timestamp,
      UPDATED_AT: timestamp,
      DELETED_AT: ''
    });

    newUserRoles.push({
      USER_ROLE_ID: generateId('URL'),
      USER_ID: userId,
      ROLE_ID: 'ROL-SISWA',
      STATUS: 'Aktif',
      ASSIGNED_AT: timestamp,
      ASSIGNED_BY_USER_ID: auth.userId
    });

    newSiswa.push({
      SISWA_ID: siswaId,
      USER_ID: userId,
      NIS: nis,
      NISN: String(item.nisn || '').trim(),
      JENIS_KELAMIN: String(item.jenisKelamin || '').trim().toUpperCase(),
      TEMPAT_LAHIR: '',
      TANGGAL_LAHIR: '',
      ALAMAT: '',
      FOTO_URL: '',
      STATUS: 'Aktif',
      CREATED_AT: timestamp,
      UPDATED_AT: timestamp
    });
  });

  if (newUsers.length > 0) {
    appendRowsBatch(SHEETS.USERS, newUsers);
    appendRowsBatch(SHEETS.USER_ROLES, newUserRoles);
    appendRowsBatch(SHEETS.SISWA, newSiswa);
  }

  invalidateAdminSummaryCache();
  writeAuditLog(
    auth.userId, 'IMPORT_SISWA_BATCH', 'Users', 'SISWA', 'BATCH',
    null, { added: newUsers.length, skipped: skipped },
    `Import massal Excel: ${newUsers.length} siswa ditambahkan, ${skipped} dilewati`
  );

  return {
    message: `Berhasil mengimpor ${newUsers.length} siswa baru.${skipped > 0 ? ` (${skipped} baris dilewati karena NIS duplikat/kosong)` : ''}`,
    data: { added: newUsers.length, skipped: skipped }
  };
}

/**
 * Action: users.toggleStatus
 * Mengaktifkan atau menonaktifkan akun (sekaligus mencabut token sesi aktif)
 */
function handleUsersToggleStatus(auth, payload) {
  assertRole(auth, ['Admin']);

  const targetUserId = String(payload.userId || '').trim();
  if (!targetUserId) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'userId wajib diisi.');
  }
  if (targetUserId === auth.userId) {
    throw new AppError(ERR_CODE.BUSINESS_CONFLICT, 'Anda tidak dapat menonaktifkan akun Anda sendiri.');
  }

  const userMap = getTableIndex(SHEETS.USERS, 'USER_ID');
  const user = userMap.get(targetUserId);
  if (!user || user.DELETED_AT) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Pengguna tidak ditemukan.');
  }

  const newStatus = user.STATUS === 'Aktif' ? 'Nonaktif' : 'Aktif';
  const newVer = Number(user.TOKEN_VERSION || 1) + 1;

  updateRowById(SHEETS.USERS, 'USER_ID', targetUserId, {
    STATUS: newStatus,
    TOKEN_VERSION: newVer,
    UPDATED_AT: nowIso()
  });

  clearCachedData('TVER_' + targetUserId);
  invalidateAdminSummaryCache();
  writeAuditLog(
    auth.userId, 'TOGGLE_USER_STATUS', 'Users', 'USERS', targetUserId,
    { status: user.STATUS }, { status: newStatus },
    `Status akun ${user.USERNAME} diubah menjadi ${newStatus}`
  );

  return {
    message: `Akun "${user.NAMA_LENGKAP}" kini berstatus ${newStatus}.`,
    data: { userId: targetUserId, status: newStatus }
  };
}

/**
 * Action: users.unlockAccount
 * Membuka kunci akun yang terkunci akibat 5x salah kata sandi
 */
function handleUsersUnlockAccount(auth, payload) {
  assertRole(auth, ['Admin']);

  const targetUserId = String(payload.userId || '').trim();
  const userMap = getTableIndex(SHEETS.USERS, 'USER_ID');
  const user = userMap.get(targetUserId);
  if (!user || user.DELETED_AT) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Pengguna tidak ditemukan.');
  }

  updateRowById(SHEETS.USERS, 'USER_ID', targetUserId, {
    FAILED_LOGIN_COUNT: 0,
    LOCKED_UNTIL: '',
    UPDATED_AT: nowIso()
  });

  invalidateAdminSummaryCache();
  writeAuditLog(
    auth.userId, 'UNLOCK_ACCOUNT', 'Security', 'USERS', targetUserId,
    null, { unlocked: true }, `Admin membuka kunci akun ${user.USERNAME}`
  );

  return {
    message: `Kunci akun "${user.NAMA_LENGKAP}" berhasil dibuka.`,
    data: { userId: targetUserId }
  };
}

/**
 * Action: users.resetPassword
 * Mengatur ulang sandi ke sandi sementara acak 6 karakter & mewajibkan ganti sandi saat login
 */
function handleUsersResetPassword(auth, payload) {
  assertRole(auth, ['Admin']);

  const targetUserId = String(payload.userId || '').trim();
  const userMap = getTableIndex(SHEETS.USERS, 'USER_ID');
  const user = userMap.get(targetUserId);
  if (!user || user.DELETED_AT) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Pengguna tidak ditemukan.');
  }

  const tempPassword = generateTempPassword();
  const newSalt = generateSalt();
  const newHash = hashPasswordWithSalt(tempPassword, newSalt);
  const newVer = Number(user.TOKEN_VERSION || 1) + 1;

  updateRowById(SHEETS.USERS, 'USER_ID', targetUserId, {
    PASSWORD_SALT: newSalt,
    PASSWORD_HASH: newHash,
    TOKEN_VERSION: newVer,
    WAJIB_GANTI_SANDI: 'TRUE',
    FAILED_LOGIN_COUNT: 0,
    LOCKED_UNTIL: '',
    UPDATED_AT: nowIso()
  });

  clearCachedData('TVER_' + targetUserId);
  writeAuditLog(
    auth.userId, 'RESET_PASSWORD', 'Security', 'USERS', targetUserId,
    null, { resetByAdmin: true }, `Admin mereset kata sandi akun ${user.USERNAME}`
  );

  return {
    message: `Kata sandi "${user.NAMA_LENGKAP}" berhasil direset.`,
    data: {
      userId: targetUserId,
      username: user.USERNAME,
      namaLengkap: user.NAMA_LENGKAP,
      tempPassword: tempPassword
    }
  };
}

// ============================================================================
// TAHAP 3: MODUL MASTER AKADEMIK, MAPEL & PENUGASAN GURU
// ============================================================================

/**
 * Action: academic.getMaster
 * Memuat seluruh data master akademik (Tapel, Semester, Kelas, Anggota, Mapel,
 * Penugasan Guru, daftar Guru & Siswa aktif) dalam 1 panggilan API.
 */
function handleAcademicGetMaster(auth) {
  assertRole(auth, ['Admin']);

  const tapel = getTableRows(SHEETS.TAHUN_AJARAN);
  const semester = getTableRows(SHEETS.SEMESTER);
  const kelas = getTableRows(SHEETS.KELAS);
  const mapel = getTableRows(SHEETS.MAPEL);
  const penugasan = getTableRows(SHEETS.PENUGASAN_GURU);
  const anggotaKelas = getTableRows(SHEETS.ANGGOTA_KELAS);
  const usersMap = getTableIndex(SHEETS.USERS, 'USER_ID');
  const siswaRows = getTableRows(SHEETS.SISWA).filter(s => s.STATUS === 'Aktif');
  const guruRows = getTableRows(SHEETS.GURU).filter(g => g.STATUS === 'Aktif');

  const guruList = guruRows.map(g => {
    const u = usersMap.get(g.USER_ID);
    return {
      guruId: g.GURU_ID,
      userId: g.USER_ID,
      nip: g.NIP,
      namaLengkap: u ? u.NAMA_LENGKAP : g.NIP,
      status: g.STATUS
    };
  }).filter(g => usersMap.has(g.userId) && !usersMap.get(g.userId).DELETED_AT);

  const siswaList = siswaRows.map(s => {
    const u = usersMap.get(s.USER_ID);
    return {
      siswaId: s.SISWA_ID,
      userId: s.USER_ID,
      nis: s.NIS,
      nisn: s.NISN || '',
      namaLengkap: u ? u.NAMA_LENGKAP : s.NIS,
      jenisKelamin: s.JENIS_KELAMIN || '',
      status: s.STATUS
    };
  }).filter(s => usersMap.has(s.userId) && !usersMap.get(s.userId).DELETED_AT);

  return {
    message: 'Data master akademik berhasil dimuat.',
    data: {
      tapel: tapel,
      semester: semester,
      kelas: kelas,
      anggotaKelas: anggotaKelas,
      mapel: mapel,
      penugasan: penugasan,
      guruList: guruList,
      siswaList: siswaList
    }
  };
}

/**
 * Action: academic.saveTapel
 * Tambah atau edit Tahun Ajaran. Jika diaktifkan, tahun ajaran lain dinonaktifkan.
 */
function handleAcademicSaveTapel(auth, payload) {
  assertRole(auth, ['Admin']);

  const tahunId = String(payload.tahunId || '').trim();
  const namaTahun = String(payload.namaTahun || '').trim();
  const tanggalMulai = String(payload.tanggalMulai || '').trim();
  const tanggalSelesai = String(payload.tanggalSelesai || '').trim();
  const status = String(payload.status || 'Nonaktif').trim();

  if (!namaTahun) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Nama Tahun Ajaran wajib diisi (contoh: 2026/2027).');
  }

  const allTapel = getTableRows(SHEETS.TAHUN_AJARAN);

  // Jika diaktifkan, nonaktifkan tahun ajaran lain agar hanya 1 yang aktif
  if (status === 'Aktif') {
    allTapel.forEach(t => {
      if (t.STATUS === 'Aktif' && t.TAHUN_ID !== tahunId) {
        updateRowById(SHEETS.TAHUN_AJARAN, 'TAHUN_ID', t.TAHUN_ID, { STATUS: 'Nonaktif' });
      }
    });
  }

  if (tahunId) {
    updateRowById(SHEETS.TAHUN_AJARAN, 'TAHUN_ID', tahunId, {
      NAMA_TAHUN: namaTahun,
      TANGGAL_MULAI: tanggalMulai,
      TANGGAL_SELESAI: tanggalSelesai,
      STATUS: status
    });
    writeAuditLog(auth.userId, 'UPDATE_TAPEL', 'Academic', 'TAHUN_AJARAN', tahunId, null, { namaTahun, status }, 'Admin memperbarui Tahun Ajaran');
    return { message: `Tahun Ajaran ${namaTahun} berhasil diperbarui.`, data: { tahunId } };
  }

  const newId = generateId('TAP');
  appendRowsBatch(SHEETS.TAHUN_AJARAN, [{
    TAHUN_ID: newId,
    NAMA_TAHUN: namaTahun,
    TANGGAL_MULAI: tanggalMulai,
    TANGGAL_SELESAI: tanggalSelesai,
    STATUS: status,
    CREATED_AT: nowIso()
  }]);

  writeAuditLog(auth.userId, 'CREATE_TAPEL', 'Academic', 'TAHUN_AJARAN', newId, null, { namaTahun, status }, 'Admin menambahkan Tahun Ajaran baru');
  return { message: `Tahun Ajaran ${namaTahun} berhasil ditambahkan.`, data: { tahunId: newId } };
}

/**
 * Action: academic.saveSemester
 * Tambah atau edit Semester. Jika diaktifkan, semester lain dinonaktifkan.
 */
function handleAcademicSaveSemester(auth, payload) {
  assertRole(auth, ['Admin']);

  const semesterId = String(payload.semesterId || '').trim();
  const tahunId = String(payload.tahunId || '').trim();
  const kodeSemester = String(payload.kodeSemester || 'GANJIL').trim().toUpperCase();
  const namaSemester = String(payload.namaSemester || '').trim();
  const tanggalMulai = String(payload.tanggalMulai || '').trim();
  const tanggalSelesai = String(payload.tanggalSelesai || '').trim();
  const status = String(payload.status || 'Nonaktif').trim();

  if (!tahunId || !namaSemester) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Tahun Ajaran dan Nama Semester wajib diisi.');
  }

  const allSem = getTableRows(SHEETS.SEMESTER);
  if (status === 'Aktif') {
    allSem.forEach(s => {
      if (s.STATUS === 'Aktif' && s.SEMESTER_ID !== semesterId) {
        updateRowById(SHEETS.SEMESTER, 'SEMESTER_ID', s.SEMESTER_ID, { STATUS: 'Nonaktif' });
      }
    });
  }

  if (semesterId) {
    updateRowById(SHEETS.SEMESTER, 'SEMESTER_ID', semesterId, {
      TAHUN_ID: tahunId,
      KODE_SEMESTER: kodeSemester,
      NAMA_SEMESTER: namaSemester,
      TANGGAL_MULAI: tanggalMulai,
      TANGGAL_SELESAI: tanggalSelesai,
      STATUS: status
    });
    writeAuditLog(auth.userId, 'UPDATE_SEMESTER', 'Academic', 'SEMESTER', semesterId, null, { namaSemester, status }, 'Admin memperbarui Semester');
    return { message: `${namaSemester} berhasil diperbarui.`, data: { semesterId } };
  }

  const newId = generateId('SEM');
  appendRowsBatch(SHEETS.SEMESTER, [{
    SEMESTER_ID: newId,
    TAHUN_ID: tahunId,
    KODE_SEMESTER: kodeSemester,
    NAMA_SEMESTER: namaSemester,
    TANGGAL_MULAI: tanggalMulai,
    TANGGAL_SELESAI: tanggalSelesai,
    STATUS: status
  }]);

  writeAuditLog(auth.userId, 'CREATE_SEMESTER', 'Academic', 'SEMESTER', newId, null, { namaSemester, status }, 'Admin menambahkan Semester');
  return { message: `${namaSemester} berhasil ditambahkan.`, data: { semesterId: newId } };
}

/**
 * Action: academic.saveKelas
 * Tambah atau edit Kelas/Rombel beserta penetapan Wali Kelas
 */
function handleAcademicSaveKelas(auth, payload) {
  assertRole(auth, ['Admin']);

  const kelasId = String(payload.kelasId || '').trim();
  const tahunId = String(payload.tahunId || '').trim();
  const tingkat = String(payload.tingkat || '7').trim();
  const namaKelas = String(payload.namaKelas || '').trim();
  const waliKelasId = String(payload.waliKelasId || '').trim();
  const status = String(payload.status || 'Aktif').trim();

  if (!tahunId || !namaKelas) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Tahun Ajaran dan Nama Kelas (misal: 7A) wajib diisi.');
  }

  const existing = getTableRows(SHEETS.KELAS);
  const dup = existing.find(k =>
    k.KELAS_ID !== kelasId &&
    k.TAHUN_ID === tahunId &&
    String(k.NAMA_KELAS).toLowerCase() === namaKelas.toLowerCase()
  );
  if (dup) {
    throw new AppError(ERR_CODE.BUSINESS_CONFLICT, `Kelas "${namaKelas}" sudah ada pada Tahun Ajaran tersebut.`);
  }

  if (kelasId) {
    updateRowById(SHEETS.KELAS, 'KELAS_ID', kelasId, {
      TAHUN_ID: tahunId,
      TINGKAT: tingkat,
      NAMA_KELAS: namaKelas,
      WALI_KELAS_ID: waliKelasId,
      STATUS: status
    });
    invalidateAdminSummaryCache();
    writeAuditLog(auth.userId, 'UPDATE_KELAS', 'Academic', 'KELAS', kelasId, null, { namaKelas, tingkat, waliKelasId }, 'Admin memperbarui data kelas');
    return { message: `Kelas ${namaKelas} berhasil diperbarui.`, data: { kelasId } };
  }

  const newId = generateId('KLS');
  appendRowsBatch(SHEETS.KELAS, [{
    KELAS_ID: newId,
    TAHUN_ID: tahunId,
    TINGKAT: tingkat,
    NAMA_KELAS: namaKelas,
    WALI_KELAS_ID: waliKelasId,
    STATUS: status,
    CREATED_AT: nowIso()
  }]);

  invalidateAdminSummaryCache();
  writeAuditLog(auth.userId, 'CREATE_KELAS', 'Academic', 'KELAS', newId, null, { namaKelas, tingkat, waliKelasId }, 'Admin menambahkan kelas baru');
  return { message: `Kelas ${namaKelas} berhasil dibuat.`, data: { kelasId: newId } };
}

/**
 * Action: academic.assignSiswaKelas
 * Menempatkan 1 atau banyak siswa ke dalam suatu kelas pada Tahun Ajaran tertentu.
 * Aturan integritas: 1 siswa hanya memiliki 1 keanggotaan AKTIF per TAHUN_ID.
 */
function handleAcademicAssignSiswaKelas(auth, payload) {
  assertRole(auth, ['Admin']);

  const kelasId = String(payload.kelasId || '').trim();
  const mode = String(payload.mode || 'ADD').trim().toUpperCase(); // 'ADD' atau 'REMOVE'
  const siswaIds = Array.isArray(payload.siswaIds) ? payload.siswaIds : [];

  if (!kelasId || siswaIds.length === 0) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Kelas dan minimal satu siswa wajib dipilih.');
  }

  const kelasMap = getTableIndex(SHEETS.KELAS, 'KELAS_ID');
  const kelas = kelasMap.get(kelasId);
  if (!kelas) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Data kelas tidak ditemukan.');
  }

  const tahunId = kelas.TAHUN_ID;
  const allAnggota = getTableRows(SHEETS.ANGGOTA_KELAS);
  const today = nowIso().slice(0, 10);
  const timestamp = nowIso();

  if (mode === 'REMOVE') {
    let removed = 0;
    siswaIds.forEach(sid => {
      const target = allAnggota.find(
        a => a.SISWA_ID === sid && a.KELAS_ID === kelasId && a.STATUS_KEANGGOTAAN === 'Aktif'
      );
      if (target) {
        updateRowById(SHEETS.ANGGOTA_KELAS, 'ANGGOTA_ID', target.ANGGOTA_ID, {
          STATUS_KEANGGOTAAN: 'Keluar',
          TANGGAL_KELUAR: today
        });
        removed++;
      }
    });
    writeAuditLog(auth.userId, 'REMOVE_ANGGOTA_KELAS', 'Academic', 'KELAS', kelasId, null, { removed }, `Mengeluarkan ${removed} siswa dari ${kelas.NAMA_KELAS}`);
    return { message: `${removed} siswa berhasil dikeluarkan dari kelas ${kelas.NAMA_KELAS}.`, data: { removed } };
  }

  // Mode ADD: Nonaktifkan keanggotaan aktif sebelumnya di TAHUN_ID yang sama (jika pindah kelas)
  const newRows = [];
  let moved = 0;

  siswaIds.forEach(sid => {
    const activeSameYear = allAnggota.find(
      a => a.SISWA_ID === sid && a.TAHUN_ID === tahunId && a.STATUS_KEANGGOTAAN === 'Aktif'
    );
    if (activeSameYear) {
      if (activeSameYear.KELAS_ID === kelasId) return; // Sudah di kelas yang sama
      updateRowById(SHEETS.ANGGOTA_KELAS, 'ANGGOTA_ID', activeSameYear.ANGGOTA_ID, {
        STATUS_KEANGGOTAAN: 'Pindah',
        TANGGAL_KELUAR: today
      });
      moved++;
    }

    newRows.push({
      ANGGOTA_ID: generateId('ANG'),
      SISWA_ID: sid,
      KELAS_ID: kelasId,
      TAHUN_ID: tahunId,
      TANGGAL_MASUK: today,
      TANGGAL_KELUAR: '',
      STATUS_KEANGGOTAAN: 'Aktif',
      CREATED_AT: timestamp
    });
  });

  if (newRows.length > 0) {
    appendRowsBatch(SHEETS.ANGGOTA_KELAS, newRows);
  }

  writeAuditLog(
    auth.userId, 'ASSIGN_ANGGOTA_KELAS', 'Academic', 'KELAS', kelasId,
    null, { added: newRows.length, moved }, `Menempatkan ${newRows.length} siswa ke kelas ${kelas.NAMA_KELAS}`
  );

  return {
    message: `Berhasil menempatkan ${newRows.length} siswa ke kelas ${kelas.NAMA_KELAS}.${moved > 0 ? ` (${moved} dipindahkan dari kelas sebelumnya)` : ''}`,
    data: { added: newRows.length, moved }
  };
}

/**
 * Action: academic.promoteBatch
 * Kenaikan Kelas Massal: memindahkan seluruh siswa aktif dari kelas asal ke kelas tujuan
 */
function handleAcademicPromoteBatch(auth, payload) {
  assertRole(auth, ['Admin']);

  const sourceKelasId = String(payload.sourceKelasId || '').trim();
  const targetKelasId = String(payload.targetKelasId || '').trim();

  if (!sourceKelasId || !targetKelasId || sourceKelasId === targetKelasId) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Kelas asal dan kelas tujuan harus dipilih dan berbeda.');
  }

  const kelasMap = getTableIndex(SHEETS.KELAS, 'KELAS_ID');
  const srcKelas = kelasMap.get(sourceKelasId);
  const dstKelas = kelasMap.get(targetKelasId);
  if (!srcKelas || !dstKelas) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Kelas asal atau kelas tujuan tidak ditemukan.');
  }

  const allAnggota = getTableRows(SHEETS.ANGGOTA_KELAS);
  const activeSourceMembers = allAnggota.filter(
    a => a.KELAS_ID === sourceKelasId && a.STATUS_KEANGGOTAAN === 'Aktif'
  );

  if (activeSourceMembers.length === 0) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, `Tidak ada siswa aktif di kelas asal (${srcKelas.NAMA_KELAS}).`);
  }

  const targetActiveSiswaSet = new Set(
    allAnggota
      .filter(a => a.TAHUN_ID === dstKelas.TAHUN_ID && a.STATUS_KEANGGOTAAN === 'Aktif')
      .map(a => a.SISWA_ID)
  );

  const today = nowIso().slice(0, 10);
  const timestamp = nowIso();
  const newRows = [];

  activeSourceMembers.forEach(m => {
    if (targetActiveSiswaSet.has(m.SISWA_ID)) return;
    newRows.push({
      ANGGOTA_ID: generateId('ANG'),
      SISWA_ID: m.SISWA_ID,
      KELAS_ID: targetKelasId,
      TAHUN_ID: dstKelas.TAHUN_ID,
      TANGGAL_MASUK: today,
      TANGGAL_KELUAR: '',
      STATUS_KEANGGOTAAN: 'Aktif',
      CREATED_AT: timestamp
    });
  });

  if (newRows.length > 0) {
    appendRowsBatch(SHEETS.ANGGOTA_KELAS, newRows);
  }

  writeAuditLog(
    auth.userId, 'PROMOTE_KELAS_BATCH', 'Academic', 'KELAS', targetKelasId,
    { sourceKelasId }, { promoted: newRows.length },
    `Kenaikan kelas massal dari ${srcKelas.NAMA_KELAS} ke ${dstKelas.NAMA_KELAS} (${newRows.length} siswa)`
  );

  return {
    message: `Kenaikan kelas massal selesai: ${newRows.length} siswa berhasil didaftarkan ke ${dstKelas.NAMA_KELAS}.`,
    data: { promoted: newRows.length }
  };
}

/**
 * Action: subject.saveMapel
 * Tambah atau edit Mata Pelajaran (validasi KODE_MAPEL unik)
 */
function handleSubjectSaveMapel(auth, payload) {
  assertRole(auth, ['Admin']);

  const mapelId = String(payload.mapelId || '').trim();
  const kodeMapel = String(payload.kodeMapel || '').trim().toUpperCase();
  const namaMapel = String(payload.namaMapel || '').trim();
  const deskripsi = String(payload.deskripsi || '').trim();
  const status = String(payload.status || 'Aktif').trim();

  if (!kodeMapel || !namaMapel) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Kode Mapel dan Nama Mata Pelajaran wajib diisi.');
  }

  const allMapel = getTableRows(SHEETS.MAPEL);
  const dup = allMapel.find(
    m => m.MAPEL_ID !== mapelId && String(m.KODE_MAPEL).toUpperCase() === kodeMapel
  );
  if (dup) {
    throw new AppError(ERR_CODE.BUSINESS_CONFLICT, `Kode Mapel "${kodeMapel}" sudah terdaftar.`);
  }

  if (mapelId) {
    updateRowById(SHEETS.MAPEL, 'MAPEL_ID', mapelId, {
      KODE_MAPEL: kodeMapel,
      NAMA_MAPEL: namaMapel,
      DESKRIPSI: deskripsi,
      STATUS: status
    });
    invalidateAdminSummaryCache();
    writeAuditLog(auth.userId, 'UPDATE_MAPEL', 'Subjects', 'MAPEL', mapelId, null, { kodeMapel, namaMapel }, 'Admin memperbarui Mata Pelajaran');
    return { message: `Mata pelajaran ${namaMapel} berhasil diperbarui.`, data: { mapelId } };
  }

  const newId = generateId('MPL');
  appendRowsBatch(SHEETS.MAPEL, [{
    MAPEL_ID: newId,
    KODE_MAPEL: kodeMapel,
    NAMA_MAPEL: namaMapel,
    DESKRIPSI: deskripsi,
    STATUS: status,
    CREATED_AT: nowIso()
  }]);

  invalidateAdminSummaryCache();
  writeAuditLog(auth.userId, 'CREATE_MAPEL', 'Subjects', 'MAPEL', newId, null, { kodeMapel, namaMapel }, 'Admin menambahkan Mata Pelajaran');
  return { message: `Mata pelajaran ${namaMapel} berhasil ditambahkan.`, data: { mapelId: newId } };
}

/**
 * Action: subject.savePenugasan
 * Tambah atau edit Penugasan Guru Mengajar (validasi kombinasi unik & total bobot = 100%)
 */
function handleSubjectSavePenugasan(auth, payload) {
  assertRole(auth, ['Admin']);

  const penugasanId = String(payload.penugasanId || '').trim();
  const guruId = String(payload.guruId || '').trim();
  const mapelId = String(payload.mapelId || '').trim();
  const kelasId = String(payload.kelasId || '').trim();
  const tahunId = String(payload.tahunId || '').trim();
  const semesterId = String(payload.semesterId || '').trim();
  const kkm = Number(payload.kkm !== undefined ? payload.kkm : 75);
  const bobotPresensi = Number(payload.bobotPresensi !== undefined ? payload.bobotPresensi : 10);
  const bobotTugas = Number(payload.bobotTugas !== undefined ? payload.bobotTugas : 40);
  const bobotAsesmen = Number(payload.bobotAsesmen !== undefined ? payload.bobotAsesmen : 50);
  const status = String(payload.status || 'Aktif').trim();

  if (!guruId || !mapelId || !kelasId || !tahunId || !semesterId) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Guru, Mata Pelajaran, Kelas, Tahun Ajaran, dan Semester wajib dipilih.');
  }

  if (bobotPresensi + bobotTugas + bobotAsesmen !== 100) {
    throw new AppError(
      ERR_CODE.VALIDATION_ERROR,
      `Total bobot nilai harus tepat 100% (saat ini: ${bobotPresensi + bobotTugas + bobotAsesmen}%).`
    );
  }

  const allPenugasan = getTableRows(SHEETS.PENUGASAN_GURU);
  const dup = allPenugasan.find(p =>
    p.PENUGASAN_ID !== penugasanId &&
    p.GURU_ID === guruId &&
    p.MAPEL_ID === mapelId &&
    p.KELAS_ID === kelasId &&
    p.TAHUN_ID === tahunId &&
    p.SEMESTER_ID === semesterId
  );
  if (dup) {
    throw new AppError(ERR_CODE.BUSINESS_CONFLICT, 'Kombinasi penugasan Guru, Mapel, dan Kelas pada periode tersebut sudah ada.');
  }

  if (penugasanId) {
    updateRowById(SHEETS.PENUGASAN_GURU, 'PENUGASAN_ID', penugasanId, {
      GURU_ID: guruId,
      MAPEL_ID: mapelId,
      KELAS_ID: kelasId,
      TAHUN_ID: tahunId,
      SEMESTER_ID: semesterId,
      KKM: kkm,
      BOBOT_PRESENSI: bobotPresensi,
      BOBOT_TUGAS: bobotTugas,
      BOBOT_ASESMEN: bobotAsesmen,
      STATUS: status
    });
    writeAuditLog(auth.userId, 'UPDATE_PENUGASAN', 'Subjects', 'PENUGASAN_GURU', penugasanId, null, { guruId, mapelId, kelasId, kkm }, 'Admin memperbarui penugasan guru');
    return { message: 'Penugasan mengajar berhasil diperbarui.', data: { penugasanId } };
  }

  const newId = generateId('PNG');
  appendRowsBatch(SHEETS.PENUGASAN_GURU, [{
    PENUGASAN_ID: newId,
    GURU_ID: guruId,
    MAPEL_ID: mapelId,
    KELAS_ID: kelasId,
    TAHUN_ID: tahunId,
    SEMESTER_ID: semesterId,
    KKM: kkm,
    BOBOT_PRESENSI: bobotPresensi,
    BOBOT_TUGAS: bobotTugas,
    BOBOT_ASESMEN: bobotAsesmen,
    STATUS: status,
    CREATED_AT: nowIso()
  }]);

  writeAuditLog(auth.userId, 'CREATE_PENUGASAN', 'Subjects', 'PENUGASAN_GURU', newId, null, { guruId, mapelId, kelasId, kkm }, 'Admin menambahkan penugasan guru');
  return { message: 'Penugasan mengajar berhasil disimpan.', data: { penugasanId: newId } };
}

/**
 * Action: subject.listMyPenugasan
 * Mengembalikan daftar penugasan/kelas aktif milik Guru atau Siswa yang sedang login
 */
function handleSubjectListMyPenugasan(auth) {
  assertRole(auth, ['Admin', 'Guru', 'Siswa']);

  const mapelMap = getTableIndex(SHEETS.MAPEL, 'MAPEL_ID');
  const kelasMap = getTableIndex(SHEETS.KELAS, 'KELAS_ID');
  const guruMap = getTableIndex(SHEETS.GURU, 'GURU_ID');
  const userMap = getTableIndex(SHEETS.USERS, 'USER_ID');
  const allPenugasan = getTableRows(SHEETS.PENUGASAN_GURU).filter(p => p.STATUS === 'Aktif');

  let filtered = allPenugasan;

  if (auth.role === 'Guru') {
    const guruByUser = getTableIndex(SHEETS.GURU, 'USER_ID');
    const meGuru = guruByUser.get(auth.userId);
    filtered = meGuru ? allPenugasan.filter(p => p.GURU_ID === meGuru.GURU_ID) : [];
  } else if (auth.role === 'Siswa') {
    const siswaByUser = getTableIndex(SHEETS.SISWA, 'USER_ID');
    const meSiswa = siswaByUser.get(auth.userId);
    if (!meSiswa) {
      filtered = [];
    } else {
      const myActiveKelasIds = new Set(
        getTableRows(SHEETS.ANGGOTA_KELAS)
          .filter(a => a.SISWA_ID === meSiswa.SISWA_ID && a.STATUS_KEANGGOTAAN === 'Aktif')
          .map(a => a.KELAS_ID)
      );
      filtered = allPenugasan.filter(p => myActiveKelasIds.has(p.KELAS_ID));
    }
  }

  const enriched = filtered.map(p => {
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

  return {
    message: `Berhasil memuat ${enriched.length} penugasan pembelajaran.`,
    data: { penugasan: enriched }
  };
}