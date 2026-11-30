const express = require('express');
const router = express.Router();
const factoryController = require('../controllers/factory.controller');
const factory = require('../controllers/factoryModule.controller');
const { protect, authorize } = require('../middleware/auth.middleware');
const { factoryContext, can } = require('../middleware/factory.middleware');
const upload = require('../middleware/upload.middleware');
const { productValidation, validate } = require('../utils/validation');

// Toutes les routes exigent un compte usine (compte principal ou agent rattaché)
router.use(protect);
router.use(authorize('factory', 'admin'));
router.use(factoryContext);

// Routes historiques (conservées pour compatibilité)
router.get('/materials', can('supply.view'), factoryController.getAvailableMaterials);
router.post('/materials/:id/request-pickup', can('supply.manage'), factoryController.requestPickup);
router.put('/materials/:id/recover', can('reception.manage'), factoryController.markRecovered);
router.get('/reservations', can('supply.view'), factoryController.getReservations);
router.post('/products', can('products.manage'), upload.array('images', 5), productValidation, validate, factoryController.createProduct);
router.get('/products', can('products.view'), factoryController.getProducts);
// La modification passe par le module : une annonce publiée modifiée repasse en validation
router.put('/products/:id', can('products.manage'), factory.updateProduct);
router.delete('/products/:id', can('products.manage'), factoryController.deleteProduct);
router.get('/stats', can('dashboard.view'), factoryController.getStats);

// Module Usine (cahier des charges, priorité 1)
router.get('/module/context', factory.getContext);
router.put('/module/site', can('site.manage'), factory.updateSite);
router.put('/module/wanted', can(['supply.manage', 'site.manage']), factory.saveWanted);
router.get('/module/overview', can('dashboard.view'), factory.getOverview);
router.get('/module/users', can('users.manage'), factory.listUsers);
router.post('/module/users', can('users.manage'), factory.createUser);
router.put('/module/users/:id', can('users.manage'), factory.updateUser);
router.get('/module/audit', can('audit.view'), factory.getAudit);
router.get('/module/movements', can('stock.view'), factory.listMovements);

router.get('/module/ztt-materials', can('supply.view'), factory.listZttMaterials);
router.get('/module/requests', can('supply.view'), factory.listRequests);
router.post('/module/lots/:lotId/request', can('supply.manage'), factory.createRequest);
router.post('/module/requests/:id/actions', can('supply.manage'), factory.requestAction);
router.post('/module/requests/:id/reception', can('reception.manage'), factory.receive);

router.get('/module/stock', can('stock.view'), factory.getStock);
router.post('/module/raw-lots/:id/actions', can('stock.manage'), factory.lotAction);

router.get('/module/products', can('products.view'), factory.listProducts);
router.post('/module/products', can(['products.manage', 'production.manage']), factory.createProduct);
router.put('/module/products/:id', can('products.manage'), factory.updateProduct);
router.post('/module/products/:id/images', can('products.manage'), upload.array('images', 5), factory.addProductImages);

// Commandes de la marketplace et paiements
router.get('/module/sales', can('orders.view'), factory.listSales);
router.post('/module/sales/:id/actions', can('orders.manage'), factory.saleAction);
router.post('/module/sales/:id/payments', can(['payments.manage', 'orders.manage']), factory.salePayment);

router.get('/module/orders', can('production.view'), factory.listOrders);
router.post('/module/orders', can('production.manage'), factory.createOrder);
router.post('/module/orders/:id/actions', can(['production.manage', 'production.record', 'quality.manage']), factory.orderAction);

// Priorité 2 : clients et fournisseurs, devis et factures, machines, personnel, hygiène-sécurité
const adv = require('../controllers/factoryAdvanced.controller');
router.get('/module/clients', can('clients.view'), adv.listClients);
router.post('/module/clients', can('clients.manage'), adv.createClient);
router.put('/module/clients/:id', can('clients.manage'), adv.updateClient);
router.get('/module/suppliers', can(['clients.view', 'supply.view']), adv.listSuppliers);
router.post('/module/suppliers', can('suppliers.manage'), adv.createSupplier);
router.put('/module/suppliers/:id', can('suppliers.manage'), adv.updateSupplier);
router.get('/module/quotes', can('invoices.view'), adv.listQuotes);
router.post('/module/quotes', can('quotes.manage'), adv.createQuote);
router.put('/module/quotes/:id', can('quotes.manage'), adv.updateQuote);
router.post('/module/quotes/:id/actions', can('quotes.manage'), adv.quoteAction);
router.get('/module/invoices', can('invoices.view'), adv.listInvoices);
router.post('/module/invoices', can('invoices.manage'), adv.createInvoice);
router.post('/module/invoices/:id/actions', can(['invoices.manage', 'payments.manage']), adv.invoiceAction);
router.get('/module/machines', can('machines.view'), adv.listMachines);
router.post('/module/machines', can('machines.manage'), adv.createMachine);
router.put('/module/machines/:id', can('machines.manage'), adv.updateMachine);
router.post('/module/machines/:id/logs', can('machines.manage'), adv.addMachineLog);
router.get('/module/workers', can('staff.view'), adv.listWorkers);
router.post('/module/workers', can('staff.manage'), adv.createWorker);
router.post('/module/workers/attendance', can('staff.manage'), adv.recordAttendance);
router.put('/module/workers/:id', can('staff.manage'), adv.updateWorker);
router.get('/module/incidents', can('hse.view'), adv.listIncidents);
router.post('/module/incidents', can('hse.report'), adv.createIncident);
router.put('/module/incidents/:id', can('hse.manage'), adv.updateIncident);

module.exports = router;
