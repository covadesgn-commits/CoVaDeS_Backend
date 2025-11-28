const express = require('express');
const router = express.Router();
const mairieController = require('../controllers/mairie.controller');
const { protect, authorize } = require('../middleware/auth.middleware');

// All routes are protected and require Mairie role
router.use(protect);
router.use(authorize('mairie'));

router.get('/map', mairieController.getMapData);
router.get('/stats', mairieController.getStatistics);
router.get('/uncovered-zones', mairieController.getUncoveredZones);
router.get('/report/pdf', mairieController.generatePDFReport);
router.get('/zones/:id/reports', mairieController.getReportsByZone);

module.exports = router;

