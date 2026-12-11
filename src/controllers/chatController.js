const db = require('../config/db');
const { askAgronomyBot } = require('../utils/aiChatHelper');

exports.sendMessage = async (req, res) => {
  try {
    const { pesan_user, bahasa } = req.body;

    if (!pesan_user || pesan_user.trim() === '') {
      return res.status(400).json({
        status: 'ERROR',
        message: 'Pesan pertanyaan tidak boleh kosong.',
      });
    }

    const selectedLang = bahasa === 'nias' ? 'nias' : 'id';

    // 1. Dapatkan balasan dari asisten AI
    const balasanAi = await askAgronomyBot(pesan_user.trim(), selectedLang, req.user);

    // 2. Simpan percakapan ke tabel riwayat_chat
    const [result] = await db.query(
      `INSERT INTO riwayat_chat (id_user, pesan_user, balasan_ai, bahasa)
       VALUES (?, ?, ?, ?)`,
      [req.user.id_user, pesan_user.trim(), balasanAi, selectedLang]
    );

    res.status(201).json({
      status: 'OK',
      data: {
        id_chat: result.insertId,
        id_user: req.user.id_user,
        pesan_user: pesan_user.trim(),
        balasan_ai: balasanAi,
        bahasa: selectedLang,
      },
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      message: 'Gagal memproses konsultasi chatbot.',
      error: error.message,
    });
  }
};

exports.getChatHistory = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT id_chat, pesan_user, balasan_ai, bahasa, waktu_chat
       FROM riwayat_chat
       WHERE id_user = ?
       ORDER BY waktu_chat ASC`,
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
      message: 'Gagal mengambil riwayat percakapan.',
      error: error.message,
    });
  }
};

exports.clearChatHistory = async (req, res) => {
  try {
    await db.query('DELETE FROM riwayat_chat WHERE id_user = ?', [req.user.id_user]);
    res.json({
      status: 'OK',
      message: 'Riwayat percakapan berhasil dibersihkan.',
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      message: 'Gagal menghapus riwayat percakapan.',
      error: error.message,
    });
  }
};