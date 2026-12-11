const express = require('express');
const router = express.Router();
const validasiController = require('../controllers/validasiController');
const { verifyToken, authorizeRoles } = require('../middlewares/authMiddleware');

router.get('/antrean', verifyToken, authorizeRoles('penyuluh', 'admin'), validasiController.getAntreanValidasi);
router.put('/:id_deteksi', verifyToken, authorizeRoles('penyuluh', 'admin'), validasiController.prosesValidasi);

module.exports = router;