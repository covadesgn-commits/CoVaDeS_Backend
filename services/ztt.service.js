const mongoose = require('mongoose');
const ZTTEntry = require('../models/ZTTEntry.model');
const CitizenReport = require('../models/CitizenReport.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const User = require('../models/User.model');
const { createNotification } = require('../utils/notifications');

const ZTT_MATERIAL_MAP = {
  plastique: 'plastique',
  papier: 'papier',
  carton: 'papier',
  metal: 'métal',
  'métal': 'métal',
  'fer / métal': 'métal',
  fer: 'métal',
  verre: 'verre',
  organique: 'organique',
  electronique: 'électronique',
  'électronique': 'électronique',
  textile: 'textile',
  'débris': 'autre',
  debris: 'autre',
  'sans intérêt': 'autre',
  'sans interet': 'autre',
  autre: 'autre'
};

function normalizeMaterialType(rawType) {
  const key = String(rawType || 'autre').toLowerCase().trim();
  return ZTT_MATERIAL_MAP[key] || 'autre';
}

function escapeRegex(text) {
  if (!text) return '';
  return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
}

// Create ZTT entry (when report is delivered)
exports.createZTTEntry = async (zttId, reportId, receivedWeight, notes = null) => {
  const report = await CitizenReport.findById(reportId);

  if (!report) {
    const err = new Error('Signalement introuvable.');
    err.statusCode = 404;
    throw err;
  }

  if (report.status !== 'livrée_ztt') {
    const err = new Error('Report must be delivered to ZTT first');
    err.statusCode = 400;
    throw err;
  }

  // Check if entry already exists
  const existingEntry = await ZTTEntry.findOne({ report: reportId });
  if (existingEntry) {
    const err = new Error('Une entrée de tri existe déjà pour ce signalement.');
    err.statusCode = 400;
    throw err;
  }

  const zttEntry = await ZTTEntry.create({
    ztt: zttId,
    report: reportId,
    receivedWeight,
    notes
  });

  // Link to report
  report.zttEntry = zttEntry._id;
  await report.save();

  return zttEntry;
};

// Complete sorting
exports.completeSorting = async (zttEntryId, zttId, sortedMaterials) => {
  const zttEntry = await ZTTEntry.findById(zttEntryId);

  if (!zttEntry) {
    const err = new Error('Entrée de tri introuvable.');
    err.statusCode = 404;
    throw err;
  }

  if (zttEntry.ztt.toString() !== zttId.toString()) {
    const err = new Error('Non autorisé.');
    err.statusCode = 403;
    throw err;
  }

  if (!Array.isArray(sortedMaterials) || sortedMaterials.length === 0) {
    const err = new Error('sortedMaterials doit contenir au moins une matière');
    err.statusCode = 400;
    throw err;
  }

  const normalizedMaterials = sortedMaterials.map((m) => ({
    material: normalizeMaterialType(m.material || m.type),
    quantity: Number(m.quantity ?? m.weight) || 0,
    unit: m.unit || 'kg',
    quality: m.quality || 'moyenne'
  })).filter(m => m.quantity > 0);

  if (normalizedMaterials.length === 0) {
    const err = new Error('Toutes les quantités triées doivent être supérieures à 0');
    err.statusCode = 400;
    throw err;
  }

  zttEntry.sortedMaterials = normalizedMaterials;
  zttEntry.sortingCompleted = true;
  zttEntry.sortingCompletedDate = new Date();

  const report = zttEntry.report ? await CitizenReport.findById(zttEntry.report) : null;
  const materialEntries = [];

  for (const material of normalizedMaterials) {
    const materialAvailable = await MaterialAvailable.create({
      ztt: zttId,
      zttEntry: zttEntryId,
      material: material.material,
      quantity: material.quantity,
      unit: material.unit,
      quality: material.quality,
      status: 'disponible',
      location: report ? report.location : undefined
    });
    materialEntries.push(materialAvailable);
  }

  zttEntry.materialsAvailable = materialEntries.map(m => m._id);
  await zttEntry.save();

  if (report) {
    report.sortedMaterials = normalizedMaterials;
    report.status = 'disponible_matière';
    await report.save();
  }

  // Notify factories about available materials
  const factories = await User.find({
    role: 'factory',
    isActive: true
  });

  for (const factory of factories) {
    await createNotification(
      factory._id,
      'material_available',
      'Nouvelles matières disponibles',
      'De nouvelles matières recyclées sont disponibles au centre de tri',
      { type: 'material', id: materialEntries[0]._id },
      'medium',
      '/usine/matieres'
    );
  }

  return { zttEntry, materials: materialEntries };
};

// Direct sorting submission (Flutter ZTT flow: POST /api/ztt/sort)
exports.submitDirectSorting = async (zttId, { selections, factoryId = null, locationName = '' }) => {
  if (!Array.isArray(selections) || selections.length === 0) {
    const err = new Error('Au moins une matière triée est requise');
    err.statusCode = 400;
    throw err;
  }

  const normalizedMaterials = selections
    .map((s) => ({
      material: normalizeMaterialType(s.type || s.material),
      quantity: Number(s.weight ?? s.quantity) || 0,
      unit: s.unit || 'kg',
      quality: s.quality || 'bonne'
    }))
    .filter((m) => m.quantity > 0);

  if (normalizedMaterials.length === 0) {
    const err = new Error('Les quantités saisies doivent être supérieures à 0');
    err.statusCode = 400;
    throw err;
  }

  const totalWeight = normalizedMaterials.reduce((sum, m) => sum + m.quantity, 0);

  let targetFactory = null;
  if (factoryId) {
    targetFactory = await User.findOne({ _id: factoryId, role: 'factory', isActive: true });
    if (!targetFactory) {
      const err = new Error('Usine destinataire introuvable ou inactive');
      err.statusCode = 404;
      throw err;
    }
  }

  const zttUser = await User.findById(zttId).select('location');

  const zttEntry = await ZTTEntry.create({
    ztt: zttId,
    report: null,
    targetFactory: targetFactory ? targetFactory._id : null,
    locationName: locationName || zttUser?.location?.commune || 'Zone de Transit',
    receivedWeight: totalWeight,
    sortedMaterials: normalizedMaterials,
    sortingCompleted: true,
    sortingCompletedDate: new Date(),
    notes: locationName ? `Tri direct (${locationName})` : 'Tri direct ZTT'
  });

  const materialEntries = [];
  for (const material of normalizedMaterials) {
    const matDoc = await MaterialAvailable.create({
      ztt: zttId,
      zttEntry: zttEntry._id,
      material: material.material,
      quantity: material.quantity,
      unit: material.unit,
      quality: material.quality,
      status: 'disponible',
      location: zttUser?.location
    });
    materialEntries.push(matDoc);
  }

  zttEntry.materialsAvailable = materialEntries.map(m => m._id);
  await zttEntry.save();

  // Notifier l'usine ciblée en priorité, ou toutes les usines actives
  const factoriesToNotify = targetFactory
    ? [targetFactory]
    : await User.find({ role: 'factory', isActive: true });

  for (const factory of factoriesToNotify) {
    await createNotification(
      factory._id,
      'material_available',
      'Nouvelles matières triées disponibles',
      `${totalWeight.toFixed(1)} kg de matières triées (${locationName || 'ZTT'}) sont disponibles pour récupération.`,
      { type: 'material', id: materialEntries[0]._id },
      'high',
      '/usine/matieres'
    );
  }

  return { zttEntry, materials: materialEntries };
};

// Get reports delivered to ZTT awaiting reception entry
exports.getPendingDeliveries = async (zttId) => {
  const zttUser = await User.findById(zttId).select('location');
  const query = {
    status: 'livrée_ztt',
    $or: [{ zttEntry: null }, { zttEntry: { $exists: false } }]
  };

  if (zttUser?.location?.commune) {
    query['location.commune'] = new RegExp(`^${escapeRegex(zttUser.location.commune.trim())}$`, 'i');
  }

  return await CitizenReport.find(query)
    .populate('citizen', 'name phone')
    .populate('assignedPME', 'name phone pmeInfo')
    .sort({ deliveredToZTTDate: -1, createdAt: -1 });
};

// Get active recycling factories (for ZTT dispatch)
exports.getActiveFactories = async () => {
  return await User.find({
    role: 'factory',
    isActive: true
  })
    .select('name phone email location factoryInfo')
    .sort({ name: 1 });
};

// Get ZTT entries
exports.getZTTEntries = async (zttId, filters = {}) => {
  const query = { ztt: zttId };

  if (filters.sortingCompleted !== undefined) {
    query.sortingCompleted = filters.sortingCompleted === true || filters.sortingCompleted === 'true';
  }

  const entries = await ZTTEntry.find(query)
    .populate({
      path: 'report',
      select: 'category location status citizen',
      populate: { path: 'citizen', select: 'name phone' }
    })
    .populate('targetFactory', 'name factoryInfo location')
    .sort({ createdAt: -1 });

  return entries;
};

// Get available materials
exports.getAvailableMaterials = async (filters = {}) => {
  const query = { status: 'disponible' };

  if (filters.material) {
    query.material = filters.material;
  }

  if (filters.ztt) {
    query.ztt = filters.ztt;
  }

  const materials = await MaterialAvailable.find(query)
    .populate('ztt', 'name zttInfo')
    .populate('zttEntry', 'receivedDate')
    .sort({ createdAt: -1 });

  return materials;
};

// Get ZTT statistics
exports.getZTTStats = async (zttId) => {
  const totalEntries = await ZTTEntry.countDocuments({ ztt: zttId });
  const completedSorting = await ZTTEntry.countDocuments({ 
    ztt: zttId, 
    sortingCompleted: true 
  });
  const totalWeight = await ZTTEntry.aggregate([
    { $match: { ztt: new mongoose.Types.ObjectId(zttId) } },
    { $group: { _id: null, total: { $sum: '$receivedWeight' } } }
  ]);

  const materialsByType = await MaterialAvailable.aggregate([
    { $match: { ztt: new mongoose.Types.ObjectId(zttId), status: 'disponible' } },
    { $group: { 
      _id: '$material', 
      totalQuantity: { $sum: '$quantity' } 
    }},
    { $sort: { totalQuantity: -1 } }
  ]);

  return {
    totalEntries,
    completedSorting,
    pendingSorting: totalEntries - completedSorting,
    totalWeight: totalWeight[0]?.total || 0,
    materialsByType
  };
};

