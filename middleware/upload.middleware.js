const multer = require('multer');
const path = require('path');

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'uploads/');
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

// File filter: accept images and audio
const fileFilter = (req, file, cb) => {
  const isImage = file.mimetype.startsWith('image/');
  const isAudio = file.mimetype.startsWith('audio/') || file.mimetype === 'application/octet-stream' || file.mimetype === 'video/mp4';
  const ext = path.extname(file.originalname).toLowerCase();
  const validAudioExt = ['.m4a', '.mp3', '.wav', '.aac', '.ogg', '.3gp'].includes(ext);

  if (isImage || isAudio || validAudioExt) {
    cb(null, true);
  } else {
    cb(new Error('Format de fichier non supporté. Seules les images et les enregistrements audio sont acceptés.'), false);
  }
};

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 15 * 1024 * 1024 // 15MB
  },
  fileFilter: fileFilter
});

module.exports = upload;

