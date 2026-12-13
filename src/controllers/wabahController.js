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
exports.fixEncoding = async (req, res) => {
  const cleanNias = (str) => {
    if (!str || typeof str !== 'string') return str;
    return str
      .replace(/\u00c3\u00b6/g, '\u00f6')
      .replace(/\u00c3[\u0096\u2013]/g, '\u00d6')
      .replace(/\u00c5\u00b5/g, '\u0175')
      .replace(/\u00c5\u00b4/g, '\u0174')
      .replace(/\u00c3\u00bc/g, '\u00fc')
      .replace(/\u00c3\u00a9/g, '\u00e9')
      .replace(/\u00e2\u20ac\u00a2/g, '\u2022')
      .replace(/\u00e2\u20ac\u201c/g, '\u2013')
      .replace(/\u00e2\u20ac\u201d/g, '\u2014')
      .replace(/\u00e2\u20ac\u2122/g, "'");
  };
  try {
    const [penyakitRows] = await db.query('SELECT * FROM penyakit_padi');
    for (const r of penyakitRows) {
      await db.query(
        `UPDATE penyakit_padi
         SET nama_penyakit = ?, nama_lokal_nias = ?, gejala = ?, penyebab = ?,
             solusi_organik = ?, solusi_kimia = ?, pencegahan = ?
         WHERE id_penyakit = ?`,
        [
          cleanNias(r.nama_penyakit),
          cleanNias(r.nama_lokal_nias),
          cleanNias(r.gejala),
          cleanNias(r.penyebab),
          cleanNias(r.solusi_organik),
          cleanNias(r.solusi_kimia),
          cleanNias(r.pencegahan),
          r.id_penyakit,
        ]
      );
    }
    const [wabahRows] = await db.query('SELECT * FROM peringatan_wabah');
    for (const w of wabahRows) {
      await db.query(
        'UPDATE peringatan_wabah SET kecamatan = ?, deskripsi = ? WHERE id_peringatan = ?',
        [cleanNias(w.kecamatan), cleanNias(w.deskripsi), w.id_peringatan]
      );
    }
    const [cek] = await db.query('SELECT kode_penyakit, nama_lokal_nias FROM penyakit_padi ORDER BY id_penyakit');
    res.json({ status: 'OK', data: cek });
  } catch (error) {
    res.status(500).json({ status: 'ERROR', message: error.message });
  }
};