const express = require('express');
const router = express.Router();
const mairieController = require('../controllers/mairie.controller');
const { protect, authorize } = require('../middleware/auth.middleware');

// All routes are protected and require Mairie or Admin role
router.use(protect);
router.use(authorize('mairie', 'admin'));

router.get('/map', mairieController.getMapData);
router.get('/map-markers', mairieController.getMapMarkers);
router.get('/stats', mairieController.getStatistics);
router.get('/reports', mairieController.getReports);
router.get('/uncovered-zones', mairieController.getUncoveredZones);
router.get('/report/pdf', mairieController.generatePDFReport);
router.get('/zones/:id/reports', mairieController.getReportsByZone);

// PME management & validation
router.get('/pmes', mairieController.getPmes);
router.put('/pmes/:id/validate', mairieController.validatePme);
router.put('/pmes/:id/zone', mairieController.assignZoneToPme);

// ZTT management & validation
router.get('/ztts', mairieController.getZtts);
router.put('/ztts/:id/validate', mairieController.validateZtt);

module.exports = router;

