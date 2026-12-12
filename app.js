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


// ==========================================
// ENDPOINT KHUSUS ADMIN & EDIT PROFIL
// ==========================================
async function runQuery(sql, params = []) {
  if (typeof db !== 'undefined' && db.query) {
    const [rows] = await db.query(sql, params);
    return rows;
  }
  if (typeof pool !== 'undefined' && pool.query) {
    const [rows] = await pool.query(sql, params);
    return rows;
  }
  const dbMod = require('./config/db');
  const conn = dbMod.promise ? dbMod.promise() : dbMod;
  const [rows] = await conn.query(sql, params);
  return rows;
}

app.put('/api/auth/update-profile', async (req, res) => {
  try {
    const { id_user, nama_lengkap, kecamatan, desa, no_hp, password_baru } = req.body;
    if (!id_user || !nama_lengkap) {
      return res.status(400).json({ message: 'Data profil tidak lengkap.' });
    }
    await runQuery(
      'UPDATE users SET nama_lengkap = ?, kecamatan = ?, desa = ?, no_hp = ? WHERE id_user = ?',
      [nama_lengkap.trim(), (kecamatan || '').trim(), (desa || '').trim(), (no_hp || '').trim(), id_user]
    );
    if (password_baru && password_baru.trim().length >= 6) {
      const bcrypt = require('bcryptjs');
      const hash = await bcrypt.hash(password_baru.trim(), 10);
      await runQuery('UPDATE users SET password_hash = ? WHERE id_user = ?', [hash, id_user]);
    }
    const updated = await runQuery(
      'SELECT id_user, nama_lengkap, username, role, kecamatan, desa, no_hp FROM users WHERE id_user = ?',
      [id_user]
    );
    return res.json({ message: 'Profil berhasil diperbarui.', user: updated[0] });
  } catch (err) {
    console.error('Update profile error:', err);
    return res.status(500).json({ message: 'Gagal memperbarui profil.' });
  }
});

app.get('/api/admin/dashboard', async (req, res) => {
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
      alerts = await runQuery('SELECT * FROM peringatan_wabah ORDER BY id_alert DESC');
    } catch (e) {
      try {
        alerts = await runQuery('SELECT * FROM alerts ORDER BY id DESC');
      } catch (e2) {}
    }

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

app.put('/api/admin/users/:id/role', async (req, res) => {
  try {
    const { role } = req.body;
    if (!['petani', 'penyuluh', 'admin'].includes(role)) {
      return res.status(400).json({ message: 'Role tidak valid.' });
    }
    await runQuery('UPDATE users SET role = ? WHERE id_user = ?', [role, req.params.id]);
    return res.json({ message: `Role pengguna berhasil diubah menjadi ${role.toUpperCase()}.` });
  } catch (err) {
    return res.status(500).json({ message: 'Gagal mengubah role pengguna.' });
  }
});

app.delete('/api/admin/users/:id', async (req, res) => {
  try {
    await runQuery('DELETE FROM users WHERE id_user = ?', [req.params.id]);
    return res.json({ message: 'Akun pengguna berhasil dihapus.' });
  } catch (err) {
    return res.status(500).json({ message: 'Gagal menghapus pengguna (akun memiliki data terkait).' });
  }
});

app.delete('/api/admin/alerts/:id', async (req, res) => {
  try {
    try {
      await runQuery('DELETE FROM peringatan_wabah WHERE id_alert = ?', [req.params.id]);
    } catch (e) {
      await runQuery('DELETE FROM alerts WHERE id = ?', [req.params.id]);
    }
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