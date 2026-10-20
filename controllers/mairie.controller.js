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
    const commune = req.query.commune || req.user.location?.commune || req.user.mairieInfo?.commune;
    const stats = await mairieService.getStatistics(commune);
    res.status(200).json({
      success: true,
      data: stats
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get recent reports for Mairie
// @route   GET /api/mairie/reports
// @access  Private (Mairie)
exports.getReports = async (req, res, next) => {
  try {
    const commune = req.query.commune || req.user.location?.commune || req.user.mairieInfo?.commune;
    const reports = await mairieService.getReportsInCommune(commune, req.user.id);
    res.status(200).json({
      success: true,
      count: reports.length,
      data: reports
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

// @desc    Get PMEs in the Mairie's commune
// @route   GET /api/mairie/pmes
// @access  Private (Mairie)
exports.getPmes = async (req, res, next) => {
  try {
    const commune = req.user.mairieInfo?.commune || req.user.location?.commune || req.query.commune;
    const pmes = await mairieService.getPmesInCommune(commune, req.query.status);
    res.status(200).json({
      success: true,
      count: pmes.length,
      data: pmes
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Validate or reject a PME
// @route   PUT /api/mairie/pmes/:id/validate
// @access  Private (Mairie)
exports.validatePme = async (req, res, next) => {
  try {
    const { approved, reason } = req.body;
    const pme = await mairieService.validatePme(
      req.params.id,
      approved === true || approved === 'true',
      reason,
      req.user
    );
    res.status(200).json({
      success: true,
      message: approved ? 'PME validée avec succès' : 'PME refusée',
      data: pme
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Assign a collection zone to a PME
// @route   PUT /api/mairie/pmes/:id/zone
// @access  Private (Mairie)
exports.assignZoneToPme = async (req, res, next) => {
  try {
    const { zoneId } = req.body;
    if (!zoneId) {
      return res.status(400).json({
        success: false,
        message: 'Identifiant de zone requis'
      });
    }
    const result = await mairieService.assignZoneToPme(req.params.id, zoneId, req.user);
    res.status(200).json({
      success: true,
      message: 'Zone assignée avec succès',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get ZTT centers in the Mairie's commune
// @route   GET /api/mairie/ztts
// @access  Private (Mairie)
exports.getZtts = async (req, res, next) => {
  try {
    const commune = req.user.mairieInfo?.commune || req.user.location?.commune || req.query.commune;
    const ztts = await mairieService.getZttsInCommune(commune, req.query.status);
    res.status(200).json({
      success: true,
      count: ztts.length,
      data: ztts
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Validate or reject a ZTT center
// @route   PUT /api/mairie/ztts/:id/validate
// @access  Private (Mairie)
exports.validateZtt = async (req, res, next) => {
  try {
    const { approved, reason } = req.body;
    const ztt = await mairieService.validateZtt(
      req.params.id,
      approved === true || approved === 'true',
      reason,
      req.user
    );
    res.status(200).json({
      success: true,
      message: approved ? 'Centre ZTT validé avec succès' : 'Centre ZTT refusé',
      data: ztt
    });
  } catch (error) {
    next(error);
  }
};

