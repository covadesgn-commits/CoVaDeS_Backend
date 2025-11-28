const mairieService = require('../services/mairie.service');

// @desc    Get map data
// @route   GET /api/mairie/map
// @access  Private (Mairie)
exports.getMapData = async (req, res, next) => {
  try {
    const data = await mairieService.getMapData(req.query.commune);
    res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get statistics
// @route   GET /api/mairie/stats
// @access  Private (Mairie)
exports.getStatistics = async (req, res, next) => {
  try {
    const stats = await mairieService.getStatistics(req.query.commune);
    res.status(200).json({
      success: true,
      data: stats
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get uncovered zones
// @route   GET /api/mairie/uncovered-zones
// @access  Private (Mairie)
exports.getUncoveredZones = async (req, res, next) => {
  try {
    const zones = await mairieService.getUncoveredZones();
    res.status(200).json({
      success: true,
      count: zones.length,
      data: zones
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Generate PDF report
// @route   GET /api/mairie/report/pdf
// @access  Private (Mairie)
exports.generatePDFReport = async (req, res, next) => {
  try {
    await mairieService.generatePDFReport(req.query.commune, res);
  } catch (error) {
    next(error);
  }
};

// @desc    Get reports by zone
// @route   GET /api/mairie/zones/:id/reports
// @access  Private (Mairie)
exports.getReportsByZone = async (req, res, next) => {
  try {
    const reports = await mairieService.getReportsByZone(req.params.id);
    res.status(200).json({
      success: true,
      count: reports.length,
      data: reports
    });
  } catch (error) {
    next(error);
  }
};

