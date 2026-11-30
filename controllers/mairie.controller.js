const mairieService = require('../services/mairie.service');

function communeScope(req) {
  return req.mairie.commune;
}

function sendError(res, next, error) {
  if (error.statusCode) {
    return res.status(error.statusCode).json({ success: false, message: error.message });
  }
  return next(error);
}

exports.getMapData = async (req, res, next) => {
  try {
    const data = await mairieService.getMapData(communeScope(req));
    res.status(200).json({ success: true, data });
  } catch (error) {
    sendError(res, next, error);
  }
};

exports.getStatistics = async (req, res, next) => {
  try {
    const stats = await mairieService.getStatistics(communeScope(req));
    res.status(200).json({ success: true, data: stats });
  } catch (error) {
    sendError(res, next, error);
  }
};

exports.getUncoveredZones = async (req, res, next) => {
  try {
    const zones = await mairieService.getUncoveredZones(communeScope(req));
    res.status(200).json({ success: true, count: zones.length, data: zones });
  } catch (error) {
    sendError(res, next, error);
  }
};

exports.generatePDFReport = async (req, res, next) => {
  try {
    await mairieService.generatePDFReport(communeScope(req), res);
  } catch (error) {
    sendError(res, next, error);
  }
};

exports.getReportsByZone = async (req, res, next) => {
  try {
    const reports = await mairieService.getReportsByZone(req.params.id, communeScope(req));
    if (reports === null) {
      return res.status(404).json({ success: false, message: 'Zone introuvable dans votre commune.' });
    }
    res.status(200).json({ success: true, count: reports.length, data: reports });
  } catch (error) {
    sendError(res, next, error);
  }
};
