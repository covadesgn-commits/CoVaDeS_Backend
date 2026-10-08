const User = require('../models/User.model');
const { generateOTP, getOTPExpiry, verifyOTP } = require('../utils/otp');
const { sendOTP } = require('../utils/sms');
const { createNotification } = require('../utils/notifications');

// Register user
exports.register = async (userData) => {
  const { name, phone, email, role, password, location } = userData;

  // Check if user exists
  const existingUser = await User.findOne({ phone });
  if (existingUser) {
    throw new Error('User with this phone number already exists');
  }

  // Generate OTP
  const otp = generateOTP();
  const otpExpiry = getOTPExpiry();

  const userEmail = email || `${phone}@covades.gn`;

  // Normalize roles from Flutter frontend (French/legacy) to MongoDB Enum
  let normalizedRole = role || 'citizen';
  if (normalizedRole === 'citoyen') normalizedRole = 'citizen';
  if (normalizedRole === 'usine') normalizedRole = 'factory';

  const userLocation = {
    type: 'Point',
    coordinates: location?.coordinates || [0, 0],
    city: location?.city || userData.city || 'Conakry',
    commune: location?.commune || userData.commune || 'Kaloum',
    quartier: location?.quartier || userData.quartier || '',
    address: location?.address || userData.address || userData.location_address || ''
  };
  if (!userLocation.address) {
    userLocation.address = userLocation.quartier 
      ? `${userLocation.quartier}, ${userLocation.commune}` 
      : `${userLocation.commune}, ${userLocation.city}`;
  }

  const userPayload = {
    name,
    phone,
    email: userEmail,
    role: normalizedRole,
    password: password || undefined,
    location: userLocation,
    otp: {
      code: otp,
      expiresAt: otpExpiry
    },
    isPhoneVerified: false,
    isActive: true
  };

  let mairiesToNotify = [];
  if (normalizedRole === 'pme') {
    const cleanCommune = userLocation.commune
      ? userLocation.commune.replace(/^mairie\s+(de\s+|d')?/i, '').replace(/^commune\s+(de\s+|d')?/i, '').trim()
      : '';

    // Vérifier si une mairie est déjà enregistrée dans cette localité
    const mairieQuery = {
      role: 'mairie',
      $or: [
        { 'mairieInfo.commune': { $regex: new RegExp(`^${cleanCommune}$`, 'i') } },
        { 'location.commune': { $regex: new RegExp(`^${cleanCommune}$`, 'i') } },
        { name: { $regex: new RegExp(cleanCommune, 'i') } }
      ]
    };
    mairiesToNotify = await User.find(mairieQuery);

    if (!mairiesToNotify || mairiesToNotify.length === 0) {
      throw new Error(`Désolé, il n'y a pas de mairie enregistrée dans cette localité (${userLocation.commune}) pour prendre en charge votre demande. Veuillez vous rendre à la mairie de votre localité.`);
    }

    userPayload.pmeInfo = {
      businessName: userData.business_name || name,
      ifu: userData.ifu || '',
      rccm: userData.rccm || '',
      validationStatus: 'pending'
    };
    userPayload.isActive = false;
  } else if (normalizedRole === 'ztt') {
    const cleanCommune = userLocation.commune
      ? userLocation.commune.replace(/^mairie\s+(de\s+|d')?/i, '').replace(/^commune\s+(de\s+|d')?/i, '').trim()
      : '';

    const mairieQuery = {
      role: 'mairie',
      $or: [
        { 'mairieInfo.commune': { $regex: new RegExp(`^${cleanCommune}$`, 'i') } },
        { 'location.commune': { $regex: new RegExp(`^${cleanCommune}$`, 'i') } },
        { name: { $regex: new RegExp(cleanCommune, 'i') } }
      ]
    };
    mairiesToNotify = await User.find(mairieQuery);

    userPayload.zttInfo = {
      centerName: userData.center_name || name,
      address: userData.location_address || location?.address || '',
      validationStatus: 'pending'
    };
    userPayload.isActive = false;
  } else if (normalizedRole === 'factory') {
    userPayload.factoryInfo = {
      factoryName: userData.factory_name || name,
      materialsAccepted: userData.materials_accepted ? userData.materials_accepted.split(',').map(m => m.trim()) : [],
      address: userData.location_address || location?.address || ''
    };
  } else if (normalizedRole === 'mairie') {
    userPayload.mairieInfo = {
      commune: userData.commune || location?.commune || name,
      department: userData.mairie_code || ''
    };
  }

  // Create user
  const user = await User.create(userPayload);

  // Mairie notification for PME
  if (normalizedRole === 'pme' && mairiesToNotify.length > 0) {
    const pmeName = userPayload.pmeInfo?.businessName || name;
    for (const mairie of mairiesToNotify) {
      await createNotification(
        mairie._id,
        'pme_registration',
        'Nouvelle inscription PME en attente',
        `La PME "${pmeName}" s'est inscrite dans votre commune (${userLocation.commune}) et est en attente de votre validation.`,
        { type: 'user', id: user._id },
        'high',
        '/mairie/pmes'
      );
    }
  }

  // Mairie notification for ZTT
  if (normalizedRole === 'ztt' && mairiesToNotify.length > 0) {
    const zttName = userPayload.zttInfo?.centerName || name;
    for (const mairie of mairiesToNotify) {
      await createNotification(
        mairie._id,
        'ztt_registration',
        'Nouvelle inscription ZTT en attente',
        `Le centre de tri ZTT "${zttName}" s'est inscrit dans votre commune (${userLocation.commune}) et est en attente de votre validation.`,
        { type: 'user', id: user._id },
        'high',
        '/mairie/ztts'
      );
    }
  }

  // Send OTP (wrap in try-catch to avoid crashing if phone is invalid)
  try {
    await sendOTP(phone, otp);
  } catch (error) {
    console.error('Failed to send OTP:', error.message);
  }

  return {
    user: {
      id: user._id,
      name: user.name,
      phone: user.phone,
      role: user.role
    },
    message: 'OTP sent to your phone number'
  };
};

// Verify OTP
exports.verifyOTP = async (phone, otpCode) => {
  const user = await User.findOne({ phone });

  if (!user) {
    throw new Error('User not found');
  }

  if (!user.otp || !user.otp.code) {
    throw new Error('No OTP found. Please request a new one.');
  }

  const isValid = verifyOTP(otpCode, user.otp.code, user.otp.expiresAt);

  if (!isValid) {
    throw new Error('Invalid or expired OTP');
  }

  // Update user
  user.isPhoneVerified = true;
  user.otp = undefined;
  await user.save();

  // Generate token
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
  const user = await User.findOne({ phone });

  if (!user) {
    throw new Error('User not found');
  }

  const otp = generateOTP();
  const otpExpiry = getOTPExpiry();

  user.otp = {
    code: otp,
    expiresAt: otpExpiry
  };
  await user.save();

  await sendOTP(phone, otp);

  return { message: 'OTP resent to your phone number' };
};

// Login with password (phone, email or name)
exports.login = async (identifier, password) => {
  const cleanId = identifier.trim();
  const escapedId = cleanId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  
  // Normalisation des numéros de téléphone (ex: +224 620... ou 620...)
  const phoneVariants = [cleanId];
  if (cleanId.startsWith('+224')) {
    phoneVariants.push(cleanId.replace('+224', ''));
  } else if (cleanId.startsWith('00224')) {
    phoneVariants.push(cleanId.replace('00224', ''));
  } else if (/^\d{9}$/.test(cleanId)) {
    phoneVariants.push(`+224${cleanId}`);
  }

  const query = {
    $or: [
      { email: cleanId.toLowerCase() },
      { phone: { $in: phoneVariants } },
      { name: { $regex: new RegExp(`^${escapedId}$`, 'i') } }
    ]
  };

  const user = await User.findOne(query).select('+password');

  if (!user) {
    throw new Error('Invalid credentials');
  }

  if (!user.password) {
    throw new Error('Password not set. Please use OTP login or set a password.');
  }

  const isMatch = await user.comparePassword(password);

  if (!isMatch) {
    throw new Error('Invalid credentials');
  }

  if (!user.isActive) {
    if (user.role === 'pme') {
      const status = user.pmeInfo?.validationStatus;
      if (status === 'rejected') {
        throw new Error("Votre demande d'inscription PME a été refusée par la Mairie. Veuillez vous rapprocher des services administratifs de votre commune.");
      }
      throw new Error("Votre compte PME est en attente de validation par la Mairie de votre localité. Vous recevrez une notification dès que votre demande aura été acceptée.");
    }
    if (user.role === 'ztt') {
      const status = user.zttInfo?.validationStatus;
      if (status === 'rejected') {
        throw new Error("Votre demande d'inscription ZTT a été refusée par la Mairie. Veuillez vous rapprocher des services administratifs de votre commune.");
      }
      throw new Error("Votre centre ZTT est en attente de validation par la Mairie de votre localité. Vous recevrez une notification dès que votre demande aura été acceptée.");
    }
    throw new Error('Account is deactivated');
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
    throw new Error('User not found');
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

  const user = await User.findByIdAndUpdate(
    userId,
    { $set: updates },
    { new: true, runValidators: true }
  );

  if (!user) {
    throw new Error('User not found');
  }

  return user;
};

// Change password
exports.changePassword = async (userId, currentPassword, newPassword) => {
  const user = await User.findById(userId).select('+password');

  if (!user) {
    throw new Error('User not found');
  }

  if (!user.password) {
    throw new Error('Password not set. Please set a password first.');
  }

  const isMatch = await user.comparePassword(currentPassword);

  if (!isMatch) {
    throw new Error('Current password is incorrect');
  }

  user.password = newPassword;
  await user.save();

  return { message: 'Password changed successfully' };
};

