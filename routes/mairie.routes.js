const express = require('express');
const router = express.Router();
const mairieController = require('../controllers/mairie.controller');
const moduleController = require('../controllers/mairieModule.controller');
const { protect, authorize } = require('../middleware/auth.middleware');
const { mairieContext, can, requireCommune } = require('../middleware/mairie.middleware');

router.use(protect);
router.use(authorize('mairie', 'admin'));
router.use(mairieContext);

router.get('/context', moduleController.getContext);
router.put('/commune', can('commune.manage'), requireCommune, moduleController.updateCommune);

router.get('/overview', can('dashboard.view'), moduleController.getOverview);
router.get('/map', can(['map.view', 'reports.pdf']), mairieController.getMapData);
router.get('/stats', can('dashboard.view'), mairieController.getStatistics);
router.get('/uncovered-zones', can(['zones.view', 'reports.pdf']), mairieController.getUncoveredZones);
router.get('/report/pdf', can('reports.pdf'), mairieController.generatePDFReport);

router.get('/reports', can('reports.view'), moduleController.listReports);
router.get('/reports/:id', can('reports.view'), moduleController.getReport);
router.post('/reports/:id/actions', can('reports.act'), moduleController.reportAction);

router.get('/zones', can('zones.view'), moduleController.listZones);
router.post('/zones', can('zones.manage'), requireCommune, moduleController.createZone);
router.put('/zones/:id', can('zones.manage'), moduleController.updateZone);
router.get('/zones/:id/reports', can('zones.view'), mairieController.getReportsByZone);

router.get('/ztt', can('ztt.view'), moduleController.getZtt);

router.get('/actors', can('actors.view'), moduleController.getActors);
router.post('/actors/:id/observations', can('actors.observe'), moduleController.addObservation);
router.get('/partner-requests', can('partners.validate'), requireCommune, moduleController.listPartnerRequests);
router.post('/partner-requests/:id/decision', can('partners.validate'), requireCommune, moduleController.decidePartner);

router.get('/users', can('users.manage'), requireCommune, moduleController.listUsers);
router.post('/users', can('users.manage'), requireCommune, moduleController.createUser);
router.put('/users/:id', can('users.manage'), requireCommune, moduleController.updateUser);

router.get('/audit', can('audit.view'), moduleController.getAudit);

// Priorité 2 : plaintes et incidents, planning et campagnes, contrôle des prestations, synthèse, préférences
const adv = require('../controllers/mairieAdvanced.controller');
router.get('/cases', can('cases.view'), adv.listCases);
router.post('/cases', can('cases.manage'), adv.createCase);
router.get('/cases/options', can('cases.manage'), adv.caseOptions);
router.get('/cases/:id', can('cases.view'), adv.getCase);
router.post('/cases/:id/actions', can('cases.manage'), adv.caseAction);
router.get('/planning', can('planning.view'), adv.getPlanning);
router.get('/campaigns', can('planning.view'), adv.listCampaigns);
router.post('/campaigns', can('planning.manage'), adv.createCampaign);
router.put('/campaigns/:id', can('planning.manage'), adv.updateCampaign);
router.post('/campaigns/:id/actions', can('planning.manage'), adv.campaignAction);
router.get('/inspections', can('inspections.view'), adv.listInspections);
router.post('/inspections', can('inspections.manage'), adv.createInspection);
router.post('/inspections/:id/actions', can('inspections.validate'), adv.inspectionAction);
router.get('/summary', can(['reports.pdf', 'cases.view']), adv.getSummary);
router.get('/preferences', adv.getPreferences);
router.put('/preferences', adv.updatePreferences);

module.exports = router;
