const express = require('express');
const router = express.Router();
const reportController = require('../controllers/report.controller');
const { protect, authorize } = require('../middleware/auth.middleware');
const upload = require('../middleware/upload.middleware');
const {
  reportValidation,
  updateReportStatusValidation,
  assignCollectorValidation,
  validate
} = require('../utils/validation');

// All routes are protected
router.use(protect);

// Citizen routes
router.post(
  '/',
  authorize('citizen'),
  upload.any(),
  reportValidation,
  validate,
  reportController.createReport
);
router.get('/my-reports', authorize('citizen'), reportController.getMyReports);

// PME routes
router.get('/pme', authorize('pme'), reportController.getPMEReports);
router.put('/:id/status', authorize('pme'), updateReportStatusValidation, validate, reportController.updateStatus);
router.put('/:id/assign-collector', authorize('pme'), assignCollectorValidation, validate, reportController.assignCollector);

// General route (accessible by authorized actors)
router.get('/:id', reportController.getReport);

module.exports = router;

