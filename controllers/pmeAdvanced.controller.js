const service = require('../services/pmeAdvanced.service');

const handle = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json({ success: true, data: await fn(req) });
  } catch (error) {
    next(error);
  }
};

exports.listClients = handle((req) => service.listClients(req));
exports.getClient = handle((req) => service.getClient(req, req.params.id));
exports.createClient = handle((req) => service.createClient(req, req.body), 201);
exports.updateClient = handle((req) => service.updateClient(req, req.params.id, req.body));
exports.listPlans = handle((req) => service.listPlans(req));
exports.createPlan = handle((req) => service.createPlan(req, req.body), 201);
exports.updatePlan = handle((req) => service.updatePlan(req, req.params.id, req.body));
exports.listSubscriptions = handle((req) => service.listSubscriptions(req));
exports.createSubscription = handle((req) => service.createSubscription(req, req.body), 201);
exports.subscriptionAction = handle((req) => service.subscriptionAction(req, req.params.id, req.body));
exports.scheduleVisits = handle((req) => service.scheduleVisits(req, req.params.id, req.body));
exports.listInvoices = handle((req) => service.listInvoices(req));
exports.createInvoice = handle((req) => service.createInvoice(req, req.body), 201);
exports.invoiceAction = handle((req) => service.invoiceAction(req, req.params.id, req.body));
exports.listVehicles = handle((req) => service.listVehicles(req));
exports.createVehicle = handle((req) => service.saveVehicle(req, null, req.body), 201);
exports.updateVehicle = handle((req) => service.saveVehicle(req, req.params.id, req.body));
exports.addVehicleLog = handle((req) => service.addVehicleLog(req, req.params.id, req.body));
exports.listEquipment = handle((req) => service.listEquipment(req));
exports.createEquipment = handle((req) => service.saveEquipment(req, null, req.body), 201);
exports.updateEquipment = handle((req) => service.saveEquipment(req, req.params.id, req.body));
exports.equipmentMovement = handle((req) => service.equipmentMovement(req, req.params.id, req.body));
exports.listIncidents = handle((req) => service.listIncidents(req));
exports.createIncident = handle((req) => service.createIncident(req, req.body), 201);
exports.updateIncident = handle((req) => service.updateIncident(req, req.params.id, req.body));
exports.listTours = handle((req) => service.listTours(req));
exports.createTour = handle((req) => service.createTour(req, req.body), 201);
exports.updateTour = handle((req) => service.updateTour(req, req.params.id, req.body));
exports.tourAction = handle((req) => service.tourAction(req, req.params.id, req.body));
exports.getStats = handle((req) => service.getStats(req));
