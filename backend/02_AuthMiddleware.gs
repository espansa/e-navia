/**
 * ============================================================================
 * E-NAVIA v2.0 - BACKEND MODULAR MONOLITH (GOOGLE APPS SCRIPT)
 * File: 02_AuthMiddleware.gs
 * Fungsi: Hashing sandi (HMAC-SHA256 + Salt 1.000 iterasi), Token Sesi 8 jam,
 *         Validasi RBAC, Pencabutan Sesi (TOKEN_VERSION), dan Lockout 5x/15m.
 * ============================================================================
 */

/**
 * Menghasilkan Salt acak 32 karakter
 */
function generateSalt() {
  return Utilities.getUuid().replace(/-/g, '');
}

/**
 * Hashing sandi berlapis 1.000 iterasi menggunakan HMAC-SHA256
 */
function hashPasswordWithSalt(plainPassword, salt) {
  const key = String(salt);
  let digest = key + ':' + String(plainPassword);
  for (let i = 0; i < APP_CONFIG.HASH_ITERATIONS; i++) {
    const sigBytes = Utilities.computeHmacSha256Signature(digest, key);
    digest = Utilities.base64Encode(sigBytes);
  }
  return digest;
}

/**
 * Verifikasi sandi dengan perbandingan konstan terhadap panjang string
 */
function verifyPassword(plainPassword, salt, storedHash) {
  if (!plainPassword || !salt || !storedHash) return false;
  const computed = hashPasswordWithSalt(plainPassword, salt);
  if (computed.length !== storedHash.length) return false;

  let diff = 0;
  for (let i = 0; i < computed.length; i++) {
    diff |= computed.charCodeAt(i) ^ storedHash.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Helper Base64Url Encode / Decode untuk Token Sesi
 */
function base64UrlEncode(str) {
  const bytes = Utilities.newBlob(str).getBytes();
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
}

function base64UrlDecode(b64) {
  const padded = b64 + '==='.slice((b64.length + 3) % 4);
  const bytes = Utilities.base64DecodeWebSafe(padded);
  return Utilities.newBlob(bytes).getDataAsString();
}

/**
 * Membuat Token Sesi Stateless bertanda tangan HMAC-SHA256 (Masa aktif 8 jam)
 */
function generateSessionToken(userRow, roleName) {
  const env = getEnvConfig();
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + APP_CONFIG.SESSION_TTL_SECONDS;

  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'ENAVIA' }));
  const payload = base64UrlEncode(JSON.stringify({
    uid: userRow.USER_ID,
    usr: userRow.USERNAME,
    name: userRow.NAMA_LENGKAP,
    role: roleName,
    ver: Number(userRow.TOKEN_VERSION || 1),
    iat: iat,
    exp: exp
  }));

  const signingInput = header + '.' + payload;
  const sigBytes = Utilities.computeHmacSha256Signature(signingInput, env.HMAC_SECRET);
  const signature = Utilities.base64EncodeWebSafe(sigBytes).replace(/=+$/, '');

  return signingInput + '.' + signature;
}

/**
 * Middleware pemeriksaan autentikasi & RBAC (O(1) dengan CacheService)
 */
function requireAuth(token, allowedRoles) {
  if (!token) {
    throw new AppError(ERR_CODE.AUTH_UNAUTHORIZED, 'Sesi tidak ditemukan. Silakan masuk kembali.');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new AppError(ERR_CODE.AUTH_UNAUTHORIZED, 'Format token sesi tidak valid.');
  }

  const env = getEnvConfig();
  const signingInput = parts[0] + '.' + parts[1];
  const expectedSigBytes = Utilities.computeHmacSha256Signature(signingInput, env.HMAC_SECRET);
  const expectedSig = Utilities.base64EncodeWebSafe(expectedSigBytes).replace(/=+$/, '');

  if (parts[2] !== expectedSig) {
    throw new AppError(ERR_CODE.AUTH_UNAUTHORIZED, 'Tanda tangan token tidak sah.');
  }

  let claims;
  try {
    claims = JSON.parse(base64UrlDecode(parts[1]));
  } catch (e) {
    throw new AppError(ERR_CODE.AUTH_UNAUTHORIZED, 'Payload token rusak.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!claims.exp || nowSec > claims.exp) {
    throw new AppError(ERR_CODE.AUTH_UNAUTHORIZED, 'Sesi Anda telah berakhir. Silakan login kembali.');
  }

  // Validasi TOKEN_VERSION & STATUS user (menggunakan CacheService TTL 5 menit)
  const cacheKey = 'TVER_' + claims.uid;
  let userMeta = getCachedData(cacheKey);
  if (!userMeta) {
    const userMap = getTableIndex(SHEETS.USERS, 'USER_ID');
    const u = userMap.get(claims.uid);
    if (!u || u.DELETED_AT) {
      throw new AppError(ERR_CODE.AUTH_UNAUTHORIZED, 'Akun pengguna tidak ditemukan.');
    }
    userMeta = {
      status: u.STATUS,
      ver: Number(u.TOKEN_VERSION || 1),
      wajibGantiSandi: String(u.WAJIB_GANTI_SANDI).toUpperCase() === 'TRUE'
    };
    setCachedData(cacheKey, userMeta, APP_CONFIG.CACHE_TTL_TOKEN_VER);
  }

  if (userMeta.status !== 'Aktif') {
    throw new AppError(ERR_CODE.AUTH_UNAUTHORIZED, 'Akun Anda berstatus nonaktif. Hubungi Administrator.');
  }

  if (Number(claims.ver) !== Number(userMeta.ver)) {
    throw new AppError(ERR_CODE.AUTH_UNAUTHORIZED, 'Sesi telah dicabut. Silakan masuk kembali.');
  }

  // Pemeriksaan RBAC jika parameter allowedRoles diberikan
  if (Array.isArray(allowedRoles) && allowedRoles.length > 0) {
    if (!allowedRoles.includes(claims.role)) {
      throw new AppError(
        ERR_CODE.AUTH_FORBIDDEN,
        `Akses ditolak. Fitur ini khusus untuk peran: ${allowedRoles.join(', ')}.`
      );
    }
  }

  return {
    userId: claims.uid,
    username: claims.usr,
    nama: claims.name,
    role: claims.role,
    tokenVersion: claims.ver,
    wajibGantiSandi: userMeta.wajibGantiSandi
  };
}

/**
 * Handler Login: Validasi kredensial, Lockout 5x gagal -> kunci 15 menit,
 * pencatatan Audit Log, dan penerbitan token sesi.
 */
function handleAuthLogin(payload) {
  const identifier = String(payload.username || payload.identifier || '').trim().toLowerCase();
  const password = String(payload.password || '');

  if (!identifier || !password) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Username/NIP/NIS dan kata sandi wajib diisi.');
  }

  const users = getTableRows(SHEETS.USERS);
  const user = users.find(u =>
    !u.DELETED_AT && (
      String(u.USERNAME || '').trim().toLowerCase() === identifier ||
      String(u.EMAIL || '').trim().toLowerCase() === identifier
    )
  );

  if (!user) {
    throw new AppError(ERR_CODE.AUTH_UNAUTHORIZED, 'Username atau kata sandi salah.');
  }

  if (user.STATUS !== 'Aktif') {
    throw new AppError(ERR_CODE.AUTH_FORBIDDEN, 'Akun Anda tidak aktif. Silakan hubungi Administrator.');
  }

  // Cek apakah akun sedang terkunci (Lockout 15 menit)
  const nowMs = Date.now();
  let failedCount = Number(user.FAILED_LOGIN_COUNT || 0);
  if (user.LOCKED_UNTIL) {
    const lockUntilMs = new Date(user.LOCKED_UNTIL).getTime();
    if (!isNaN(lockUntilMs) && nowMs < lockUntilMs) {
      const sisaMenit = Math.ceil((lockUntilMs - nowMs) / 60000);
      throw new AppError(
        ERR_CODE.AUTH_LOCKED,
        `Akun dikunci sementara akibat terlalu banyak percobaan gagal. Coba lagi dalam ${sisaMenit} menit atau hubungi Admin.`
      );
    } else {
      // Masa lockout sudah berakhir -> reset penghitung
      failedCount = 0;
    }
  }

  // Verifikasi Password Hash + Salt
  const isValid = verifyPassword(password, user.PASSWORD_SALT, user.PASSWORD_HASH);
  if (!isValid) {
    const newFailedCount = failedCount + 1;
    const patch = {
      FAILED_LOGIN_COUNT: newFailedCount,
      UPDATED_AT: nowIso()
    };

    if (newFailedCount >= APP_CONFIG.LOCKOUT_MAX_ATTEMPTS) {
      const lockExpiry = new Date(nowMs + APP_CONFIG.LOCKOUT_DURATION_MINUTES * 60000);
      patch.LOCKED_UNTIL = Utilities.formatDate(lockExpiry, APP_CONFIG.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
      updateRowById(SHEETS.USERS, 'USER_ID', user.USER_ID, patch);
      writeAuditLog(
        user.USER_ID, 'ACCOUNT_LOCKED', 'Identity', 'USERS', user.USER_ID,
        null, { failedCount: newFailedCount }, 'Akun terkunci 15 menit akibat 5x salah sandi'
      );
      throw new AppError(
        ERR_CODE.AUTH_LOCKED,
        `Kata sandi salah 5 kali. Akun dikunci sementara selama ${APP_CONFIG.LOCKOUT_DURATION_MINUTES} menit.`
      );
    }

    updateRowById(SHEETS.USERS, 'USER_ID', user.USER_ID, patch);
    writeAuditLog(
      user.USER_ID, 'LOGIN_FAILED', 'Identity', 'USERS', user.USER_ID,
      null, { failedCount: newFailedCount }, 'Percobaan login dengan sandi salah'
    );
    const sisaPercobaan = APP_CONFIG.LOCKOUT_MAX_ATTEMPTS - newFailedCount;
    throw new AppError(
      ERR_CODE.AUTH_UNAUTHORIZED,
      `Username atau kata sandi salah. Sisa percobaan: ${sisaPercobaan} kali.`
    );
  }

  // Ambil Role aktif pengguna dari USER_ROLES & ROLES
  const userRoles = getTableRows(SHEETS.USER_ROLES).filter(
    ur => ur.USER_ID === user.USER_ID && ur.STATUS === 'Aktif'
  );
  const roleMap = getTableIndex(SHEETS.ROLES, 'ROLE_ID');
  let activeRoleName = 'Siswa';
  if (userRoles.length > 0 && roleMap.has(userRoles[0].ROLE_ID)) {
    activeRoleName = roleMap.get(userRoles[0].ROLE_ID).NAMA_ROLE;
  }

  // Login sukses -> reset lockout & catat LAST_LOGIN_AT
  const loginTime = nowIso();
  updateRowById(SHEETS.USERS, 'USER_ID', user.USER_ID, {
    FAILED_LOGIN_COUNT: 0,
    LOCKED_UNTIL: '',
    LAST_LOGIN_AT: loginTime,
    UPDATED_AT: loginTime
  });

  const token = generateSessionToken(user, activeRoleName);
  clearCachedData('TVER_' + user.USER_ID);
  writeAuditLog(
    user.USER_ID, 'LOGIN_SUCCESS', 'Identity', 'USERS', user.USER_ID,
    null, { role: activeRoleName }, 'Login berhasil'
  );

  return {
    message: `Selamat datang, ${user.NAMA_LENGKAP}!`,
    data: {
      token: token,
      user: {
        userId: user.USER_ID,
        username: user.USERNAME,
        nama: user.NAMA_LENGKAP,
        email: user.EMAIL,
        role: activeRoleName,
        fotoUrl: user.FOTO_URL || '',
        wajibGantiSandi: String(user.WAJIB_GANTI_SANDI).toUpperCase() === 'TRUE'
      }
    }
  };
}

/**
 * Handler Logout: Mencabut seluruh token aktif milik pengguna via TOKEN_VERSION + 1
 */
function handleAuthLogout(auth) {
  const newVer = Number(auth.tokenVersion || 1) + 1;
  updateRowById(SHEETS.USERS, 'USER_ID', auth.userId, {
    TOKEN_VERSION: newVer,
    UPDATED_AT: nowIso()
  });
  clearCachedData('TVER_' + auth.userId);
  writeAuditLog(auth.userId, 'LOGOUT', 'Identity', 'USERS', auth.userId, null, null, 'Pengguna keluar dari sesi');
  return { message: 'Berhasil keluar dari aplikasi.', data: { loggedOut: true } };
}

/**
 * Handler Ubah Kata Sandi Mandiri (termasuk Wajib Ganti Sandi saat login pertama)
 */
function handleChangePassword(auth, payload) {
  const oldPassword = String(payload.oldPassword || '');
  const newPassword = String(payload.newPassword || '');

  if (newPassword.length < 6) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Kata sandi baru minimal harus 6 karakter.');
  }

  const userMap = getTableIndex(SHEETS.USERS, 'USER_ID');
  const user = userMap.get(auth.userId);
  if (!user) {
    throw new AppError(ERR_CODE.NOT_FOUND, 'Data akun tidak ditemukan.');
  }

  if (!verifyPassword(oldPassword, user.PASSWORD_SALT, user.PASSWORD_HASH)) {
    throw new AppError(ERR_CODE.VALIDATION_ERROR, 'Kata sandi lama tidak sesuai.');
  }

  const newSalt = generateSalt();
  const newHash = hashPasswordWithSalt(newPassword, newSalt);
  const newVer = Number(user.TOKEN_VERSION || 1) + 1;

  updateRowById(SHEETS.USERS, 'USER_ID', auth.userId, {
    PASSWORD_SALT: newSalt,
    PASSWORD_HASH: newHash,
    TOKEN_VERSION: newVer,
    WAJIB_GANTI_SANDI: 'FALSE',
    UPDATED_AT: nowIso()
  });

  clearCachedData('TVER_' + auth.userId);

  // Terbitkan token baru agar pengguna tidak terlempar ke halaman login
  const refreshedUser = Object.assign({}, user, { TOKEN_VERSION: newVer });
  const newToken = generateSessionToken(refreshedUser, auth.role);

  writeAuditLog(auth.userId, 'CHANGE_PASSWORD', 'Identity', 'USERS', auth.userId, null, null, 'Pengguna mengganti kata sandi');

  return {
    message: 'Kata sandi berhasil diperbarui.',
    data: { token: newToken, wajibGantiSandi: false }
  };
}