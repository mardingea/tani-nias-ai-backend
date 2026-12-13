const fs = require('fs');
const path = require('path');
const db = require('../config/db');
const { analyzeRiceLeaf } = require('../utils/aiVisionHelper');

function hapusFileFotoLokal(fotoUrl) {
  if (!fotoUrl || process.env.VERCEL) return;
  try {
    const filename = path.basename(fotoUrl);
    const localPath = path.join(__dirname, '../../uploads/daun_padi', filename);
    if (fs.existsSync(localPath)) {
      fs.unlinkSync(localPath);
    }
  } catch (err) {
    // Abaikan jika file sudah tidak ada
  }
}

exports.scanDaunPadi = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        status: 'ERROR',
        message: 'Foto daun padi wajib diunggah pada field foto_daun.',
      });
    }

    const { lokasi_lahan } = req.body;
    const fotoUrl = `/uploads/daun_padi/${req.file.filename}`;

    const aiResult = await analyzeRiceLeaf(req.file.path, req.file.mimetype);

    let penyakitData = null;
    if (aiResult.kode_penyakit && aiResult.kode_penyakit !== 'UNKNOWN') {
      const [rows] = await db.query(
        'SELECT * FROM penyakit_padi WHERE kode_penyakit = ?',
        [aiResult.kode_penyakit.toUpperCase()]
      );
      if (rows.length > 0) {
        penyakitData = rows[0];
      }
    }

    const idPenyakit = penyakitData ? penyakitData.id_penyakit : null;

    const [insertResult] = await db.query(
      `INSERT INTO riwayat_deteksi
       (id_user, id_penyakit, foto_daun_url, akurasi_ai, status_validasi, lokasi_lahan)
       VALUES (?, ?, ?, ?, 'menunggu', ?)`,
      [
        req.user.id_user,
        idPenyakit,
        fotoUrl,
        aiResult.akurasi_ai,
        lokasi_lahan || req.user.kecamatan,
      ]
    );

    const perluTinjauanPenyuluh = aiResult.akurasi_ai < 75 || !penyakitData;

    res.status(201).json({
      status: 'OK',
      message: 'Pemindaian daun padi selesai.',
      data: {
        id_deteksi: insertResult.insertId,
        foto_daun_url: fotoUrl,
        akurasi_ai: aiResult.akurasi_ai,
        analisis_singkat: aiResult.analisis_singkat,
        perlu_tinjauan_penyuluh: perluTinjauanPenyuluh,
        status_validasi: 'menunggu',
        lokasi_lahan: lokasi_lahan || req.user.kecamatan,
        hasil_penyakit: penyakitData || {
          kode_penyakit: 'UNKNOWN',
          nama_penyakit: 'Objek Tidak Dikenali sebagai Daun Padi',
          nama_lokal_nias: "Lö Mu'ila (Tidak Dikenali)",
          gejala: 'Foto tidak menampilkan gejala daun padi secara jelas.',
          solusi_organik: 'Ambil ulang foto daun padi dari jarak 15-20 cm dengan pencahayaan cukup.',
        },
      },
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      message: 'Gagal memproses pemindaian daun padi.',
      error: error.message,
    });
  }
};

exports.getRiwayatSaya = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT
         rd.id_deteksi, rd.foto_daun_url, rd.akurasi_ai, rd.status_validasi,
         rd.catatan_penyuluh, rd.lokasi_lahan, rd.tanggal_deteksi,
         pp.kode_penyakit, pp.nama_penyakit, pp.nama_lokal_nias, pp.gejala, pp.solusi_organik, pp.solusi_kimia, pp.pencegahan,
         u_val.nama_lengkap AS nama_penyuluh_validator
       FROM riwayat_deteksi rd
       LEFT JOIN penyakit_padi pp ON rd.id_penyakit = pp.id_penyakit
       LEFT JOIN users u_val ON rd.id_penyuluh_validator = u_val.id_user
       WHERE rd.id_user = ?
       ORDER BY rd.tanggal_deteksi DESC`,
      [req.user.id_user]
    );

    res.json({
      status: 'OK',
      total: rows.length,
      data: rows,
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      message: 'Gagal mengambil riwayat deteksi.',
      error: error.message,
    });
  }
};

exports.hapusSatuRiwayat = async (req, res) => {
  try {
    const { id_deteksi } = req.params;
    const [rows] = await db.query(
      'SELECT id_deteksi, id_user, foto_daun_url FROM riwayat_deteksi WHERE id_deteksi = ?',
      [id_deteksi]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        status: 'ERROR',
        message: 'Data riwayat pemindaian tidak ditemukan.',
      });
    }

    const item = rows[0];
    const isValidator = req.user.role === 'penyuluh' || req.user.role === 'admin';

    if (!isValidator && item.id_user !== req.user.id_user) {
      return res.status(403).json({
        status: 'ERROR',
        message: 'Anda tidak memiliki izin untuk menghapus riwayat milik pengguna lain.',
      });
    }

    await db.query('DELETE FROM riwayat_deteksi WHERE id_deteksi = ?', [id_deteksi]);
    hapusFileFotoLokal(item.foto_daun_url);

    res.json({
      status: 'OK',
      message: 'Satu data riwayat pemindaian berhasil dihapus.',
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      message: 'Gagal menghapus riwayat pemindaian.',
      error: error.message,
    });
  }
};

exports.bersihkanRiwayat = async (req, res) => {
  try {
    const scope = req.query.scope || 'pribadi';
    const role = req.user.role;

    if (scope === 'validasi') {
      if (role !== 'penyuluh' && role !== 'admin') {
        return res.status(403).json({
          status: 'ERROR',
          message: 'Hanya penyuluh atau admin yang dapat membersihkan daftar validasi.',
        });
      }

      if (role === 'penyuluh') {
        const [targets] = await db.query(
          "SELECT foto_daun_url FROM riwayat_deteksi WHERE status_validasi IN ('tervalidasi', 'dikoreksi')"
        );
        const [result] = await db.query(
          "DELETE FROM riwayat_deteksi WHERE status_validasi IN ('tervalidasi', 'dikoreksi')"
        );
        targets.forEach((t) => hapusFileFotoLokal(t.foto_daun_url));

        return res.json({
          status: 'OK',
          deleted: result.affectedRows,
          message:
            result.affectedRows > 0
              ? `${result.affectedRows} riwayat yang sudah divalidasi berhasil dibersihkan. Antrean menunggu tetap dipertahankan.`
              : 'Tidak ada riwayat berstatus tervalidasi atau dikoreksi untuk dibersihkan.',
        });
      }

      const [targets] = await db.query('SELECT foto_daun_url FROM riwayat_deteksi');
      const [result] = await db.query('DELETE FROM riwayat_deteksi');
      targets.forEach((t) => hapusFileFotoLokal(t.foto_daun_url));

      return res.json({
        status: 'OK',
        deleted: result.affectedRows,
        message: `Seluruh riwayat pemindaian sistem (${result.affectedRows} data) berhasil dibersihkan.`,
      });
    }

    const [targets] = await db.query(
      'SELECT foto_daun_url FROM riwayat_deteksi WHERE id_user = ?',
      [req.user.id_user]
    );
    const [result] = await db.query('DELETE FROM riwayat_deteksi WHERE id_user = ?', [
      req.user.id_user,
    ]);
    targets.forEach((t) => hapusFileFotoLokal(t.foto_daun_url));

    return res.json({
      status: 'OK',
      deleted: result.affectedRows,
      message: `${result.affectedRows} riwayat pemindaian pribadi Anda berhasil dibersihkan.`,
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      message: 'Gagal membersihkan riwayat pemindaian.',
      error: error.message,
    });
  }
};
