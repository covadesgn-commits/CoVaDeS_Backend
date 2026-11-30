const User = require('../models/User.model');
const { generateOTP, getOTPExpiry, verifyOTP, hashOTP, MAX_ATTEMPTS } = require('../utils/otp');
const { sendOTP } = require('../utils/sms');
const { createNotification } = require('../utils/notifications');
const { mairieRecipients } = require('../utils/mairieStaff');

// Rôles ouverts à l'inscription publique. Les comptes mairie et administrateur sont créés par l'administration.
const PUBLIC_ROLES = ['citizen', 'pme', 'ztt', 'factory'];
const PARTNER_ROLES = ['pme', 'ztt', 'factory'];

function httpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (code) error.code = code;
  return error;
}

function publicUser(user) {
  return {
    id: user._id,
    name: user.name,
    phone: user.phone,
    role: user.role,
    isPhoneVerified: user.isPhoneVerified,
    accountStatus: user.accountStatus || 'active',
  };
}

async function issueOTP(user) {
  const otp = generateOTP();
  user.otp = { code: hashOTP(otp), expiresAt: getOTPExpiry(), attempts: 0 };
  await user.save();
  await sendOTP(user.phone, otp);
}

// Un compte partenaire n'ouvre une session qu'une fois validé
function assertCanSignIn(user) {
  if (!user.isActive) throw httpError(403, 'Ce compte est suspendu. Contactez l’administration.', 'ACCOUNT_SUSPENDED');
  if (user.accountStatus === 'pending') throw httpError(403, 'Votre compte est en attente de validation par l’administration ou la mairie de votre commune.', 'ACCOUNT_PENDING');
  if (user.accountStatus === 'rejected') throw httpError(403, `Votre demande de compte a été refusée${user.validation?.reason ? ` : ${user.validation.reason}` : '.'}`, 'ACCOUNT_REJECTED');
}

// Register user
exports.register = async (userData) => {
  const { name, phone, email, role, password, location } = userData;
  if (!PUBLIC_ROLES.includes(role)) throw httpError(403, 'Ce type de compte ne peut pas être créé en ligne.');
  if (PARTNER_ROLES.includes(role) && !location?.commune) throw httpError(400, 'Indiquez la commune de votre structure.');

  const existingUser = await User.findOne({ phone });
  if (existingUser) throw httpError(409, 'Un compte existe déjà avec ce numéro.');

  const organisation = String(userData.pmeInfo?.businessName || userData.factoryInfo?.factoryName || userData.zttInfo?.centerName || '').trim();
  const user = new User({
    name,
    phone,
    email,
    role,
    password,
    location: { type: 'Point', coordinates: [0, 0], ...(location ?? {}) },
    isPhoneVerified: false,
    accountStatus: PARTNER_ROLES.includes(role) ? 'pending' : 'active',
    ...(role === 'pme' ? { pmeInfo: { businessName: organisation || name } } : {}),
    ...(role === 'factory' ? { factoryInfo: { factoryName: organisation || name, address: location?.address } } : {}),
    ...(role === 'ztt' ? { zttInfo: { centerName: organisation || name, address: location?.address, commune: location?.commune } } : {}),
  });
  await issueOTP(user);

  return { user: publicUser(user), message: 'Un code de vérification a été envoyé par SMS.' };
};

// Verify OTP
exports.verifyOTP = async (phone, otpCode) => {
  const user = await User.findOne({ phone }).select('+otp.code');
  // Réponse identique que le compte existe ou non : on ne révèle pas les numéros inscrits
  if (!user || !user.otp?.code) throw httpError(400, 'Code invalide ou expiré. Demandez un nouveau code.');
  if ((user.otp.attempts || 0) >= MAX_ATTEMPTS) {
    user.otp = undefined;
    await user.save();
    throw httpError(429, 'Trop d’essais. Demandez un nouveau code.');
  }

  if (!verifyOTP(otpCode, user.otp.code, user.otp.expiresAt)) {
    user.otp.attempts = (user.otp.attempts || 0) + 1;
    await user.save();
    throw httpError(400, 'Code invalide ou expiré. Demandez un nouveau code.');
  }

  user.isPhoneVerified = true;
  user.otp = undefined;
  await user.save();

  // Un partenaire vérifie son numéro mais attend la validation avant d'ouvrir une session
  if (user.accountStatus === 'pending') {
    await notifyValidators(user);
    return { user: publicUser(user), token: null, message: 'Numéro vérifié. Votre compte sera activé après validation.' };
  }
  assertCanSignIn(user);
  user.lastLogin = new Date();
  await user.save();
  return { user: publicUser(user), token: user.generateToken() };
};

// Prévient l'administration et la mairie de la commune qu'un compte partenaire attend une validation
async function notifyValidators(user) {
  const commune = user.location?.commune;
  // Côté mairie : seuls les agents qui peuvent valider, et qui n'ont pas coupé cette alerte
  const admins = await User.find({ isActive: true, role: 'admin' }).select('_id role');
  const validators = [...admins, ...(await mairieRecipients(commune, 'partners.validate', 'partnerRequests'))];
  const label = { pme: 'PME', ztt: 'ZTT', factory: 'usine' }[user.role] ?? user.role;
  await Promise.all(validators.map((v) => createNotification(v._id, 'system_alert', 'Compte partenaire à valider', `${user.name} (${label}${commune ? `, ${commune}` : ''}) demande l’ouverture d’un compte.`, { type: 'user', id: user._id }, 'high', v.role === 'admin' ? '/admin/utilisateurs' : '/mairie/acteurs')));
}

// Resend OTP
exports.resendOTP = async (phone) => {
  const user = await User.findOne({ phone });
  // Message identique dans tous les cas : on ne révèle pas si le numéro est inscrit
  if (user && !user.isPhoneVerified) await issueOTP(user);
  return { message: 'Si ce numéro est inscrit et non vérifié, un nouveau code a été envoyé.' };
};

// Login with password
exports.login = async (phone, password) => {
  const user = await User.findOne({ phone }).select('+password');
  if (!user || !user.password || !(await user.comparePassword(password))) {
    throw httpError(401, 'Numéro de téléphone ou mot de passe incorrect.');
  }
  if (!user.isPhoneVerified) {
    await issueOTP(user);
    throw httpError(403, 'Vérifiez d’abord votre numéro : un code vient de vous être envoyé par SMS.', 'PHONE_NOT_VERIFIED');
  }
  assertCanSignIn(user);

  user.lastLogin = new Date();
  await user.save();
  return { user: publicUser(user), token: user.generateToken() };
};

// Ferme toutes les sessions ouvertes du compte (téléphone perdu, appareil partagé…)
exports.logoutAll = async (userId) => {
  await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
  return { message: 'Toutes vos sessions ont été fermées.' };
};

// Get current user
exports.getCurrentUser = async (userId) => {
  const user = await User.findById(userId)
    .populate('pmeInfo.zone')
    .populate('pmeInfo.collectors');

  if (!user) {
    throw httpError(404, 'Utilisateur introuvable.');
  }

  return user;
};

// Update user profile
// Champs modifiables par l'utilisateur lui-même ; les champs de structure dépendent du rôle
const ROLE_FIELDS = {
  factory: ['materialsAccepted', 'pickupAddress', 'minLotKg', 'maxPricePerKg', 'orangeMoney', 'mtnMomo', 'address', 'industryType'],
};

exports.updateProfile = async (userId, updateData) => {
  const user = await User.findById(userId);
  if (!user) throw httpError(404, 'Utilisateur introuvable.');

  ['name', 'email', 'location', 'avatar'].filter((key) => updateData[key] !== undefined).forEach((key) => user.set(key, updateData[key]));
  if (Array.isArray(updateData.preferences?.notifications)) user.set('preferences.notifications', updateData.preferences.notifications.map(String));
  const allowed = ROLE_FIELDS[user.role] ?? [];
  if (user.role === 'factory' && updateData.factoryInfo) {
    allowed.filter((key) => updateData.factoryInfo[key] !== undefined).forEach((key) => user.set(`factoryInfo.${key}`, updateData.factoryInfo[key]));
  }
  await user.save();
  return User.findById(userId);
};

// Change password
exports.changePassword = async (userId, currentPassword, newPassword) => {
  const user = await User.findById(userId).select('+password');

  if (!user) {
    throw httpError(404, 'Utilisateur introuvable.');
  }

  if (!user.password) {
    throw httpError(400, 'Aucun mot de passe n’est défini pour ce compte.');
  }

  const isMatch = await user.comparePassword(currentPassword);

  if (!isMatch) {
    throw httpError(400, 'Le mot de passe actuel est incorrect.');
  }
  if (!newPassword || newPassword.length < 8) {
    throw httpError(400, 'Le nouveau mot de passe doit contenir au moins 8 caractères.');
  }

  user.password = newPassword;
  // Les autres appareils sont déconnectés ; une nouvelle session est rendue pour celui-ci
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();

  return { message: 'Mot de passe modifié. Vos autres sessions ont été fermées.', token: user.generateToken() };
};

