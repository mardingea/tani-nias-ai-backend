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

const otpRequestMap = new Map();

function normalizePhoneId(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('62')) digits = '0' + digits.slice(2);
  return digits;
}

async function ensureOtpTable() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS otp_reset (
      id_otp INT AUTO_INCREMENT PRIMARY KEY,
      id_user INT NOT NULL,
      username VARCHAR(100) NOT NULL,
      no_hp VARCHAR(30) NOT NULL,
      kode_otp VARCHAR(6) NOT NULL,
      expires_at DATETIME NOT NULL,
      attempts INT NOT NULL DEFAULT 0,
      is_used TINYINT(1) NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_otp_user (id_user)
    )
  `);
}

// Tahap 1: Minta Kode OTP 6 Digit (Berlaku 10 Menit)
app.post('/api/auth/request-otp', async (req, res) => {
  try {
    await ensureOtpTable();
    const cleanUser = String(req.body?.username || '').trim().toLowerCase();
    const cleanPhone = normalizePhoneId(req.body?.no_hp);

    if (!cleanUser || !cleanPhone) {
      return res.status(400).json({
        message: 'Username dan nomor HP/WhatsApp terdaftar wajib diisi.',
      });
    }

    // Batas maksimal 3x permintaan OTP per 15 menit
    const now = Date.now();
    const rate = otpRequestMap.get(cleanUser) || { count: 0, resetAt: now + 15 * 60 * 1000 };
    if (now > rate.resetAt) {
      rate.count = 0;
      rate.resetAt = now + 15 * 60 * 1000;
    }
    if (rate.count >= 3) {
      return res.status(429).json({
        message: 'Terlalu banyak permintaan OTP. Tunggu 15 menit atau hubungi Penyuluh.',
      });
    }

    const [users] = await db.query(
      'SELECT id_user, nama_lengkap, username, no_hp, kecamatan FROM users WHERE LOWER(username) = ?',
      [cleanUser]
    );
    if (!users || users.length === 0) {
      return res.status(404).json({ message: 'Username tidak ditemukan.' });
    }

    const userRow = users[0];
    const savedPhone = normalizePhoneId(userRow.no_hp);
    if (!savedPhone) {
      return res.status(400).json({
        message: 'Akun ini belum memiliki nomor HP terdaftar. Hubungi Penyuluh atau Admin.',
      });
    }
    if (savedPhone !== cleanPhone) {
      return res.status(400).json({
        message: 'Nomor HP tidak cocok dengan data yang terdaftar pada akun ini.',
      });
    }

    rate.count += 1;
    otpRequestMap.set(cleanUser, rate);

    const otpCode = String(Math.floor(100000 + Math.random() * 900000));
    await db.query('UPDATE otp_reset SET is_used = 1 WHERE id_user = ? AND is_used = 0', [
      userRow.id_user,
    ]);
    await db.query(
      'INSERT INTO otp_reset (id_user, username, no_hp, kode_otp, expires_at) VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))',
      [userRow.id_user, userRow.username, savedPhone, otpCode]
    );

    // Kirim notifikasi OTP ke Penyuluh kecamatan terkait & semua Admin
    const { ensureNotifSetup, createNotification } = require('./src/utils/notifHelper');
    await ensureNotifSetup();
    const [handlers] = await db.query(
      `SELECT id_user FROM users 
       WHERE role = 'admin' OR (role = 'penyuluh' AND LOWER(TRIM(kecamatan)) = ?)`,
      [String(userRow.kecamatan || '').trim().toLowerCase()]
    );
    for (const h of handlers) {
      await createNotification(
        h.id_user,
        'login',
        `Permintaan OTP Lupa Sandi - ${userRow.nama_lengkap}`,
        `Pengguna @${userRow.username} (Kec. ${userRow.kecamatan || '-'}, WA: ${savedPhone}) meminta reset kata sandi. Kode OTP (berlaku 10 menit): ${otpCode}`
      );
    }

    // Opsional: Kirim otomatis via WhatsApp Gateway jika FONNTE_TOKEN dikonfigurasi di Vercel
    if (process.env.FONNTE_TOKEN) {
      try {
        const waTarget = savedPhone.startsWith('0') ? '62' + savedPhone.slice(1) : savedPhone;
        await fetch('https://api.fonnte.com/send', {
          method: 'POST',
          headers: {
            Authorization: process.env.FONNTE_TOKEN,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            target: waTarget,
            message: `Ya'ahowu ${userRow.nama_lengkap}, kode OTP atur ulang kata sandi TANI NIAS AI Anda adalah: *${otpCode}* (berlaku 10 menit). Jangan berikan kode ini kepada siapa pun.`,
          }),
        });
      } catch (waErr) {
        console.error('WA gateway optional error:', waErr.message);
      }
    }

    const maskedPhone =
      savedPhone.length >= 7
        ? `${savedPhone.slice(0, 4)}****${savedPhone.slice(-3)}`
        : savedPhone;

    return res.json({
      status: 'OK',
      message: `Kode OTP 6 digit telah diterbitkan untuk nomor ${maskedPhone} (berlaku 10 menit). Silakan cek WhatsApp atau hubungi Penyuluh Kecamatan/Admin untuk menerima kode OTP Anda.`,
      masked_phone: maskedPhone,
    });
  } catch (err) {
    console.error('Request OTP error:', err);
    return res.status(500).json({ message: 'Gagal membuat kode OTP.' });
  }
});

// Tahap 2: Verifikasi OTP 6 Digit & Simpan Kata Sandi Baru
app.post('/api/auth/reset-password', async (req, res) => {
  try {
    await ensureOtpTable();
    const cleanUser = String(req.body?.username || '').trim().toLowerCase();
    const cleanPhone = normalizePhoneId(req.body?.no_hp);
    const cleanOtp = String(req.body?.otp_code || '').trim();
    const newPass = String(req.body?.password_baru || '').trim();

    if (!cleanUser || !cleanPhone || !cleanOtp || !newPass) {
      return res.status(400).json({
        message: 'Username, nomor HP, kode OTP 6 digit, dan kata sandi baru wajib diisi.',
      });
    }
    if (!/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({ message: 'Kode OTP harus berupa 6 digit angka.' });
    }
    if (newPass.length < 6) {
      return res.status(400).json({ message: 'Kata sandi baru minimal 6 karakter.' });
    }

    const [users] = await db.query(
      'SELECT id_user, nama_lengkap, no_hp FROM users WHERE LOWER(username) = ?',
      [cleanUser]
    );
    if (!users || users.length === 0) {
      return res.status(404).json({ message: 'Username tidak ditemukan.' });
    }

    const userRow = users[0];
    if (normalizePhoneId(userRow.no_hp) !== cleanPhone) {
      return res.status(400).json({ message: 'Nomor HP tidak cocok dengan akun.' });
    }

    const [otpRows] = await db.query(
      'SELECT * FROM otp_reset WHERE id_user = ? AND is_used = 0 ORDER BY id_otp DESC LIMIT 1',
      [userRow.id_user]
    );
    if (!otpRows || otpRows.length === 0) {
      return res.status(400).json({
        message: 'Belum ada kode OTP aktif. Silakan tekan Kirim Kode OTP terlebih dahulu.',
      });
    }

    const otpRecord = otpRows[0];
    if (new Date(otpRecord.expires_at).getTime() < Date.now()) {
      await db.query('UPDATE otp_reset SET is_used = 1 WHERE id_otp = ?', [otpRecord.id_otp]);
      return res.status(400).json({
        message: 'Kode OTP sudah kedaluwarsa (lebih dari 10 menit). Silakan minta kode baru.',
      });
    }
    if (Number(otpRecord.attempts) >= 5) {
      await db.query('UPDATE otp_reset SET is_used = 1 WHERE id_otp = ?', [otpRecord.id_otp]);
      return res.status(429).json({
        message: 'Batas salah input OTP terlampaui (5x). Silakan minta kode OTP baru.',
      });
    }
    if (otpRecord.kode_otp !== cleanOtp) {
      const nextAttempts = Number(otpRecord.attempts) + 1;
      await db.query('UPDATE otp_reset SET attempts = ? WHERE id_otp = ?', [
        nextAttempts,
        otpRecord.id_otp,
      ]);
      return res.status(400).json({
        message: `Kode OTP tidak sesuai. Sisa percobaan: ${5 - nextAttempts} kali.`,
      });
    }

    await db.query('UPDATE otp_reset SET is_used = 1 WHERE id_otp = ?', [otpRecord.id_otp]);

    const bcrypt = require('bcryptjs');
    const hash = await bcrypt.hash(newPass, 10);
    await db.query('UPDATE users SET password_hash = ? WHERE id_user = ?', [hash, userRow.id_user]);

    const { createNotification } = require('./src/utils/notifHelper');
    const waktuWib = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
    await createNotification(
      userRow.id_user,
      'login',
      'Kata Sandi Direset via OTP',
      `Kata sandi akun Anda berhasil diatur ulang menggunakan verifikasi OTP pada ${waktuWib} WIB.`
    );

    return res.json({
      status: 'OK',
      message: 'Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru Anda.',
    });
  } catch (err) {
    console.error('Reset password OTP error:', err);
    return res.status(500).json({ message: 'Gagal memperbarui kata sandi.' });
  }
});

const otpRequestMap = new Map();

function normalizePhoneId(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('62')) digits = '0' + digits.slice(2);
  return digits;
}

async function ensureOtpTable() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS otp_reset (
      id_otp INT AUTO_INCREMENT PRIMARY KEY,
      id_user INT NOT NULL,
      username VARCHAR(100) NOT NULL,
      no_hp VARCHAR(30) NOT NULL,
      kode_otp VARCHAR(6) NOT NULL,
      expires_at DATETIME NOT NULL,
      attempts INT NOT NULL DEFAULT 0,
      is_used TINYINT(1) NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_otp_user (id_user)
    )
  `);
}

// Tahap 1: Minta Kode OTP 6 Digit (Berlaku 10 Menit)
app.post('/api/auth/request-otp', async (req, res) => {
  try {
    await ensureOtpTable();
    const cleanUser = String(req.body?.username || '').trim().toLowerCase();
    const cleanPhone = normalizePhoneId(req.body?.no_hp);

    if (!cleanUser || !cleanPhone) {
      return res.status(400).json({
        message: 'Username dan nomor HP/WhatsApp terdaftar wajib diisi.',
      });
    }

    const now = Date.now();
    const rate = otpRequestMap.get(cleanUser) || { count: 0, resetAt: now + 15 * 60 * 1000 };
    if (now > rate.resetAt) {
      rate.count = 0;
      rate.resetAt = now + 15 * 60 * 1000;
    }
    if (rate.count >= 3) {
      return res.status(429).json({
        message: 'Terlalu banyak permintaan OTP. Tunggu 15 menit atau hubungi Penyuluh.',
      });
    }

    const [users] = await db.query(
      'SELECT id_user, nama_lengkap, username, no_hp, kecamatan FROM users WHERE LOWER(username) = ?',
      [cleanUser]
    );
    if (!users || users.length === 0) {
      return res.status(404).json({ message: 'Username tidak ditemukan.' });
    }

    const userRow = users[0];
    const savedPhone = normalizePhoneId(userRow.no_hp);
    if (!savedPhone) {
      return res.status(400).json({
        message: 'Akun ini belum memiliki nomor HP terdaftar. Hubungi Penyuluh atau Admin.',
      });
    }
    if (savedPhone !== cleanPhone) {
      return res.status(400).json({
        message: 'Nomor HP tidak cocok dengan data yang terdaftar pada akun ini.',
      });
    }

    rate.count += 1;
    otpRequestMap.set(cleanUser, rate);

    const otpCode = String(Math.floor(100000 + Math.random() * 900000));
    await db.query('UPDATE otp_reset SET is_used = 1 WHERE id_user = ? AND is_used = 0', [
      userRow.id_user,
    ]);
    await db.query(
      'INSERT INTO otp_reset (id_user, username, no_hp, kode_otp, expires_at) VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))',
      [userRow.id_user, userRow.username, savedPhone, otpCode]
    );

    // Kirim notifikasi OTP ke Penyuluh kecamatan terkait & Admin (jalur cadangan)
    const { ensureNotifSetup, createNotification } = require('./src/utils/notifHelper');
    await ensureNotifSetup();
    const [handlers] = await db.query(
      `SELECT id_user FROM users 
       WHERE role = 'admin' OR (role = 'penyuluh' AND LOWER(TRIM(kecamatan)) = ?)`,
      [String(userRow.kecamatan || '').trim().toLowerCase()]
    );
    for (const h of handlers) {
      await createNotification(
        h.id_user,
        'login',
        `Permintaan OTP Lupa Sandi - ${userRow.nama_lengkap}`,
        `Pengguna @${userRow.username} (Kec. ${userRow.kecamatan || '-'}, WA: ${savedPhone}) meminta reset kata sandi. Kode OTP (berlaku 10 menit): ${otpCode}`
      );
    }

    // Kirim otomatis langsung ke WhatsApp petani jika FONNTE_TOKEN diisi di Vercel
    if (process.env.FONNTE_TOKEN) {
      try {
        const waTarget = savedPhone.startsWith('0') ? '62' + savedPhone.slice(1) : savedPhone;
        await fetch('https://api.fonnte.com/send', {
          method: 'POST',
          headers: {
            Authorization: process.env.FONNTE_TOKEN,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            target: waTarget,
            message: `Ya'ahowu ${userRow.nama_lengkap}, kode OTP atur ulang kata sandi TANI NIAS AI Anda adalah: *${otpCode}* (berlaku 10 menit). Jangan berikan kode ini kepada siapa pun.`,
          }),
        });
      } catch (waErr) {
        console.error('WA gateway optional error:', waErr.message);
      }
    }

    const maskedPhone =
      savedPhone.length >= 7
        ? `${savedPhone.slice(0, 4)}****${savedPhone.slice(-3)}`
        : savedPhone;

    return res.json({
      status: 'OK',
      message: `Kode OTP 6 digit telah diterbitkan untuk nomor ${maskedPhone} (berlaku 10 menit). Silakan cek pesan WhatsApp Anda.`,
      masked_phone: maskedPhone,
    });
  } catch (err) {
    console.error('Request OTP error:', err);
    return res.status(500).json({ message: 'Gagal membuat kode OTP.' });
  }
});

// Tahap 2: Verifikasi OTP 6 Digit & Simpan Kata Sandi Baru
app.post('/api/auth/reset-password', async (req, res) => {
  try {
    await ensureOtpTable();
    const cleanUser = String(req.body?.username || '').trim().toLowerCase();
    const cleanPhone = normalizePhoneId(req.body?.no_hp);
    const cleanOtp = String(req.body?.otp_code || '').trim();
    const newPass = String(req.body?.password_baru || '').trim();

    if (!cleanUser || !cleanPhone || !cleanOtp || !newPass) {
      return res.status(400).json({
        message: 'Username, nomor HP, kode OTP 6 digit, dan kata sandi baru wajib diisi.',
      });
    }
    if (!/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({ message: 'Kode OTP harus berupa 6 digit angka.' });
    }
    if (newPass.length < 6) {
      return res.status(400).json({ message: 'Kata sandi baru minimal 6 karakter.' });
    }

    const [users] = await db.query(
      'SELECT id_user, nama_lengkap, no_hp FROM users WHERE LOWER(username) = ?',
      [cleanUser]
    );
    if (!users || users.length === 0) {
      return res.status(404).json({ message: 'Username tidak ditemukan.' });
    }

    const userRow = users[0];
    if (normalizePhoneId(userRow.no_hp) !== cleanPhone) {
      return res.status(400).json({ message: 'Nomor HP tidak cocok dengan akun.' });
    }

    const [otpRows] = await db.query(
      'SELECT * FROM otp_reset WHERE id_user = ? AND is_used = 0 ORDER BY id_otp DESC LIMIT 1',
      [userRow.id_user]
    );
    if (!otpRows || otpRows.length === 0) {
      return res.status(400).json({
        message: 'Belum ada kode OTP aktif. Silakan tekan Kirim Kode OTP terlebih dahulu.',
      });
    }

    const otpRecord = otpRows[0];
    if (new Date(otpRecord.expires_at).getTime() < Date.now()) {
      await db.query('UPDATE otp_reset SET is_used = 1 WHERE id_otp = ?', [otpRecord.id_otp]);
      return res.status(400).json({
        message: 'Kode OTP sudah kedaluwarsa (lebih dari 10 menit). Silakan minta kode baru.',
      });
    }
    if (Number(otpRecord.attempts) >= 5) {
      await db.query('UPDATE otp_reset SET is_used = 1 WHERE id_otp = ?', [otpRecord.id_otp]);
      return res.status(429).json({
        message: 'Batas salah input OTP terlampaui (5x). Silakan minta kode OTP baru.',
      });
    }
    if (otpRecord.kode_otp !== cleanOtp) {
      const nextAttempts = Number(otpRecord.attempts) + 1;
      await db.query('UPDATE otp_reset SET attempts = ? WHERE id_otp = ?', [
        nextAttempts,
        otpRecord.id_otp,
      ]);
      return res.status(400).json({
        message: `Kode OTP tidak sesuai. Sisa percobaan: ${5 - nextAttempts} kali.`,
      });
    }

    await db.query('UPDATE otp_reset SET is_used = 1 WHERE id_otp = ?', [otpRecord.id_otp]);

    const bcrypt = require('bcryptjs');
    const hash = await bcrypt.hash(newPass, 10);
    await db.query('UPDATE users SET password_hash = ? WHERE id_user = ?', [hash, userRow.id_user]);

    const { createNotification } = require('./src/utils/notifHelper');
    const waktuWib = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
    await createNotification(
      userRow.id_user,
      'login',
      'Kata Sandi Direset via OTP',
      `Kata sandi akun Anda berhasil diatur ulang menggunakan verifikasi OTP pada ${waktuWib} WIB.`
    );

    return res.json({
      status: 'OK',
      message: 'Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru Anda.',
    });
  } catch (err) {
    console.error('Reset password OTP error:', err);
    return res.status(500).json({ message: 'Gagal memperbarui kata sandi.' });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/penyakit', penyakitRoutes);
apconst otpRequestMap = new Map();

function normalizePhoneId(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('62')) digits = '0' + digits.slice(2);
  return digits;
}

async function ensureOtpTable() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS otp_reset (
      id_otp INT AUTO_INCREMENT PRIMARY KEY,
      id_user INT NOT NULL,
      username VARCHAR(100) NOT NULL,
      no_hp VARCHAR(30) NOT NULL,
      kode_otp VARCHAR(6) NOT NULL,
      expires_at DATETIME NOT NULL,
      attempts INT NOT NULL DEFAULT 0,
      is_used TINYINT(1) NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_otp_user (id_user)
    )
  `);
}

// Tahap 1: Minta Kode OTP 6 Digit (Berlaku 10 Menit)
app.post('/api/auth/request-otp', async (req, res) => {
  try {
    await ensureOtpTable();
    const cleanUser = String(req.body?.username || '').trim().toLowerCase();
    const cleanPhone = normalizePhoneId(req.body?.no_hp);

    if (!cleanUser || !cleanPhone) {
      return res.status(400).json({
        message: 'Username dan nomor HP/WhatsApp terdaftar wajib diisi.',
      });
    }

    // Batas maksimal 3x permintaan OTP per 15 menit
    const now = Date.now();
    const rate = otpRequestMap.get(cleanUser) || { count: 0, resetAt: now + 15 * 60 * 1000 };
    if (now > rate.resetAt) {
      rate.count = 0;
      rate.resetAt = now + 15 * 60 * 1000;
    }
    if (rate.count >= 3) {
      return res.status(429).json({
        message: 'Terlalu banyak permintaan OTP. Tunggu 15 menit atau hubungi Penyuluh.',
      });
    }

    const [users] = await db.query(
      'SELECT id_user, nama_lengkap, username, no_hp, kecamatan FROM users WHERE LOWER(username) = ?',
      [cleanUser]
    );
    if (!users || users.length === 0) {
      return res.status(404).json({ message: 'Username tidak ditemukan.' });
    }

    const userRow = users[0];
    const savedPhone = normalizePhoneId(userRow.no_hp);
    if (!savedPhone) {
      return res.status(400).json({
        message: 'Akun ini belum memiliki nomor HP terdaftar. Hubungi Penyuluh atau Admin.',
      });
    }
    if (savedPhone !== cleanPhone) {
      return res.status(400).json({
        message: 'Nomor HP tidak cocok dengan data yang terdaftar pada akun ini.',
      });
    }

    rate.count += 1;
    otpRequestMap.set(cleanUser, rate);

    const otpCode = String(Math.floor(100000 + Math.random() * 900000));
    await db.query('UPDATE otp_reset SET is_used = 1 WHERE id_user = ? AND is_used = 0', [
      userRow.id_user,
    ]);
    await db.query(
      'INSERT INTO otp_reset (id_user, username, no_hp, kode_otp, expires_at) VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))',
      [userRow.id_user, userRow.username, savedPhone, otpCode]
    );

    // Kirim notifikasi OTP ke Penyuluh kecamatan terkait & semua Admin
    const { ensureNotifSetup, createNotification } = require('./src/utils/notifHelper');
    await ensureNotifSetup();
    const [handlers] = await db.query(
      `SELECT id_user FROM users 
       WHERE role = 'admin' OR (role = 'penyuluh' AND LOWER(TRIM(kecamatan)) = ?)`,
      [String(userRow.kecamatan || '').trim().toLowerCase()]
    );
    for (const h of handlers) {
      await createNotification(
        h.id_user,
        'login',
        `Permintaan OTP Lupa Sandi - ${userRow.nama_lengkap}`,
        `Pengguna @${userRow.username} (Kec. ${userRow.kecamatan || '-'}, WA: ${savedPhone}) meminta reset kata sandi. Kode OTP (berlaku 10 menit): ${otpCode}`
      );
    }

    // Opsional: Kirim otomatis via WhatsApp Gateway jika FONNTE_TOKEN dikonfigurasi di Vercel
    if (process.env.FONNTE_TOKEN) {
      try {
        const waTarget = savedPhone.startsWith('0') ? '62' + savedPhone.slice(1) : savedPhone;
        await fetch('https://api.fonnte.com/send', {
          method: 'POST',
          headers: {
            Authorization: process.env.FONNTE_TOKEN,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            target: waTarget,
            message: `Ya'ahowu ${userRow.nama_lengkap}, kode OTP atur ulang kata sandi TANI NIAS AI Anda adalah: *${otpCode}* (berlaku 10 menit). Jangan berikan kode ini kepada siapa pun.`,
          }),
        });
      } catch (waErr) {
        console.error('WA gateway optional error:', waErr.message);
      }
    }

    const maskedPhone =
      savedPhone.length >= 7
        ? `${savedPhone.slice(0, 4)}****${savedPhone.slice(-3)}`
        : savedPhone;

    return res.json({
      status: 'OK',
      message: `Kode OTP 6 digit telah diterbitkan untuk nomor ${maskedPhone} (berlaku 10 menit). Silakan cek WhatsApp atau hubungi Penyuluh Kecamatan/Admin untuk menerima kode OTP Anda.`,
      masked_phone: maskedPhone,
    });
  } catch (err) {
    console.error('Request OTP error:', err);
    return res.status(500).json({ message: 'Gagal membuat kode OTP.' });
  }
});

// Tahap 2: Verifikasi OTP 6 Digit & Simpan Kata Sandi Baru
app.post('/api/auth/reset-password', async (req, res) => {
  try {
    await ensureOtpTable();
    const cleanUser = String(req.body?.username || '').trim().toLowerCase();
    const cleanPhone = normalizePhoneId(req.body?.no_hp);
    const cleanOtp = String(req.body?.otp_code || '').trim();
    const newPass = String(req.body?.password_baru || '').trim();

    if (!cleanUser || !cleanPhone || !cleanOtp || !newPass) {
      return res.status(400).json({
        message: 'Username, nomor HP, kode OTP 6 digit, dan kata sandi baru wajib diisi.',
      });
    }
    if (!/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({ message: 'Kode OTP harus berupa 6 digit angka.' });
    }
    if (newPass.length < 6) {
      return res.status(400).json({ message: 'Kata sandi baru minimal 6 karakter.' });
    }

    const [users] = await db.query(
      'SELECT id_user, nama_lengkap, no_hp FROM users WHERE LOWER(username) = ?',
      [cleanUser]
    );
    if (!users || users.length === 0) {
      return res.status(404).json({ message: 'Username tidak ditemukan.' });
    }

    const userRow = users[0];
    if (normalizePhoneId(userRow.no_hp) !== cleanPhone) {
      return res.status(400).json({ message: 'Nomor HP tidak cocok dengan akun.' });
    }

    const [otpRows] = await db.query(
      'SELECT * FROM otp_reset WHERE id_user = ? AND is_used = 0 ORDER BY id_otp DESC LIMIT 1',
      [userRow.id_user]
    );
    if (!otpRows || otpRows.length === 0) {
      return res.status(400).json({
        message: 'Belum ada kode OTP aktif. Silakan tekan Kirim Kode OTP terlebih dahulu.',
      });
    }

    const otpRecord = otpRows[0];
    if (new Date(otpRecord.expires_at).getTime() < Date.now()) {
      await db.query('UPDATE otp_reset SET is_used = 1 WHERE id_otp = ?', [otpRecord.id_otp]);
      return res.status(400).json({
        message: 'Kode OTP sudah kedaluwarsa (lebih dari 10 menit). Silakan minta kode baru.',
      });
    }
    if (Number(otpRecord.attempts) >= 5) {
      await db.query('UPDATE otp_reset SET is_used = 1 WHERE id_otp = ?', [otpRecord.id_otp]);
      return res.status(429).json({
        message: 'Batas salah input OTP terlampaui (5x). Silakan minta kode OTP baru.',
      });
    }
    if (otpRecord.kode_otp !== cleanOtp) {
      const nextAttempts = Number(otpRecord.attempts) + 1;
      await db.query('UPDATE otp_reset SET attempts = ? WHERE id_otp = ?', [
        nextAttempts,
        otpRecord.id_otp,
      ]);
      return res.status(400).json({
        message: `Kode OTP tidak sesuai. Sisa percobaan: ${5 - nextAttempts} kali.`,
      });
    }

    await db.query('UPDATE otp_reset SET is_used = 1 WHERE id_otp = ?', [otpRecord.id_otp]);

    const bcrypt = require('bcryptjs');
    const hash = await bcrypt.hash(newPass, 10);
    await db.query('UPDATE users SET password_hash = ? WHERE id_user = ?', [hash, userRow.id_user]);

    const { createNotification } = require('./src/utils/notifHelper');
    const waktuWib = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
    await createNotification(
      userRow.id_user,
      'login',
      'Kata Sandi Direset via OTP',
      `Kata sandi akun Anda berhasil diatur ulang menggunakan verifikasi OTP pada ${waktuWib} WIB.`
    );

    return res.json({
      status: 'OK',
      message: 'Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru Anda.',
    });
  } catch (err) {
    console.error('Reset password OTP error:', err);
    return res.status(500).json({ message: 'Gagal memperbarui kata sandi.' });
  }
});

app.use('/api/auth', authRoutes);
nt || 0;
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