const zttService = require('../services/ztt.service');

// @desc    Create ZTT entry
// @route   POST /api/ztt/entries
// @access  Private (ZTT)
exports.createEntry = async (req, res, next) => {
  try {
    const { reportId, receivedWeight, notes } = req.body;
    const entry = await zttService.createZTTEntry(
      req.user.id,
      reportId,
      receivedWeight,
      notes
    );
    res.status(201).json({
      success: true,
      data: entry
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Complete sorting
// @route   PUT /api/ztt/entries/:id/complete-sorting
// @access  Private (ZTT)
exports.completeSorting = async (req, res, next) => {
  try {
    const { sortedMaterials } = req.body;
    const result = await zttService.completeSorting(
      req.params.id,
      req.user.id,
      sortedMaterials
    );
    res.status(200).json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get ZTT entries
// @route   GET /api/ztt/entries
// @access  Private (ZTT)
exports.getEntries = async (req, res, next) => {
  try {
    const entries = await zttService.getZTTEntries(req.user.id, req.query);
    res.status(200).json({
      success: true,
      count: entries.length,
      data: entries
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get available materials
// @route   GET /api/ztt/materials
// @access  Private (ZTT)
exports.getAvailableMaterials = async (req, res, next) => {
  try {
    const materials = await zttService.getAvailableMaterials(req.query);
    res.status(200).json({
      success: true,
      count: materials.length,
      data: materials
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get ZTT statistics
// @route   GET /api/ztt/stats
// @access  Private (ZTT)
exports.getStats = async (req, res, next) => {
  try {
    const stats = await zttService.getZTTStats(req.user.id);
    res.status(200).json({
      success: true,
      data: stats
    });
  } catch (error) {
    next(error);
  }
};

const User = require('../models/User.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const { createNotification } = require('../utils/notifications');

function normalizeMaterial(raw) {
  if (!raw) return 'autre';
  const str = raw.toString().toLowerCase().trim();
  if (str.includes('plastique')) return 'plastique';
  if (str.includes('organique') || str.includes('compost')) return 'organique';
  if (str.includes('verre')) return 'verre';
  if (str.includes('carton')) return 'carton';
  if (str.includes('papier')) return 'papier';
  if (str.includes('fer') || str.includes('métal') || str.includes('metal')) return 'métal';
  if (str.includes('électronique')) return 'électronique';
  if (str.includes('textile')) return 'textile';
  if (str.includes('débris') || str.includes('debris')) return 'débris';
  if (str.includes('sans intérêt') || str.includes('sans interet')) return 'sans_intérêt';
  return 'autre';
}

// @desc    Submit Sorting Report (Compatibility)
// @route   POST /api/ztt/sort
// @access  Private (ZTT)
exports.submitSortingReport = async (req, res, next) => {
  try {
    const { factoryId, locationName, selections } = req.body;
    
    const totalWeight = (selections || []).reduce((sum, item) => sum + (parseFloat(item.weight) || 0), 0);

    // 1. Create sorting entry
    const entry = await ZTTEntry.create({
      ztt: req.user.id,
      report: req.body.reportId || undefined,
      notes: locationName || 'Zone de Transit',
      status: 'sorted',
      receivedWeight: totalWeight,
      sortedMaterials: (selections || []).map(s => ({
        material: normalizeMaterial(s.type),
        quantity: parseFloat(s.weight) || 0
      })),
      sortingCompleted: true,
      sortingCompletedDate: new Date()
    });

    // 2. Create MaterialAvailable records for the factory / marketplace
    const createdMaterials = [];
    if (Array.isArray(selections)) {
      for (const s of selections) {
        const weight = parseFloat(s.weight);
        if (weight && weight > 0) {
          const mat = await MaterialAvailable.create({
            ztt: req.user.id,
            zttEntry: entry._id,
            material: normalizeMaterial(s.type),
            quantity: weight,
            unit: 'kg',
            quality: 'bonne',
            status: factoryId ? 'réservé' : 'disponible',
            reservedBy: factoryId ? {
              factory: factoryId,
              reservedDate: new Date()
            } : undefined,
            location: {
              type: 'Point',
              coordinates: req.user.location?.coordinates || [0, 0],
              address: locationName || req.user.location?.address || 'Centre ZTT'
            }
          });
          createdMaterials.push(mat);
        }
      }
    }

    // Link created materials to entry
    if (createdMaterials.length > 0) {
      entry.materialsAvailable = createdMaterials.map(m => m._id);
      await entry.save();
    }

    // 3. Notify the designated Factory
    if (factoryId) {
      const materialsSummary = (selections || []).map(s => `${s.weight}kg ${s.type}`).join(', ');
      await createNotification(
        factoryId,
        'material_available',
        'Nouveau lot de matières triées',
        `Le centre de tri ${req.user.name || 'ZTT'} a préparé un lot de ${totalWeight}kg (${materialsSummary}) pour votre usine.`,
        { type: 'material', id: createdMaterials[0]?._id || entry._id },
        'high',
        '/usine'
      );
    }

    res.status(200).json({
      success: true,
      data: {
        entry,
        materialsCount: createdMaterials.length
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get Factories (Compatibility)
// @route   GET /api/ztt/factories
// @access  Private (ZTT)
exports.getFactories = async (req, res, next) => {
  try {
    const factories = await User.find({
      $or: [{ role: 'factory' }, { role: 'usine' }],
      isActive: true
    }).select('name email phone location factoryInfo');
    
    res.status(200).json({
      success: true,
      data: factories
    });
  } catch (error) {
    next(error);
  }
};

