const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth.middleware');
const User = require('../models/User.model');

const pme = require('../controllers/pmeModule.controller');
const { pmeContext, can } = require('../middleware/pme.middleware');

// All routes are protected and require PME role
router.use(protect);
router.use(authorize('pme', 'admin'));
router.use(pmeContext);

// Module PME (cahier des charges, priorité 1). Chaque route exige la permission du profil :
// un collecteur connecté avec son compte n'accède qu'à l'API terrain (/api/field).
router.get('/context', pme.getContext);
router.put('/profile', can('site.manage'), pme.updateProfile);
router.get('/overview', can('dashboard.view'), pme.getOverview);
router.get('/zones', can('zones.view'), pme.listZones);
router.put('/zones/:id/settings', can('zones.manage'), pme.updateZoneSettings);
router.get('/module/reports', can('reports.view'), pme.listReports);
router.get('/module/reports/:id', can('reports.view'), pme.getReport);
router.post('/module/reports/:id/actions', can('reports.manage'), pme.reportAction);
router.get('/collections', can('collections.view'), pme.listCollections);
router.post('/collections', can('collections.manage'), pme.createCollection);
router.get('/collections/:id', can('collections.view'), pme.getCollection);
router.put('/collections/:id', can('collections.manage'), pme.updateCollection);
router.post('/collections/:id/status', can('collections.manage'), pme.changeStatus);
router.get('/employees', can('teams.view'), pme.listEmployees);
router.post('/employees', can('teams.manage'), pme.createEmployee);
router.put('/employees/:id', can('teams.manage'), pme.updateEmployee);
router.post('/employees/:id/account', can('users.manage'), pme.createEmployeeAccount);
router.put('/employees/:id/account', can('users.manage'), pme.updateEmployeeAccount);
router.get('/teams', can('teams.view'), pme.listTeams);
router.post('/teams', can('teams.manage'), pme.createTeam);
router.put('/teams/:id', can('teams.manage'), pme.updateTeam);
router.get('/audit', can('audit.view'), pme.getAudit);

// Gestion avancée (priorité 2) : clients et abonnements, factures, flotte, incidents, tournées, statistiques
const adv = require('../controllers/pmeAdvanced.controller');
router.get('/clients', can('clients.view'), adv.listClients);
router.post('/clients', can('clients.manage'), adv.createClient);
router.get('/clients/:id', can('clients.view'), adv.getClient);
router.put('/clients/:id', can('clients.manage'), adv.updateClient);
router.get('/plans', can('clients.view'), adv.listPlans);
router.post('/plans', can('clients.manage'), adv.createPlan);
router.put('/plans/:id', can('clients.manage'), adv.updatePlan);
router.get('/subscriptions', can('clients.view'), adv.listSubscriptions);
router.post('/subscriptions', can('clients.manage'), adv.createSubscription);
router.post('/subscriptions/:id/actions', can('clients.manage'), adv.subscriptionAction);
router.post('/subscriptions/:id/schedule', can(['clients.manage', 'collections.manage']), adv.scheduleVisits);
router.get('/invoices', can('clients.view'), adv.listInvoices);
router.post('/invoices', can(['finance.manage', 'clients.manage']), adv.createInvoice);
router.post('/invoices/:id/actions', can(['finance.manage', 'clients.manage']), adv.invoiceAction);
router.get('/vehicles', can('fleet.view'), adv.listVehicles);
router.post('/vehicles', can('fleet.manage'), adv.createVehicle);
router.put('/vehicles/:id', can('fleet.manage'), adv.updateVehicle);
router.post('/vehicles/:id/logs', can('fleet.manage'), adv.addVehicleLog);
router.get('/equipment', can('fleet.view'), adv.listEquipment);
router.post('/equipment', can('fleet.manage'), adv.createEquipment);
router.put('/equipment/:id', can('fleet.manage'), adv.updateEquipment);
router.post('/equipment/:id/movements', can('fleet.manage'), adv.equipmentMovement);
router.get('/incidents', can('incidents.view'), adv.listIncidents);
router.post('/incidents', can('incidents.report'), adv.createIncident);
router.put('/incidents/:id', can('incidents.manage'), adv.updateIncident);

// Relation avec la mairie : dossiers transmis, campagnes et contrôles de prestations, réponses de la PME
const mairieAdv = require('../controllers/mairieAdvanced.controller');
router.get('/mairie', can('incidents.view'), mairieAdv.pmeOverview);
router.post('/mairie/:kind/:id/response', can('incidents.manage'), mairieAdv.pmeRespond);
router.get('/tours', can('tours.view'), adv.listTours);
router.post('/tours', can('tours.manage'), adv.createTour);
router.put('/tours/:id', can('tours.manage'), adv.updateTour);
router.post('/tours/:id/actions', can('tours.manage'), adv.tourAction);
router.get('/stats', can('stats.view'), adv.getStats);

// Anciennes routes (avant le module PME) : réservées au compte principal
router.use(['/dashboard', '/collectors'], can('site.manage'));

// @desc    Get PME dashboard data
// @route   GET /api/pme/dashboard
router.get('/dashboard', async (req, res, next) => {
  try {
    const CitizenReport = require('../models/CitizenReport.model');
    
    const totalReports = await CitizenReport.countDocuments({ assignedPME: req.user.id });
    const pendingReports = await CitizenReport.countDocuments({ 
      assignedPME: req.user.id, 
      status: 'reçu' 
    });
    const inProgressReports = await CitizenReport.countDocuments({ 
      assignedPME: req.user.id, 
      status: { $in: ['acceptée', 'en_route'] } 
    });
    const completedReports = await CitizenReport.countDocuments({ 
      assignedPME: req.user.id, 
      status: { $in: ['collectée', 'livrée_ztt'] } 
    });

    const pme = await User.findById(req.user.id)
      .populate('pmeInfo.zone')
      .populate('pmeInfo.collectors');

    res.status(200).json({
      success: true,
      data: {
        stats: {
          totalReports,
          pendingReports,
          inProgressReports,
          completedReports
        },
        pme
      }
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Get PME collectors
// @route   GET /api/pme/collectors
router.get('/collectors', async (req, res, next) => {
  try {
    const pme = await User.findById(req.user.id).populate('pmeInfo.collectors');
    res.status(200).json({
      success: true,
      data: pme.pmeInfo.collectors || []
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Add collector to PME
// @route   POST /api/pme/collectors
router.post('/collectors', async (req, res, next) => {
  try {
    const { collectorId } = req.body;
    const collector = await User.findById(collectorId);

    if (!collector || collector.role !== 'pme') {
      return res.status(400).json({
        success: false,
        message: 'Collecteur introuvable.'
      });
    }

    const pme = await User.findById(req.user.id);
    if (!pme.pmeInfo) {
      pme.pmeInfo = { collectors: [] };
    }

    if (!pme.pmeInfo.collectors.includes(collectorId)) {
      pme.pmeInfo.collectors.push(collectorId);
      await pme.save();
    }

    res.status(200).json({
      success: true,
      data: pme.pmeInfo.collectors
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;

