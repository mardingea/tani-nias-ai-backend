const express = require('express');
const router = express.Router();
const penyakitController = require('../controllers/penyakitController');
const { verifyToken, authorizeRoles } = require('../middlewares/authMiddleware');

router.get('/', penyakitController.getAllPenyakit);
router.get('/:identifier', penyakitController.getPenyakitDetail);
router.post('/', verifyToken, authorizeRoles('admin'), penyakitController.createPenyakit);

module.exports = router;