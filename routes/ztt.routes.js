const express = require('express');
const router = express.Router();
const zttController = require('../controllers/ztt.controller');
const { protect, authorize, requireApprovedZtt } = require('../middleware/auth.middleware');

// All routes are protected and require ZTT role
router.use(protect);
router.use(authorize('ztt'));

router.post('/entries', requireApprovedZtt, zttController.createEntry);
router.get('/entries', zttController.getEntries);
router.put('/entries/:id/complete-sorting', requireApprovedZtt, zttController.completeSorting);
router.get('/materials', zttController.getAvailableMaterials);
router.get('/stats', zttController.getStats);

// Compatibility routes for Flutter frontend
router.post('/sort', requireApprovedZtt, zttController.submitSortingReport);
router.get('/factories', zttController.getFactories);

module.exports = router;

