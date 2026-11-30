const service = require('../services/factoryAdvanced.service');

const handle = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json({ success: true, data: await fn(req) });
  } catch (error) {
    next(error);
  }
};

exports.listClients = handle((req) => service.listClients(req));
exports.createClient = handle((req) => service.saveClient(req, null, req.body), 201);
exports.updateClient = handle((req) => service.saveClient(req, req.params.id, req.body));
exports.listSuppliers = handle((req) => service.listSuppliers(req));
exports.createSupplier = handle((req) => service.saveSupplier(req, null, req.body), 201);
exports.updateSupplier = handle((req) => service.saveSupplier(req, req.params.id, req.body));
exports.listQuotes = handle((req) => service.listQuotes(req));
exports.createQuote = handle((req) => service.saveQuote(req, null, req.body), 201);
exports.updateQuote = handle((req) => service.saveQuote(req, req.params.id, req.body));
exports.quoteAction = handle((req) => service.quoteAction(req, req.params.id, req.body));
exports.listInvoices = handle((req) => service.listInvoices(req));
exports.createInvoice = handle((req) => service.createInvoice(req, req.body), 201);
exports.invoiceAction = handle((req) => service.invoiceAction(req, req.params.id, req.body));
exports.listMachines = handle((req) => service.listMachines(req));
exports.createMachine = handle((req) => service.saveMachine(req, null, req.body), 201);
exports.updateMachine = handle((req) => service.saveMachine(req, req.params.id, req.body));
exports.addMachineLog = handle((req) => service.addMachineLog(req, req.params.id, req.body));
exports.listWorkers = handle((req) => service.listWorkers(req));
exports.createWorker = handle((req) => service.saveWorker(req, null, req.body), 201);
exports.updateWorker = handle((req) => service.saveWorker(req, req.params.id, req.body));
exports.recordAttendance = handle((req) => service.recordAttendance(req, req.body));
exports.listIncidents = handle((req) => service.listIncidents(req));
exports.createIncident = handle((req) => service.createIncident(req, req.body), 201);
exports.updateIncident = handle((req) => service.updateIncident(req, req.params.id, req.body));
