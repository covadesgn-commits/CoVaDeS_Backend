const service = require('../services/pmeModule.service');

const handle = (fn) => async (req, res, next) => {
  try {
    const data = await fn(req);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

exports.getContext = handle((req) => service.getContext(req));
exports.updateProfile = handle((req) => service.updateProfile(req, req.body));
exports.getOverview = handle((req) => service.getOverview(req, req.query.period));
exports.listZones = handle((req) => service.listZones(req));
exports.updateZoneSettings = handle((req) => service.updateZoneSettings(req, req.params.id, req.body));
exports.listReports = handle((req) => service.listReports(req));
exports.getReport = handle((req) => service.getReport(req, req.params.id));
exports.reportAction = handle((req) => service.reportAction(req, req.params.id, req.body));
exports.listCollections = handle((req) => service.listCollections(req));
exports.getCollection = handle((req) => service.getCollection(req, req.params.id));
exports.createCollection = handle((req) => service.createCollection(req, req.body));
exports.updateCollection = handle((req) => service.updateCollection(req, req.params.id, req.body));
exports.changeStatus = handle((req) => service.changeStatus(req, req.params.id, req.body));
exports.listEmployees = handle((req) => service.listEmployees(req));
exports.createEmployee = handle((req) => service.createEmployee(req, req.body));
exports.updateEmployee = handle((req) => service.updateEmployee(req, req.params.id, req.body));
exports.createEmployeeAccount = handle((req) => service.createEmployeeAccount(req, req.params.id, req.body));
exports.updateEmployeeAccount = handle((req) => service.updateEmployeeAccount(req, req.params.id, req.body));
exports.listTeams = handle((req) => service.listTeams(req));
exports.createTeam = handle((req) => service.createTeam(req, req.body));
exports.updateTeam = handle((req) => service.updateTeam(req, req.params.id, req.body));
exports.getAudit = handle((req) => service.getAudit(req));

// Côté ZTT
exports.listZttDeliveries = handle((req) => service.listZttDeliveries(req.ztt.id, req.query.status));
exports.confirmZttDelivery = handle((req) => service.confirmZttDelivery({ ...req.user.toObject(), _id: req.ztt.id }, req.params.id, req.body));
exports.contestZttDelivery = handle((req) => service.contestZttDelivery({ ...req.user.toObject(), _id: req.ztt.id }, req.params.id, req.body));
