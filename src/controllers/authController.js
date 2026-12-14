const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');

exports.register = async (req, res) => {
  try {
    const { nama_lengkap, username, no_hp, password, role, kecamatan, desa } = req.body;

    if (!nama_lengkap || !username || !password || !kecamatan) {
      return res.status(400).json({
        status: 'ERROR',
        message: 'Nama lengkap, username, password, dan kecamatan wajib diisi.',
      });
    }

    const validRoles = ['petani', 'penyuluh', 'admin'];
    const userRole = validRoles.includes(role) ? role : 'petani';

    const [existing] = await db.query('SELECT id_user FROM users WHERE username = ?', [username]);
    if (existing.length > 0) {
      return res.status(409).json({
        status: 'ERROR',
        message: 'Username sudah digunakan, silakan pilih username lain.',
      });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const [result] = await db.query(
      `INSERT INTO users (nama_lengkap, username, no_hp, password_hash, role, kecamatan, desa)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [nama_lengkap, username, no_hp || null, passwordHash, userRole, kecamatan, desa || null]
    );

    res.status(201).json({
      status: 'OK',
      message: 'Registrasi akun berhasil.',
      data: {
        id_user: result.insertId,
        nama_lengkap,
        username,
        role: userRole,
        kecamatan,
      },
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      message: 'Terjadi kesalahan saat registrasi.',
      error: error.message,
    });
  }
};

exports.login = async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({
        status: 'ERROR',
        message: 'Username dan password wajib diisi.',
      });
    }

    const [rows] = await db.query('SELECT * FROM users WHERE username = ?', [username]);
    if (rows.length === 0) {
      return res.status(401).json({
        status: 'ERROR',
        message: 'Username atau password salah.',
      });
    }

    const user = rows[0];
    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({
        status: 'ERROR',
        message: 'Username atau password salah.',
      });
    }

    const payload = {
      id_user: user.id_user,
      username: user.username,
      role: user.role,
      kecamatan: user.kecamatan,
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '7d' });

    res.json({
      status: 'OK',
      message: 'Login berhasil.',
      token,
      user: {
        id_user: user.id_user,
        nama_lengkap: user.nama_lengkap,
        username: user.username,
        no_hp: user.no_hp,
        role: user.role,
        kecamatan: user.kecamatan,
        desa: user.desa,
      },
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      message: 'Terjadi kesalahan saat login.',
      error: error.message,
    });
  }
};

exports.getMe = async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT id_user, nama_lengkap, username, no_hp, role, kecamatan, desa, created_at FROM users WHERE id_user = ?',
      [req.user.id_user]
    );

    if (rows.length === 0) {
      return res.status(404).json({ status: 'ERROR', message: 'Pengguna tidak ditemukan.' });
    }

    res.json({ status: 'OK', data: rows[0] });
  } catch (error) {
    res.status(500).json({ status: 'ERROR', message: error.message });
  }
};
exports.updateProfile = async (req, res) => {
  try {
    const targetUserId =
      req.user.role === 'admin' && req.body.id_user ? req.body.id_user : req.user.id_user;
    const { nama_lengkap, kecamatan, desa, no_hp, password_baru } = req.body;

    if (!nama_lengkap || !nama_lengkap.trim()) {
      return res.status(400).json({ status: 'ERROR', message: 'Nama lengkap wajib diisi.' });
    }
    if (!kecamatan || !kecamatan.trim()) {
      return res.status(400).json({ status: 'ERROR', message: 'Kecamatan wajib diisi.' });
    }

    if (password_baru && password_baru.trim().length > 0) {
      if (password_baru.trim().length < 6) {
        return res.status(400).json({ status: 'ERROR', message: 'Password baru minimal 6 karakter.' });
      }
      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(password_baru.trim(), salt);
      await db.query(
        'UPDATE users SET nama_lengkap = ?, kecamatan = ?, desa = ?, no_hp = ?, password_hash = ? WHERE id_user = ?',
        [nama_lengkap.trim(), kecamatan.trim(), desa ? desa.trim() : null, no_hp ? no_hp.trim() : null, passwordHash, targetUserId]
      );
    } else {
      await db.query(
        'UPDATE users SET nama_lengkap = ?, kecamatan = ?, desa = ?, no_hp = ? WHERE id_user = ?',
        [nama_lengkap.trim(), kecamatan.trim(), desa ? desa.trim() : null, no_hp ? no_hp.trim() : null, targetUserId]
      );
    }

    const [rows] = await db.query(
      'SELECT id_user, nama_lengkap, username, no_hp, role, kecamatan, desa FROM users WHERE id_user = ?',
      [targetUserId]
    );

    return res.json({
      status: 'OK',
      message: 'Profil berhasil diperbarui.',
      user: rows[0],
    });
  } catch (error) {
    return res.status(500).json({
      status: 'ERROR',
      message: 'Gagal memperbarui profil.',
      error: error.message,
    });
  }
};