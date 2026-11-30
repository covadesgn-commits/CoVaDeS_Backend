const service = require('../services/adminSupervision.service');

const handle = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json({ success: true, data: await fn(req) });
  } catch (error) {
    next(error);
  }
};

exports.overview = handle((req) => service.getOverview(req));
exports.audit = handle((req) => service.getAudit(req));
exports.listCommunes = handle(() => service.listCommunes());
exports.createCommune = handle((req) => service.createCommune(req, req.body), 201);
exports.updateCommune = handle((req) => service.updateCommune(req, req.params.id, req.body));
exports.listUsers = handle((req) => service.listUsers(req));
exports.setUserActive = handle((req) => service.setUserActive(req, req.params.id, req.body?.isActive));
exports.resetPassword = handle((req) => service.resetPassword(req, req.params.id, req.body?.password));
exports.deactivateUser = handle((req) => service.setUserActive(req, req.params.id, false));
