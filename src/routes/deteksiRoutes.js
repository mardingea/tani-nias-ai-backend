const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const deteksiController = require('../controllers/deteksiController');
const { verifyToken } = require('../middlewares/authMiddleware');
const uploadDaun = require('../middlewares/uploadMiddleware');

function handleImageInput(req, res, next) {
  if (req.body && req.body.foto_base64) {
    try {
      const uploadDir = (process.env.VERCEL ? '/tmp/uploads/daun_padi' : path.join(__dirname, '../../uploads/daun_padi'));
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }
      const cleanBase64 = req.body.foto_base64.replace(/^data:image\/\w+;base64,/, '');
      const filename = `daun-${Date.now()}-${Math.round(Math.random() * 1e9)}.jpg`;
      const filePath = path.join(uploadDir, filename);
      fs.writeFileSync(filePath, Buffer.from(cleanBase64, 'base64'));

      req.file = {
        path: filePath,
        filename,
        mimetype: req.body.mime_type || 'image/jpeg',
      };
      return next();
    } catch (err) {
      return res.status(400).json({
        status: 'ERROR',
        message: 'Gagal memproses data gambar base64: ' + err.message,
      });
    }
  }
  return uploadDaun.single('foto_daun')(req, res, next);
}

router.post('/scan', verifyToken, handleImageInput, deteksiController.scanDaunPadi);
router.get('/riwayat', verifyToken, deteksiController.getRiwayatSaya);
router.delete('/riwayat', verifyToken, deteksiController.bersihkanRiwayat);
router.delete('/riwayat/:id_deteksi', verifyToken, deteksiController.hapusSatuRiwayat);

module.exports = router;
