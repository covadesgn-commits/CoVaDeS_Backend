const express = require('express');
const router = express.Router();
const abonnementController = require('../controllers/abonnement.controller');
const { protect, authorize } = require('../middleware/auth.middleware');
const {
  paySubscriptionValidation,
  prestationRequestValidation,
  validate
} = require('../utils/validation');

// Route publique ou protégée pour rechercher les PME d'une localité
router.get('/available', abonnementController.getAvailablePMEs);

// Routes protégées pour citoyens
router.use(protect);
router.use(authorize('citizen'));

router.get('/active', abonnementController.getActiveAbonnement);
router.post('/pay', paySubscriptionValidation, validate, abonnementController.paySubscription);
router.get('/my-subscriptions', abonnementController.getMySubscriptions);
router.post('/cancel', abonnementController.cancelSubscription);

// Prestations citoyen
router.post('/prestation-request', prestationRequestValidation, validate, abonnementController.createPrestationRequest);
router.get('/my-prestations', abonnementController.getMyPrestations);

module.exports = router;
