const service = require('../services/zttModule.service');

const handle = (fn) => async (req, res, next) => {
  try {
    const data = await fn(req);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

exports.getContext = handle((req) => service.getContext(req));
exports.updateSite = handle((req) => service.updateSite(req, req.body));
exports.getOverview = handle((req) => service.getOverview(req));
exports.listUsers = handle((req) => service.listUsers(req));
exports.createUser = handle((req) => service.createUser(req, req.body));
exports.updateUser = handle((req) => service.updateUser(req, req.params.id, req.body));
exports.getAudit = handle((req) => service.getAudit(req));
exports.listMovements = handle((req) => service.listMovements(req));

exports.listDeliveries = handle((req) => service.listDeliveries(req));
exports.registerArrival = handle((req) => service.registerArrival(req, req.params.id, req.body));
exports.registerUnannounced = handle((req) => service.registerUnannounced(req, req.body));
exports.weigh = handle((req) => service.weigh(req, req.params.id, req.body));
exports.decide = handle((req) => service.decide(req, req.params.id, req.body));

exports.startSorting = handle((req) => service.startSorting(req, req.params.id, req.body));
exports.completeSorting = handle((req) => service.completeSorting(req, req.params.id, req.body));

exports.getStock = handle((req) => service.getStock(req));
exports.lotAction = handle((req) => service.lotAction(req, req.params.id, req.body));
exports.listRequests = handle((req) => service.listRequests(req));
exports.requestAction = handle((req) => service.requestAction(req, req.params.id, req.body));
