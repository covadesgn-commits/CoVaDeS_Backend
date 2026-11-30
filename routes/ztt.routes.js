const express = require('express');
const router = express.Router();
const zttController = require('../controllers/ztt.controller');
const ztt = require('../controllers/zttModule.controller');
const pmeModule = require('../controllers/pmeModule.controller');
const { protect, authorize } = require('../middleware/auth.middleware');
const { zttContext, can } = require('../middleware/ztt.middleware');

// Toutes les routes exigent un compte ZTT (compte principal du site ou agent rattaché)
router.use(protect);
router.use(authorize('ztt', 'admin'));
router.use(zttContext);

// Routes historiques
router.post('/entries', can('deliveries.receive'), zttController.createEntry);
router.get('/entries', can('deliveries.view'), zttController.getEntries);
router.put('/entries/:id/complete-sorting', can('sorting.record'), zttController.completeSorting);
router.get('/materials', can('stock.view'), zttController.getAvailableMaterials);
router.get('/stats', can('dashboard.view'), zttController.getStats);

// Livraisons déclarées par les PME (confirmation simplifiée, conservée pour compatibilité)
router.get('/deliveries', can('deliveries.view'), pmeModule.listZttDeliveries);
router.post('/deliveries/:id/confirm', can('deliveries.decide'), pmeModule.confirmZttDelivery);
router.post('/deliveries/:id/contest', can('deliveries.decide'), pmeModule.contestZttDelivery);

// Module ZTT (cahier des charges, priorité 1)
router.get('/module/context', ztt.getContext);
router.put('/module/site', can('site.manage'), ztt.updateSite);
router.get('/module/overview', can('dashboard.view'), ztt.getOverview);
router.get('/module/users', can('users.manage'), ztt.listUsers);
router.post('/module/users', can('users.manage'), ztt.createUser);
router.put('/module/users/:id', can('users.manage'), ztt.updateUser);
router.get('/module/audit', can('audit.view'), ztt.getAudit);
router.get('/module/movements', can('stock.view'), ztt.listMovements);

router.get('/module/deliveries', can('deliveries.view'), ztt.listDeliveries);
router.post('/module/deliveries/unannounced', can('deliveries.receive'), ztt.registerUnannounced);
router.post('/module/deliveries/:id/arrival', can('deliveries.receive'), ztt.registerArrival);
router.post('/module/receptions/:id/weigh', can('deliveries.weigh'), ztt.weigh);
router.post('/module/receptions/:id/decision', can('deliveries.decide'), ztt.decide);
router.post('/module/receptions/:id/sorting/start', can('sorting.manage'), ztt.startSorting);
router.post('/module/receptions/:id/sorting/complete', can('sorting.record'), ztt.completeSorting);

router.get('/module/stock', can('stock.view'), ztt.getStock);
router.post('/module/lots/:id/actions', can('stock.manage'), ztt.lotAction);
router.get('/module/requests', can('exits.view'), ztt.listRequests);
router.post('/module/requests/:id/actions', (req, res, next) => can(req.body?.action === 'exit' ? 'exits.validate' : 'exits.manage')(req, res, next), ztt.requestAction);

// Gestion avancée (priorité 2) : qualité, emplacements, inventaires, résidus, équipements, personnel, sécurité, rapports
const adv = require('../controllers/zttAdvanced.controller');
router.post('/module/lots/:id/quality', can('quality.manage'), adv.qualityCheck);
router.post('/module/lots/:id/move', can('stock.manage'), adv.moveLot);
router.get('/module/locations', can('stock.view'), adv.getLocations);
router.get('/module/inventories', can('stock.view'), adv.listInventories);
router.post('/module/inventories', can('inventory.manage'), adv.startInventory);
router.put('/module/inventories/:id', can('inventory.manage'), adv.countInventory);
router.post('/module/inventories/:id/actions', can(['inventory.manage', 'inventory.validate']), adv.inventoryAction);
router.get('/module/residues', can('stock.view'), adv.listResidues);
router.post('/module/residues', can('residues.manage'), adv.createResidue);
router.put('/module/residues/:id', can('residues.manage'), adv.updateResidue);
router.get('/module/equipment', can('site.view'), adv.listEquipment);
router.post('/module/equipment', can('equipment.manage'), adv.createEquipment);
router.put('/module/equipment/:id', can('equipment.manage'), adv.updateEquipment);
router.post('/module/equipment/:id/logs', can('equipment.manage'), adv.addEquipmentLog);
router.get('/module/workers', can('site.view'), adv.listWorkers);
router.post('/module/workers', can('staff.manage'), adv.createWorker);
router.put('/module/workers/:id', can('staff.manage'), adv.updateWorker);
router.post('/module/workers/attendance', can('staff.manage'), adv.recordAttendance);
router.get('/module/incidents', can('site.view'), adv.listIncidents);
router.post('/module/incidents', can('incidents.report'), adv.createIncident);
router.put('/module/incidents/:id', can('incidents.manage'), adv.updateIncident);
router.get('/module/report', can('stats.view'), adv.getReport);

module.exports = router;
