const service = require('../services/factoryModule.service');

const handle = (fn) => async (req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await fn(req) });
  } catch (error) {
    next(error);
  }
};

exports.getContext = handle((req) => service.getContext(req));
exports.updateSite = handle((req) => service.updateSite(req, req.body));
exports.saveWanted = handle((req) => service.saveWanted(req, req.body.wanted));
exports.getOverview = handle((req) => service.getOverview(req));
exports.listUsers = handle((req) => service.listUsers(req));
exports.createUser = handle((req) => service.createUser(req, req.body));
exports.updateUser = handle((req) => service.updateUser(req, req.params.id, req.body));
exports.getAudit = handle((req) => service.getAudit(req));
exports.listMovements = handle((req) => service.listMovements(req));

exports.listZttMaterials = handle((req) => service.listZttMaterials(req));
exports.listRequests = handle((req) => service.listRequests(req));
exports.createRequest = handle((req) => service.createRequest(req, req.params.lotId, req.body));
exports.requestAction = handle((req) => service.requestAction(req, req.params.id, req.body));
exports.receive = handle((req) => service.receive(req, req.params.id, req.body));

exports.getStock = handle((req) => service.getStock(req));
exports.lotAction = handle((req) => service.lotAction(req, req.params.id, req.body));

exports.listProducts = handle((req) => service.listProducts(req));
exports.createProduct = handle((req) => service.createProduct(req, req.body));
exports.updateProduct = handle((req) => service.updateProduct(req, req.params.id, req.body));

exports.listOrders = handle((req) => service.listOrders(req));
exports.createOrder = handle((req) => service.createOrder(req, req.body));
exports.orderAction = handle((req) => service.orderAction(req, req.params.id, req.body));

exports.addProductImages = handle((req) => service.addProductImages(req, req.params.id, req.files));

// Ventes (marketplace)
const commerce = require('../services/commerce.service');
exports.listSales = handle((req) => commerce.listFactoryOrders(req));
exports.saleAction = handle((req) => commerce.factoryOrderAction(req, req.params.id, req.body));
exports.salePayment = handle((req) => commerce.factoryPayment(req, req.params.id, req.body));
