const express = require('express');
const router = express.Router();
const reportController = require('../controllers/report.controller');
const { protect, authorize } = require('../middleware/auth.middleware');
const upload = require('../middleware/upload.middleware');
const { reportValidation, validate } = require('../utils/validation');

// All routes are protected
router.use(protect);

// Citizen routes
router.post(
  '/',
  authorize('citizen'),
  upload.fields([
    { name: 'photos', maxCount: 5 },
    { name: 'audio', maxCount: 1 }
  ]),
  reportValidation,
  validate,
  reportController.createReport
);
router.get('/my-reports', authorize('citizen'), reportController.getMyReports);

// PME routes
router.get('/pme', authorize('pme'), reportController.getPMEReports);
router.put('/:id/status', authorize('pme'), reportController.updateStatus);
router.put('/:id/assign-collector', authorize('pme'), reportController.assignCollector);

// General route (accessible by all authenticated users)
router.get('/:id', reportController.getReport);

module.exports = router;

