const User = require('../models/User.model');
const Zone = require('../models/Zone.model');
const WasteCategory = require('../models/WasteCategory.model');
const CitizenReport = require('../models/CitizenReport.model');

// User management
exports.getAllUsers = async (filters = {}) => {
  const query = {};

  if (filters.role) {
    query.role = filters.role;
  }

  if (filters.isActive !== undefined) {
    query.isActive = filters.isActive;
  }

  const users = await User.find(query)
    .select('-password -fcmTokens')
    .sort({ createdAt: -1 });

  return users;
};

exports.getUserById = async (userId) => {
  const user = await User.findById(userId).select('-password -fcmTokens');
  
  if (!user) {
    const err = new Error('Utilisateur introuvable.');
    err.statusCode = 404;
    throw err;
  }

  return user;
};

const ADMIN_ALLOWED_USER_FIELDS = [
  'name',
  'email',
  'phone',
  'role',
  'location',
  'isActive',
  'validationStatus',
  'rejectionReason',
  'pmeInfo',
  'zttInfo',
  'factoryInfo',
  'mairieInfo',
  'avatar',
  'password'
];
const VALID_ROLES = ['citizen', 'pme', 'ztt', 'factory', 'mairie', 'marketplace', 'admin'];

exports.updateUser = async (userId, updateData) => {
  const user = await User.findById(userId);

  if (!user) {
    const err = new Error('Utilisateur introuvable.');
    err.statusCode = 404;
    throw err;
  }

  if (updateData.role !== undefined) {
    const cleanRole = String(updateData.role).toLowerCase().trim();
    if (!VALID_ROLES.includes(cleanRole)) {
      const err = new Error('Rôle invalide');
      err.statusCode = 400;
      throw err;
    }
    user.role = cleanRole;
  }

  for (const field of ADMIN_ALLOWED_USER_FIELDS) {
    if (field === 'role' || updateData[field] === undefined) continue;
    if (field === 'password') {
      if (String(updateData.password).length < 6) {
        const err = new Error('Le mot de passe doit contenir au moins 6 caractères');
        err.statusCode = 400;
        throw err;
      }
      user.password = updateData.password;
    } else if (field === 'email') {
      user.email = updateData.email ? String(updateData.email).trim().toLowerCase() : undefined;
    } else {
      user[field] = updateData[field];
    }
  }

  if (updateData.validationStatus !== undefined) {
    if (user.role === 'pme' && user.pmeInfo) {
      user.pmeInfo.validationStatus = updateData.validationStatus;
    }
    if (user.role === 'ztt' && user.zttInfo) {
      user.zttInfo.validationStatus = updateData.validationStatus;
    }
  }

  await user.save();

  return await User.findById(userId).select('-password -fcmTokens');
};

exports.deleteUser = async (userId) => {
  const user = await User.findById(userId);

  if (!user) {
    const err = new Error('Utilisateur introuvable.');
    err.statusCode = 404;
    throw err;
  }

  // Soft delete - deactivate instead of deleting
  user.isActive = false;
  await user.save();

  return { message: 'Utilisateur désactivé avec succès.' };
};

// Zone management
exports.getAllZones = async () => {
  const zones = await Zone.find()
    .populate('assignedPME', 'name phone')
    .sort({ createdAt: -1 });

  return zones;
};

exports.createZone = async (zoneData) => {
  const zone = await Zone.create(zoneData);
  return zone;
};

exports.updateZone = async (zoneId, updateData) => {
  const zone = await Zone.findByIdAndUpdate(
    zoneId,
    { $set: updateData },
    { new: true, runValidators: true }
  );

  if (!zone) {
    const err = new Error('Zone introuvable.');
    err.statusCode = 404;
    throw err;
  }

  return zone;
};

exports.deleteZone = async (zoneId) => {
  const zone = await Zone.findByIdAndUpdate(
    zoneId,
    { isActive: false },
    { new: true }
  );

  if (!zone) {
    const err = new Error('Zone introuvable.');
    err.statusCode = 404;
    throw err;
  }

  return { message: 'Zone désactivée avec succès.' };
};

exports.assignPMEToZone = async (zoneId, pmeId) => {
  const zone = await Zone.findById(zoneId);
  const pme = await User.findById(pmeId);

  if (!zone) {
    const err = new Error('Zone introuvable.');
    err.statusCode = 404;
    throw err;
  }

  if (!pme || pme.role !== 'pme') {
    const err = new Error('PME invalide.');
    err.statusCode = 400;
    throw err;
  }

  zone.assignedPME = pmeId;
  await zone.save();

  // Update PME's zone info
  pme.pmeInfo = pme.pmeInfo || {};
  pme.pmeInfo.zone = zoneId;
  await pme.save();

  return zone;
};

// Waste category management
exports.getAllCategories = async () => {
  const categories = await WasteCategory.find({ isActive: true })
    .sort({ name: 1 });

  return categories;
};

exports.createCategory = async (categoryData) => {
  const category = await WasteCategory.create(categoryData);
  return category;
};

exports.updateCategory = async (categoryId, updateData) => {
  const category = await WasteCategory.findByIdAndUpdate(
    categoryId,
    { $set: updateData },
    { new: true, runValidators: true }
  );

  if (!category) {
    const err = new Error('Catégorie introuvable.');
    err.statusCode = 404;
    throw err;
  }

  return category;
};

exports.deleteCategory = async (categoryId) => {
  const category = await WasteCategory.findByIdAndUpdate(
    categoryId,
    { isActive: false },
    { new: true }
  );

  if (!category) {
    const err = new Error('Catégorie introuvable.');
    err.statusCode = 404;
    throw err;
  }

  return { message: 'Catégorie désactivée avec succès.' };
};

// System statistics
exports.getSystemStats = async () => {
  const totalUsers = await User.countDocuments();
  const usersByRole = await User.aggregate([
    { $group: { _id: '$role', count: { $sum: 1 } } }
  ]);

  const totalReports = await CitizenReport.countDocuments();
  const reportsByStatus = await CitizenReport.aggregate([
    { $group: { _id: '$status', count: { $sum: 1 } } }
  ]);

  const totalZones = await Zone.countDocuments({ isActive: true });
  const totalCategories = await WasteCategory.countDocuments({ isActive: true });

  return {
    users: {
      total: totalUsers,
      byRole: usersByRole
    },
    reports: {
      total: totalReports,
      byStatus: reportsByStatus
    },
    zones: {
      total: totalZones
    },
    categories: {
      total: totalCategories
    }
  };
};

