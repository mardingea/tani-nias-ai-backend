const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { verifyToken } = require('../middlewares/authMiddleware');
const { ensureNotifSetup, createNotification } = require('../utils/notifHelper');

router.get('/', verifyToken, async (req, res) => {
  try {
    await ensureNotifSetup();
    const userId = req.user.id_user;

    let [rows] = await db.query(
      'SELECT * FROM notifikasi WHERE id_user = ? ORDER BY id_notifikasi DESC LIMIT 50',
      [userId]
    );

    if (rows.length === 0) {
      await createNotification(
        userId,
        'info',
        "Ya'ahowu! Kotak Masuk Notifikasi Aktif",
        'Pemberitahuan bahaya wabah padi, aktivitas login akun, serta hasil validasi penyuluh akan muncul di sini.'
      );

      const [activeWabah] = await db.query(
        `SELECT pw.*, pp.nama_penyakit 
         FROM peringatan_wabah pw 
         LEFT JOIN penyakit_padi pp ON pw.id_penyakit = pp.id_penyakit 
         ORDER BY pw.id_peringatan DESC LIMIT 3`
      );
      for (const w of activeWabah) {
        await createNotification(
          userId,
          'bahaya',
          `Peringatan Wabah ${(w.tingkat_bahaya || 'waspada').toUpperCase()} - Kec. ${w.kecamatan}`,
          `${w.nama_penyakit || 'Gangguan Tanaman'}: ${w.deskripsi}`
        );
      }

      [rows] = await db.query(
        'SELECT * FROM notifikasi WHERE id_user = ? ORDER BY id_notifikasi DESC LIMIT 50',
        [userId]
      );
    }

    const unreadCount = rows.filter((r) => Number(r.is_read) === 0).length;
    return res.json({ status: 'OK', unread_count: unreadCount, data: rows });
  } catch (err) {
    return res.status(500).json({ status: 'ERROR', message: err.message });
  }
});

router.put('/read-all', verifyToken, async (req, res) => {
  try {
    await ensureNotifSetup();
    await db.query('UPDATE notifikasi SET is_read = 1 WHERE id_user = ?', [req.user.id_user]);
    return res.json({ status: 'OK', message: 'Semua notifikasi ditandai sudah dibaca.' });
  } catch (err) {
    return res.status(500).json({ status: 'ERROR', message: err.message });
  }
});

router.put('/:id/read', verifyToken, async (req, res) => {
  try {
    await ensureNotifSetup();
    await db.query(
      'UPDATE notifikasi SET is_read = 1 WHERE id_notifikasi = ? AND id_user = ?',
      [req.params.id, req.user.id_user]
    );
    return res.json({ status: 'OK' });
  } catch (err) {
    return res.status(500).json({ status: 'ERROR', message: err.message });
  }
});

router.delete('/:id', verifyToken, async (req, res) => {
  try {
    await ensureNotifSetup();
    await db.query(
      'DELETE FROM notifikasi WHERE id_notifikasi = ? AND id_user = ?',
      [req.params.id, req.user.id_user]
    );
    return res.json({ status: 'OK', message: 'Notifikasi dihapus.' });
  } catch (err) {
    return res.status(500).json({ status: 'ERROR', message: err.message });
  }
});

router.delete('/', verifyToken, async (req, res) => {
  try {
    await ensureNotifSetup();
    await db.query('DELETE FROM notifikasi WHERE id_user = ?', [req.user.id_user]);
    return res.json({ status: 'OK', message: 'Semua notifikasi dibersihkan.' });
  } catch (err) {
    return res.status(500).json({ status: 'ERROR', message: err.message });
  }
});

module.exports = router;