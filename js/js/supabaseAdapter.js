/**
 * ============================================================================
 * E-NAVIA v2.0 - SUPABASE API ADAPTER (DROP-IN REPLACEMENT FOR callApi)
 * File: js/supabaseAdapter.js
 * Fungsi: Mengarahkan seluruh pemanggilan callApi(action, payload) di index.html
 *         langsung ke Supabase PostgreSQL (< 150 ms) dengan format respons
 *         dan struktur kolom yang 100% kompatibel dengan E-NAVIA v2.0.
 * ============================================================================
 */

// 1. ISI KREDENSIAL PUBLIK SUPABASE ANDA DI SINI (Project Settings -> API)
const SUPABASE_CONFIG = {
  URL: 'https://dzpgbnlxlvzrzxxdtiim.supabase.co/rest/v1/',
  ANON_KEY: 'sb_publishable_9_3PkaQr7lW-TdAldrL5TA_-NG6u39Z'
};

let _sbClient = null;

function getSupabaseClient() {
  if (_sbClient) return _sbClient;
  const savedUrl = localStorage.getItem('ENAVIA_SUPA_URL') || SUPABASE_CONFIG.URL;
  const savedKey = localStorage.getItem('ENAVIA_SUPA_KEY') || SUPABASE_CONFIG.ANON_KEY;

  if (!window.supabase || !savedUrl || savedUrl.includes('YOUR-PROJECT-REF')) {
    throw new Error('Konfigurasi SUPABASE_URL dan SUPABASE_ANON_KEY belum diisi.');
  }
  _sbClient = window.supabase.createClient(savedUrl, savedKey);
  return _sbClient;
}

/**
 * Helper mengonversi key object snake_case PostgreSQL -> UPPERCASE_SNAKE
 * agar 100% cocok dengan template rendering index.html E-NAVIA v2.0
 */
function toUpperKeys(row) {
  if (!row || typeof row !== 'object') return row;
  const out = {};
  Object.keys(row).forEach(k => {
    out[k.toUpperCase()] = row[k];
  });
  return out;
}

function genId(prefix) {
  const rand = Math.random().toString(36).substring(2, 10).toUpperCase();
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  return `${prefix}-${ts}${rand}`;
}

function okResponse(message, data = {}) {
  return {
    success: true,
    code: 'OK_200',
    message,
    data,
    meta: { serverTime: new Date().toISOString(), source: 'SUPABASE' }
  };
}

function errResponse(code, message) {
  return {
    success: false,
    code: code || 'VAL_400',
    message,
    data: null
  };
}

/**
 * Validasi sesi aktif dari tabel user_sessions
 */
async function validateSupabaseSession(sb, token) {
  if (!token) return null;
  const { data: sess } = await sb
    .from('user_sessions')
    .select('*')
    .eq('token', token)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();

  if (!sess) return null;

  const { data: u } = await sb
    .from('users')
    .select('user_id, username, nama_lengkap, email, status, token_version, wajib_ganti_sandi, deleted_at')
    .eq('user_id', sess.user_id)
    .maybeSingle();

  if (!u || u.deleted_at || u.status !== 'Aktif' || Number(u.token_version) !== Number(sess.token_version)) {
    return null;
  }

  return {
    userId: u.user_id,
    username: u.username,
    nama: u.nama_lengkap,
    email: u.email,
    role: sess.role_name,
    tokenVersion: u.token_version,
    wajibGantiSandi: Boolean(u.wajib_ganti_sandi)
  };
}

/**
 * Pengganti langsung fungsi callApi(action, payload) di index.html
 */
async function callApiSupabase(action, payload = {}) {
  const start = performance.now();
  const sb = getSupabaseClient();
  const token = STORE.token || localStorage.getItem('ENAVIA_TOKEN') || '';

  try {
    // 1. Rute Publik
    if (action === 'system.ping') {
      return okResponse('Pong! Supabase PostgreSQL Aktif.', { version: '2.0.0-SUPABASE' });
    }

    if (action === 'auth.login') {
      const { data, error } = await sb.rpc('enavia_login', {
        p_identifier: String(payload.username || payload.identifier || '').trim(),
        p_password: String(payload.password || '')
      });
      if (error) return errResponse('SYS_500', error.message);
      return data;
    }

    // 2. Validasi Sesi Terproteksi
    const auth = await validateSupabaseSession(sb, token);
    if (!auth) {
      if (typeof clearSession === 'function') clearSession();
      if (typeof showLoginScreen === 'function') showLoginScreen();
      return errResponse('AUTH_401', 'Sesi Anda telah berakhir. Silakan masuk kembali.');
    }

    // 3. Routing Action E-NAVIA v2.0
    switch (action) {
      case 'auth.me':
        return okResponse('Profil sesi aktif.', auth);

      case 'auth.logout': {
        await sb.from('users').update({ token_version: auth.tokenVersion + 1 }).eq('user_id', auth.userId);
        await sb.from('user_sessions').delete().eq('user_id', auth.userId);
        return okResponse('Berhasil keluar dari aplikasi.', { loggedOut: true });
      }

      case 'auth.changePassword': {
        const { data, error } = await sb.rpc('enavia_change_password', {
          p_token: token,
          p_old_password: payload.oldPassword,
          p_new_password: payload.newPassword
        });
        if (error) return errResponse('SYS_500', error.message);
        return data;
      }

      case 'app.bootstrap': {
        const [tapelRes, semRes, notifRes] = await Promise.all([
          sb.from('tahun_ajaran').select('*').eq('status', 'Aktif').maybeSingle(),
          sb.from('semester').select('*').eq('status', 'Aktif').maybeSingle(),
          sb.from('notifikasi').select('*').eq('user_id', auth.userId).neq('status_baca', 'DIBACA').order('created_at', { ascending: false }).limit(10)
        ]);
        const unreads = (notifRes.data || []).map(toUpperKeys);
        return okResponse('Bootstrap dimuat.', {
          user: auth,
          activeTapel: toUpperKeys(tapelRes.data),
          activeSemester: toUpperKeys(semRes.data),
          unreadNotificationCount: unreads.length,
          recentNotifications: unreads
        });
      }

      case 'admin.getDashboardSummary': {
        const [uRes, urRes, rRes, kRes, mRes, matRes, tgsRes, aseRes, logRes] = await Promise.all([
          sb.from('users').select('user_id, nama_lengkap, status, locked_until').is('deleted_at', null),
          sb.from('user_roles').select('user_id, role_id').eq('status', 'Aktif'),
          sb.from('roles').select('role_id, nama_role'),
          sb.from('kelas').select('kelas_id', { count: 'exact', head: true }).eq('status', 'Aktif'),
          sb.from('mapel').select('mapel_id', { count: 'exact', head: true }).eq('status', 'Aktif'),
          sb.from('materi').select('materi_id', { count: 'exact', head: true }).is('deleted_at', null),
          sb.from('tugas').select('tugas_id', { count: 'exact', head: true }).is('deleted_at', null),
          sb.from('asesmen').select('asesmen_id', { count: 'exact', head: true }).is('deleted_at', null),
          sb.from('audit_log').select('*').order('created_at', { ascending: false }).limit(10)
        ]);

        const roleMap = new Map((rRes.data || []).map(r => [r.role_id, r.nama_role]));
        const userRoleMap = new Map((urRes.data || []).map(ur => [ur.user_id, roleMap.get(ur.role_id) || 'Siswa']));
        const userNameMap = new Map();
        let totalSiswa = 0, totalGuru = 0, totalAdmin = 0, totalTerkunci = 0;
        const now = Date.now();

        (uRes.data || []).forEach(u => {
          userNameMap.set(u.user_id, u.nama_lengkap);
          const role = userRoleMap.get(u.user_id) || 'Siswa';
          if (u.status === 'Aktif') {
            if (role === 'Admin') totalAdmin++;
            else if (role === 'Guru') totalGuru++;
            else totalSiswa++;
          }
          if (u.locked_until && new Date(u.locked_until).getTime() > now) totalTerkunci++;
        });

        return okResponse('Ringkasan dashboard dimuat.', {
          stats: {
            totalSiswa, totalGuru, totalAdmin,
            totalPengguna: (uRes.data || []).length,
            totalTerkunci,
            totalKelas: kRes.count || 0,
            totalMapel: mRes.count || 0,
            totalMateri: matRes.count || 0,
            totalTugas: tgsRes.count || 0,
            totalAsesmen: aseRes.count || 0
          },
          recentAudit: (logRes.data || []).map(l => ({
            logId: l.log_id,
            userId: l.user_id,
            namaUser: userNameMap.get(l.user_id) || l.user_id,
            aksi: l.aksi,
            modul: l.modul,
            keterangan: l.keterangan,
            createdAt: l.created_at
          }))
        });
      }

      case 'users.list': {
        const [uRes, urRes, rRes, sRes, gRes, akRes, kRes] = await Promise.all([
          sb.from('users').select('*').is('deleted_at', null).order('created_at', { ascending: false }),
          sb.from('user_roles').select('user_id, role_id').eq('status', 'Aktif'),
          sb.from('roles').select('role_id, nama_role'),
          sb.from('siswa').select('*'),
          sb.from('guru').select('*'),
          sb.from('anggota_kelas').select('siswa_id, kelas_id').eq('status_keanggotaan', 'Aktif'),
          sb.from('kelas').select('kelas_id, nama_kelas')
        ]);

        const roleMap = new Map((rRes.data || []).map(r => [r.role_id, r.nama_role]));
        const userRoleMap = new Map((urRes.data || []).map(ur => [ur.user_id, roleMap.get(ur.role_id) || 'Siswa']));
        const siswaMap = new Map((sRes.data || []).map(s => [s.user_id, s]));
        const guruMap = new Map((gRes.data || []).map(g => [g.user_id, g]));
        const kelasMap = new Map((kRes.data || []).map(k => [k.kelas_id, k.nama_kelas]));
        const kelasBySiswa = new Map((akRes.data || []).map(a => [a.siswa_id, kelasMap.get(a.kelas_id) || '-']));
        const now = Date.now();

        const users = (uRes.data || []).map(u => {
          const role = userRoleMap.get(u.user_id) || 'Siswa';
          const siswa = siswaMap.get(u.user_id);
          const guru = guruMap.get(u.user_id);
          const isLocked = Boolean(u.locked_until && new Date(u.locked_until).getTime() > now);
          return {
            userId: u.user_id,
            username: u.username,
            namaLengkap: u.nama_lengkap,
            email: u.email || '',
            role,
            status: u.status,
            isLocked,
            lockedUntil: isLocked ? u.locked_until : '',
            failedLoginCount: u.failed_login_count || 0,
            wajibGantiSandi: Boolean(u.wajib_ganti_sandi),
            lastLoginAt: u.last_login_at || '',
            createdAt: u.created_at || '',
            nis: siswa ? siswa.nis : '',
            nisn: siswa ? siswa.nisn : '',
            jenisKelamin: siswa ? siswa.jenis_kelamin : '',
            kelasNama: siswa ? (kelasBySiswa.get(siswa.siswa_id) || '-') : '-',
            nip: guru ? guru.nip : '',
            noHp: guru ? guru.no_hp : ''
          };
        });

        return okResponse('Daftar pengguna dimuat.', { users, total: users.length });
      }

      case 'users.save': {
        const { userId, username, namaLengkap, email, role, password, nis, nisn, jenisKelamin, nip, noHp } = payload;
        if (userId) {
          const patch = { username, nama_lengkap: namaLengkap, email, updated_at: new Date().toISOString() };
          if (password) {
            const { data: hashed } = await sb.rpc('enavia_hash_password', { p_plain: password });
            patch.password_hash = hashed;
            patch.wajib_ganti_sandi = true;
          }
          const { error } = await sb.from('users').update(patch).eq('user_id', userId);
          if (error) return errResponse('VAL_400', error.message);

          if (role === 'Siswa') {
            await sb.from('siswa').update({ nis: nis || username, nisn: nisn || '', jenis_kelamin: jenisKelamin || '' }).eq('user_id', userId);
          } else if (role === 'Guru') {
            await sb.from('guru').update({ nip: nip || username, no_hp: noHp || '' }).eq('user_id', userId);
          }
          return okResponse(`Data pengguna "${namaLengkap}" berhasil diperbarui.`, { userId });
        }

        const newUserId = genId('USR');
        const { data: hashed } = await sb.rpc('enavia_hash_password', { p_plain: password || '123456' });
        const roleId = role === 'Admin' ? 'ROL-ADMIN' : (role === 'Guru' ? 'ROL-GURU' : 'ROL-SISWA');

        const { error: insErr } = await sb.from('users').insert({
          user_id: newUserId,
          username,
          email: email || `${username}@smpn1panawangan.sch.id`,
          password_hash: hashed,
          password_salt: 'BCRYPT',
          nama_lengkap: namaLengkap,
          status: 'Aktif',
          wajib_ganti_sandi: true
        });
        if (insErr) return errResponse('BIZ_409', `Username "${username}" sudah terdaftar atau tidak valid.`);

        await sb.from('user_roles').insert({
          user_role_id: genId('URL'),
          user_id: newUserId,
          role_id: roleId,
          status: 'Aktif',
          assigned_by_user_id: auth.userId
        });

        if (role === 'Siswa') {
          await sb.from('siswa').insert({
            siswa_id: genId('SIS'),
            user_id: newUserId,
            nis: nis || username,
            nisn: nisn || '',
            jenis_kelamin: jenisKelamin || '',
            status: 'Aktif'
          });
        } else if (role === 'Guru') {
          await sb.from('guru').insert({
            guru_id: genId('GRU'),
            user_id: newUserId,
            nip: nip || username,
            no_hp: noHp || '',
            status: 'Aktif'
          });
        }
        return okResponse(`Akun ${role} "${namaLengkap}" berhasil dibuat.`, { userId: newUserId });
      }

      case 'users.importBatch': {
        const rows = Array.isArray(payload.rows) ? payload.rows : [];
        const { data: existing } = await sb.from('users').select('username');
        const existSet = new Set((existing || []).map(u => u.username.toLowerCase()));
        const { data: defaultHash } = await sb.rpc('enavia_hash_password', { p_plain: '123456' });

        const usersToInsert = [];
        const rolesToInsert = [];
        const siswaToInsert = [];
        let skipped = 0;

        for (const r of rows) {
          const nis = String(r.nis || '').trim();
          const nama = String(r.namaLengkap || '').trim();
          if (!nis || !nama || existSet.has(nis.toLowerCase())) {
            skipped++;
            continue;
          }
          existSet.add(nis.toLowerCase());
          const uid = genId('USR');
          let passHash = defaultHash;
          if (r.password && r.password !== '123456') {
            const { data: customH } = await sb.rpc('enavia_hash_password', { p_plain: r.password });
            passHash = customH;
          }
          usersToInsert.push({
            user_id: uid,
            username: nis,
            email: r.email || `${nis}@smpn1panawangan.sch.id`,
            password_hash: passHash,
            password_salt: 'BCRYPT',
            nama_lengkap: nama,
            status: 'Aktif',
            wajib_ganti_sandi: true
          });
          rolesToInsert.push({
            user_role_id: genId('URL'),
            user_id: uid,
            role_id: 'ROL-SISWA',
            status: 'Aktif',
            assigned_by_user_id: auth.userId
          });
          siswaToInsert.push({
            siswa_id: genId('SIS'),
            user_id: uid,
            nis,
            nisn: r.nisn || '',
            jenis_kelamin: r.jenisKelamin || '',
            status: 'Aktif'
          });
        }

        if (usersToInsert.length > 0) {
          await sb.from('users').insert(usersToInsert);
          await sb.from('user_roles').insert(rolesToInsert);
          await sb.from('siswa').insert(siswaToInsert);
        }
        return okResponse(`Berhasil mengimpor ${usersToInsert.length} siswa baru.${skipped > 0 ? ` (${skipped} baris dilewati)` : ''}`, {
          added: usersToInsert.length,
          skipped
        });
      }

      case 'users.toggleStatus': {
        const { data: u } = await sb.from('users').select('status, nama_lengkap, token_version').eq('user_id', payload.userId).single();
        const next = u.status === 'Aktif' ? 'Nonaktif' : 'Aktif';
        await sb.from('users').update({ status: next, token_version: u.token_version + 1 }).eq('user_id', payload.userId);
        return okResponse(`Akun "${u.nama_lengkap}" kini berstatus ${next}.`, { status: next });
      }

      case 'users.unlockAccount': {
        await sb.from('users').update({ failed_login_count: 0, locked_until: null }).eq('user_id', payload.userId);
        return okResponse('Kunci akun berhasil dibuka.');
      }

      case 'users.resetPassword': {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let tempPassword = '';
        for (let i = 0; i < 6; i++) tempPassword += chars[Math.floor(Math.random() * chars.length)];
        const { data: hashed } = await sb.rpc('enavia_hash_password', { p_plain: tempPassword });
        const { data: u } = await sb.from('users').select('username, nama_lengkap, token_version').eq('user_id', payload.userId).single();
        await sb.from('users').update({
          password_hash: hashed,
          wajib_ganti_sandi: true,
          failed_login_count: 0,
          locked_until: null,
          token_version: u.token_version + 1
        }).eq('user_id', payload.userId);

        return okResponse('Kata sandi berhasil direset.', {
          userId: payload.userId,
          username: u.username,
          namaLengkap: u.nama_lengkap,
          tempPassword
        });
      }

      case 'academic.getMaster': {
        const [tapel, sem, kls, ak, mpl, png, gRes, sRes, uRes] = await Promise.all([
          sb.from('tahun_ajaran').select('*'),
          sb.from('semester').select('*'),
          sb.from('kelas').select('*'),
          sb.from('anggota_kelas').select('*'),
          sb.from('mapel').select('*'),
          sb.from('penugasan_guru').select('*'),
          sb.from('guru').select('*').eq('status', 'Aktif'),
          sb.from('siswa').select('*').eq('status', 'Aktif'),
          sb.from('users').select('user_id, nama_lengkap').is('deleted_at', null)
        ]);
        const uMap = new Map((uRes.data || []).map(u => [u.user_id, u.nama_lengkap]));
        return okResponse('Data master akademik dimuat.', {
          tapel: (tapel.data || []).map(toUpperKeys),
          semester: (sem.data || []).map(toUpperKeys),
          kelas: (kls.data || []).map(toUpperKeys),
          anggotaKelas: (ak.data || []).map(toUpperKeys),
          mapel: (mpl.data || []).map(toUpperKeys),
          penugasan: (png.data || []).map(toUpperKeys),
          guruList: (gRes.data || []).map(g => ({ guruId: g.guru_id, userId: g.user_id, nip: g.nip, namaLengkap: uMap.get(g.user_id) || g.nip })),
          siswaList: (sRes.data || []).map(s => ({ siswaId: s.siswa_id, userId: s.user_id, nis: s.nis, nisn: s.nisn, namaLengkap: uMap.get(s.user_id) || s.nis, jenisKelamin: s.jenis_kelamin }))
        });
      }

      case 'academic.saveTapel': {
        if (payload.status === 'Aktif') {
          await sb.from('tahun_ajaran').update({ status: 'Nonaktif' }).neq('tahun_id', payload.tahunId || '');
        }
        const row = {
          tahun_id: payload.tahunId || genId('TAP'),
          nama_tahun: payload.namaTahun,
          tanggal_mulai: payload.tanggalMulai || '',
          tanggal_selesai: payload.tanggalSelesai || '',
          status: payload.status || 'Nonaktif'
        };
        await sb.from('tahun_ajaran').upsert(row);
        return okResponse(`Tahun Ajaran ${payload.namaTahun} berhasil disimpan.`);
      }

      case 'academic.saveSemester': {
        if (payload.status === 'Aktif') {
          await sb.from('semester').update({ status: 'Nonaktif' }).neq('semester_id', payload.semesterId || '');
        }
        const row = {
          semester_id: payload.semesterId || genId('SEM'),
          tahun_id: payload.tahunId,
          kode_semester: payload.kodeSemester,
          nama_semester: payload.namaSemester,
          tanggal_mulai: payload.tanggalMulai || '',
          tanggal_selesai: payload.tanggalSelesai || '',
          status: payload.status || 'Nonaktif'
        };
        await sb.from('semester').upsert(row);
        return okResponse(`${payload.namaSemester} berhasil disimpan.`);
      }

      case 'academic.saveKelas': {
        const row = {
          kelas_id: payload.kelasId || genId('KLS'),
          tahun_id: payload.tahunId,
          tingkat: payload.tingkat,
          nama_kelas: payload.namaKelas,
          wali_kelas_id: payload.waliKelasId || '',
          status: payload.status || 'Aktif'
        };
        await sb.from('kelas').upsert(row);
        return okResponse(`Kelas ${payload.namaKelas} berhasil disimpan.`);
      }

      case 'academic.assignSiswaKelas': {
        const { kelasId, siswaIds, mode } = payload;
        const { data: kls } = await sb.from('kelas').select('tahun_id, nama_kelas').eq('kelas_id', kelasId).single();
        const today = new Date().toISOString().slice(0, 10);

        if (mode === 'REMOVE') {
          await sb.from('anggota_kelas')
            .update({ status_keanggotaan: 'Keluar', tanggal_keluar: today })
            .eq('kelas_id', kelasId)
            .in('siswa_id', siswaIds);
          return okResponse(`Siswa berhasil dikeluarkan dari ${kls.nama_kelas}.`);
        }

        await sb.from('anggota_kelas')
          .update({ status_keanggotaan: 'Pindah', tanggal_keluar: today })
          .eq('tahun_id', kls.tahun_id)
          .eq('status_keanggotaan', 'Aktif')
          .in('siswa_id', siswaIds);

        const rows = siswaIds.map(sid => ({
          anggota_id: genId('ANG'),
          siswa_id: sid,
          kelas_id: kelasId,
          tahun_id: kls.tahun_id,
          tanggal_masuk: today,
          status_keanggotaan: 'Aktif'
        }));
        await sb.from('anggota_kelas').insert(rows);
        return okResponse(`Berhasil menempatkan ${rows.length} siswa ke kelas ${kls.nama_kelas}.`);
      }

      case 'subject.saveMapel': {
        const row = {
          mapel_id: payload.mapelId || genId('MPL'),
          kode_mapel: payload.kodeMapel,
          nama_mapel: payload.namaMapel,
          deskripsi: payload.deskripsi || '',
          status: payload.status || 'Aktif'
        };
        await sb.from('mapel').upsert(row);
        return okResponse(`Mata pelajaran ${payload.namaMapel} berhasil disimpan.`);
      }

      case 'subject.savePenugasan': {
        const row = {
          penugasan_id: payload.penugasanId || genId('PNG'),
          guru_id: payload.guruId,
          mapel_id: payload.mapelId,
          kelas_id: payload.kelasId,
          tahun_id: payload.tahunId,
          semester_id: payload.semesterId,
          kkm: payload.kkm ?? 75,
          bobot_presensi: payload.bobotPresensi ?? 10,
          bobot_tugas: payload.bobotTugas ?? 40,
          bobot_asesmen: payload.bobotAsesmen ?? 50,
          status: payload.status || 'Aktif'
        };
        await sb.from('penugasan_guru').upsert(row);
        return okResponse('Penugasan mengajar berhasil disimpan.');
      }

      default:
        return errResponse('NOT_MIGRATED', `Action "${action}" siap dihubungkan pada migrasi modul lanjutan.`);
    }
  } catch (err) {
    console.error('[SupabaseAdapter]', action, err);
    return errResponse('SYS_500', err.message || 'Gagal berkomunikasi dengan Supabase.');
  } finally {
    console.debug(`[Supabase] ${action} selesai dalam ${Math.round(performance.now() - start)} ms`);
  }
}