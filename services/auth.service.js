const User = require('../models/User.model');
const { generateOTP, getOTPExpiry, verifyOTP } = require('../utils/otp');
const { sendOTP } = require('../utils/sms');
const { createNotification } = require('../utils/notifications');
const { buildPhoneQuery } = require('../utils/phone');

const PUBLIC_REGISTER_ROLES = ['citizen', 'pme', 'ztt', 'factory', 'mairie'];

function escapeRegex(text) {
  return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
}

function normalizeLocation(userData) {
  const rawLoc = (userData.location && typeof userData.location === 'object')
    ? { ...userData.location }
    : {};

  if (!Array.isArray(rawLoc.coordinates) || rawLoc.coordinates.length !== 2) {
    const lat = parseFloat(userData.location_coordinates_lat ?? userData.latitude);
    const lng = parseFloat(userData.location_coordinates_lng ?? userData.longitude);
    if (!isNaN(lat) && !isNaN(lng)) {
      rawLoc.type = 'Point';
      rawLoc.coordinates = [lng, lat];
    }
  }
  return rawLoc;
}

// Register user
exports.register = async (userData) => {
  const {
    name,
    phone,
    email,
    role,
    password,
    pmeInfo = {},
    zttInfo = {},
    factoryInfo = {},
    mairieInfo = {},
    ifu,
    rccm,
    businessName,
    centerName,
    factoryName
  } = userData;

  let cleanRole = (role || 'citizen').toLowerCase().trim();
  if (cleanRole === 'usine') cleanRole = 'factory';
  if (cleanRole === 'citoyen') cleanRole = 'citizen';

  if (!PUBLIC_REGISTER_ROLES.includes(cleanRole)) {
    const err = new Error('Rôle non autorisé pour l\'inscription publique');
    err.statusCode = 403;
    throw err;
  }

  // Check if user exists by phone (including +224 variants)
  const existingPhoneUser = await User.findOne(buildPhoneQuery(phone));
  if (existingPhoneUser) {
    const err = new Error('Un utilisateur avec ce numéro de téléphone existe déjà');
    err.statusCode = 400;
    throw err;
  }

  const normalizedEmail = email ? String(email).trim().toLowerCase() : undefined;
  if (normalizedEmail) {
    const existingEmailUser = await User.findOne({ email: normalizedEmail });
    if (existingEmailUser) {
      const err = new Error('Un utilisateur avec cette adresse email existe déjà');
      err.statusCode = 400;
      throw err;
    }
  }

  const location = normalizeLocation(userData);
  const isStructureNeedingValidation = cleanRole === 'pme' || cleanRole === 'ztt';
  const validationStatus = isStructureNeedingValidation ? 'pending' : 'approved';
  const isActive = !isStructureNeedingValidation; // Les PME et ZTT restent inactives en attente de validation

  // Infos PME & ZTT & Factory
  const finalPmeInfo = cleanRole === 'pme' ? {
    businessName: businessName || pmeInfo.businessName || name,
    ifu: ifu || pmeInfo.ifu || '',
    rccm: rccm || pmeInfo.rccm || '',
    licenseNumber: pmeInfo.licenseNumber || '',
    validationStatus: 'pending',
    collectors: []
  } : undefined;

  const finalZttInfo = cleanRole === 'ztt' ? {
    centerName: centerName || zttInfo.centerName || name,
    capacity: zttInfo.capacity || 0,
    address: location?.address || zttInfo.address || '',
    validationStatus: 'pending'
  } : undefined;

  const finalFactoryInfo = cleanRole === 'factory' ? {
    factoryName: factoryName || factoryInfo.factoryName || name,
    industryType: factoryInfo.industryType || 'Recyclage et transformation',
    materialsAccepted: (factoryInfo.materialsAccepted && factoryInfo.materialsAccepted.length > 0)
      ? factoryInfo.materialsAccepted
      : ['plastique', 'métal', 'papier', 'verre'],
    address: location?.address || factoryInfo.address || ''
  } : undefined;

  // Generate OTP
  const otp = generateOTP();
  const otpExpiry = getOTPExpiry();

  // Create user
  const user = await User.create({
    name,
    phone: String(phone).trim(),
    email: normalizedEmail,
    role: cleanRole,
    password: password || undefined,
    location,
    validationStatus,
    isActive,
    pmeInfo: finalPmeInfo,
    zttInfo: finalZttInfo,
    factoryInfo: finalFactoryInfo,
    mairieInfo: cleanRole === 'mairie' ? {
      commune: mairieInfo.commune || location?.commune || '',
      department: mairieInfo.department || ''
    } : undefined,
    otp: {
      code: otp,
      expiresAt: otpExpiry
    },
    isPhoneVerified: false
  });

  // Routage automatique vers la mairie compétente pour les PME et ZTT
  if (isStructureNeedingValidation) {
    try {
      const commune = location?.commune ? location.commune.trim() : '';
      let mairies = [];

      if (commune) {
        const communeRegex = new RegExp(`^${escapeRegex(commune)}$`, 'i');
        mairies = await User.find({
          role: 'mairie',
          isActive: true,
          $or: [
            { 'location.commune': communeRegex },
            { 'mairieInfo.commune': communeRegex }
          ]
        });
      }

      if (mairies.length > 0) {
        user.assignedMairie = mairies[0]._id;
        await user.save();

        const structureTypeLabel = cleanRole === 'pme' ? 'PME de collecte' : 'centre de tri ZTT';
        const notifType = cleanRole === 'pme' ? 'pme_registration' : 'ztt_registration';
        const notifTitle = 'Nouvelle inscription en attente de validation';
        const notifMessage = `Une nouvelle ${structureTypeLabel} vient de s'inscrire dans votre localité : "${name}".\nLocalité : ${commune || 'Non renseignée'}.\nStatut : En attente de validation.`;
        const actionUrl = cleanRole === 'pme' ? '/mairie/pmes' : '/mairie/ztts';

        for (const mairieUser of mairies) {
          await createNotification(
            mairieUser._id,
            notifType,
            notifTitle,
            notifMessage,
            { type: 'user', id: user._id },
            'high',
            actionUrl,
            {
              structureId: user._id.toString(),
              structureName: name,
              structureRole: cleanRole,
              commune,
              quartier: location?.quartier || '',
              phone,
              email: normalizedEmail || '',
              createdAt: user.createdAt,
              validationStatus: 'pending'
            }
          );
        }
        console.log(`✅ [auth.service] ${mairies.length} agent(s) de mairie notifié(s) pour "${name}" (${commune})`);
      } else {
        // Aucune mairie trouvée : conserver en attente, enregistrer l'anomalie et alerter les administrateurs
        user.anomaly = `Aucune mairie trouvée pour la commune "${commune || 'non spécifiée'}"`;
        await user.save();
        console.warn(`⚠️ [auth.service] Aucune mairie trouvée pour la commune "${commune}". Inscription conservée en attente avec anomalie.`);

        const admins = await User.find({ role: 'admin', isActive: true });
        for (const adminUser of admins) {
          await createNotification(
            adminUser._id,
            'system_alert',
            'Anomalie inscription : Mairie introuvable',
            `La structure "${name}" (${cleanRole.toUpperCase()}) s'est inscrite dans la localité "${commune || 'Inconnue'}", mais aucune mairie n'y est enregistrée.`,
            { type: 'user', id: user._id },
            'medium',
            '/admin/users',
            { structureId: user._id.toString(), commune, role: cleanRole }
          );
        }
      }
    } catch (notifErr) {
      console.error('❌ [auth.service] Erreur non-bloquante lors du routage mairie :', notifErr);
    }
  }

  // Send OTP
  sendOTP(phone, otp).catch(e => console.warn('SMS OTP non envoyé:', e.message));

  return {
    user: {
      id: user._id,
      name: user.name,
      phone: user.phone,
      role: user.role,
      validationStatus: user.validationStatus,
      isActive: user.isActive
    },
    message: isStructureNeedingValidation
      ? 'Demande d\'inscription enregistrée avec succès. Votre compte est en attente de validation par la Mairie.'
      : 'Code OTP envoyé sur votre numéro de téléphone.'
  };
};

// Verify OTP
exports.verifyOTP = async (phone, otpCode) => {
  const user = await User.findOne(buildPhoneQuery(phone)).select('+otp.code +otp.expiresAt');

  if (!user) {
    const err = new Error('Utilisateur introuvable.');
    err.statusCode = 404;
    throw err;
  }

  if (!user.otp || !user.otp.code) {
    const err = new Error('Aucun code OTP trouvé. Veuillez en demander un nouveau.');
    err.statusCode = 400;
    throw err;
  }

  const isValid = verifyOTP(otpCode, user.otp.code, user.otp.expiresAt);

  if (!isValid) {
    const err = new Error('Code OTP invalide ou expiré.');
    err.statusCode = 400;
    throw err;
  }

  // Update user
  user.isPhoneVerified = true;
  user.otp = undefined;
  await user.save();

  if (!user.isActive) {
    return {
      user: {
        id: user._id,
        name: user.name,
        phone: user.phone,
        role: user.role,
        isPhoneVerified: user.isPhoneVerified,
        validationStatus: user.validationStatus,
        isActive: user.isActive
      },
      token: null,
      pendingValidation: true,
      message: user.validationStatus === 'rejected'
        ? 'Numéro vérifié, mais votre demande a été rejetée par la Mairie.'
        : 'Numéro vérifié. Votre compte reste en attente de validation.'
    };
  }

  // Generate token only for active accounts
  const token = user.generateToken();

  return {
    user: {
      id: user._id,
      name: user.name,
      phone: user.phone,
      role: user.role,
      isPhoneVerified: user.isPhoneVerified
    },
    token
  };
};

// Resend OTP
exports.resendOTP = async (phone) => {
  const user = await User.findOne(buildPhoneQuery(phone));

  if (!user) {
    const err = new Error('Utilisateur introuvable.');
    err.statusCode = 404;
    throw err;
  }

  const otp = generateOTP();
  const otpExpiry = getOTPExpiry();

  user.otp = {
    code: otp,
    expiresAt: otpExpiry
  };
  await user.save();

  await sendOTP(user.phone, otp);

  return { message: 'Code OTP renvoyé sur votre numéro de téléphone.' };
};

// Forgot password : demande d'un code de réinitialisation (modèle OTP)
exports.forgotPassword = async (phone) => {
  const user = await User.findOne(buildPhoneQuery(phone));

  if (!user) {
    const err = new Error('Utilisateur introuvable.');
    err.statusCode = 404;
    throw err;
  }

  const code = generateOTP();
  const codeExpiry = getOTPExpiry();

  user.passwordReset = {
    code,
    expiresAt: codeExpiry
  };
  await user.save();

  await sendOTP(user.phone, code);

  return { message: 'Code de réinitialisation envoyé sur votre numéro de téléphone.' };
};

// Reset password : vérifie le code puis définit le nouveau mot de passe
exports.resetPassword = async (phone, otpCode, newPassword) => {
  const user = await User.findOne(buildPhoneQuery(phone)).select('+passwordReset.code +passwordReset.expiresAt');

  if (!user) {
    const err = new Error('Utilisateur introuvable.');
    err.statusCode = 404;
    throw err;
  }

  if (!user.passwordReset || !user.passwordReset.code) {
    const err = new Error('Aucun code de réinitialisation trouvé. Veuillez en demander un nouveau.');
    err.statusCode = 400;
    throw err;
  }

  const isValid = verifyOTP(otpCode, user.passwordReset.code, user.passwordReset.expiresAt);

  if (!isValid) {
    const err = new Error('Code de réinitialisation invalide ou expiré.');
    err.statusCode = 400;
    throw err;
  }

  user.password = newPassword;
  user.passwordReset = undefined;
  await user.save();

  return { message: 'Mot de passe réinitialisé avec succès.' };
};

// Login with password
exports.login = async (identifier, password) => {
  if (!identifier) {
    const err = new Error('Identifiant (téléphone ou email) requis');
    err.statusCode = 400;
    throw err;
  }

  const cleanId = String(identifier).trim();
  const isEmail = cleanId.includes('@');
  const query = isEmail
    ? { email: cleanId.toLowerCase() }
    : buildPhoneQuery(cleanId);

  const user = await User.findOne(query).select('+password');

  if (!user) {
    const err = new Error('Numéro de téléphone ou mot de passe incorrect.');
    err.statusCode = 401;
    err.code = 'INVALID_CREDENTIALS';
    throw err;
  }

  if (!user.password) {
    const err = new Error('Aucun mot de passe défini. Connectez-vous avec un code OTP ou définissez un mot de passe.');
    err.statusCode = 401;
    throw err;
  }

  const isMatch = await user.comparePassword(password);

  if (!isMatch) {
    const err = new Error('Numéro de téléphone ou mot de passe incorrect.');
    err.statusCode = 401;
    err.code = 'INVALID_CREDENTIALS';
    throw err;
  }

  if (!user.isActive) {
    if ((user.role === 'pme' || user.role === 'ztt') && user.validationStatus === 'pending') {
      const err = new Error('Votre compte est en attente de validation par la Mairie de votre localité.');
      err.statusCode = 403;
      err.code = 'PME_PENDING_VALIDATION';
      throw err;
    }
    if ((user.role === 'pme' || user.role === 'ztt') && user.validationStatus === 'rejected') {
      const reason = user.rejectionReason ? ` Motif : ${user.rejectionReason}` : '';
      const err = new Error(`Votre demande d'inscription a été rejetée par la Mairie.${reason}`);
      err.statusCode = 403;
      err.code = 'PME_REJECTED';
      throw err;
    }
    const err = new Error('Votre compte est désactivé. Veuillez contacter le support.');
    err.statusCode = 401;
    err.code = 'ACCOUNT_DEACTIVATED';
    throw err;
  }

  if (!user.isPhoneVerified) {
    const err = new Error('Votre numéro n\'est pas encore vérifié. Saisissez le code OTP envoyé par SMS pour activer votre compte.');
    err.statusCode = 403;
    err.code = 'PHONE_NOT_VERIFIED';
    throw err;
  }

  // Update last login
  user.lastLogin = new Date();
  await user.save();

  const token = user.generateToken();

  return {
    user: {
      id: user._id,
      name: user.name,
      phone: user.phone,
      role: user.role,
      isPhoneVerified: user.isPhoneVerified
    },
    token
  };
};

// Get current user
exports.getCurrentUser = async (userId) => {
  const user = await User.findById(userId)
    .populate('pmeInfo.zone')
    .populate('pmeInfo.collectors');

  if (!user) {
    const err = new Error('Utilisateur introuvable.');
    err.statusCode = 404;
    throw err;
  }

  return user;
};

// Update user profile
exports.updateProfile = async (userId, updateData) => {
  const allowedUpdates = ['name', 'email', 'location', 'avatar'];
  const updates = {};

  Object.keys(updateData).forEach(key => {
    if (allowedUpdates.includes(key)) {
      updates[key] = updateData[key];
    }
  });

  // Support des champs PME
  if (updateData.businessName) updates['pmeInfo.businessName'] = updateData.businessName.trim();
  if (updateData.ifu) updates['pmeInfo.ifu'] = updateData.ifu.trim();
  if (updateData.rccm) updates['pmeInfo.rccm'] = updateData.rccm.trim();
  if (updateData.licenseNumber) updates['pmeInfo.licenseNumber'] = updateData.licenseNumber.trim();

  const user = await User.findByIdAndUpdate(
    userId,
    { $set: updates },
    { new: true, runValidators: true }
  ).populate('pmeInfo.zone').populate('pmeInfo.collectors');

  if (!user) {
    const err = new Error('Utilisateur introuvable.');
    err.statusCode = 404;
    throw err;
  }

  return user;
};

// Change password
exports.changePassword = async (userId, currentPassword, newPassword) => {
  const user = await User.findById(userId).select('+password');

  if (!user) {
    const err = new Error('Utilisateur introuvable.');
    err.statusCode = 404;
    throw err;
  }

  if (!user.password) {
    const err = new Error('Aucun mot de passe défini. Veuillez définir un mot de passe.');
    err.statusCode = 400;
    throw err;
  }

  const isMatch = await user.comparePassword(currentPassword);

  if (!isMatch) {
    const err = new Error('Le mot de passe actuel est incorrect.');
    err.statusCode = 401;
    throw err;
  }

  user.password = newPassword;
  await user.save();

  return { message: 'Mot de passe modifié avec succès.' };
};

