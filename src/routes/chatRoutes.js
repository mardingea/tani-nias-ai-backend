const express = require('express');
const router = express.Router();

router.use((req, res, next) => {
  if (req.body && typeof req.body === 'object') {
    const val = req.body.pesan || req.body.pertanyaan || req.body.message || req.body.question || req.body.text || req.body.prompt || req.body.isi_pesan || req.body.pesan_user || '';
    if (val) {
      req.body.pesan = val;
      req.body.pertanyaan = val;
      req.body.message = val;
      req.body.question = val;
      req.body.text = val;
      req.body.prompt = val;
      req.body.isi_pesan = val;
      req.body.pesan_user = val;
    }
  }
  next();
});
const chatController = require('../controllers/chatController');
const { verifyToken } = require('../middlewares/authMiddleware');

router.post('/', verifyToken, chatController.sendMessage);
router.get('/riwayat', verifyToken, chatController.getChatHistory);
router.delete('/riwayat', verifyToken, chatController.clearChatHistory);

module.exports = router;