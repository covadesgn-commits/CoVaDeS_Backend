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

// @desc    Direct sorting submission (Flutter ZTT flow)
// @route   POST /api/ztt/sort
// @access  Private (ZTT)
exports.submitDirectSorting = async (req, res, next) => {
  try {
    const result = await zttService.submitDirectSorting(req.user.id, req.body);
    res.status(201).json({
      success: true,
      message: 'Opération de tri enregistrée avec succès',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get pending deliveries (reports with status livrée_ztt)
// @route   GET /api/ztt/deliveries
// @access  Private (ZTT)
exports.getPendingDeliveries = async (req, res, next) => {
  try {
    const reports = await zttService.getPendingDeliveries(req.user.id);
    res.status(200).json({
      success: true,
      count: reports.length,
      data: reports
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get active factories for ZTT dispatch
// @route   GET /api/ztt/factories
// @access  Private (ZTT)
exports.getFactories = async (req, res, next) => {
  try {
    const factories = await zttService.getActiveFactories();
    res.status(200).json({
      success: true,
      count: factories.length,
      data: factories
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

