const service = require('../services/mairieModule.service');

const handle = (fn) => async (req, res, next) => {
  try {
    const data = await fn(req);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

exports.getContext = handle((req) => service.getContext(req));
exports.updateCommune = handle((req) => service.updateCommune(req, req.body));
exports.getOverview = handle((req) => service.getOverview(req, req.query.period));
exports.listReports = handle((req) => service.listReports(req));
exports.getReport = handle((req) => service.getReport(req, req.params.id));
exports.reportAction = handle((req) => service.reportAction(req, req.params.id, req.body));
exports.listZones = handle((req) => service.listZones(req));
exports.createZone = handle((req) => service.createZone(req, req.body));
exports.updateZone = handle((req) => service.updateZone(req, req.params.id, req.body));
exports.getZtt = handle((req) => service.getZtt(req));
exports.getActors = handle((req) => service.getActors(req));
exports.addObservation = handle((req) => service.addObservation(req, req.params.id, req.body.text));
exports.listUsers = handle((req) => service.listUsers(req));
exports.createUser = handle((req) => service.createUser(req, req.body));
exports.updateUser = handle((req) => service.updateUser(req, req.params.id, req.body));
exports.getAudit = handle((req) => service.getAudit(req, req.query));

const accounts = require('../services/accountValidation.service');
exports.listPartnerRequests = handle((req) => accounts.listPending({ commune: req.mairie.commune, status: req.query.status || 'pending' }));
exports.decidePartner = handle((req) => accounts.decide(req.user, req.params.id, req.body, { commune: req.mairie.commune }));
