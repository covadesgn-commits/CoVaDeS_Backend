const { httpError } = require('../utils/httpError');
const User = require('../models/User.model');
const Zone = require('../models/Zone.model');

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
    .select('-password')
    .sort({ createdAt: -1 });

  return users;
};

exports.getUserById = async (userId) => {
  const user = await User.findById(userId).select('-password');
  
  if (!user) {
    throw httpError(404, 'Utilisateur introuvable.');
  }

  return user;
};

// Seuls ces champs sont modifiables par l'administration ; le mot de passe et les champs de sécurité ne le sont jamais
// Le rattachement et le profil des agents se gèrent dans l'espace de leur organisation, pas ici
const ADMIN_EDITABLE = ['name', 'email', 'location'];

exports.updateUser = async (userId, updateData) => {
  const user = await User.findById(userId);
  if (!user) {
    const error = new Error('Utilisateur introuvable.');
    error.statusCode = 404;
    throw error;
  }

  const wasActive = user.isActive;
  ADMIN_EDITABLE.filter((key) => updateData[key] !== undefined).forEach((key) => user.set(key, updateData[key]));
  // Une désactivation ferme immédiatement toutes les sessions du compte
  if (wasActive && user.isActive === false) user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();

  return User.findById(userId).select('-password');
};

exports.deleteUser = async (userId) => {
  const user = await User.findById(userId);

  if (!user) {
    throw httpError(404, 'Utilisateur introuvable.');
  }

  // Soft delete - deactivate instead of deleting
  user.isActive = false;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();

  return { message: 'Compte désactivé.' };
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
    throw httpError(404, 'Zone introuvable.');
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
    throw httpError(404, 'Zone introuvable.');
  }

  return { message: 'Zone désactivée.' };
};

exports.assignPMEToZone = async (zoneId, pmeId) => {
  const zone = await Zone.findById(zoneId);
  const pme = await User.findById(pmeId);

  if (!zone) {
    throw httpError(404, 'Zone introuvable.');
  }

  // Une zone est confiée à une PME (compte principal), jamais à l'un de ses agents
  if (!pme || pme.role !== 'pme' || pme.pmeInfo?.site) {
    throw httpError(400, 'PME introuvable.');
  }

  zone.assignedPME = pmeId;
  await zone.save();

  // Update PME's zone info
  pme.pmeInfo = pme.pmeInfo || {};
  pme.pmeInfo.zone = zoneId;
  await pme.save();

  return zone;
};
