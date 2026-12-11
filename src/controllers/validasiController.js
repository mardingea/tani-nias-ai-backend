const db = require('../config/db');

exports.getAntreanValidasi = async (req, res) => {
  try {
    const { status } = req.query;
    let query = `
      SELECT 
        rd.id_deteksi, rd.foto_daun_url, rd.akurasi_ai, rd.status_validasi,
        rd.catatan_penyuluh, rd.lokasi_lahan, rd.tanggal_deteksi,
        u.nama_lengkap AS nama_petani, u.kecamatan, u.desa, u.no_hp,
        pp.id_penyakit, pp.kode_penyakit, pp.nama_penyakit, pp.nama_lokal_nias,
        u_val.nama_lengkap AS nama_validator
      FROM riwayat_deteksi rd
      JOIN users u ON rd.id_user = u.id_user
      LEFT JOIN penyakit_padi pp ON rd.id_penyakit = pp.id_penyakit
      LEFT JOIN users u_val ON rd.id_penyuluh_validator = u_val.id_user
    `;
    const params = [];

    if (status && ['menunggu', 'tervalidasi', 'dikoreksi'].includes(status)) {
      query += ' WHERE rd.status_validasi = ?';
      params.push(status);
    }

    query += " ORDER BY FIELD(rd.status_validasi, 'menunggu', 'dikoreksi', 'tervalidasi'), rd.tanggal_deteksi DESC";

    const [rows] = await db.query(query, params);
    res.json({ status: 'OK', total: rows.length, data: rows });
  } catch (error) {
    res.status(500).json({ status: 'ERROR', message: error.message });
  }
};

exports.prosesValidasi = async (req, res) => {
  try {
    const { id_deteksi } = req.params;
    const { status_validasi, id_penyakit_koreksi, catatan_penyuluh } = req.body;

    if (!['tervalidasi', 'dikoreksi'].includes(status_validasi)) {
      return res.status(400).json({
        status: 'ERROR',
        message: 'Status validasi harus berupa tervalidasi atau dikoreksi.',
      });
    }

    const [existing] = await db.query('SELECT * FROM riwayat_deteksi WHERE id_deteksi = ?', [id_deteksi]);
    if (existing.length === 0) {
      return res.status(404).json({ status: 'ERROR', message: 'Data deteksi tidak ditemukan.' });
    }

    const finalIdPenyakit =
      status_validasi === 'dikoreksi' && id_penyakit_koreksi
        ? id_penyakit_koreksi
        : existing[0].id_penyakit;

    await db.query(
      `UPDATE riwayat_deteksi 
       SET status_validasi = ?, id_penyakit = ?, id_penyuluh_validator = ?, catatan_penyuluh = ?
       WHERE id_deteksi = ?`,
      [
        status_validasi,
        finalIdPenyakit,
        req.user.id_user,
        catatan_penyuluh || 'Diagnosis telah diperiksa oleh penyuluh pertanian.',
        id_deteksi,
      ]
    );

    res.json({
      status: 'OK',
      message: `Hasil deteksi berhasil diperbarui menjadi ${status_validasi}.`,
    });
  } catch (error) {
    res.status(500).json({ status: 'ERROR', message: error.message });
  }
};