const { httpError } = require('../utils/httpError');
const ZTTEntry = require('../models/ZTTEntry.model');
const CitizenReport = require('../models/CitizenReport.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const { createNotification } = require('../utils/notifications');
const { principal } = require('../utils/orgAccounts');

// Create ZTT entry (when report is delivered)
exports.createZTTEntry = async (zttId, reportId, receivedWeight, notes = null) => {
  const report = await CitizenReport.findById(reportId);

  if (!report) {
    throw httpError(404, 'Signalement introuvable.');
  }

  if (report.status !== 'livrée_ztt') {
    throw httpError(400, 'Le signalement doit d’abord être livré à la ZTT.');
  }

  // Check if entry already exists
  const existingEntry = await ZTTEntry.findOne({ report: reportId });
  if (existingEntry) {
    throw httpError(409, 'Une réception existe déjà pour ce signalement.');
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
    throw httpError(404, 'Réception introuvable.');
  }

  if (zttEntry.ztt.toString() !== zttId.toString()) {
    throw httpError(403, 'Vous n’avez pas accès à cet élément.');
  }

  zttEntry.sortedMaterials = sortedMaterials;
  zttEntry.sortingCompleted = true;
  zttEntry.sortingCompletedDate = new Date();
  await zttEntry.save();

  // Update report (une livraison issue d'un abonnement ou d'une demande de mairie n'a pas de signalement)
  const report = zttEntry.report ? await CitizenReport.findById(zttEntry.report) : null;
  const sourceCollection = !report && zttEntry.pmeCollection ? await require('../models/Collection.model').findById(zttEntry.pmeCollection).lean() : null;
  const location = report?.location ?? sourceCollection?.location;
  if (report) {
    report.status = 'tri_effectué';
    report.sortedMaterials = sortedMaterials;
    await report.save();
  }

  // Create material availability entries
  const materialEntries = [];
  for (const material of sortedMaterials) {
    const materialAvailable = await MaterialAvailable.create({
      ztt: zttId,
      zttEntry: zttEntryId,
      material: material.material,
      quantity: material.quantity,
      unit: material.unit || 'kg',
      quality: material.quality || 'moyenne',
      status: 'disponible',
      location
    });

    materialEntries.push(materialAvailable);

    // Update report
    if (report) report.status = 'disponible_matière';
  }
  if (report && sortedMaterials.length) await report.save();

  // Notify factories about available materials
  const factories = await require('../models/User.model').find(principal('factory', { isActive: true }));

  for (const factory of factories) {
    await createNotification(
      factory._id,
      'material_available',
      'Nouvelles matières disponibles',
      `De nouvelles matières recyclées sont disponibles au centre de tri`,
      { type: 'material', id: materialEntries[0]._id },
      'medium',
      `/factory/materials`
    );
  }

  return { zttEntry, materials: materialEntries };
};

// Get ZTT entries
exports.getZTTEntries = async (zttId, filters = {}) => {
  const query = { ztt: zttId };

  if (filters.sortingCompleted !== undefined) {
    query.sortingCompleted = filters.sortingCompleted;
  }

  const entries = await ZTTEntry.find(query)
    .populate('report', 'category location status citizen')
    .populate('report.citizen', 'name phone')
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
    { $match: { ztt: zttId } },
    { $group: { _id: null, total: { $sum: '$receivedWeight' } } }
  ]);

  const materialsByType = await MaterialAvailable.aggregate([
    { $match: { ztt: zttId, status: 'disponible' } },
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

