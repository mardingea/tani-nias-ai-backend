const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const db = require('./src/config/db');
const authRoutes = require('./src/routes/authRoutes');
const penyakitRoutes = require('./src/routes/penyakitRoutes');
const deteksiRoutes = require('./src/routes/deteksiRoutes');
const chatRoutes = require('./src/routes/chatRoutes');
const validasiRoutes = require('./src/routes/validasiRoutes');
const wabahRoutes = require('./src/routes/wabahRoutes');
const notifikasiRoutes = require('./src/routes/notifikasiRoutes');
const { createNotification, notifyAllUsers } = require('./src/utils/notifHelper');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '20mb' }));
const baseUploadDir = process.env.VERCEL ? '/tmp/uploads' : path.join(__dirname, 'uploads');
app.use('/uploads', express.static(baseUploadDir));

app.get('/', (req, res) => {
  res.json({
    status: 'OK',
    app: 'TANI NIAS AI Backend',
    message: 'Server API aktif 24 jam di Vercel.',
  });
});

app.get('/api/health', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT COUNT(*) AS total_penyakit FROM penyakit_padi');
    res.json({
      status: 'OK',
      message: 'Server TANI NIAS AI aktif dan terhubung ke MySQL',
      total_penyakit_terdaftar: rows[0].total_penyakit,
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      message: 'Gagal terhubung ke database MySQL',
      error: error.message,
    });
  }
});

app.use('/api/auth', authRoutes);

const resetAttemptMap = new Map();

function normalizePhoneId(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('62')) digits = '0' + digits.slice(2);
  return digits;
}

app.post('/api/auth/reset-password', async (req, res) => {
  try {
    const { username, no_hp, password_baru } = req.body;
    const cleanUser = (username || '').trim().toLowerCase();
    const cleanPhone = normalizePhoneId(no_hp);

    if (!cleanUser || !cleanPhone || !password_baru) {
      return res.status(400).json({
        message: 'Username, nomor HP terdaftar, dan kata sandi baru wajib diisi lengkap.',
      });
    }
    if (password_baru.trim().length < 6) {
      return res.status(400).json({ message: 'Kata sandi baru minimal 6 karakter.' });
    }

    // Proteksi batas percobaan gagal (maksimal 5x dalam 15 menit)
    const now = Date.now();
    const record = resetAttemptMap.get(cleanUser) || { count: 0, resetAt: now + 15 * 60 * 1000 };
    if (now > record.resetAt) {
      record.count = 0;
      record.resetAt = now + 15 * 60 * 1000;
    }
    if (record.count >= 5) {
      return res.status(429).json({
        message: 'Terlalu banyak percobaan gagal. Coba lagi dalam 15 menit atau hubungi Penyuluh.',
      });
    }

    const rows = await runQuery(
      'SELECT id_user, no_hp FROM users WHERE LOWER(username) = ?',
      [cleanUser]
    );
    if (!rows || rows.length === 0) {
      record.count += 1;
      resetAttemptMap.set(cleanUser, record);
      return res.status(404).json({ message: 'Username tidak ditemukan.' });
    }

    const userRow = rows[0];
    const savedPhone = normalizePhoneId(userRow.no_hp);

    if (!savedPhone) {
      return res.status(400).json({
        message: 'Akun ini belum memiliki nomor HP terdaftar. Hubungi Penyuluh Pertanian atau Admin untuk pemulihan akun.',
      });
    }

    if (savedPhone !== cleanPhone) {
      record.count += 1;
      resetAttemptMap.set(cleanUser, record);
      return res.status(400).json({
        message: 'Nomor HP tidak cocok dengan data yang terdaftar pada akun ini.',
      });
    }

    resetAttemptMap.delete(cleanUser);
    const bcrypt = require('bcryptjs');
    const hash = await bcrypt.hash(password_baru.trim(), 10);
    await runQuery('UPDATE users SET password_hash = ? WHERE id_user = ?', [hash, userRow.id_user]);

    return res.json({
      status: 'OK',
      message: 'Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru.',
    });
  } catch (err) {
    console.error('Reset password error:', err);
    return res.status(500).json({ message: 'Gagal memperbarui kata sandi.' });
  }
});
app.use('/api/penyakit', penyakitRoutes);
app.use('/api/deteksi', deteksiRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/validasi', validasiRoutes);
app.use('/api/wabah', wabahRoutes);

// Pemicu Notifikasi Otomatis (Login, Keamanan Akun, Bahaya Wabah, Validasi)
app.use((req, res, next) => {
  res.on('finish', async () => {
    if (res.statusCode < 200 || res.statusCode >= 300) return;
    try {
      const fullPath = `${req.baseUrl || ''}${req.path || ''}`;
      const waktuWib = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });

      if (req.method === 'POST' && fullPath === '/api/auth/login' && req.body?.username) {
        const [uRows] = await db.query('SELECT id_user, nama_lengkap FROM users WHERE username = ?', [
          req.body.username.trim(),
        ]);
        if (uRows.length > 0) {
          await createNotification(
            uRows[0].id_user,
            'login',
            'Login Akun Berhasil',
            `Halo ${uRows[0].nama_lengkap}, akun Anda masuk ke TANI NIAS AI pada ${waktuWib} WIB. Jika bukan Anda, segera ganti kata sandi di menu Profil.`
          );
        }
      }

      if (req.method === 'PUT' && fullPath === '/api/auth/update-profile' && req.body?.id_user) {
        await createNotification(
          req.body.id_user,
          'login',
          'Profil & Keamanan Akun Diperbarui',
          `Data profil atau kata sandi akun Anda berhasil diperbarui pada ${waktuWib} WIB.`
        );
      }

      if (req.method === 'POST' && fullPath === '/api/auth/reset-password' && req.body?.username) {
        const [uRows] = await db.query('SELECT id_user FROM users WHERE LOWER(username) = ?', [
          req.body.username.trim().toLowerCase(),
        ]);
        if (uRows.length > 0) {
          await createNotification(
            uRows[0].id_user,
            'login',
            'Kata Sandi Direset',
            `Kata sandi akun Anda baru saja diatur ulang pada ${waktuWib} WIB.`
          );
        }
      }

      if (req.method === 'POST' && fullPath === '/api/wabah' && req.body?.deskripsi) {
        const [pRows] = await db.query('SELECT nama_penyakit FROM penyakit_padi WHERE id_penyakit = ?', [
          req.body.id_penyakit,
        ]);
        const namaPenyakit = pRows[0]?.nama_penyakit || 'Serangan OPT Padi';
        const level = (req.body.tingkat_bahaya || 'waspada').toUpperCase();
        const kec = req.body.kecamatan || 'Nias';
        await notifyAllUsers(
          'bahaya',
          `BAHAYA WABAH (${level}) - Kec. ${kec}`,
          `${namaPenyakit}: ${req.body.deskripsi}`,
          kec
        );
      }

      if (req.method === 'PUT' && fullPath.startsWith('/api/validasi/')) {
        const idDeteksi = fullPath.split('/').pop();
        const [dRows] = await db.query('SELECT id_user FROM riwayat_deteksi WHERE id_deteksi = ?', [idDeteksi]);
        if (dRows.length > 0) {
          const st = (req.body?.status_validasi || 'tervalidasi').toUpperCase();
          const cat = req.body?.catatan_penyuluh ? ` Catatan: ${req.body.catatan_penyuluh}` : '';
          await createNotification(
            dRows[0].id_user,
            'validasi',
            `Hasil Scan Padi ${st}`,
            `Laporan pemindaian daun padi Anda telah diperiksa Penyuluh dengan status ${st}.${cat}`
          );
        }
      }
    } catch (e) {
      console.error('Notif hook error:', e.message);
    }
  });
  next();
});

app.use('/api/notifikasi', notifikasiRoutes);


// ==========================================
// ENDPOINT KHUSUS ADMIN (TERPROTEKSI JWT)
// ==========================================
const { verifyToken, authorizeRoles } = require('./src/middlewares/authMiddleware');

async function runQuery(sql, params = []) {
  const [rows] = await db.query(sql, params);
  return rows;
}

app.get('/api/admin/dashboard', verifyToken, authorizeRoles('admin'), async (req, res) => {
  try {
    const users = await runQuery(
      'SELECT id_user, nama_lengkap, username, role, kecamatan, desa, no_hp FROM users ORDER BY id_user DESC'
    );
    let totalScan = 0;
    try {
      const scans = await runQuery('SELECT COUNT(*) AS cnt FROM riwayat_deteksi');
      totalScan = scans[0]?.cnt || 0;
    } catch (e) {}

    let alerts = [];
    try {
      alerts = await runQuery(
        `SELECT pw.*, pw.id_peringatan AS id_alert, pp.nama_penyakit 
         FROM peringatan_wabah pw 
         LEFT JOIN penyakit_padi pp ON pw.id_penyakit = pp.id_penyakit 
         ORDER BY pw.id_peringatan DESC`
      );
    } catch (e) {}

    const stats = {
      total_user: users.length,
      total_petani: users.filter((u) => u.role === 'petani').length,
      total_penyuluh: users.filter((u) => u.role === 'penyuluh').length,
      total_scan: totalScan,
      total_alert: alerts.length,
    };
    return res.json({ stats, users, alerts });
  } catch (err) {
    console.error('Admin dashboard error:', err);
    return res.status(500).json({ message: 'Gagal memuat data dashboard admin.' });
  }
});

app.put('/api/admin/users/:id/role', verifyToken, authorizeRoles('admin'), async (req, res) => {
  try {
    const { role } = req.body;
    if (!['petani', 'penyuluh', 'admin'].includes(role)) {
      return res.status(400).json({ message: 'Role tidak valid.' });
    }
    await runQuery('UPDATE users SET role = ? WHERE id_user = ?', [role, req.params.id]);
    return res.json({ message: `Role pengguna berhasil diubah menjadi .` });
  } catch (err) {
    return res.status(500).json({ message: 'Gagal mengubah role pengguna.' });
  }
});

app.delete('/api/admin/users/:id', verifyToken, authorizeRoles('admin'), async (req, res) => {
  try {
    const targetId = req.params.id;
    await runQuery('DELETE FROM riwayat_chat WHERE id_user = ?', [targetId]);
    await runQuery('UPDATE riwayat_deteksi SET id_penyuluh_validator = NULL WHERE id_penyuluh_validator = ?', [targetId]);
    await runQuery('DELETE FROM riwayat_deteksi WHERE id_user = ?', [targetId]);
    await runQuery('DELETE FROM peringatan_wabah WHERE dibuat_oleh = ?', [targetId]);
    await runQuery('DELETE FROM users WHERE id_user = ?', [targetId]);
    return res.json({ message: 'Akun pengguna berhasil dihapus.' });
  } catch (err) {
    return res.status(500).json({ message: 'Gagal menghapus pengguna: ' + err.message });
  }
});

app.delete('/api/admin/alerts/:id', verifyToken, authorizeRoles('admin'), async (req, res) => {
  try {
    await runQuery('DELETE FROM peringatan_wabah WHERE id_peringatan = ?', [req.params.id]);
    return res.json({ message: 'Peringatan wabah berhasil dihapus.' });
  } catch (err) {
    return res.status(500).json({ message: 'Gagal menghapus peringatan wabah.' });
  }
});
if (!process.env.VERCEL) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server TANI NIAS AI berjalan di http://0.0.0.0:${PORT}`);
  });
}

module.exports = app;