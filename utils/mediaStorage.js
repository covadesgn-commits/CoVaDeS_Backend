const fs = require('fs');
const cloudinary = require('../config/cloudinary');

function isCloudinaryConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  );
}

function buildLocalMediaUrl(file, baseUrl = '') {
  if (file && file.filename) {
    const cleanBase = baseUrl ? baseUrl.replace(/\/$/, '') : '';
    return `${cleanBase}/uploads/${file.filename}`;
  }
  return file ? file.path : '';
}

/**
 * Stocke un fichier média sur Cloudinary s'il est configuré (avec suppression du fichier temp local),
 * sinon génère une URL locale `/uploads/<filename>`.
 */
async function storeMediaFile(file, { folder, resourceType = 'image', baseUrl = '' }) {
  if (isCloudinaryConfigured()) {
    try {
      const result = await cloudinary.uploader.upload(file.path, {
        folder,
        resource_type: resourceType
      });
      if (file.path) {
        fs.unlink(file.path, () => {});
      }
      return result.secure_url;
    } catch (error) {
      console.warn(`⚠️ [mediaStorage] Cloudinary upload fallback local (${folder}):`, error.message);
    }
  }
  return buildLocalMediaUrl(file, baseUrl);
}

module.exports = {
  isCloudinaryConfigured,
  buildLocalMediaUrl,
  storeMediaFile
};
