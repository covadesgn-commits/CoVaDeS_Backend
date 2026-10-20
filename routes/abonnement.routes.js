const express = require('express');
const router = express.Router();
const abonnementController = require('../controllers/abonnement.controller');
const { protect } = require('../middleware/auth.middleware');

// Route publique ou protégée pour rechercher les PME d'une localité
router.get('/available', abonnementController.getAvailablePMEs);

// Routes protégées pour citoyens
router.use(protect);

router.get('/active', abonnementController.getActiveAbonnement);
router.post('/pay', abonnementController.paySubscription);
router.get('/my-subscriptions', abonnementController.getMySubscriptions);
router.post('/cancel', abonnementController.cancelSubscription);

// Prestations citoyen
router.post('/prestation-request', abonnementController.createPrestationRequest);
router.get('/my-prestations', abonnementController.getMyPrestations);

module.exports = router;
