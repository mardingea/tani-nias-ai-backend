const db = require('../config/db');

let initialized = false;

async function ensureNotifSetup() {
  if (initialized) return;
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS notifikasi (
        id_notifikasi INT AUTO_INCREMENT PRIMARY KEY,
        id_user INT NOT NULL,
        kategori ENUM('bahaya', 'login', 'validasi', 'info') NOT NULL DEFAULT 'info',
        judul VARCHAR(160) NOT NULL,
        pesan TEXT NOT NULL,
        is_read TINYINT(1) NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_notif_user (id_user),
        INDEX idx_notif_created (created_at)
      )
    `);
    initialized = true;
  } catch (err) {
    console.error('Init notifikasi error:', err.message);
  }
}

async function createNotification(idUser, kategori, judul, pesan) {
  if (!idUser) return;
  await ensureNotifSetup();
  await db.query(
    'INSERT INTO notifikasi (id_user, kategori, judul, pesan) VALUES (?, ?, ?, ?)',
    [idUser, kategori || 'info', judul, pesan]
  );
}

async function notifyAllUsers(kategori, judul, pesan, priorityKecamatan = null) {
  await ensureNotifSetup();
  const [users] = await db.query('SELECT id_user, kecamatan FROM users');
  if (!users || users.length === 0) return;

  for (const u of users) {
    const isSameKec =
      priorityKecamatan &&
      u.kecamatan &&
      u.kecamatan.trim().toLowerCase() === priorityKecamatan.trim().toLowerCase();
    const finalJudul = isSameKec ? `[WILAYAH ANDA] ${judul}` : judul;
    await db.query(
      'INSERT INTO notifikasi (id_user, kategori, judul, pesan) VALUES (?, ?, ?, ?)',
      [u.id_user, kategori, finalJudul, pesan]
    );
  }
}

module.exports = {
  ensureNotifSetup,
  createNotification,
  notifyAllUsers,
};