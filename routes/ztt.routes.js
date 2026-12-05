const express = require('express');
const router = express.Router();
const zttController = require('../controllers/ztt.controller');
const { protect, authorize } = require('../middleware/auth.middleware');
const { zttEntryValidation, zttSortValidation, validate } = require('../utils/validation');

// All routes are protected and require ZTT role
router.use(protect);
router.use(authorize('ztt'));

router.get('/deliveries', zttController.getPendingDeliveries);
router.get('/factories', zttController.getFactories);
router.post('/entries', zttEntryValidation, validate, zttController.createEntry);
router.get('/entries', zttController.getEntries);
router.put('/entries/:id/complete-sorting', zttController.completeSorting);
router.post('/sort', zttSortValidation, validate, zttController.submitDirectSorting);
router.get('/materials', zttController.getAvailableMaterials);
router.get('/stats', zttController.getStats);

module.exports = router;

