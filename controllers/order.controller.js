const service = require('../services/commerce.service');

const handle = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json({ success: true, data: await fn(req) });
  } catch (error) {
    next(error);
  }
};

exports.placeOrder = handle((req) => service.placeOrder(req, req.body), 201);
exports.listMine = handle((req) => service.listMyOrders(req));
exports.getOrder = handle((req) => service.getOrder(req, req.params.id));
exports.cancel = handle((req) => service.buyerCancel(req, req.params.id, req.body));
exports.declarePayment = handle((req) => service.buyerDeclarePayment(req, req.params.id, req.body));
exports.listListings = handle((req) => service.listListings(req.query));
exports.decideListing = handle((req) => service.decideListing(req, req.params.id, req.body));
exports.listAllOrders = handle((req) => service.listAllOrders(req.query));

// Achat express sans compte : le lien de suivi privé est transmis dans l'en-tête X-Order-Token
const token = (req) => req.get('X-Order-Token');
exports.placeGuestOrder = handle((req) => service.placeGuestOrder(req.body), 201);
exports.getGuestOrder = handle((req) => service.getGuestOrder(req.params.ref, token(req)));
exports.guestCancel = handle((req) => service.guestCancel(req.params.ref, token(req), req.body));
exports.guestDeclarePayment = handle((req) => service.guestDeclarePayment(req.params.ref, token(req), req.body));
exports.requestRecovery = handle((req) => service.requestRecovery(req.body));
exports.verifyRecovery = handle((req) => service.verifyRecovery(req.body));
