const express = require('express');
const router = express.Router();
const pmeController = require('../controllers/pme.controller');
const { protect, authorize } = require('../middleware/auth.middleware');

// All routes are protected and require PME role
router.use(protect);
router.use(authorize('pme'));

router.get('/dashboard', pmeController.getDashboard);
router.get('/stats', pmeController.getPmeStats);
router.get('/clients', pmeController.getClients);
router.get('/collectors', pmeController.getCollectors);
router.post('/collectors', pmeController.addCollector);

module.exports = router;
