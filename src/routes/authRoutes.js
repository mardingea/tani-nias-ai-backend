const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { verifyToken } = require('../middlewares/authMiddleware');

router.post('/register', authController.register);
router.post('/login', authController.login);
router.get('/me', verifyToken, authController.getMe);
router.put('/update-profile', verifyToken, authController.updateProfile);


// Endpoint Lupa Password / Reset Password
router.post('/reset-password', async (req, res) => {
  try {
    const { username, no_hp, password_baru } = req.body;
    if (!username || !no_hp || !password_baru) {
      return res.status(400).json({ message: 'Username, Nomor HP, dan Password baru wajib diisi.' });
    }
    if (password_baru.length < 6) {
      return res.status(400).json({ message: 'Password baru minimal 6 karakter.' });
    }

    const cleanUser = username.trim();
    const cleanHp = no_hp.trim();

    let rows;
    if (typeof db !== 'undefined' && db.query) {
      [rows] = await db.query('SELECT id_user, username, no_hp FROM users WHERE username = ?', [cleanUser]);
    } else if (typeof pool !== 'undefined' && pool.query) {
      [rows] = await pool.query('SELECT id_user, username, no_hp FROM users WHERE username = ?', [cleanUser]);
    } else {
      const dbMod = require('../config/db');
      const conn = dbMod.promise ? dbMod.promise() : dbMod;
      [rows] = await conn.query('SELECT id_user, username, no_hp FROM users WHERE username = ?', [cleanUser]);
    }

    if (!rows || rows.length === 0) {
      return res.status(404).json({ message: 'Username tidak ditemukan.' });
    }
    if ((rows[0].no_hp || '').trim() !== cleanHp) {
      return res.status(400).json({ message: 'Nomor HP tidak cocok dengan data akun terdaftar.' });
    }

    const bcryptLib = typeof bcrypt !== 'undefined' ? bcrypt : require('bcryptjs');
    const hashed = await bcryptLib.hash(password_baru, 10);

    if (typeof db !== 'undefined' && db.query) {
      await db.query('UPDATE users SET password_hash = ? WHERE id_user = ?', [hashed, rows[0].id_user]);
    } else if (typeof pool !== 'undefined' && pool.query) {
      await pool.query('UPDATE users SET password_hash = ? WHERE id_user = ?', [hashed, rows[0].id_user]);
    } else {
      const dbMod = require('../config/db');
      const conn = dbMod.promise ? dbMod.promise() : dbMod;
      await conn.query('UPDATE users SET password_hash = ? WHERE id_user = ?', [hashed, rows[0].id_user]);
    }

    return res.json({ message: 'Password berhasil diperbarui. Silakan masuk dengan password baru.' });
  } catch (err) {
    console.error('Reset password error:', err);
    return res.status(500).json({ message: 'Gagal mereset password di server.' });
  }
});

module.exports = router;