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
    const commune = req.query.commune || req.user.mairieInfo?.commune || req.user.location?.commune;
    const pmes = await mairieService.getPmesInCommune(commune);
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

// @desc    Get ZTTs in commune
// @route   GET /api/mairie/ztts
// @access  Private (Mairie)
exports.getZttsInCommune = async (req, res, next) => {
  try {
    const commune = req.query.commune || req.user.mairieInfo?.commune || req.user.location?.commune;
    const ztts = await mairieService.getZttsInCommune(commune);
    res.status(200).json({
      success: true,
      data: ztts
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Validate/Reject ZTT
// @route   PUT /api/mairie/ztts/:id/validate
// @access  Private (Mairie)
exports.validateZtt = async (req, res, next) => {
  try {
    const { approved } = req.body;
    const ztt = await mairieService.validateZtt(req.params.id, approved === true);
    res.status(200).json({
      success: true,
      data: ztt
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

const Report = require('../models/CitizenReport.model');

// @desc    Get recent reports for a commune
// @route   GET /api/mairie/reports
// @access  Private (Mairie)
exports.getRecentReports = async (req, res, next) => {
  try {
    const rawCommune = req.query.commune || req.user.mairieInfo?.commune || req.user.location?.commune || req.user.name || '';
    const commune = rawCommune.replace(/^mairie\s+(de\s+|d')?/i, '').replace(/^commune\s+(de\s+|d')?/i, '').trim();
    
    if (!commune) {
      return res.status(200).json({
        success: true,
        data: []
      });
    }

    const query = {
      $or: [
        { 'location.commune': { $regex: new RegExp(commune, 'i') } },
        { 'location.address': { $regex: new RegExp(commune, 'i') } }
      ]
    };

    const reports = await Report.find(query)
      .sort({ createdAt: -1 })
      .limit(50)
      .populate('citizen', 'name phone email avatar')
      .populate('assignedPME', 'name phone pmeInfo');

    res.status(200).json({
      success: true,
      data: reports
    });
  } catch (error) {
    next(error);
  }
};


