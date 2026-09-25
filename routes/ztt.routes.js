const express = require('express');
const router = express.Router();
const zttController = require('../controllers/ztt.controller');
const { protect, authorize } = require('../middleware/auth.middleware');

// All routes are protected and require ZTT role
router.use(protect);
router.use(authorize('ztt'));

router.post('/entries', zttController.createEntry);
router.get('/entries', zttController.getEntries);
router.put('/entries/:id/complete-sorting', zttController.completeSorting);
router.get('/materials', zttController.getAvailableMaterials);
router.get('/stats', zttController.getStats);

// Compatibility routes for Flutter frontend
router.post('/sort', zttController.submitSortingReport);
router.get('/factories', zttController.getFactories);

module.exports = router;

