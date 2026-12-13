const db = require('../config/db');

exports.getAllWabah = async (req, res) => {
  try {
    const { kecamatan } = req.query;
    let query = `
      SELECT 
        pw.id_peringatan, pw.kecamatan, pw.tingkat_bahaya, pw.deskripsi, pw.tanggal_dibuat,
        pp.id_penyakit, pp.kode_penyakit, pp.nama_penyakit, pp.nama_lokal_nias,
        u.nama_lengkap AS nama_pembuat, u.role AS role_pembuat
      FROM peringatan_wabah pw
      JOIN penyakit_padi pp ON pw.id_penyakit = pp.id_penyakit
      JOIN users u ON pw.dibuat_oleh = u.id_user
    `;
    const params = [];

    if (kecamatan && kecamatan.trim() !== '') {
      query += ' WHERE pw.kecamatan LIKE ?';
      params.push(`%${kecamatan.trim()}%`);
    }

    query += ' ORDER BY pw.tanggal_dibuat DESC';

    const [rows] = await db.query(query, params);
    res.json({ status: 'OK', total: rows.length, data: rows });
  } catch (error) {
    res.status(500).json({ status: 'ERROR', message: error.message });
  }
};

exports.createWabah = async (req, res) => {
  try {
    const { id_penyakit, kecamatan, tingkat_bahaya, deskripsi } = req.body;

    if (!id_penyakit || !kecamatan || !deskripsi) {
      return res.status(400).json({
        status: 'ERROR',
        message: 'Penyakit, kecamatan, dan deskripsi peringatan wajib diisi.',
      });
    }

    const level = ['waspada', 'siaga', 'darurat'].includes(tingkat_bahaya) ? tingkat_bahaya : 'waspada';

    const [result] = await db.query(
      `INSERT INTO peringatan_wabah (id_penyakit, kecamatan, tingkat_bahaya, deskripsi, dibuat_oleh)
       VALUES (?, ?, ?, ?, ?)`,
      [id_penyakit, kecamatan, level, deskripsi, req.user.id_user]
    );

    res.status(201).json({
      status: 'OK',
      message: 'Peringatan dini wabah berhasil diterbitkan.',
      id_peringatan: result.insertId,
    });
  } catch (error) {
    res.status(500).json({ status: 'ERROR', message: error.message });
  }
};

exports.deleteWabah = async (req, res) => {
  try {
    const { id_peringatan } = req.params;
    await db.query('DELETE FROM peringatan_wabah WHERE id_peringatan = ?', [id_peringatan]);
    res.json({ status: 'OK', message: 'Peringatan wabah dihapus.' });
  } catch (error) {
    res.status(500).json({ status: 'ERROR', message: error.message });
  }
};
exports.updateWabah = async (req, res) => {
  try {
    const { id_peringatan } = req.params;
    const { id_penyakit, kecamatan, tingkat_bahaya, deskripsi } = req.body;
    if (!id_penyakit || !kecamatan || !deskripsi) {
      return res.status(400).json({
        status: 'ERROR',
        message: 'Penyakit, kecamatan, dan deskripsi peringatan wajib diisi.',
      });
    }
    const level = ['waspada', 'siaga', 'darurat'].includes(tingkat_bahaya) ? tingkat_bahaya : 'waspada';
    await db.query(
      `UPDATE peringatan_wabah
       SET id_penyakit = ?, kecamatan = ?, tingkat_bahaya = ?, deskripsi = ?
       WHERE id_peringatan = ?`,
      [id_penyakit, kecamatan, level, deskripsi, id_peringatan]
    );
    res.json({ status: 'OK', message: 'Peringatan wabah berhasil diperbarui.' });
  } catch (error) {
    res.status(500).json({ status: 'ERROR', message: error.message });
  }
};