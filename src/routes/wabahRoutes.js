const express = require('express');
const router = express.Router();
const wabahController = require('../controllers/wabahController');
const { verifyToken, authorizeRoles } = require('../middlewares/authMiddleware');

router.get('/', wabahController.getAllWabah);
router.post('/', verifyToken, authorizeRoles('penyuluh', 'admin'), wabahController.createWabah);
router.post('/fix-encoding', verifyToken, authorizeRoles('penyuluh', 'admin'), wabahController.fixEncoding);
router.put('/:id_peringatan', verifyToken, authorizeRoles('penyuluh', 'admin'), wabahController.updateWabah);
router.delete('/:id_peringatan', verifyToken, authorizeRoles('penyuluh', 'admin'), wabahController.deleteWabah);

module.exports = router;