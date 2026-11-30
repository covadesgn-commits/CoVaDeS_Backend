const crypto = require('crypto');

const MAX_ATTEMPTS = 5;

// Code à 6 chiffres tiré par un générateur cryptographique (Math.random est prévisible)
exports.generateOTP = (length = 6) => {
  let otp = '';
  for (let i = 0; i < length; i += 1) otp += crypto.randomInt(0, 10);
  return otp;
};

// Seule l'empreinte du code est stockée en base
exports.hashOTP = (otp) => crypto.createHash('sha256').update(`${otp}:${process.env.JWT_SECRET}`).digest('hex');

exports.getOTPExpiry = (minutes = 10) => new Date(Date.now() + minutes * 60 * 1000);

exports.MAX_ATTEMPTS = MAX_ATTEMPTS;

// Comparaison en temps constant
exports.verifyOTP = (userOTP, storedHash, expiresAt) => {
  if (!userOTP || !storedHash) return false;
  if (new Date() > new Date(expiresAt)) return false;
  const given = Buffer.from(exports.hashOTP(String(userOTP).trim()));
  const stored = Buffer.from(storedHash);
  return given.length === stored.length && crypto.timingSafeEqual(given, stored);
};
