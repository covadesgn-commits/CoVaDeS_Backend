const service = require('../services/mairieAdvanced.service');

const handle = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json({ success: true, data: await fn(req) });
  } catch (error) {
    next(error);
  }
};

exports.listCases = handle((req) => service.listCases(req));
exports.getCase = handle((req) => service.getCase(req, req.params.id));
exports.createCase = handle((req) => service.createCase(req, req.body), 201);
exports.caseAction = handle((req) => service.caseAction(req, req.params.id, req.body));
exports.listCampaigns = handle((req) => service.listCampaigns(req));
exports.createCampaign = handle((req) => service.createCampaign(req, req.body), 201);
exports.updateCampaign = handle((req) => service.updateCampaign(req, req.params.id, req.body));
exports.campaignAction = handle((req) => service.campaignAction(req, req.params.id, req.body));
exports.getPlanning = handle((req) => service.getPlanning(req, req.query.month));
exports.listInspections = handle((req) => service.listInspections(req));
exports.createInspection = handle((req) => service.createInspection(req, req.body), 201);
exports.inspectionAction = handle((req) => service.inspectionAction(req, req.params.id, req.body));
exports.getSummary = handle((req) => service.getSummary(req, req.query));
exports.getPreferences = handle((req) => service.getPreferences(req));
exports.updatePreferences = handle((req) => service.updatePreferences(req, req.body));
exports.pmeOverview = handle((req) => service.pmeOverview(req));
exports.pmeRespond = handle((req) => service.pmeRespond(req, req.params.kind, req.params.id, req.body.text));
exports.caseOptions = handle((req) => service.caseOptions(req));
