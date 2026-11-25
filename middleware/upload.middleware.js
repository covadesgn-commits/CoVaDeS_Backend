const fs = require('fs');
const multer = require('multer');
const path = require('path');

const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const ALLOWED_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic',
  '.m4a', '.aac', '.mp3', '.wav', '.ogg', '.3gp', '.mp4'
]);

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, UPLOADS_DIR);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

// File filter
const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const isImageOrAudioMime = file.mimetype.startsWith('image/') || file.mimetype.startsWith('audio/');
  const isOctetWithValidExt = file.mimetype.includes('octet-stream') && ALLOWED_EXTENSIONS.has(ext);

  if (isImageOrAudioMime || isOctetWithValidExt) {
    cb(null, true);
  } else {
    cb(new Error('Format de fichier non supporté. Seules les images et fichiers audio sont acceptés.'), false);
  }
};

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB
  },
  fileFilter: fileFilter
});

module.exports = upload;

