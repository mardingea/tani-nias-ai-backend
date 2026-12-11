const db = require('../config/db');
const { analyzeRiceLeaf } = require('../utils/aiVisionHelper');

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

    // 1. Kirim foto ke modul AI Vision
    const aiResult = await analyzeRiceLeaf(req.file.path, req.file.mimetype);

    // 2. Cocokkan kode_penyakit dengan master tabel penyakit_padi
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

    // 3. Simpan hasil pemindaian ke tabel riwayat_deteksi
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
          nama_lokal_nias: 'Lö Mu\'ila (Tidak Dikenali)',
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