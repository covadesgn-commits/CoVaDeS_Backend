const service = require('../services/field.service');

const handle = (fn) => async (req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await fn(req) });
  } catch (error) {
    next(error);
  }
};

exports.me = handle((req) => service.me(req));
exports.listMissions = handle((req) => service.listMissions(req));
exports.getMission = handle((req) => service.getMission(req, req.params.id));
exports.missionStatus = handle((req) => service.missionStatus(req, req.params.id, req.body));
exports.addPhotos = handle((req) => service.addPhotos(req, req.params.id, req.files, req.body.kind));
exports.sync = handle((req) => service.sync(req, req.body));
