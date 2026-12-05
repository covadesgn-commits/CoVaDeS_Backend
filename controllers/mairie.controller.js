const mairieService = require('../services/mairie.service');

function getEffectiveCommune(req) {
  if (req.user && req.user.role === 'admin') {
    return req.query.commune || null;
  }
  return req.user?.mairieInfo?.commune || req.user?.location?.commune || req.query.commune || null;
}

function parseValidationBody(body = {}) {
  const rawFlag = body.approved !== undefined ? body.approved : body.isValidated;
  if (rawFlag === undefined || rawFlag === null) {
    const err = new Error('Le champ booléen "approved" (ou "isValidated") est requis');
    err.statusCode = 400;
    throw err;
  }
  const isApproved = rawFlag === true || rawFlag === 'true';
  const reason = body.reason || body.validationNotes || '';
  return { isApproved, reason };
}

// @desc    Get map data
// @route   GET /api/mairie/map
// @access  Private (Mairie)
exports.getMapData = async (req, res, next) => {
  try {
    const data = await mairieService.getMapData(getEffectiveCommune(req));
    res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get normalized map markers for Flutter
// @route   GET /api/mairie/map-markers
// @access  Private (Mairie)
exports.getMapMarkers = async (req, res, next) => {
  try {
    const markers = await mairieService.getMapMarkers(getEffectiveCommune(req));
    res.status(200).json({
      success: true,
      count: markers.length,
      data: markers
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
    const stats = await mairieService.getStatistics(getEffectiveCommune(req));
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
    const reports = await mairieService.getReportsInCommune(getEffectiveCommune(req), req.user.id || req.user._id);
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
    const zones = await mairieService.getUncoveredZones(getEffectiveCommune(req));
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
    await mairieService.generatePDFReport(getEffectiveCommune(req), res);
  } catch (error) {
    next(error);
  }
};

// @desc    Get reports by zone
// @route   GET /api/mairie/zones/:id/reports
// @access  Private (Mairie)
exports.getReportsByZone = async (req, res, next) => {
  try {
    const reports = await mairieService.getReportsByZone(req.params.id, req.user);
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
    const pmes = await mairieService.getPmesInCommune(getEffectiveCommune(req), req.query.status);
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
    const { isApproved, reason } = parseValidationBody(req.body);
    const pme = await mairieService.validatePme(
      req.params.id,
      isApproved,
      reason,
      req.user
    );
    res.status(200).json({
      success: true,
      message: isApproved ? 'PME validée avec succès' : 'PME refusée',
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
    const ztts = await mairieService.getZttsInCommune(getEffectiveCommune(req), req.query.status);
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
    const { isApproved, reason } = parseValidationBody(req.body);
    const ztt = await mairieService.validateZtt(
      req.params.id,
      isApproved,
      reason,
      req.user
    );
    res.status(200).json({
      success: true,
      message: isApproved ? 'Centre ZTT validé avec succès' : 'Centre ZTT refusé',
      data: ztt
    });
  } catch (error) {
    next(error);
  }
};

