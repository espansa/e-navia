/**
 * ============================================================================
 * E-NAVIA v2.0 - SUPABASE POSTGRESQL ADAPTER
 * File: js/supabaseAdapter.js
 * Fungsi: Pengganti langsung callApi(action, payload) menggunakan Supabase
 *         PostgreSQL + pgcrypto RPC untuk seluruh endpoint Tahap 1-6.
 * ============================================================================
 */

const SUPABASE_CONFIG = {
  URL: 'https://dzpgbnlxlvzrzxxdtiim.supabase.co',
  ANON_KEY: 'sb_publishable_9_3PkaQr7lW-TdAldrL5TA_-NG6u39Z'
};

let _SB_CLIENT = null;

function isSupabaseConfigured() {
  return Boolean(
    typeof window !== 'undefined' &&
    window.supabase &&
    SUPABASE_CONFIG.URL &&
    SUPABASE_CONFIG.ANON_KEY
  );
}

function getSbClient() {
  if (!_SB_CLIENT) {
    if (!isSupabaseConfigured()) {
      throw new Error('SDK Supabase belum dimuat atau konfigurasi belum lengkap.');
    }
    _SB_CLIENT = window.supabase.createClient(SUPABASE_CONFIG.URL, SUPABASE_CONFIG.ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
  }
  return _SB_CLIENT;
}

class SbAppError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.code = code || 'SYS_500';
    this.details = details;
  }
}

function sbNowIso() {
  return new Date().toISOString();
}

function sbGenId(prefix) {
  const rand = Math.random().toString(36).substring(2, 10).toUpperCase();
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  return `${prefix}-${ts}${rand}`;
}

function toUpperKeys(row) {
  if (!row || typeof row !== 'object') return row;
  const out = {};
  Object.keys(row).forEach(k => { out[k.toUpperCase()] = row[k]; });
  return out;
}

function isAktif(val) {
  return String(val || '').trim().toLowerCase() === 'aktif';
}

async function sbSelect(table, opts = {}) {
  let q = getSbClient().from(table).select(opts.columns || '*');
  if (opts.eq) Object.entries(opts.eq).forEach(([k, v]) => { q = q.eq(k, v); });
  if (opts.order) q = q.order(opts.order, { ascending: opts.asc !== false });
  const { data, error } = await q;
  if (error) throw new SbAppError('SYS_500', `Database error (${table}): ${error.message}`);
  return data || [];
}

async function sbInsert(table, rows) {
  const arr = Array.isArray(rows) ? rows : [rows];
  if (arr.length === 0) return [];
  const { data, error } = await getSbClient().from(table).insert(arr).select();
  if (error) throw new SbAppError('SYS_500', `Insert error (${table}): ${error.message}`);
  return data || [];
}

async function sbUpdate(table, pkCol, pkVal, patch) {
  const { data, error } = await getSbClient().from(table).update(patch).eq(pkCol, pkVal).select();
  if (error) throw new SbAppError('SYS_500', `Update error (${table}): ${error.message}`);
  return (data && data[0]) || null;
}

async function sbWriteAudit(userId, aksi, modul, refJenis, refId, keterangan) {
  try {
    await sbInsert('audit_log', {
      log_id: sbGenId('LOG'),
      user_id: userId || 'SYSTEM',
      aksi: aksi,
      modul: modul || '',
      referensi_jenis: refJenis || '',
      referensi_id: refId || '',
      keterangan: keterangan || '',
      created_at: sbNowIso()
    });
  } catch (e) {}
}

function sbDecodeToken(token) {
  const cleanToken = String(token || '').replace(/\s+/g, '');
  if (!cleanToken || !cleanToken.startsWith('SB.')) {
    throw new SbAppError('AUTH_401', 'Sesi tidak ditemukan atau bukan sesi Supabase. Silakan masuk kembali.');
  }
  try {
    const b64 = cleanToken.slice(3);
    const json = decodeURIComponent(escape(atob(b64)));
    const claims = JSON.parse(json);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!claims.exp || nowSec > claims.exp) {
      throw new SbAppError('AUTH_401', 'Sesi Anda telah berakhir. Silakan login kembali.');
    }
    return claims;
  } catch (e) {
    if (e instanceof SbAppError) throw e;
    throw new SbAppError('AUTH_401', 'Format token sesi tidak valid.');
  }
}

async function sbRequireAuth(allowedRoles) {
  const token = (typeof STORE !== 'undefined' && STORE.token) || localStorage.getItem('ENAVIA_TOKEN') || '';
  const claims = sbDecodeToken(token);

  const users = await sbSelect('users', {
    columns: 'user_id,username,nama_lengkap,email,status,token_version,wajib_ganti_sandi,deleted_at',
    eq: { user_id: claims.uid }
  });
  const u = users[0];
  if (!u || u.deleted_at) throw new SbAppError('AUTH_401', 'Akun pengguna tidak ditemukan.');
  if (!isAktif(u.status)) throw new SbAppError('AUTH_401', 'Akun Anda berstatus nonaktif.');
  if (Number(claims.ver) !== Number(u.token_version || 1)) {
    throw new SbAppError('AUTH_401', 'Sesi telah dicabut. Silakan masuk kembali.');
  }

  if (Array.isArray(allowedRoles) && allowedRoles.length > 0 && !allowedRoles.includes(claims.role)) {
    throw new SbAppError('AUTH_403', `Akses ditolak. Fitur ini khusus untuk peran: ${allowedRoles.join(', ')}.`);
  }

  return {
    userId: u.user_id,
    username: u.username,
    nama: u.nama_lengkap,
    email: u.email || '',
    role: claims.role,
    tokenVersion: Number(u.token_version || 1),
    wajibGantiSandi: String(u.wajib_ganti_sandi).toUpperCase() === 'TRUE'
  };
}

async function sbResolveContext(auth) {
  const ctx = { userId: auth.userId, role: auth.role, guruId: null, siswaId: null, activeKelasIds: new Set() };
  if (auth.role === 'Guru') {
    const g = (await sbSelect('guru', { eq: { user_id: auth.userId } }))[0];
    if (g) ctx.guruId = g.guru_id;
  } else if (auth.role === 'Siswa') {
    const s = (await sbSelect('siswa', { eq: { user_id: auth.userId } }))[0];
    if (s) {
      ctx.siswaId = s.siswa_id;
      const ak = await sbSelect('anggota_kelas', { eq: { siswa_id: s.siswa_id } });
      ak.filter(a => isAktif(a.status_keanggotaan)).forEach(a => ctx.activeKelasIds.add(a.kelas_id));
    }
  }
  return ctx;
}

async function sbAssertPenugasanAccess(auth, penugasanId, mode) {
  if (!penugasanId) throw new SbAppError('VAL_400', 'ID Penugasan wajib disertakan.');
  const p = (await sbSelect('penugasan_guru', { eq: { penugasan_id: penugasanId } }))[0];
  if (!p || !isAktif(p.status)) throw new SbAppError('RES_404', 'Data penugasan pembelajaran tidak ditemukan.');
  const ctx = await sbResolveContext(auth);
  if (auth.role === 'Admin') return { penugasan: p, ctx };
  if (auth.role === 'Guru') {
    if (!ctx.guruId || p.guru_id !== ctx.guruId) throw new SbAppError('AUTH_403', 'Anda tidak memiliki akses ke kelas/mata pelajaran ini.');
    return { penugasan: p, ctx };
  }
  if (auth.role === 'Siswa') {
    if (mode === 'write') throw new SbAppError('AUTH_403', 'Siswa tidak diizinkan mengubah konten guru.');
    if (!ctx.siswaId || !ctx.activeKelasIds.has(p.kelas_id)) throw new SbAppError('AUTH_403', 'Anda tidak terdaftar di kelas pada mapel ini.');
    return { penugasan: p, ctx };
  }
  throw new SbAppError('AUTH_403', 'Peran tidak dikenali.');
}

async function sbGetActiveStudentsInClass(kelasId) {
  const [anggota, siswaAll, usersAll] = await Promise.all([
    sbSelect('anggota_kelas', { eq: { kelas_id: kelasId } }),
    sbSelect('siswa'),
    sbSelect('users', { columns: 'user_id,nama_lengkap,status,deleted_at' })
  ]);
  const sMap = new Map(siswaAll.map(s => [s.siswa_id, s]));
  const uMap = new Map(usersAll.map(u => [u.user_id, u]));
  const res = [];
  anggota.filter(a => isAktif(a.status_keanggotaan)).forEach(a => {
    const s = sMap.get(a.siswa_id);
    if (!s || !isAktif(s.status)) return;
    const u = uMap.get(s.user_id);
    if (!u || u.deleted_at || !isAktif(u.status)) return;
    res.push({ siswaId: s.siswa_id, userId: u.user_id, nis: s.nis, namaLengkap: u.nama_lengkap, jenisKelamin: s.jenis_kelamin || '' });
  });
  return res.sort((a, b) => a.namaLengkap.localeCompare(b.namaLengkap));
}

async function sbNotifyClass(kelasId, judul, pesan, jenis, refJenis, refId) {
  try {
    const students = await sbGetActiveStudentsInClass(kelasId);
    if (students.length === 0) return;
    const ts = sbNowIso();
    await sbInsert('notifikasi', students.map(s => ({
      notifikasi_id: sbGenId('NTF'),
      user_id: s.userId,
      judul,
      pesan,
      jenis: jenis || 'INFO',
      referensi_jenis: refJenis || '',
      referensi_id: refId || '',
      status_baca: 'BELUM_DIBACA',
      dibaca_at: '',
      created_at: ts
    })));
  } catch (e) {}
}

async function sbEnrichPenugasan(rows) {
  const [mapelAll, kelasAll, guruAll, usersAll] = await Promise.all([
    sbSelect('mapel'),
    sbSelect('kelas'),
    sbSelect('guru'),
    sbSelect('users', { columns: 'user_id,nama_lengkap' })
  ]);
  const mMap = new Map(mapelAll.map(m => [m.mapel_id, m]));
  const kMap = new Map(kelasAll.map(k => [k.kelas_id, k]));
  const gMap = new Map(guruAll.map(g => [g.guru_id, g]));
  const uMap = new Map(usersAll.map(u => [u.user_id, u]));

  return rows.map(p => {
    const m = mMap.get(p.mapel_id);
    const k = kMap.get(p.kelas_id);
    const g = gMap.get(p.guru_id);
    const gu = g ? uMap.get(g.user_id) : null;
    return {
      penugasanId: p.penugasan_id,
      guruId: p.guru_id,
      namaGuru: gu ? gu.nama_lengkap : '-',
      mapelId: p.mapel_id,
      kodeMapel: m ? m.kode_mapel : '-',
      namaMapel: m ? m.nama_mapel : '-',
      kelasId: p.kelas_id,
      namaKelas: k ? k.nama_kelas : '-',
      tingkat: k ? k.tingkat : '-',
      kkm: Number(p.kkm || 75),
      bobotPresensi: Number(p.bobot_presensi || 10),
      bobotTugas: Number(p.bobot_tugas || 40),
      bobotAsesmen: Number(p.bobot_asesmen || 50)
    };
  });
}

async function sbComputeGradebookRows(p) {
  const [students, sessions, presenceAll, tugasAll, asesmenAll, nilaiAll] = await Promise.all([
    sbGetActiveStudentsInClass(p.kelas_id),
    sbSelect('sesi_pembelajaran', { eq: { penugasan_id: p.penugasan_id } }),
    sbSelect('presensi_siswa'),
    sbSelect('tugas', { eq: { penugasan_id: p.penugasan_id } }),
    sbSelect('asesmen', { eq: { penugasan_id: p.penugasan_id } }),
    sbSelect('nilai', { eq: { penugasan_id: p.penugasan_id } })
  ]);
  const bp = Number(p.bobot_presensi || 10);
  const bt = Number(p.bobot_tugas || 40);
  const ba = Number(p.bobot_asesmen || 50);
  const kkm = Number(p.kkm || 75);

  const sesIds = new Set(sessions.map(s => s.sesi_id));
  const presFiltered = presenceAll.filter(pr => sesIds.has(pr.sesi_id));
  const tugasIds = new Set(tugasAll.filter(t => !t.deleted_at && t.status === 'Published').map(t => t.tugas_id));
  const asmIds = new Set(asesmenAll.filter(a => !a.deleted_at && a.status === 'Published').map(a => a.asesmen_id));

  return students.map(st => {
    const myPres = presFiltered.filter(pr => pr.siswa_id === st.siswaId);
    const hadir = myPres.filter(pr => pr.status_hadir === 'H').length;
    const nilaiPresensi = myPres.length > 0 ? Math.round((hadir / myPres.length) * 100) : 100;

    const myTgs = nilaiAll.filter(n => n.siswa_id === st.siswaId && n.sumber_jenis === 'TUGAS' && tugasIds.has(n.sumber_id));
    const nilaiTugas = myTgs.length > 0 ? Math.round(myTgs.reduce((a, n) => a + Number(n.nilai_angka || 0), 0) / myTgs.length) : 0;

    const myAsm = nilaiAll.filter(n => n.siswa_id === st.siswaId && n.sumber_jenis === 'ASESMEN' && asmIds.has(n.sumber_id));
    const nilaiAsesmen = myAsm.length > 0 ? Math.round(myAsm.reduce((a, n) => a + Number(n.nilai_angka || 0), 0) / myAsm.length) : 0;

    const nilaiAkhir = Math.round((nilaiPresensi * bp + nilaiTugas * bt + nilaiAsesmen * ba) / 100);
    const saved = nilaiAll.find(n => n.siswa_id === st.siswaId && n.sumber_jenis === 'NILAI_AKHIR' && n.sumber_id === p.penugasan_id);

    return {
      siswaId: st.siswaId,
      userId: st.userId,
      nis: st.nis,
      namaLengkap: st.namaLengkap,
      nilaiPresensi,
      nilaiTugas,
      jumlahTugasDinilai: myTgs.length,
      totalTugas: tugasIds.size,
      nilaiAsesmen,
      jumlahAsesmenDinilai: myAsm.length,
      totalAsesmen: asmIds.size,
      nilaiAkhir,
      tuntas: nilaiAkhir >= kkm,
      statusPublikasi: saved ? saved.status_publikasi : 'DRAFT',
      publishedAt: saved ? (saved.published_at || '') : ''
    };
  });
}

/**
 * Titik masuk utama Supabase Adapter (pengganti doPost Apps Script)
 */
async function callApiSupabase(action, payload = {}) {
  const startMs = Date.now();
  const sb = getSbClient();

  try {
    let result;

    if (action === 'system.ping') {
      result = { message: 'Pong (Supabase)!', data: { version: '2.0.0-supabase', time: sbNowIso() } };
    } else if (action === 'auth.login') {
      const { data, error } = await sb.rpc('enavia_login', {
        p_identifier: String(payload.username || payload.identifier || ''),
        p_password: String(payload.password || '')
      });
      if (error) throw new SbAppError('SYS_500', error.message);
      return {
        ...data,
        meta: { serverTime: sbNowIso(), executionMs: Date.now() - startMs }
      };
    } else {
      const auth = await sbRequireAuth();
      result = await sbDispatchAction(action, auth, payload);
    }

    return {
      success: true,
      code: 'OK_200',
      message: result.message || 'Permintaan berhasil diproses.',
      data: result.data !== undefined ? result.data : result,
      meta: { serverTime: sbNowIso(), executionMs: Date.now() - startMs }
    };
  } catch (err) {
    const code = err instanceof SbAppError ? err.code : 'SYS_500';
    if (code === 'AUTH_401' && action !== 'auth.login') {
      if (typeof clearSession === 'function') clearSession();
      if (typeof showToast === 'function') showToast(err.message, 'error');
      if (typeof showLoginScreen === 'function') showLoginScreen();
    }
    return {
      success: false,
      code,
      message: err.message || 'Terjadi kesalahan pada server Supabase.',
      data: null,
      meta: { serverTime: sbNowIso(), executionMs: Date.now() - startMs }
    };
  }
}

async function sbDispatchAction(action, auth, payload) {
  const sb = getSbClient();
  const ts = sbNowIso();

  switch (action) {
    // --- AUTH & BOOTSTRAP ---
    case 'auth.me':
      return { data: auth };

    case 'auth.logout':
      await sbUpdate('users', 'user_id', auth.userId, { token_version: auth.tokenVersion + 1, updated_at: ts });
      await sbWriteAudit(auth.userId, 'LOGOUT', 'Identity', 'USERS', auth.userId, 'Pengguna keluar dari sesi');
      return { message: 'Berhasil keluar dari aplikasi.', data: { loggedOut: true } };

    case 'auth.changePassword': {
      const { data, error } = await sb.rpc('enavia_change_password', {
        p_user_id: auth.userId,
        p_old_password: String(payload.oldPassword || ''),
        p_new_password: String(payload.newPassword || '')
      });
      if (error) throw new SbAppError('SYS_500', error.message);
      if (!data.success) throw new SbAppError(data.code || 'VAL_400', data.message);
      return data;
    }

    case 'app.bootstrap': {
      const [tapelAll, semAll, notifs] = await Promise.all([
        sbSelect('tahun_ajaran'),
        sbSelect('semester'),
        sbSelect('notifikasi', { eq: { user_id: auth.userId } })
      ]);
      const activeTapel = tapelAll.find(t => t.status === 'Aktif');
      const activeSemester = semAll.find(s => s.status === 'Aktif');
      const unread = notifs.filter(n => String(n.status_baca).toUpperCase() !== 'DIBACA');
      return {
        message: 'Data bootstrap berhasil dimuat.',
        data: {
          user: auth,
          activeTapel: activeTapel ? toUpperKeys(activeTapel) : null,
          activeSemester: activeSemester ? toUpperKeys(activeSemester) : null,
          unreadNotificationCount: unread.length,
          recentNotifications: unread.slice(-10).reverse()
        }
      };
    }

    // --- ADMIN DASHBOARD & USERS (TAHAP 2) ---
    case 'admin.getDashboardSummary': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      const [users, userRoles, roles, kelas, mapel, materi, tugas, asesmen, audits] = await Promise.all([
        sbSelect('users', { columns: 'user_id,nama_lengkap,status,locked_until,deleted_at' }),
        sbSelect('user_roles', { eq: { status: 'Aktif' } }),
        sbSelect('roles'),
        sbSelect('kelas', { eq: { status: 'Aktif' } }),
        sbSelect('mapel', { eq: { status: 'Aktif' } }),
        sbSelect('materi', { columns: 'materi_id,deleted_at' }),
        sbSelect('tugas', { columns: 'tugas_id,deleted_at' }),
        sbSelect('asesmen', { columns: 'asesmen_id,deleted_at' }),
        sbSelect('audit_log')
      ]);
      const activeUsers = users.filter(u => !u.deleted_at);
      const rMap = new Map(roles.map(r => [r.role_id, r.nama_role]));
      const urMap = new Map(userRoles.map(ur => [ur.user_id, rMap.get(ur.role_id) || 'Siswa']));
      const uNameMap = new Map(activeUsers.map(u => [u.user_id, u.nama_lengkap]));
      let totalAdmin = 0, totalGuru = 0, totalSiswa = 0, totalTerkunci = 0;
      const nowMs = Date.now();
      activeUsers.forEach(u => {
        const role = urMap.get(u.user_id) || 'Siswa';
        if (u.status === 'Aktif') {
          if (role === 'Admin') totalAdmin++;
          else if (role === 'Guru') totalGuru++;
          else totalSiswa++;
        }
        if (u.locked_until && new Date(u.locked_until).getTime() > nowMs) totalTerkunci++;
      });
      return {
        message: 'Ringkasan dashboard berhasil dimuat.',
        data: {
          stats: {
            totalSiswa, totalGuru, totalAdmin, totalPengguna: activeUsers.length, totalTerkunci,
            totalKelas: kelas.length, totalMapel: mapel.length,
            totalMateri: materi.filter(m => !m.deleted_at).length,
            totalTugas: tugas.filter(t => !t.deleted_at).length,
            totalAsesmen: asesmen.filter(a => !a.deleted_at).length
          },
          recentAudit: audits.slice(-10).reverse().map(l => ({
            logId: l.log_id, userId: l.user_id, namaUser: uNameMap.get(l.user_id) || l.user_id,
            aksi: l.aksi, modul: l.modul, keterangan: l.keterangan, createdAt: l.created_at
          }))
        }
      };
    }

    case 'users.list': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      const [users, userRoles, roles, siswaAll, guruAll, anggota, kelas] = await Promise.all([
        sbSelect('users', { columns: 'user_id,username,nama_lengkap,email,status,failed_login_count,locked_until,wajib_ganti_sandi,last_login_at,created_at,deleted_at' }),
        sbSelect('user_roles', { eq: { status: 'Aktif' } }),
        sbSelect('roles'),
        sbSelect('siswa'),
        sbSelect('guru'),
        sbSelect('anggota_kelas', { eq: { status_keanggotaan: 'Aktif' } }),
        sbSelect('kelas')
      ]);
      const rMap = new Map(roles.map(r => [r.role_id, r.nama_role]));
      const roleByUser = new Map(userRoles.map(ur => [ur.user_id, rMap.get(ur.role_id) || 'Siswa']));
      const sByUser = new Map(siswaAll.map(s => [s.user_id, s]));
      const gByUser = new Map(guruAll.map(g => [g.user_id, g]));
      const kMap = new Map(kelas.map(k => [k.kelas_id, k.nama_kelas]));
      const kBySiswa = new Map(anggota.map(a => [a.siswa_id, kMap.get(a.kelas_id) || '-']));
      const nowMs = Date.now();

      const list = users.filter(u => !u.deleted_at).reverse().map(u => {
        const s = sByUser.get(u.user_id);
        const g = gByUser.get(u.user_id);
        const isLocked = Boolean(u.locked_until && new Date(u.locked_until).getTime() > nowMs);
        return {
          userId: u.user_id, username: u.username, namaLengkap: u.nama_lengkap, email: u.email || '',
          role: roleByUser.get(u.user_id) || 'Siswa', status: u.status, isLocked,
          lockedUntil: isLocked ? u.locked_until : '', failedLoginCount: Number(u.failed_login_count || 0),
          wajibGantiSandi: String(u.wajib_ganti_sandi).toUpperCase() === 'TRUE',
          lastLoginAt: u.last_login_at || '', createdAt: u.created_at || '',
          nis: s ? s.nis : '', nisn: s ? s.nisn : '', jenisKelamin: s ? s.jenis_kelamin : '',
          kelasNama: s ? (kBySiswa.get(s.siswa_id) || '-') : '-',
          nip: g ? g.nip : '', noHp: g ? g.no_hp : ''
        };
      });
      return { message: `Berhasil memuat ${list.length} data pengguna.`, data: { users: list, total: list.length } };
    }

    case 'users.save': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      const userId = String(payload.userId || '').trim();
      const username = String(payload.username || '').trim();
      const namaLengkap = String(payload.namaLengkap || '').trim();
      const roleName = String(payload.role || 'Siswa').trim();
      const plainPassword = String(payload.password || '').trim();
      if (!username || !namaLengkap) throw new SbAppError('VAL_400', 'Username dan Nama Lengkap wajib diisi.');

      const roles = await sbSelect('roles', { eq: { nama_role: roleName, status: 'Aktif' } });
      if (roles.length === 0) throw new SbAppError('VAL_400', `Peran "${roleName}" tidak valid.`);

      if (userId) {
        const patch = { username, nama_lengkap: namaLengkap, email: String(payload.email || '').trim(), updated_at: ts };
        if (plainPassword) {
          const { data: hash } = await sb.rpc('enavia_hash_password', { plain_password: plainPassword });
          patch.password_hash = hash;
          patch.wajib_ganti_sandi = 'TRUE';
        }
        await sbUpdate('users', 'user_id', userId, patch);
        if (roleName === 'Siswa') {
          const s = (await sbSelect('siswa', { eq: { user_id: userId } }))[0];
          if (s) await sbUpdate('siswa', 'siswa_id', s.siswa_id, { nis: String(payload.nis || username), nisn: String(payload.nisn || ''), jenis_kelamin: String(payload.jenisKelamin || ''), updated_at: ts });
        } else if (roleName === 'Guru') {
          const g = (await sbSelect('guru', { eq: { user_id: userId } }))[0];
          if (g) await sbUpdate('guru', 'guru_id', g.guru_id, { nip: String(payload.nip || username), no_hp: String(payload.noHp || ''), updated_at: ts });
        }
        await sbWriteAudit(auth.userId, 'UPDATE_USER', 'Users', 'USERS', userId, `Admin memperbarui ${namaLengkap}`);
        return { message: `Data pengguna "${namaLengkap}" berhasil diperbarui.`, data: { userId } };
      }

      const finalPass = plainPassword || '123456';
      const { data: hash } = await sb.rpc('enavia_hash_password', { plain_password: finalPass });
      const newUserId = sbGenId('USR');
      await sbInsert('users', {
        user_id: newUserId, username, email: String(payload.email || `${username}@smpn1panawangan.sch.id`),
        password_hash: hash, password_salt: '', nama_lengkap: namaLengkap, status: 'Aktif',
        failed_login_count: 0, token_version: 1, wajib_ganti_sandi: 'TRUE', created_at: ts, updated_at: ts
      });
      await sbInsert('user_roles', { user_role_id: sbGenId('URL'), user_id: newUserId, role_id: roles[0].role_id, status: 'Aktif', assigned_at: ts, assigned_by_user_id: auth.userId });
      if (roleName === 'Siswa') {
        await sbInsert('siswa', { siswa_id: sbGenId('SIS'), user_id: newUserId, nis: String(payload.nis || username), nisn: String(payload.nisn || ''), jenis_kelamin: String(payload.jenisKelamin || ''), status: 'Aktif', created_at: ts, updated_at: ts });
      } else if (roleName === 'Guru') {
        await sbInsert('guru', { guru_id: sbGenId('GRU'), user_id: newUserId, nip: String(payload.nip || username), no_hp: String(payload.noHp || ''), status: 'Aktif', created_at: ts, updated_at: ts });
      }
      await sbWriteAudit(auth.userId, 'CREATE_USER', 'Users', 'USERS', newUserId, `Admin menambahkan ${namaLengkap}`);
      return { message: `Akun ${roleName} "${namaLengkap}" berhasil dibuat.`, data: { userId: newUserId } };
    }

    case 'users.importBatch': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      const targetRole = String(payload.role || 'Siswa').trim() === 'Guru' ? 'Guru' : 'Siswa';
      const rows = Array.isArray(payload.rows) ? payload.rows : [];
      if (rows.length === 0) throw new SbAppError('VAL_400', 'Data import kosong.');
      const existing = new Set((await sbSelect('users', { columns: 'username' })).map(u => String(u.username).toLowerCase()));
      const { data: defHash } = await sb.rpc('enavia_hash_password', { plain_password: '123456' });
      const newU = [], newUR = [], newProfiles = [];
      let skipped = 0;

      for (const r of rows) {
        const identifier = targetRole === 'Guru'
          ? String(r.nip || r.username || r.nis || '').trim()
          : String(r.nis || r.username || '').trim();
        const nama = String(r.namaLengkap || '').trim();
        if (!identifier || !nama || existing.has(identifier.toLowerCase())) { skipped++; continue; }
        existing.add(identifier.toLowerCase());
        const uid = sbGenId('USR');
        let passHash = defHash;
        if (r.password && String(r.password).length >= 6 && String(r.password) !== '123456') {
          const { data: h } = await sb.rpc('enavia_hash_password', { plain_password: String(r.password) });
          passHash = h;
        }
        newU.push({
          user_id: uid, username: identifier, email: r.email || `${identifier}@smpn1panawangan.sch.id`,
          password_hash: passHash, password_salt: '', nama_lengkap: nama, status: 'Aktif',
          failed_login_count: 0, token_version: 1, wajib_ganti_sandi: 'TRUE', created_at: ts, updated_at: ts
        });
        newUR.push({
          user_role_id: sbGenId('URL'), user_id: uid,
          role_id: targetRole === 'Guru' ? 'ROL-GURU' : 'ROL-SISWA',
          status: 'Aktif', assigned_at: ts, assigned_by_user_id: auth.userId
        });
        if (targetRole === 'Guru') {
          newProfiles.push({
            guru_id: sbGenId('GRU'), user_id: uid, nip: identifier,
            jenis_guru: String(r.jenisGuru || 'Guru Mapel').trim() || 'Guru Mapel',
            no_hp: String(r.noHp || '').trim(), status: 'Aktif', created_at: ts, updated_at: ts
          });
        } else {
          newProfiles.push({
            siswa_id: sbGenId('SIS'), user_id: uid, nis: identifier,
            nisn: String(r.nisn || ''), jenis_kelamin: String(r.jenisKelamin || ''),
            status: 'Aktif', created_at: ts, updated_at: ts
          });
        }
      }
      if (newU.length > 0) {
        await sbInsert('users', newU);
        await sbInsert('user_roles', newUR);
        await sbInsert(targetRole === 'Guru' ? 'guru' : 'siswa', newProfiles);
      }
      await sbWriteAudit(auth.userId, 'IMPORT_USERS_BATCH', 'Users', targetRole.toUpperCase(), 'BATCH', `Import massal ${newU.length} ${targetRole}`);
      return { message: `Berhasil mengimpor ${newU.length} ${targetRole.toLowerCase()} baru.${skipped > 0 ? ` (${skipped} dilewati)` : ''}`, data: { imported: newU.length, skipped } };
    }

    case 'users.toggleStatus': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      const u = (await sbSelect('users', { eq: { user_id: payload.userId } }))[0];
      if (!u) throw new SbAppError('RES_404', 'Pengguna tidak ditemukan.');
      const next = u.status === 'Aktif' ? 'Nonaktif' : 'Aktif';
      await sbUpdate('users', 'user_id', u.user_id, { status: next, token_version: Number(u.token_version || 1) + 1, updated_at: ts });
      return { message: `Status akun "${u.nama_lengkap}" diubah menjadi ${next}.`, data: { status: next } };
    }

    case 'users.unlockAccount': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      await sbUpdate('users', 'user_id', payload.userId, { failed_login_count: 0, locked_until: null, updated_at: ts });
      return { message: 'Kunci akun berhasil dibuka.', data: { ok: true } };
    }

    case 'users.resetPassword': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      const u = (await sbSelect('users', { eq: { user_id: payload.userId } }))[0];
      if (!u) throw new SbAppError('RES_404', 'Pengguna tidak ditemukan.');
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let tempPassword = '';
      for (let i = 0; i < 6; i++) tempPassword += chars[Math.floor(Math.random() * chars.length)];
      const { data: hash } = await sb.rpc('enavia_hash_password', { plain_password: tempPassword });
      await sbUpdate('users', 'user_id', u.user_id, { password_hash: hash, token_version: Number(u.token_version || 1) + 1, wajib_ganti_sandi: 'TRUE', failed_login_count: 0, locked_until: null, updated_at: ts });
      return { message: 'Kata sandi sementara berhasil dibuat.', data: { username: u.username, tempPassword } };
    }

    // --- ACADEMIC & SUBJECTS (TAHAP 3) ---
    case 'academic.getMaster': {
      const [tapel, semester, kelas, anggotaKelas, mapel, penugasan, guruAll, siswaAll, usersAll] = await Promise.all([
        sbSelect('tahun_ajaran'), sbSelect('semester'), sbSelect('kelas'), sbSelect('anggota_kelas'),
        sbSelect('mapel'), sbSelect('penugasan_guru'), sbSelect('guru'), sbSelect('siswa'),
        sbSelect('users', { columns: 'user_id,nama_lengkap,status,deleted_at' })
      ]);
      const uMap = new Map(usersAll.filter(u => !u.deleted_at && u.status === 'Aktif').map(u => [u.user_id, u]));
      return {
        message: 'Data master akademik berhasil dimuat.',
        data: {
          tapel: tapel.map(toUpperKeys),
          semester: semester.map(toUpperKeys),
          kelas: kelas.map(toUpperKeys),
          anggotaKelas: anggotaKelas.map(toUpperKeys),
          mapel: mapel.map(toUpperKeys),
          penugasan: penugasan.map(toUpperKeys),
          guruList: guruAll.filter(g => g.status === 'Aktif' && uMap.has(g.user_id)).map(g => ({ guruId: g.guru_id, nip: g.nip, namaLengkap: uMap.get(g.user_id).nama_lengkap })),
          siswaList: siswaAll.filter(s => s.status === 'Aktif' && uMap.has(s.user_id)).map(s => ({ siswaId: s.siswa_id, nis: s.nis, namaLengkap: uMap.get(s.user_id).nama_lengkap }))
        }
      };
    }

    case 'academic.saveTapel': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      if (payload.status === 'Aktif') {
        await sb.from('tahun_ajaran').update({ status: 'Nonaktif' }).neq('tahun_id', payload.tahunId || '');
      }
      if (payload.tahunId) {
        await sbUpdate('tahun_ajaran', 'tahun_id', payload.tahunId, { nama_tahun: payload.namaTahun, tanggal_mulai: payload.tanggalMulai, tanggal_selesai: payload.tanggalSelesai, status: payload.status });
        return { message: 'Tahun Ajaran diperbarui.', data: { tahunId: payload.tahunId } };
      }
      const id = sbGenId('TAP');
      await sbInsert('tahun_ajaran', { tahun_id: id, nama_tahun: payload.namaTahun, tanggal_mulai: payload.tanggalMulai || '', tanggal_selesai: payload.tanggalSelesai || '', status: payload.status || 'Nonaktif', created_at: ts });
      return { message: 'Tahun Ajaran ditambahkan.', data: { tahunId: id } };
    }

    case 'academic.saveSemester': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      if (payload.status === 'Aktif') {
        await sb.from('semester').update({ status: 'Nonaktif' }).neq('semester_id', payload.semesterId || '');
      }
      if (payload.semesterId) {
        await sbUpdate('semester', 'semester_id', payload.semesterId, { tahun_id: payload.tahunId, kode_semester: payload.kodeSemester, nama_semester: payload.namaSemester, tanggal_mulai: payload.tanggalMulai, tanggal_selesai: payload.tanggalSelesai, status: payload.status });
        return { message: 'Semester diperbarui.', data: { semesterId: payload.semesterId } };
      }
      const id = sbGenId('SEM');
      await sbInsert('semester', { semester_id: id, tahun_id: payload.tahunId, kode_semester: payload.kodeSemester, nama_semester: payload.namaSemester, tanggal_mulai: payload.tanggalMulai || '', tanggal_selesai: payload.tanggalSelesai || '', status: payload.status || 'Nonaktif' });
      return { message: 'Semester ditambahkan.', data: { semesterId: id } };
    }

    case 'academic.saveKelas': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      if (payload.kelasId) {
        await sbUpdate('kelas', 'kelas_id', payload.kelasId, { tahun_id: payload.tahunId, tingkat: payload.tingkat, nama_kelas: payload.namaKelas, wali_kelas_id: payload.waliKelasId || '', status: payload.status || 'Aktif' });
        return { message: 'Kelas diperbarui.', data: { kelasId: payload.kelasId } };
      }
      const id = sbGenId('KLS');
      await sbInsert('kelas', { kelas_id: id, tahun_id: payload.tahunId, tingkat: payload.tingkat, nama_kelas: payload.namaKelas, wali_kelas_id: payload.waliKelasId || '', status: payload.status || 'Aktif', created_at: ts });
      return { message: 'Kelas ditambahkan.', data: { kelasId: id } };
    }

    case 'academic.assignSiswaKelas': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      const k = (await sbSelect('kelas', { eq: { kelas_id: payload.kelasId } }))[0];
      if (!k) throw new SbAppError('RES_404', 'Kelas tidak ditemukan.');
      const siswaIds = Array.isArray(payload.siswaIds) ? payload.siswaIds : [];
      const today = ts.slice(0, 10);
      if (payload.mode === 'REMOVE') {
        const anggota = await sbSelect('anggota_kelas', { eq: { kelas_id: payload.kelasId, status_keanggotaan: 'Aktif' } });
        for (const a of anggota) {
          if (siswaIds.includes(a.siswa_id)) await sbUpdate('anggota_kelas', 'anggota_id', a.anggota_id, { status_keanggotaan: 'Keluar', tanggal_keluar: today });
        }
        return { message: 'Siswa dikeluarkan dari kelas.', data: { ok: true } };
      }
      const existing = await sbSelect('anggota_kelas', { eq: { tahun_id: k.tahun_id, status_keanggotaan: 'Aktif' } });
      for (const a of existing) {
        if (siswaIds.includes(a.siswa_id) && a.kelas_id !== k.kelas_id) {
          await sbUpdate('anggota_kelas', 'anggota_id', a.anggota_id, { status_keanggotaan: 'Pindah', tanggal_keluar: today });
        }
      }
      const newRows = siswaIds.map(sid => ({ anggota_id: sbGenId('ANG'), siswa_id: sid, kelas_id: k.kelas_id, tahun_id: k.tahun_id, tanggal_masuk: today, status_keanggotaan: 'Aktif', created_at: ts }));
      await sbInsert('anggota_kelas', newRows);
      return { message: `Berhasil menempatkan ${newRows.length} siswa ke kelas ${k.nama_kelas}.`, data: { added: newRows.length } };
    }

    case 'academic.promoteBatch': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      const dst = (await sbSelect('kelas', { eq: { kelas_id: payload.targetKelasId } }))[0];
      const srcMembers = await sbSelect('anggota_kelas', { eq: { kelas_id: payload.sourceKelasId, status_keanggotaan: 'Aktif' } });
      const dstSet = new Set((await sbSelect('anggota_kelas', { eq: { tahun_id: dst.tahun_id, status_keanggotaan: 'Aktif' } })).map(a => a.siswa_id));
      const newRows = srcMembers.filter(m => !dstSet.has(m.siswa_id)).map(m => ({ anggota_id: sbGenId('ANG'), siswa_id: m.siswa_id, kelas_id: dst.kelas_id, tahun_id: dst.tahun_id, tanggal_masuk: ts.slice(0, 10), status_keanggotaan: 'Aktif', created_at: ts }));
      await sbInsert('anggota_kelas', newRows);
      return { message: `Kenaikan kelas massal selesai: ${newRows.length} siswa dipindahkan.`, data: { promoted: newRows.length } };
    }

    case 'subject.saveMapel': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      if (payload.mapelId) {
        await sbUpdate('mapel', 'mapel_id', payload.mapelId, { kode_mapel: payload.kodeMapel, nama_mapel: payload.namaMapel, deskripsi: payload.deskripsi || '', status: payload.status || 'Aktif' });
        return { message: 'Mata pelajaran diperbarui.', data: { mapelId: payload.mapelId } };
      }
      const id = sbGenId('MPL');
      await sbInsert('mapel', { mapel_id: id, kode_mapel: payload.kodeMapel, nama_mapel: payload.namaMapel, deskripsi: payload.deskripsi || '', status: payload.status || 'Aktif', created_at: ts });
      return { message: 'Mata pelajaran ditambahkan.', data: { mapelId: id } };
    }

    case 'subject.savePenugasan': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      if (Number(payload.bobotPresensi) + Number(payload.bobotTugas) + Number(payload.bobotAsesmen) !== 100) {
        throw new SbAppError('VAL_400', 'Total bobot nilai harus tepat 100%.');
      }
      if (payload.penugasanId) {
        await sbUpdate('penugasan_guru', 'penugasan_id', payload.penugasanId, { guru_id: payload.guruId, mapel_id: payload.mapelId, kelas_id: payload.kelasId, tahun_id: payload.tahunId, semester_id: payload.semesterId, kkm: payload.kkm, bobot_presensi: payload.bobotPresensi, bobot_tugas: payload.bobotTugas, bobot_asesmen: payload.bobotAsesmen, status: payload.status || 'Aktif' });
        return { message: 'Penugasan diperbarui.', data: { penugasanId: payload.penugasanId } };
      }
      const id = sbGenId('PNG');
      await sbInsert('penugasan_guru', { penugasan_id: id, guru_id: payload.guruId, mapel_id: payload.mapelId, kelas_id: payload.kelasId, tahun_id: payload.tahunId, semester_id: payload.semesterId, kkm: payload.kkm, bobot_presensi: payload.bobotPresensi, bobot_tugas: payload.bobotTugas, bobot_asesmen: payload.bobotAsesmen, status: payload.status || 'Aktif', created_at: ts });
      return { message: 'Penugasan disimpan.', data: { penugasanId: id } };
    }

    case 'subject.listMyPenugasan': {
      const ctx = await sbResolveContext(auth);
      let all = (await sbSelect('penugasan_guru')).filter(p => isAktif(p.status));
      if (auth.role === 'Guru') all = ctx.guruId ? all.filter(p => p.guru_id === ctx.guruId) : [];
      else if (auth.role === 'Siswa') all = all.filter(p => ctx.activeKelasIds.has(p.kelas_id));
      return { message: 'Berhasil memuat penugasan.', data: { penugasan: await sbEnrichPenugasan(all) } };
    }

    // --- TAHAP 4: LEARNING, ATTENDANCE & TASKS ---
    case 'learning.getTeacherDashboard': {
      const ctx = await sbResolveContext(auth);
      const allP = (await sbSelect('penugasan_guru')).filter(p => isAktif(p.status));
      const myP = auth.role === 'Guru' ? (ctx.guruId ? allP.filter(p => p.guru_id === ctx.guruId) : []) : allP;
      const myIds = new Set(myP.map(p => p.penugasan_id));
      const [mat, ses, tgs, subs, ang] = await Promise.all([
        sbSelect('materi'), sbSelect('sesi_pembelajaran'), sbSelect('tugas'), sbSelect('pengumpulan'),
        sbSelect('anggota_kelas')
      ]);
      const fMat = mat.filter(m => !m.deleted_at && myIds.has(m.penugasan_id));
      const fSes = ses.filter(s => myIds.has(s.penugasan_id));
      const fTgs = tgs.filter(t => !t.deleted_at && myIds.has(t.penugasan_id));
      const tgsIds = new Set(fTgs.map(t => t.tugas_id));
      const pending = subs.filter(s => tgsIds.has(s.tugas_id) && s.status !== 'Dinilai').length;
      const sCount = new Map();
      ang.filter(a => isAktif(a.status_keanggotaan)).forEach(a => sCount.set(a.kelas_id, (sCount.get(a.kelas_id) || 0) + 1));
      const enriched = (await sbEnrichPenugasan(myP)).map(p => ({
        ...p, jumlahSiswa: sCount.get(p.kelasId) || 0,
        jumlahMateri: fMat.filter(m => m.penugasan_id === p.penugasanId).length,
        jumlahSesi: fSes.filter(s => s.penugasan_id === p.penugasanId).length,
        jumlahTugas: fTgs.filter(t => t.penugasan_id === p.penugasanId).length
      }));
      return { message: 'Dashboard guru dimuat.', data: { stats: { totalPenugasan: enriched.length, totalMateri: fMat.length, totalSesi: fSes.length, totalTugas: fTgs.length, pendingPenilaian: pending }, penugasan: enriched } };
    }

    case 'learning.getStudentHome': {
      const ctx = await sbResolveContext(auth);
      if (!ctx.siswaId || ctx.activeKelasIds.size === 0) {
        return { message: 'Siswa belum terdaftar di kelas.', data: { kelasNama: 'Belum Ada Kelas', stats: { totalMapel: 0, materiSelesai: 0, totalMateri: 0, tugasBelumKumpul: 0, persentaseHadir: 100 }, penugasan: [], upcomingTasks: [] } };
      }
      const [kelasAll, allPRaw, mat, prog, tgs, subs, ses, pres] = await Promise.all([
        sbSelect('kelas'), sbSelect('penugasan_guru'),
        sbSelect('materi'), sbSelect('progres_materi', { eq: { siswa_id: ctx.siswaId } }),
        sbSelect('tugas'), sbSelect('pengumpulan', { eq: { siswa_id: ctx.siswaId } }),
        sbSelect('sesi_pembelajaran'), sbSelect('presensi_siswa', { eq: { siswa_id: ctx.siswaId } })
      ]);
      const allP = allPRaw.filter(p => isAktif(p.status));
      const kMap = new Map(kelasAll.map(k => [k.kelas_id, k.nama_kelas]));
      const kelasNama = Array.from(ctx.activeKelasIds).map(id => kMap.get(id)).filter(Boolean).join(', ');
      const myP = allP.filter(p => ctx.activeKelasIds.has(p.kelas_id));
      const myPIds = new Set(myP.map(p => p.penugasan_id));
      const pubMat = mat.filter(m => !m.deleted_at && m.status === 'Published' && myPIds.has(m.penugasan_id));
      const doneSet = new Set(prog.filter(pr => pr.status_baca === 'SELESAI').map(pr => pr.materi_id));
      const pubTgs = tgs.filter(t => !t.deleted_at && t.status === 'Published' && myPIds.has(t.penugasan_id));
      const subSet = new Set(subs.map(s => s.tugas_id));
      const mySesIds = new Set(ses.filter(s => myPIds.has(s.penugasan_id)).map(s => s.sesi_id));
      const myPres = pres.filter(p => mySesIds.has(p.sesi_id));
      const persentaseHadir = myPres.length > 0 ? Math.round((myPres.filter(p => p.status_hadir === 'H').length / myPres.length) * 100) : 100;
      const enriched = await sbEnrichPenugasan(myP);
      const pMap = new Map(enriched.map(p => [p.penugasanId, p]));
      return {
        message: 'Beranda siswa dimuat.',
        data: {
          kelasNama,
          stats: { totalMapel: enriched.length, materiSelesai: pubMat.filter(m => doneSet.has(m.materi_id)).length, totalMateri: pubMat.length, tugasBelumKumpul: pubTgs.filter(t => !subSet.has(t.tugas_id)).length, persentaseHadir },
          penugasan: enriched.map(p => ({
            ...p,
            totalMateri: pubMat.filter(m => m.penugasan_id === p.penugasanId).length,
            materiSelesai: pubMat.filter(m => m.penugasan_id === p.penugasanId && doneSet.has(m.materi_id)).length,
            totalTugas: pubTgs.filter(t => t.penugasan_id === p.penugasanId).length,
            tugasBelumKumpul: pubTgs.filter(t => t.penugasan_id === p.penugasanId && !subSet.has(t.tugas_id)).length
          })),
          upcomingTasks: pubTgs.filter(t => !subSet.has(t.tugas_id)).slice(0, 6).map(t => ({
            tugasId: t.tugas_id, penugasanId: t.penugasan_id, namaMapel: pMap.get(t.penugasan_id)?.namaMapel || '-', judul: t.judul, batasKumpulAt: t.batas_kumpul_at
          }))
        }
      };
    }

    case 'material.listByPenugasan': {
      const { penugasan, ctx } = await sbAssertPenugasanAccess(auth, payload.penugasanId, 'read');
      let list = (await sbSelect('materi', { eq: { penugasan_id: penugasan.penugasan_id } })).filter(m => !m.deleted_at);
      if (auth.role === 'Siswa') list = list.filter(m => m.status === 'Published');
      const [filesAll, progAll] = await Promise.all([sbSelect('file_materi'), sbSelect('progres_materi')]);
      const totalSiswa = auth.role !== 'Siswa' ? (await sbGetActiveStudentsInClass(penugasan.kelas_id)).length : 0;

      const materi = list.reverse().map(m => {
        const files = filesAll.filter(f => f.materi_id === m.materi_id).sort((a, b) => a.urutan - b.urutan).map(f => ({
          fileId: f.file_id, namaFile: f.nama_file, driveFileId: f.drive_file_id, mimeType: f.mime_type, ukuranByte: Number(f.ukuran_byte || 0),
          url: String(f.drive_file_id).startsWith('http') || String(f.drive_file_id).startsWith('data:') ? f.drive_file_id : `https://drive.google.com/file/d/${f.drive_file_id}/view`
        }));
        const pr = auth.role === 'Siswa' ? progAll.find(p => p.materi_id === m.materi_id && p.siswa_id === ctx.siswaId) : null;
        const done = progAll.filter(p => p.materi_id === m.materi_id && p.status_baca === 'SELESAI').length;
        return {
          materiId: m.materi_id, penugasanId: m.penugasan_id, judul: m.judul, deskripsi: m.deskripsi || '', konten: m.konten || '',
          tanggalPublikasi: m.tanggal_publikasi || '', status: m.status, createdAt: m.created_at, files,
          myProgress: auth.role === 'Siswa' ? { statusBaca: pr ? pr.status_baca : 'BELUM_DIBACA', selesaiAt: pr ? pr.selesai_at : '' } : null,
          completionStats: auth.role !== 'Siswa' ? { selesai: done, totalSiswa, persen: totalSiswa > 0 ? Math.round((done / totalSiswa) * 100) : 0 } : null
        };
      });
      return { message: `Berhasil memuat ${materi.length} materi.`, data: { materi } };
    }

    case 'material.save': {
      const { penugasan } = await sbAssertPenugasanAccess(auth, payload.penugasanId, 'write');
      let matId = payload.materiId;
      if (matId) {
        await sbUpdate('materi', 'materi_id', matId, { judul: payload.judul, deskripsi: payload.deskripsi || '', konten: payload.konten || '', status: payload.status || 'Published', updated_at: ts });
      } else {
        matId = sbGenId('MAT');
        await sbInsert('materi', { materi_id: matId, penugasan_id: penugasan.penugasan_id, judul: payload.judul, deskripsi: payload.deskripsi || '', konten: payload.konten || '', tanggal_publikasi: payload.status === 'Published' ? ts : '', status: payload.status || 'Published', created_at: ts, updated_at: ts });
        if (payload.status !== 'Draft') await sbNotifyClass(penugasan.kelas_id, `Materi Baru: ${payload.judul}`, `Guru menerbitkan materi "${payload.judul}".`, 'MATERI', 'MATERI', matId);
      }
      const atts = Array.isArray(payload.attachments) ? payload.attachments : [];
      if (atts.length > 0) {
        await sbInsert('file_materi', atts.map((a, i) => ({
          file_id: sbGenId('FIL'), materi_id: matId, nama_file: a.namaFile || a.url || 'Lampiran',
          drive_file_id: a.type === 'URL' ? a.url : `data:${a.mimeType};base64,${a.base64Data}`,
          mime_type: a.type === 'URL' ? 'text/url' : (a.mimeType || 'application/octet-stream'),
          ukuran_byte: 0, urutan: i + 1, uploaded_by_user_id: auth.userId, created_at: ts
        })));
      }
      return { message: `Materi "${payload.judul}" berhasil disimpan.`, data: { materiId: matId } };
    }

    case 'material.delete':
      await sbUpdate('materi', 'materi_id', payload.materiId, { status: 'Nonaktif', deleted_at: ts, updated_at: ts });
      return { message: 'Materi berhasil dihapus.', data: { materiId: payload.materiId } };

    case 'material.copyToClasses': {
      const src = (await sbSelect('materi', { eq: { materi_id: payload.materiId } }))[0];
      if (!src) throw new SbAppError('RES_404', 'Materi tidak ditemukan.');
      const srcFiles = await sbSelect('file_materi', { eq: { materi_id: src.materi_id } });
      const targets = Array.isArray(payload.targetPenugasanIds) ? payload.targetPenugasanIds : [];
      const newMats = [], newFiles = [];
      for (const tid of targets) {
        if (tid === src.penugasan_id) continue;
        const newId = sbGenId('MAT');
        newMats.push({ materi_id: newId, penugasan_id: tid, judul: src.judul, deskripsi: src.deskripsi, konten: src.konten, tanggal_publikasi: src.status === 'Published' ? ts : '', status: src.status, created_at: ts, updated_at: ts });
        srcFiles.forEach(f => newFiles.push({ file_id: sbGenId('FIL'), materi_id: newId, nama_file: f.nama_file, drive_file_id: f.drive_file_id, mime_type: f.mime_type, ukuran_byte: f.ukuran_byte, urutan: f.urutan, uploaded_by_user_id: auth.userId, created_at: ts }));
      }
      if (newMats.length > 0) await sbInsert('materi', newMats);
      if (newFiles.length > 0) await sbInsert('file_materi', newFiles);
      return { message: `Materi berhasil disalin ke ${newMats.length} kelas tujuan.`, data: { copiedCount: newMats.length } };
    }

    case 'material.updateProgress': {
      const ctx = await sbResolveContext(auth);
      const ex = (await sbSelect('progres_materi', { eq: { materi_id: payload.materiId, siswa_id: ctx.siswaId } }))[0];
      const st = payload.statusBaca === 'DIBACA' ? 'DIBACA' : 'SELESAI';
      if (ex) {
        const finalSt = ex.status_baca === 'SELESAI' ? 'SELESAI' : st;
        await sbUpdate('progres_materi', 'progres_id', ex.progres_id, { status_baca: finalSt, selesai_at: finalSt === 'SELESAI' ? (ex.selesai_at || ts) : '' });
      } else {
        await sbInsert('progres_materi', { progres_id: sbGenId('PRG'), materi_id: payload.materiId, siswa_id: ctx.siswaId, status_baca: st, pertama_dibuka_at: ts, selesai_at: st === 'SELESAI' ? ts : '' });
      }
      return { message: st === 'SELESAI' ? 'Materi ditandai selesai dipelajari!' : 'Progres dicatat.', data: { statusBaca: st } };
    }

    case 'attendance.getClassAttendance': {
      const { penugasan } = await sbAssertPenugasanAccess(auth, payload.penugasanId, 'read');
      const [students, sessions, presAll] = await Promise.all([
        sbGetActiveStudentsInClass(penugasan.kelas_id),
        sbSelect('sesi_pembelajaran', { eq: { penugasan_id: penugasan.penugasan_id }, order: 'pertemuan_ke' }),
        sbSelect('presensi_siswa')
      ]);
      const pBySesi = {};
      presAll.forEach(p => {
        if (!pBySesi[p.sesi_id]) pBySesi[p.sesi_id] = {};
        pBySesi[p.sesi_id][p.siswa_id] = { presensiId: p.presensi_id, statusHadir: p.status_hadir, keterangan: p.keterangan || '' };
      });
      return {
        message: 'Data presensi dimuat.',
        data: {
          students: students.map(st => {
            let H = 0, S = 0, I = 0, A = 0;
            sessions.forEach(ses => {
              const r = pBySesi[ses.sesi_id]?.[st.siswaId]?.statusHadir;
              if (r === 'H') H++; else if (r === 'S') S++; else if (r === 'I') I++; else if (r === 'A') A++;
            });
            const tot = H + S + I + A;
            return { ...st, rekap: { H, S, I, A, total: tot, persenHadir: tot > 0 ? Math.round((H / tot) * 100) : 100 } };
          }),
          sessions: sessions.map(s => ({ sesiId: s.sesi_id, pertemuanKe: Number(s.pertemuan_ke), tanggal: s.tanggal, topikJurnal: s.topik_jurnal, catatanKegiatan: s.catatan_kegiatan || '', statusSesi: s.status_sesi, presensiMap: pBySesi[s.sesi_id] || {} }))
        }
      };
    }

    case 'attendance.saveSessionWithPresence': {
      const { penugasan } = await sbAssertPenugasanAccess(auth, payload.penugasanId, 'write');
      let sesiId = payload.sesiId;
      if (sesiId) {
        await sbUpdate('sesi_pembelajaran', 'sesi_id', sesiId, { pertemuan_ke: payload.pertemuanKe, tanggal: payload.tanggal, topik_jurnal: payload.topikJurnal, catatan_kegiatan: payload.catatanKegiatan || '' });
      } else {
        sesiId = sbGenId('SES');
        await sbInsert('sesi_pembelajaran', { sesi_id: sesiId, penugasan_id: penugasan.penugasan_id, pertemuan_ke: payload.pertemuanKe, tanggal: payload.tanggal, topik_jurnal: payload.topikJurnal, catatan_kegiatan: payload.catatanKegiatan || '', status_sesi: 'Selesai', created_by: auth.userId, created_at: ts });
      }
      const existing = await sbSelect('presensi_siswa', { eq: { sesi_id: sesiId } });
      const exMap = new Map(existing.map(p => [p.siswa_id, p]));
      const toInsert = [];
      for (const rec of (payload.records || [])) {
        const ex = exMap.get(rec.siswaId);
        if (ex) await sbUpdate('presensi_siswa', 'presensi_id', ex.presensi_id, { status_hadir: rec.statusHadir, keterangan: rec.keterangan || '', updated_at: ts });
        else toInsert.push({ presensi_id: sbGenId('PRS'), sesi_id: sesiId, siswa_id: rec.siswaId, status_hadir: rec.statusHadir, keterangan: rec.keterangan || '', updated_at: ts });
      }
      if (toInsert.length > 0) await sbInsert('presensi_siswa', toInsert);
      return { message: `Jurnal pertemuan ke-${payload.pertemuanKe} dan presensi berhasil disimpan.`, data: { sesiId } };
    }

    case 'attendance.getMyAttendance': {
      const { penugasan, ctx } = await sbAssertPenugasanAccess(auth, payload.penugasanId, 'read');
      const [sessions, myPres] = await Promise.all([
        sbSelect('sesi_pembelajaran', { eq: { penugasan_id: penugasan.penugasan_id }, order: 'pertemuan_ke' }),
        sbSelect('presensi_siswa', { eq: { siswa_id: ctx.siswaId } })
      ]);
      const pMap = new Map(myPres.map(p => [p.sesi_id, p]));
      let H = 0, S = 0, I = 0, A = 0;
      const history = sessions.map(ses => {
        const p = pMap.get(ses.sesi_id);
        const st = p ? p.status_hadir : '-';
        if (st === 'H') H++; else if (st === 'S') S++; else if (st === 'I') I++; else if (st === 'A') A++;
        return { sesiId: ses.sesi_id, pertemuanKe: Number(ses.pertemuan_ke), tanggal: ses.tanggal, topikJurnal: ses.topik_jurnal, statusHadir: st, keterangan: p ? p.keterangan : '' };
      }).reverse();
      const tot = H + S + I + A;
      return { message: 'Rekap kehadiran dimuat.', data: { summary: { H, S, I, A, total: tot, persenHadir: tot > 0 ? Math.round((H / tot) * 100) : 100 }, history } };
    }

    case 'task.listByPenugasan': {
      const { penugasan, ctx } = await sbAssertPenugasanAccess(auth, payload.penugasanId, 'read');
      let list = (await sbSelect('tugas', { eq: { penugasan_id: penugasan.penugasan_id } })).filter(t => !t.deleted_at);
      if (auth.role === 'Siswa') list = list.filter(t => t.status === 'Published');
      const [subsAll, nilaiAll] = await Promise.all([sbSelect('pengumpulan'), sbSelect('nilai', { eq: { sumber_jenis: 'TUGAS' } })]);
      const totalSiswa = auth.role !== 'Siswa' ? (await sbGetActiveStudentsInClass(penugasan.kelas_id)).length : 0;
      const tugas = list.reverse().map(t => {
        const tSubs = subsAll.filter(s => s.tugas_id === t.tugas_id);
        const mine = auth.role === 'Siswa' ? tSubs.filter(s => s.siswa_id === ctx.siswaId) : [];
        const latest = mine[mine.length - 1];
        const nil = auth.role === 'Siswa' ? nilaiAll.find(n => n.sumber_id === t.tugas_id && n.siswa_id === ctx.siswaId) : null;
        return {
          tugasId: t.tugas_id, penugasanId: t.penugasan_id, judul: t.judul, deskripsi: t.deskripsi || '', petunjuk: t.petunjuk || '',
          dibukaAt: t.dibuka_at || '', batasKumpulAt: t.batas_kumpul_at || '', izinkanTerlambat: String(t.izinkan_terlambat).toUpperCase() === 'TRUE',
          maksSubmisi: Number(t.maks_submisi || 1), status: t.status, createdAt: t.created_at,
          mySubmission: latest ? { pengumpulanId: latest.pengumpulan_id, submisiKe: Number(latest.submisi_ke), totalSubmisi: mine.length, jawabanTeks: latest.jawaban_teks || '', fileUrlDriveId: latest.file_url_drive_id || '', dikumpulkanAt: latest.dikumpulkan_at, status: latest.status, catatanGuru: latest.catatan_guru || '' } : null,
          myScore: nil ? { nilaiAngka: Number(nil.nilai_angka), catatan: nil.catatan || '', dinilaiAt: nil.dinilai_at } : null,
          stats: auth.role !== 'Siswa' ? { sudahKumpul: new Set(tSubs.map(s => s.siswa_id)).size, sudahDinilai: new Set(nilaiAll.filter(n => n.sumber_id === t.tugas_id).map(n => n.siswa_id)).size, totalSiswa } : null
        };
      });
      return { message: `Berhasil memuat ${tugas.length} tugas.`, data: { tugas } };
    }

    case 'task.save': {
      const { penugasan } = await sbAssertPenugasanAccess(auth, payload.penugasanId, 'write');
      let tgsId = payload.tugasId;
      if (tgsId) {
        await sbUpdate('tugas', 'tugas_id', tgsId, { judul: payload.judul, deskripsi: payload.deskripsi || '', batas_kumpul_at: payload.batasKumpulAt, izinkan_terlambat: payload.izinkanTerlambat ? 'TRUE' : 'FALSE', maks_submisi: Number(payload.maksSubmisi || 1), status: payload.status || 'Published', updated_at: ts });
      } else {
        tgsId = sbGenId('TGS');
        await sbInsert('tugas', { tugas_id: tgsId, penugasan_id: penugasan.penugasan_id, judul: payload.judul, deskripsi: payload.deskripsi || '', dibuka_at: ts, batas_kumpul_at: payload.batasKumpulAt, izinkan_terlambat: payload.izinkanTerlambat ? 'TRUE' : 'FALSE', maks_submisi: Number(payload.maksSubmisi || 1), status: payload.status || 'Published', created_at: ts, updated_at: ts });
        if (payload.status !== 'Draft') await sbNotifyClass(penugasan.kelas_id, `Tugas Baru: ${payload.judul}`, `Tenggat: ${String(payload.batasKumpulAt).replace('T', ' ').slice(0, 16)}`, 'TUGAS', 'TUGAS', tgsId);
      }
      return { message: `Tugas "${payload.judul}" berhasil disimpan.`, data: { tugasId: tgsId } };
    }

    case 'task.delete':
      await sbUpdate('tugas', 'tugas_id', payload.tugasId, { status: 'Nonaktif', deleted_at: ts, updated_at: ts });
      return { message: 'Tugas berhasil dihapus.', data: { tugasId: payload.tugasId } };

    case 'task.listSubmissions': {
      const t = (await sbSelect('tugas', { eq: { tugas_id: payload.tugasId } }))[0];
      if (!t) throw new SbAppError('RES_404', 'Tugas tidak ditemukan.');
      const { penugasan } = await sbAssertPenugasanAccess(auth, t.penugasan_id, 'read');
      const [students, subs, nilai] = await Promise.all([
        sbGetActiveStudentsInClass(penugasan.kelas_id),
        sbSelect('pengumpulan', { eq: { tugas_id: t.tugas_id } }),
        sbSelect('nilai', { eq: { sumber_jenis: 'TUGAS', sumber_id: t.tugas_id } })
      ]);
      const subMap = new Map(subs.map(s => [s.siswa_id, s]));
      const nMap = new Map(nilai.map(n => [n.siswa_id, n]));
      return {
        message: 'Pengumpulan dimuat.',
        data: {
          tugas: { tugasId: t.tugas_id, judul: t.judul, batasKumpulAt: t.batas_kumpul_at },
          submissions: students.map(st => {
            const s = subMap.get(st.siswaId), n = nMap.get(st.siswaId);
            return { siswaId: st.siswaId, nis: st.nis, namaLengkap: st.namaLengkap, pengumpulanId: s ? s.pengumpulan_id : '', submisiKe: s ? Number(s.submisi_ke) : 0, jawabanTeks: s ? s.jawaban_teks : '', fileUrlDriveId: s ? s.file_url_drive_id : '', dikumpulkanAt: s ? s.dikumpulkan_at : '', statusKumpul: s ? s.status : 'Belum Kumpul', catatanGuru: s ? s.catatan_guru : '', nilaiAngka: n ? Number(n.nilai_angka) : null };
          })
        }
      };
    }

    case 'task.submit': {
      const t = (await sbSelect('tugas', { eq: { tugas_id: payload.tugasId } }))[0];
      if (!t || t.deleted_at || t.status !== 'Published') throw new SbAppError('RES_404', 'Tugas tidak ditemukan.');
      const { ctx } = await sbAssertPenugasanAccess(auth, t.penugasan_id, 'read');
      const isLate = t.batas_kumpul_at && Date.now() > new Date(t.batas_kumpul_at).getTime();
      if (isLate && String(t.izinkan_terlambat).toUpperCase() !== 'TRUE') throw new SbAppError('BIZ_409', 'Batas waktu pengumpulan sudah berakhir.');
      const prev = await sbSelect('pengumpulan', { eq: { tugas_id: t.tugas_id, siswa_id: ctx.siswaId } });
      if (prev.length >= Number(t.maks_submisi || 1)) throw new SbAppError('BIZ_409', 'Batas maksimal pengumpulan tercapai.');
      const fileRef = payload.fileAttachment?.base64Data ? `data:${payload.fileAttachment.mimeType};base64,${payload.fileAttachment.base64Data}` : String(payload.linkUrl || '');
      const id = sbGenId('SUB');
      await sbInsert('pengumpulan', { pengumpulan_id: id, tugas_id: t.tugas_id, siswa_id: ctx.siswaId, submisi_ke: prev.length + 1, jawaban_teks: payload.jawabanTeks || '', file_url_drive_id: fileRef, dikumpulkan_at: ts, status: isLate ? 'Terlambat' : 'Dikumpulkan', created_at: ts, updated_at: ts });
      return { message: 'Tugas berhasil dikumpulkan!', data: { pengumpulanId: id } };
    }

    case 'task.gradeSubmission': {
      const sub = (await sbSelect('pengumpulan', { eq: { pengumpulan_id: payload.pengumpulanId } }))[0];
      const t = (await sbSelect('tugas', { eq: { tugas_id: sub.tugas_id } }))[0];
      const { penugasan } = await sbAssertPenugasanAccess(auth, t.penugasan_id, 'write');
      await sbUpdate('pengumpulan', 'pengumpulan_id', sub.pengumpulan_id, { status: 'Dinilai', catatan_guru: payload.catatanGuru || '', updated_at: ts });
      const exN = (await sbSelect('nilai', { eq: { sumber_jenis: 'TUGAS', sumber_id: t.tugas_id, siswa_id: sub.siswa_id } }))[0];
      if (exN) await sbUpdate('nilai', 'nilai_id', exN.nilai_id, { nilai_angka: Number(payload.nilaiAngka), catatan: payload.catatanGuru || '', dinilai_at: ts, status_publikasi: 'PUBLISHED', published_at: ts });
      else await sbInsert('nilai', { nilai_id: sbGenId('NIL'), siswa_id: sub.siswa_id, penugasan_id: penugasan.penugasan_id, sumber_jenis: 'TUGAS', sumber_id: t.tugas_id, nilai_angka: Number(payload.nilaiAngka), nilai_maksimal: 100, bobot_persen: Number(penugasan.bobot_tugas || 40), penilai_user_id: auth.userId, dinilai_at: ts, catatan: payload.catatanGuru || '', status_publikasi: 'PUBLISHED', published_at: ts });
      return { message: `Nilai ${payload.nilaiAngka} berhasil disimpan.`, data: { ok: true } };
    }

    case 'comment.list': {
      const [rows, users, ur, roles] = await Promise.all([
        sbSelect('komentar', { eq: { referensi_jenis: payload.refJenis, referensi_id: payload.refId } }),
        sbSelect('users', { columns: 'user_id,nama_lengkap' }),
        sbSelect('user_roles', { eq: { status: 'Aktif' } }),
        sbSelect('roles')
      ]);
      const uMap = new Map(users.map(u => [u.user_id, u.nama_lengkap]));
      const rMap = new Map(roles.map(r => [r.role_id, r.nama_role]));
      const roleByU = new Map(ur.map(x => [x.user_id, rMap.get(x.role_id) || 'Siswa']));
      return { message: 'Diskusi dimuat.', data: { comments: rows.filter(c => c.status !== 'Dihapus').map(c => ({ komentarId: c.komentar_id, userId: c.user_id, namaUser: uMap.get(c.user_id) || 'Pengguna', roleUser: roleByU.get(c.user_id) || 'Siswa', isiKomentar: c.isi_komentar, createdAt: c.created_at })) } };
    }

    case 'comment.add': {
      const id = sbGenId('KMT');
      await sbInsert('komentar', { komentar_id: id, user_id: auth.userId, referensi_jenis: payload.refJenis, referensi_id: payload.refId, isi_komentar: payload.isiKomentar, status: 'Aktif', created_at: ts, updated_at: ts });
      return { message: 'Komentar dikirim.', data: { komentarId: id } };
    }

    // --- TAHAP 5: BANK SOAL, ASESMEN, EXAM PLAYER & BUKU NILAI ---
    case 'question.list': {
      const ctx = await sbResolveContext(auth);
      let qs = (await sbSelect('bank_soal', payload.mapelId ? { eq: { mapel_id: payload.mapelId } } : {})).filter(q => !q.deleted_at);
      if (auth.role === 'Guru' && ctx.guruId) qs = qs.filter(q => q.pemilik_guru_id === ctx.guruId);
      const opsiAll = await sbSelect('opsi_soal');
      return {
        message: `Memuat ${qs.length} soal.`,
        data: {
          questions: qs.reverse().map(q => ({
            soalId: q.soal_id, mapelId: q.mapel_id, jenisSoal: q.jenis_soal, pertanyaan: q.pertanyaan,
            kunciJawaban: q.kunci_jawaban || '', tingkatKesulitan: q.tingkat_kesulitan || 'Sedang',
            opsi: opsiAll.filter(o => o.soal_id === q.soal_id).sort((a, b) => a.urutan - b.urutan).map(o => ({ opsiId: o.opsi_id, kodeOpsi: o.kode_opsi, teksOpsi: o.teks_opsi, isBenar: String(o.is_benar).toUpperCase() === 'TRUE' }))
          }))
        }
      };
    }

    case 'question.save': {
      const ctx = await sbResolveContext(auth);
      let soalId = payload.soalId;
      const jenis = payload.jenisSoal === 'ESAI' ? 'ESAI' : 'PG';
      if (soalId) {
        await sbUpdate('bank_soal', 'soal_id', soalId, { jenis_soal: jenis, pertanyaan: payload.pertanyaan, kunci_jawaban: payload.kunciJawaban || '', tingkat_kesulitan: payload.tingkatKesulitan || 'Sedang', updated_at: ts });
      } else {
        soalId = sbGenId('SOL');
        await sbInsert('bank_soal', { soal_id: soalId, mapel_id: payload.mapelId, pemilik_guru_id: ctx.guruId || auth.userId, jenis_soal: jenis, pertanyaan: payload.pertanyaan, kunci_jawaban: payload.kunciJawaban || '', tingkat_kesulitan: payload.tingkatKesulitan || 'Sedang', status: 'Aktif', created_at: ts, updated_at: ts });
      }
      if (jenis === 'PG' && Array.isArray(payload.opsi)) {
        const exOpsi = await sbSelect('opsi_soal', { eq: { soal_id: soalId } });
        const exMap = new Map(exOpsi.map(o => [o.kode_opsi, o]));
        const ins = [];
        for (let i = 0; i < payload.opsi.length; i++) {
          const op = payload.opsi[i];
          const isB = op.kodeOpsi === String(payload.kunciJawaban).toUpperCase() ? 'TRUE' : 'FALSE';
          if (exMap.has(op.kodeOpsi)) await sbUpdate('opsi_soal', 'opsi_id', exMap.get(op.kodeOpsi).opsi_id, { teks_opsi: op.teksOpsi, is_benar: isB, urutan: i + 1 });
          else ins.push({ opsi_id: sbGenId('OPS'), soal_id: soalId, kode_opsi: op.kodeOpsi, teks_opsi: op.teksOpsi, is_benar: isB, urutan: i + 1, created_at: ts });
        }
        if (ins.length > 0) await sbInsert('opsi_soal', ins);
      }
      return { message: 'Soal disimpan ke Bank Soal.', data: { soalId } };
    }

    case 'question.delete':
      await sbUpdate('bank_soal', 'soal_id', payload.soalId, { status: 'Nonaktif', deleted_at: ts, updated_at: ts });
      return { message: 'Soal dihapus.', data: { soalId: payload.soalId } };

    case 'question.importBatch': {
      const ctx = await sbResolveContext(auth);
      const newS = [], newO = [];
      (payload.rows || []).forEach(r => {
        if (!r.pertanyaan) return;
        const sid = sbGenId('SOL');
        const jenis = r.jenisSoal === 'ESAI' ? 'ESAI' : 'PG';
        const kunci = String(r.kunciJawaban || '').toUpperCase();
        newS.push({ soal_id: sid, mapel_id: payload.mapelId, pemilik_guru_id: ctx.guruId || auth.userId, jenis_soal: jenis, pertanyaan: r.pertanyaan, kunci_jawaban: kunci, tingkat_kesulitan: r.tingkatKesulitan || 'Sedang', status: 'Aktif', created_at: ts, updated_at: ts });
        if (jenis === 'PG') {
          [['A', r.opsiA], ['B', r.opsiB], ['C', r.opsiC], ['D', r.opsiD]].forEach(([k, t], idx) => {
            if (t) newO.push({ opsi_id: sbGenId('OPS'), soal_id: sid, kode_opsi: k, teks_opsi: t, is_benar: k === kunci ? 'TRUE' : 'FALSE', urutan: idx + 1, created_at: ts });
          });
        }
      });
      await sbInsert('bank_soal', newS);
      if (newO.length > 0) await sbInsert('opsi_soal', newO);
      return { message: `Berhasil mengimpor ${newS.length} soal.`, data: { imported: newS.length } };
    }

    case 'assessment.listByPenugasan': {
      const { penugasan, ctx } = await sbAssertPenugasanAccess(auth, payload.penugasanId, 'read');
      let list = (await sbSelect('asesmen', { eq: { penugasan_id: penugasan.penugasan_id } })).filter(a => !a.deleted_at);
      if (auth.role === 'Siswa') list = list.filter(a => a.status === 'Published');
      const [asAll, hAll, nAll] = await Promise.all([sbSelect('asesmen_soal'), sbSelect('hasil_asesmen'), sbSelect('nilai', { eq: { sumber_jenis: 'ASESMEN' } })]);
      const totalSiswa = auth.role !== 'Siswa' ? (await sbGetActiveStudentsInClass(penugasan.kelas_id)).length : 0;
      return {
        message: 'Asesmen dimuat.',
        data: {
          asesmen: list.reverse().map(a => {
            const hsl = hAll.filter(h => h.asesmen_id === a.asesmen_id);
            const mine = auth.role === 'Siswa' ? hsl.filter(h => h.siswa_id === ctx.siswaId) : [];
            const fin = mine.filter(h => h.status_pengerjaan === 'SELESAI');
            const ongoing = mine.find(h => h.status_pengerjaan === 'SEDANG_DIKERJAKAN');
            const myN = auth.role === 'Siswa' ? nAll.find(n => n.sumber_id === a.asesmen_id && n.siswa_id === ctx.siswaId) : null;
            const maxT = String(a.izinkan_ulang).toUpperCase() === 'TRUE' ? Number(a.maks_percobaan || 1) : 1;
            return {
              asesmenId: a.asesmen_id, penugasanId: a.penugasan_id, judul: a.judul, jenisAsesmen: a.jenis_asesmen, durasiMenit: Number(a.durasi_menit || 30),
              dibukaAt: a.dibuka_at, ditutupAt: a.ditutup_at, acakSoal: a.acak_soal === 'TRUE', acakOpsi: a.acak_opsi === 'TRUE', izinkanUlang: a.izinkan_ulang === 'TRUE', maksPercobaan: Number(a.maks_percobaan || 1), status: a.status,
              jumlahSoal: asAll.filter(s => s.asesmen_id === a.asesmen_id).length,
              myHistory: auth.role === 'Siswa' ? { percobaanDipakai: fin.length, maksPercobaan: maxT, hasOngoing: Boolean(ongoing), canStart: Boolean(ongoing) || fin.length < maxT, nilaiAngka: myN ? Number(myN.nilai_angka) : null } : null,
              stats: auth.role !== 'Siswa' ? { pesertaSelesai: new Set(hsl.filter(h => h.status_pengerjaan === 'SELESAI').map(h => h.siswa_id)).size, totalSiswa, menungguKoreksi: hsl.filter(h => h.status_pengerjaan === 'SELESAI' && h.status_koreksi !== 'SELESAI').length } : null
            };
          })
        }
      };
    }

    case 'assessment.save': {
      const { penugasan } = await sbAssertPenugasanAccess(auth, payload.penugasanId, 'write');
      let aid = payload.asesmenId;
      if (aid) {
        await sbUpdate('asesmen', 'asesmen_id', aid, { judul: payload.judul, jenis_asesmen: payload.jenisAsesmen, durasi_menit: payload.durasiMenit, dibuka_at: payload.dibukaAt, ditutup_at: payload.ditutupAt, acak_soal: payload.acakSoal ? 'TRUE' : 'FALSE', acak_opsi: payload.acakOpsi ? 'TRUE' : 'FALSE', izinkan_ulang: payload.izinkanUlang ? 'TRUE' : 'FALSE', maks_percobaan: payload.maksPercobaan || 1, status: payload.status || 'Published', updated_at: ts });
      } else {
        aid = sbGenId('ASM');
        await sbInsert('asesmen', { asesmen_id: aid, penugasan_id: penugasan.penugasan_id, judul: payload.judul, jenis_asesmen: payload.jenisAsesmen, durasi_menit: payload.durasiMenit, dibuka_at: payload.dibukaAt, ditutup_at: payload.ditutupAt, acak_soal: payload.acakSoal ? 'TRUE' : 'FALSE', acak_opsi: payload.acakOpsi ? 'TRUE' : 'FALSE', izinkan_ulang: payload.izinkanUlang ? 'TRUE' : 'FALSE', maks_percobaan: payload.maksPercobaan || 1, status: payload.status || 'Published', created_at: ts, updated_at: ts });
        const [soalAll, opsiAll] = await Promise.all([sbSelect('bank_soal'), sbSelect('opsi_soal')]);
        const sMap = new Map(soalAll.map(s => [s.soal_id, s]));
        const snaps = (payload.items || []).map((it, idx) => {
          const s = sMap.get(it.soalId);
          if (!s) return null;
          const opsi = opsiAll.filter(o => o.soal_id === s.soal_id).sort((a, b) => a.urutan - b.urutan).map(o => ({ kodeOpsi: o.kode_opsi, teksOpsi: o.teks_opsi, isBenar: o.is_benar === 'TRUE' }));
          return { asesmen_soal_id: sbGenId('ASO'), asesmen_id: aid, soal_id: s.soal_id, urutan: idx + 1, bobot: Number(it.bobot || 10), soal_snapshot_json: JSON.stringify({ soalId: s.soal_id, jenisSoal: s.jenis_soal, pertanyaan: s.pertanyaan, kunciJawaban: s.kunci_jawaban, opsi }), created_at: ts };
        }).filter(Boolean);
        if (snaps.length > 0) await sbInsert('asesmen_soal', snaps);
      }
      return { message: `Asesmen "${payload.judul}" disimpan.`, data: { asesmenId: aid } };
    }

    case 'assessment.delete':
      await sbUpdate('asesmen', 'asesmen_id', payload.asesmenId, { status: 'Nonaktif', deleted_at: ts, updated_at: ts });
      return { message: 'Asesmen dihapus.', data: { asesmenId: payload.asesmenId } };

    case 'assessment.startAttempt': {
      const a = (await sbSelect('asesmen', { eq: { asesmen_id: payload.asesmenId } }))[0];
      if (!a || a.deleted_at || a.status !== 'Published') throw new SbAppError('RES_404', 'Asesmen tidak ditemukan.');
      const { ctx } = await sbAssertPenugasanAccess(auth, a.penugasan_id, 'read');
      const durasiSec = Number(a.durasi_menit || 30) * 60;
      const mine = await sbSelect('hasil_asesmen', { eq: { asesmen_id: a.asesmen_id, siswa_id: ctx.siswaId } });
      let active = mine.find(h => h.status_pengerjaan === 'SEDANG_DIKERJAKAN');
      let sisaDetik = durasiSec;
      if (active) {
        sisaDetik = Math.max(0, durasiSec - Math.floor((Date.now() - new Date(active.mulai_at).getTime()) / 1000));
      } else {
        active = { hasil_id: sbGenId('HSL'), asesmen_id: a.asesmen_id, siswa_id: ctx.siswaId, percobaan_ke: mine.length + 1, mulai_at: ts, status_pengerjaan: 'SEDANG_DIKERJAKAN', status_koreksi: 'BELUM_SELESAI', created_at: ts };
        await sbInsert('hasil_asesmen', active);
      }
      let soalRows = await sbSelect('asesmen_soal', { eq: { asesmen_id: a.asesmen_id }, order: 'urutan' });
      const questions = soalRows.map(s => {
        const snap = JSON.parse(s.soal_snapshot_json || '{}');
        return { asesmenSoalId: s.asesmen_soal_id, jenisSoal: snap.jenisSoal, pertanyaan: snap.pertanyaan, bobot: Number(s.bobot || 10), opsi: (snap.opsi || []).map(o => ({ kodeOpsi: o.kodeOpsi, teksOpsi: o.teksOpsi })) };
      });
      const saved = {};
      (await sbSelect('jawaban_asesmen', { eq: { hasil_id: active.hasil_id } })).forEach(j => { try { saved[j.asesmen_soal_id] = JSON.parse(j.jawaban_siswa_json); } catch (e) {} });
      return { message: 'Ujian siap.', data: { hasilId: active.hasil_id, judul: a.judul, jenisAsesmen: a.jenis_asesmen, durasiMenit: Number(a.durasi_menit), sisaDetik, questions, savedAnswers: saved } };
    }

    case 'assessment.syncAnswers': {
      const ex = await sbSelect('jawaban_asesmen', { eq: { hasil_id: payload.hasilId } });
      const exMap = new Map(ex.map(j => [j.asesmen_soal_id, j]));
      const ins = [];
      for (const [asoId, val] of Object.entries(payload.answers || {})) {
        const jsonVal = JSON.stringify(val ?? '');
        if (exMap.has(asoId)) await sbUpdate('jawaban_asesmen', 'jawaban_id', exMap.get(asoId).jawaban_id, { jawaban_siswa_json: jsonVal, updated_at: ts });
        else ins.push({ jawaban_id: sbGenId('JWB'), hasil_id: payload.hasilId, asesmen_soal_id: asoId, jawaban_siswa_json: jsonVal, status_koreksi: 'BELUM_KOREKSI', updated_at: ts });
      }
      if (ins.length > 0) await sbInsert('jawaban_asesmen', ins);
      return { message: 'Tersinkron.', data: { syncedAt: ts } };
    }

    case 'assessment.submitAttempt': {
      const h = (await sbSelect('hasil_asesmen', { eq: { hasil_id: payload.hasilId } }))[0];
      const a = (await sbSelect('asesmen', { eq: { asesmen_id: h.asesmen_id } }))[0];
      const p = (await sbSelect('penugasan_guru', { eq: { penugasan_id: a.penugasan_id } }))[0];
      await sbDispatchAction('assessment.syncAnswers', auth, payload);
      const [soalRows, jRows] = await Promise.all([sbSelect('asesmen_soal', { eq: { asesmen_id: a.asesmen_id } }), sbSelect('jawaban_asesmen', { eq: { hasil_id: h.hasil_id } })]);
      const jMap = new Map(jRows.map(j => [j.asesmen_soal_id, j]));
      let totalBobot = 0, totalSkor = 0, hasEssay = false;
      for (const s of soalRows) {
        const snap = JSON.parse(s.soal_snapshot_json || '{}');
        const bobot = Number(s.bobot || 10);
        totalBobot += bobot;
        const j = jMap.get(s.asesmen_soal_id);
        let ans = '';
        if (j) try { ans = JSON.parse(j.jawaban_siswa_json || '""'); } catch (e) {}
        if (snap.jenisSoal === 'PG') {
          const ok = String(ans).trim().toUpperCase() === String(snap.kunciJawaban || '').trim().toUpperCase();
          const skor = ok ? bobot : 0;
          totalSkor += skor;
          if (j) await sbUpdate('jawaban_asesmen', 'jawaban_id', j.jawaban_id, { is_benar: ok ? 'TRUE' : 'FALSE', skor_didapat: skor, status_koreksi: 'TERKOREKSI', updated_at: ts });
        } else {
          hasEssay = true;
          if (j) await sbUpdate('jawaban_asesmen', 'jawaban_id', j.jawaban_id, { status_koreksi: 'MENUNGGU_KOREKSI', updated_at: ts });
        }
      }
      const nilai100 = Math.round((totalSkor / (totalBobot || 1)) * 100);
      await sbUpdate('hasil_asesmen', 'hasil_id', h.hasil_id, { selesai_at: ts, status_pengerjaan: 'SELESAI', status_koreksi: hasEssay ? 'MENUNGGU_KOREKSI' : 'SELESAI' });
      const exN = (await sbSelect('nilai', { eq: { sumber_jenis: 'ASESMEN', sumber_id: a.asesmen_id, siswa_id: h.siswa_id } }))[0];
      if (exN) await sbUpdate('nilai', 'nilai_id', exN.nilai_id, { nilai_angka: Math.max(Number(exN.nilai_angka), nilai100), dinilai_at: ts, published_at: ts });
      else await sbInsert('nilai', { nilai_id: sbGenId('NIL'), siswa_id: h.siswa_id, penugasan_id: p.penugasan_id, sumber_jenis: 'ASESMEN', sumber_id: a.asesmen_id, nilai_angka: nilai100, nilai_maksimal: 100, bobot_persen: Number(p.bobot_asesmen || 50), penilai_user_id: 'SYSTEM', dinilai_at: ts, status_publikasi: 'PUBLISHED', published_at: ts });
      return { message: hasEssay ? 'Ujian dikumpulkan! Esai menunggu koreksi guru.' : `Ujian selesai! Skor PG: ${nilai100}/100.`, data: { hasilId: h.hasil_id, nilaiSkala100: nilai100 } };
    }

    case 'assessment.listResultsForTeacher': {
      const a = (await sbSelect('asesmen', { eq: { asesmen_id: payload.asesmenId } }))[0];
      const { penugasan } = await sbAssertPenugasanAccess(auth, a.penugasan_id, 'read');
      const [students, hasil, soal, jAll] = await Promise.all([sbGetActiveStudentsInClass(penugasan.kelas_id), sbSelect('hasil_asesmen', { eq: { asesmen_id: a.asesmen_id } }), sbSelect('asesmen_soal', { eq: { asesmen_id: a.asesmen_id } }), sbSelect('jawaban_asesmen')]);
      const sMap = new Map(soal.map(s => [s.asesmen_soal_id, { ...s, snap: JSON.parse(s.soal_snapshot_json || '{}') }]));
      const totBobot = soal.reduce((acc, s) => acc + Number(s.bobot || 10), 0) || 1;
      const hMap = new Map(hasil.map(h => [h.siswa_id, h]));
      return {
        message: 'Hasil dimuat.',
        data: {
          asesmen: { asesmenId: a.asesmen_id, judul: a.judul },
          results: students.map(st => {
            const h = hMap.get(st.siswaId);
            if (!h) return { ...st, hasilId: '', statusPengerjaan: 'BELUM_MULAI', nilaiSkala100: null, answers: [] };
            const ans = jAll.filter(j => j.hasil_id === h.hasil_id).map(j => {
              const s = sMap.get(j.asesmen_soal_id);
              let val = ''; try { val = JSON.parse(j.jawaban_siswa_json || '""'); } catch (e) {}
              return { jawabanId: j.jawaban_id, jenisSoal: s?.snap?.jenisSoal || 'PG', pertanyaan: s?.snap?.pertanyaan || '', bobot: Number(s?.bobot || 10), jawabanSiswa: val, skorDidapat: Number(j.skor_didapat || 0), catatanPenilai: j.catatan_penilai || '' };
            });
            const totSkor = ans.reduce((acc, x) => acc + x.skorDidapat, 0);
            return { ...st, hasilId: h.hasil_id, statusPengerjaan: h.status_pengerjaan, nilaiSkala100: h.status_pengerjaan === 'SELESAI' ? Math.round((totSkor / totBobot) * 100) : null, answers: ans };
          })
        }
      };
    }

    case 'assessment.gradeEssayAnswer': {
      const j = (await sbSelect('jawaban_asesmen', { eq: { jawaban_id: payload.jawabanId } }))[0];
      const h = (await sbSelect('hasil_asesmen', { eq: { hasil_id: j.hasil_id } }))[0];
      const a = (await sbSelect('asesmen', { eq: { asesmen_id: h.asesmen_id } }))[0];
      await sbUpdate('jawaban_asesmen', 'jawaban_id', j.jawaban_id, { skor_didapat: Number(payload.skorDidapat), status_koreksi: 'TERKOREKSI', catatan_penilai: payload.catatanPenilai || '', updated_at: ts });
      const [soal, jAll] = await Promise.all([sbSelect('asesmen_soal', { eq: { asesmen_id: a.asesmen_id } }), sbSelect('jawaban_asesmen', { eq: { hasil_id: h.hasil_id } })]);
      const totBobot = soal.reduce((acc, s) => acc + Number(s.bobot || 10), 0) || 1;
      const totSkor = jAll.reduce((acc, x) => acc + Number(x.skor_didapat || 0), 0);
      const n100 = Math.round((totSkor / totBobot) * 100);
      const exN = (await sbSelect('nilai', { eq: { sumber_jenis: 'ASESMEN', sumber_id: a.asesmen_id, siswa_id: h.siswa_id } }))[0];
      if (exN) await sbUpdate('nilai', 'nilai_id', exN.nilai_id, { nilai_angka: n100, dinilai_at: ts });
      return { message: `Skor esai disimpan (${n100}/100).`, data: { nilaiSkala100: n100 } };
    }

    case 'grading.getGradebook': {
      const { penugasan } = await sbAssertPenugasanAccess(auth, payload.penugasanId, 'read');
      const rows = await sbComputeGradebookRows(penugasan);
      const pub = rows.filter(r => r.statusPublikasi === 'PUBLISHED').length;
      return { message: 'Buku nilai dimuat.', data: { config: { penugasanId: penugasan.penugasan_id, kkm: Number(penugasan.kkm || 75), bobotPresensi: Number(penugasan.bobot_presensi || 10), bobotTugas: Number(penugasan.bobot_tugas || 40), bobotAsesmen: Number(penugasan.bobot_asesmen || 50), isPublished: rows.length > 0 && pub === rows.length }, rows } };
    }

    case 'grading.publishFinalGrades': {
      const { penugasan } = await sbAssertPenugasanAccess(auth, payload.penugasanId, 'write');
      const rows = await sbComputeGradebookRows(penugasan);
      const st = payload.statusPublikasi === 'DRAFT' ? 'DRAFT' : 'PUBLISHED';
      const exAll = await sbSelect('nilai', { eq: { penugasan_id: penugasan.penugasan_id, sumber_jenis: 'NILAI_AKHIR' } });
      const exMap = new Map(exAll.map(n => [n.siswa_id, n]));
      const ins = [];
      for (const r of rows) {
        if (exMap.has(r.siswaId)) await sbUpdate('nilai', 'nilai_id', exMap.get(r.siswaId).nilai_id, { nilai_angka: r.nilaiAkhir, status_publikasi: st, published_at: st === 'PUBLISHED' ? ts : '', dinilai_at: ts });
        else ins.push({ nilai_id: sbGenId('NIL'), siswa_id: r.siswaId, penugasan_id: penugasan.penugasan_id, sumber_jenis: 'NILAI_AKHIR', sumber_id: penugasan.penugasan_id, nilai_angka: r.nilaiAkhir, nilai_maksimal: 100, bobot_persen: 100, penilai_user_id: auth.userId, dinilai_at: ts, catatan: r.tuntas ? 'Tuntas KKM' : 'Belum Tuntas', status_publikasi: st, published_at: st === 'PUBLISHED' ? ts : '' });
      }
      if (ins.length > 0) await sbInsert('nilai', ins);
      return { message: `Nilai Akhir (${st}) berhasil disimpan untuk ${rows.length} siswa.`, data: { ok: true } };
    }

    case 'grading.getStudentTranscript': {
      const ctx = await sbResolveContext(auth);
      if (!ctx.siswaId || ctx.activeKelasIds.size === 0) return { message: 'Belum ada kelas.', data: { rataRataTerbit: 0, totalMapel: 0, mapelTuntas: 0, subjects: [] } };
      const [allPRaw, allN, allT, allA, allS, myPres] = await Promise.all([
        sbSelect('penugasan_guru'),
        sbSelect('nilai', { eq: { siswa_id: ctx.siswaId } }),
        sbSelect('tugas'), sbSelect('asesmen'), sbSelect('sesi_pembelajaran'),
        sbSelect('presensi_siswa', { eq: { siswa_id: ctx.siswaId } })
      ]);
      const allP = allPRaw.filter(p => isAktif(p.status));
      const myP = await sbEnrichPenugasan(allP.filter(p => ctx.activeKelasIds.has(p.kelas_id)));
      const tMap = new Map(allT.map(t => [t.tugas_id, t.judul]));
      const aMap = new Map(allA.map(a => [a.asesmen_id, a.judul]));
      let sum = 0, cnt = 0, tuntasCnt = 0;
      const subjects = myP.map(p => {
        const pN = allN.filter(n => n.penugasan_id === p.penugasanId);
        const sIds = new Set(allS.filter(s => s.penugasan_id === p.penugasanId).map(s => s.sesi_id));
        const pr = myPres.filter(x => sIds.has(x.sesi_id));
        const persenHadir = pr.length > 0 ? Math.round((pr.filter(x => x.status_hadir === 'H').length / pr.length) * 100) : 100;
        const fin = pN.find(n => n.sumber_jenis === 'NILAI_AKHIR' && n.status_publikasi === 'PUBLISHED');
        const nilaiAkhir = fin ? Number(fin.nilai_angka) : null;
        const tuntas = nilaiAkhir !== null ? nilaiAkhir >= p.kkm : null;
        if (nilaiAkhir !== null) { sum += nilaiAkhir; cnt++; if (tuntas) tuntasCnt++; }
        return {
          ...p, persenHadir, nilaiAkhir, tuntas,
          tugasItems: pN.filter(n => n.sumber_jenis === 'TUGAS').map(n => ({ judul: tMap.get(n.sumber_id) || 'Tugas', nilai: Number(n.nilai_angka) })),
          asesmenItems: pN.filter(n => n.sumber_jenis === 'ASESMEN').map(n => ({ judul: aMap.get(n.sumber_id) || 'Asesmen', nilai: Number(n.nilai_angka) }))
        };
      });
      return { message: 'Transkrip dimuat.', data: { rataRataTerbit: cnt > 0 ? Math.round(sum / cnt) : 0, totalMapel: subjects.length, mapelTuntas: tuntasCnt, countPublished: cnt, subjects } };
    }

    // --- TAHAP 6: SETTINGS, AUDIT, NOTIFIKASI, ANALITIK & WALI KELAS ---
    case 'settings.list': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      const rows = await sbSelect('pengaturan');
      return { message: 'Pengaturan dimuat.', data: { settings: rows.map(r => ({ kunci: r.kunci, nilai: r.nilai, jenisNilai: r.jenis_nilai, keterangan: r.keterangan })) } };
    }

    case 'settings.save': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      for (const it of (payload.items || [])) {
        await sbUpdate('pengaturan', 'kunci', it.kunci, { nilai: it.nilai, updated_at: ts, updated_by_user_id: auth.userId });
      }
      return { message: 'Pengaturan disimpan.', data: { ok: true } };
    }

    case 'audit.list': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      const [logs, users] = await Promise.all([sbSelect('audit_log'), sbSelect('users', { columns: 'user_id,nama_lengkap' })]);
      const uMap = new Map(users.map(u => [u.user_id, u.nama_lengkap]));
      return { message: 'Audit log dimuat.', data: { logs: logs.slice(-(payload.limit || 100)).reverse().map(l => ({ logId: l.log_id, userId: l.user_id, namaUser: uMap.get(l.user_id) || l.user_id, aksi: l.aksi, modul: l.modul, keterangan: l.keterangan, createdAt: l.created_at })) } };
    }

    case 'notification.list': {
      const mine = (await sbSelect('notifikasi', { eq: { user_id: auth.userId } })).reverse();
      return { message: 'Notifikasi dimuat.', data: { unreadCount: mine.filter(n => n.status_baca !== 'DIBACA').length, notifications: mine.slice(0, 30).map(n => ({ notifikasiId: n.notifikasi_id, judul: n.judul, pesan: n.pesan, jenis: n.jenis, statusBaca: n.status_baca, createdAt: n.created_at })) } };
    }

    case 'notification.markRead': {
      if (payload.markAll) {
        await sb.from('notifikasi').update({ status_baca: 'DIBACA', dibaca_at: ts }).eq('user_id', auth.userId);
      } else if (payload.notifikasiId) {
        await sbUpdate('notifikasi', 'notifikasi_id', payload.notifikasiId, { status_baca: 'DIBACA', dibaca_at: ts });
      }
      return { message: 'Notifikasi ditandai sudah dibaca.', data: { unreadCount: 0 } };
    }

    case 'report.getAnalyticsDashboard': {
      if (auth.role !== 'Admin') throw new SbAppError('AUTH_403', 'Khusus Admin.');
      const [kelasRaw, angRaw, mat, ses, tgs, asm] = await Promise.all([
        sbSelect('kelas'),
        sbSelect('anggota_kelas'),
        sbSelect('materi'), sbSelect('sesi_pembelajaran'), sbSelect('tugas'), sbSelect('asesmen')
      ]);
      const kelas = kelasRaw.filter(k => isAktif(k.status));
      const ang = angRaw.filter(a => isAktif(a.status_keanggotaan));
      const cMap = new Map();
      ang.forEach(a => cMap.set(a.kelas_id, (cMap.get(a.kelas_id) || 0) + 1));
      return {
        message: 'Analitik dimuat.',
        data: {
          studentsPerClass: kelas.map(k => ({ kelasId: k.kelas_id, namaKelas: k.nama_kelas, jumlahSiswa: cMap.get(k.kelas_id) || 0 })),
          contentActivity: { materi: mat.filter(m => !m.deleted_at).length, sesi: ses.length, tugas: tgs.filter(t => !t.deleted_at).length, asesmen: asm.filter(a => !a.deleted_at).length }
        }
      };
    }

    case 'report.getWaliKelasRecap': {
      const ctx = await sbResolveContext(auth);
      const allK = (await sbSelect('kelas')).filter(k => isAktif(k.status));
      const allowed = auth.role === 'Admin' ? allK : allK.filter(k => k.wali_kelas_id === ctx.guruId);
      if (allowed.length === 0) return { message: 'Tidak ada kelas wali.', data: { availableClasses: [], selectedKelas: null, subjects: [], students: [] } };
      const target = payload.kelasId ? allowed.find(k => k.kelas_id === payload.kelasId) : allowed[0];
      const [penRaw, mapelAll, students] = await Promise.all([
        sbSelect('penugasan_guru', { eq: { kelas_id: target.kelas_id } }),
        sbSelect('mapel'),
        sbGetActiveStudentsInClass(target.kelas_id)
      ]);
      const penAll = penRaw.filter(p => isAktif(p.status));
      const mMap = new Map(mapelAll.map(m => [m.mapel_id, m]));
      const subjects = penAll.map(p => ({ penugasanId: p.penugasan_id, kodeMapel: mMap.get(p.mapel_id)?.kode_mapel || '-', namaMapel: mMap.get(p.mapel_id)?.nama_mapel || '-', kkm: Number(p.kkm || 75) }));
      const gbByPen = {};
      for (const p of penAll) {
        const rows = await sbComputeGradebookRows(p);
        gbByPen[p.penugasan_id] = new Map(rows.map(r => [r.siswaId, r]));
      }
      return {
        message: 'Rekap Wali Kelas dimuat.',
        data: {
          availableClasses: allowed.map(k => ({ kelasId: k.kelas_id, namaKelas: k.nama_kelas })),
          selectedKelas: { kelasId: target.kelas_id, namaKelas: target.nama_kelas },
          subjects,
          students: students.map(st => {
            const scores = {}; let sum = 0, sumH = 0, cnt = 0;
            subjects.forEach(s => {
              const r = gbByPen[s.penugasanId]?.get(st.siswaId);
              const val = r ? r.nilaiAkhir : 0, had = r ? r.nilaiPresensi : 100;
              scores[s.penugasanId] = { nilaiAkhir: val, tuntas: val >= s.kkm, persenHadir: had };
              sum += val; sumH += had; cnt++;
            });
            return { ...st, scores, rataRataUmum: cnt > 0 ? Math.round(sum / cnt) : 0, rataRataHadir: cnt > 0 ? Math.round(sumH / cnt) : 100 };
          })
        }
      };
    }

    case 'archive.runManualBackup':
    case 'archive.setupWeeklyTrigger':
    case 'archive.runOneClick':
      return { message: 'Mode Supabase PostgreSQL aktif: pencadangan otomatis dikelola oleh Supabase Dashboard.', data: { mode: 'supabase' } };

    default:
      throw new SbAppError('RES_404', `Action "${action}" tidak dikenali pada Supabase Adapter.`);
  }
}
