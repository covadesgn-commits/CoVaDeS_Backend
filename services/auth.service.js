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

  const userPayload = {
    name,
    phone,
    email,
    role,
    password: password || undefined, // Optional for OTP-based auth
    location,
    otp: {
      code: otp,
      expiresAt: otpExpiry
    },
    isPhoneVerified: false,
    isActive: true
  };

  if (role === 'pme') {
    userPayload.pmeInfo = {
      businessName: userData.business_name || '',
      ifu: userData.ifu || '',
      rccm: userData.rccm || '',
      validationStatus: 'pending'
    };
    userPayload.isActive = false;
  } else if (role === 'ztt') {
    userPayload.zttInfo = {
      centerName: userData.center_name || '',
      address: userData.location_address || ''
    };
  } else if (role === 'usine') {
    userPayload.factoryInfo = {
      factoryName: userData.factory_name || '',
      materialsAccepted: userData.materials_accepted ? userData.materials_accepted.split(',').map(m => m.trim()) : [],
      address: userData.location_address || ''
    };
  } else if (role === 'mairie') {
    userPayload.mairieInfo = {
      commune: userData.commune || '',
      department: userData.mairie_code || ''
    };
  }

  // Create user
  const user = await User.create(userPayload);

  // Mairie notification for PME
  if (role === 'pme' && location && location.commune) {
    const mairies = await User.find({ role: 'mairie', 'mairieInfo.commune': location.commune });
    for (const mairie of mairies) {
      await createNotification(
        mairie._id,
        'pme_registration',
        'Nouvelle inscription PME',
        `La PME ${userData.business_name || name} s'est inscrite dans votre commune et est en attente de validation.`,
        { type: 'user', id: user._id }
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

// Login with password (phone or email)
exports.login = async (identifier, password) => {
  const query = identifier.includes('@')
    ? { email: identifier.trim().toLowerCase() }
    : { phone: identifier.trim() };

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

