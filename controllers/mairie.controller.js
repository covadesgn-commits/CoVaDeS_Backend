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

// @desc    Get PMEs in commune
// @route   GET /api/mairie/pmes
// @access  Private (Mairie)
exports.getPmesInCommune = async (req, res, next) => {
  try {
    const pmes = await mairieService.getPmesInCommune(req.query.commune);
    res.status(200).json({
      success: true,
      data: pmes
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Validate/Reject PME
// @route   PUT /api/mairie/pmes/:id/validate
// @access  Private (Mairie)
exports.validatePme = async (req, res, next) => {
  try {
    const { approved } = req.body;
    const pme = await mairieService.validatePme(req.params.id, approved === true);
    res.status(200).json({
      success: true,
      data: pme
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Assign Zone to PME
// @route   PUT /api/mairie/pmes/:id/zone
// @access  Private (Mairie)
exports.assignZoneToPme = async (req, res, next) => {
  try {
    const { zoneId } = req.body;
    const pme = await mairieService.assignZoneToPme(req.params.id, zoneId);
    res.status(200).json({
      success: true,
      data: pme
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get map markers
// @route   GET /api/mairie/map-markers
// @access  Private (Mairie)
exports.getMapMarkers = async (req, res, next) => {
  try {
    const markers = await mairieService.getMapMarkers(req.query.commune);
    res.status(200).json({
      success: true,
      data: markers
    });
  } catch (error) {
    next(error);
  }
};


