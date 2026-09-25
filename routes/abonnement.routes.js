const express = require('express');
const router = express.Router();
const abonnementController = require('../controllers/abonnement.controller');
const { protect } = require('../middleware/auth.middleware');

// All routes are protected
router.use(protect);

router.get('/available', abonnementController.getAvailablePMEs);
router.get('/active', abonnementController.getActiveAbonnement);
router.post('/pay', abonnementController.paySubscription);
router.post('/prestation-request', abonnementController.requestPrestation);
router.post('/cancel', abonnementController.cancelActiveAbonnement);
router.get('/my-subscriptions', abonnementController.getMySubscriptions);

module.exports = router;
