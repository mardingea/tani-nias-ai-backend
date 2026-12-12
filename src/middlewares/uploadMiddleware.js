const multer = require('multer');
const path = require('path');
const fs = require('fs');

const uploadDir = (process.env.VERCEL ? '/tmp/uploads/daun_padi' : path.join(__dirname, '../../uploads/daun_padi'));
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = (path.extname(file.originalname).toLowerCase() || '.jpg');
    cb(null, `daun-${uniqueSuffix}${ext}`);
  },
});

const fileFilter = (req, file, cb) => {
  const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Format file tidak didukung. Gunakan JPG, PNG, atau WEBP.'), false);
  }
};

const uploadDaun = multer({
  storage,
  fileFilter,
  limits: { fileSize: 15 * 1024 * 1024 }, // Maksimal 5 MB
});

module.exports = uploadDaun;