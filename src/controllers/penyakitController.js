const db = require('../config/db');

exports.getAllPenyakit = async (req, res) => {
  try {
    const { search } = req.query;
    let query = 'SELECT * FROM penyakit_padi ORDER BY kode_penyakit ASC';
    let params = [];

    if (search) {
      query = `SELECT * FROM penyakit_padi 
               WHERE nama_penyakit LIKE ? OR nama_lokal_nias LIKE ? OR gejala LIKE ? 
               ORDER BY kode_penyakit ASC`;
      const keyword = `%${search}%`;
      params = [keyword, keyword, keyword];
    }

    const [rows] = await db.query(query, params);
    res.json({
      status: 'OK',
      total: rows.length,
      data: rows,
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      message: 'Gagal mengambil data penyakit padi.',
      error: error.message,
    });
  }
};

exports.getPenyakitDetail = async (req, res) => {
  try {
    const { identifier } = req.params;
    const [rows] = await db.query(
      'SELECT * FROM penyakit_padi WHERE id_penyakit = ? OR kode_penyakit = ?',
      [identifier, identifier.toUpperCase()]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        status: 'ERROR',
        message: 'Data penyakit padi tidak ditemukan.',
      });
    }

    res.json({
      status: 'OK',
      data: rows[0],
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      message: 'Gagal mengambil detail penyakit padi.',
      error: error.message,
    });
  }
};

exports.createPenyakit = async (req, res) => {
  try {
    const {
      kode_penyakit,
      nama_penyakit,
      nama_lokal_nias,
      gejala,
      penyebab,
      solusi_organik,
      solusi_kimia,
      pencegahan,
      gambar_referensi,
    } = req.body;

    if (!kode_penyakit || !nama_penyakit || !gejala || !penyebab || !solusi_organik || !solusi_kimia || !pencegahan) {
      return res.status(400).json({
        status: 'ERROR',
        message: 'Semua kolom utama penyakit wajib diisi.',
      });
    }

    const [result] = await db.query(
      `INSERT INTO penyakit_padi 
       (kode_penyakit, nama_penyakit, nama_lokal_nias, gejala, penyebab, solusi_organik, solusi_kimia, pencegahan, gambar_referensi)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        kode_penyakit.toUpperCase(),
        nama_penyakit,
        nama_lokal_nias || null,
        gejala,
        penyebab,
        solusi_organik,
        solusi_kimia,
        pencegahan,
        gambar_referensi || null,
      ]
    );

    res.status(201).json({
      status: 'OK',
      message: 'Data penyakit baru berhasil ditambahkan.',
      id_penyakit: result.insertId,
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        status: 'ERROR',
        message: 'Kode penyakit sudah terdaftar.',
      });
    }
    res.status(500).json({
      status: 'ERROR',
      message: 'Gagal menambahkan data penyakit.',
      error: error.message,
    });
  }
};