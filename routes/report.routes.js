const express = require('express');
const router = express.Router();
const reportController = require('../controllers/report.controller');
const { protect, authorize } = require('../middleware/auth.middleware');
const { pmeContext, can } = require('../middleware/pme.middleware');
const upload = require('../middleware/upload.middleware');
const { reportValidation, validate } = require('../utils/validation');

// All routes are protected
router.use(protect);

// Citizen routes
router.post(
  '/',
  authorize('citizen'),
  upload.array('photos', 5),
  reportValidation,
  validate,
  reportController.createReport
);
router.get('/my-reports', authorize('citizen'), reportController.getMyReports);

// Anciennes routes PME : réservées au compte principal de la PME (les agents passent par /api/field)
const pmeOwner = [authorize('pme'), pmeContext, can('site.manage')];
router.get('/pme', ...pmeOwner, reportController.getPMEReports);
router.put('/:id/status', ...pmeOwner, reportController.updateStatus);
router.put('/:id/assign-collector', ...pmeOwner, reportController.assignCollector);

// General route (accessible by all authenticated users)
router.get('/:id', reportController.getReport);

module.exports = router;

