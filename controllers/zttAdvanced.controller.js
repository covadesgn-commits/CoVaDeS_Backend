const service = require('../services/zttAdvanced.service');

const handle = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json({ success: true, data: await fn(req) });
  } catch (error) {
    next(error);
  }
};

exports.qualityCheck = handle((req) => service.qualityCheck(req, req.params.id, req.body));
exports.getLocations = handle((req) => service.getLocations(req));
exports.moveLot = handle((req) => service.moveLot(req, req.params.id, req.body));
exports.listInventories = handle((req) => service.listInventories(req));
exports.startInventory = handle((req) => service.startInventory(req, req.body), 201);
exports.countInventory = handle((req) => service.countInventory(req, req.params.id, req.body));
exports.inventoryAction = handle((req) => service.inventoryAction(req, req.params.id, req.body));
exports.listResidues = handle((req) => service.listResidues(req));
exports.createResidue = handle((req) => service.createResidue(req, req.body), 201);
exports.updateResidue = handle((req) => service.updateResidue(req, req.params.id, req.body));
exports.listEquipment = handle((req) => service.listEquipment(req));
exports.createEquipment = handle((req) => service.saveEquipment(req, null, req.body), 201);
exports.updateEquipment = handle((req) => service.saveEquipment(req, req.params.id, req.body));
exports.addEquipmentLog = handle((req) => service.addEquipmentLog(req, req.params.id, req.body));
exports.listWorkers = handle((req) => service.listWorkers(req));
exports.createWorker = handle((req) => service.saveWorker(req, null, req.body), 201);
exports.updateWorker = handle((req) => service.saveWorker(req, req.params.id, req.body));
exports.recordAttendance = handle((req) => service.recordAttendance(req, req.body));
exports.listIncidents = handle((req) => service.listIncidents(req));
exports.createIncident = handle((req) => service.createIncident(req, req.body), 201);
exports.updateIncident = handle((req) => service.updateIncident(req, req.params.id, req.body));
exports.getReport = handle((req) => service.getReport(req));
