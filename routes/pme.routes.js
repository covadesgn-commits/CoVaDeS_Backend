const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth.middleware');
const pmeController = require('../controllers/pme.controller');
const abonnementController = require('../controllers/abonnement.controller');
const { addCollectorValidation, validate } = require('../utils/validation');

// Toutes les routes PME nécessitent l'authentification
router.use(protect);

// ========================================================
// ROUTES OPÉRATIONNELLES PME (Réservées au rôle PME)
// IMPORTANT : Les routes nommées DOIVENT être déclarées
// avant les routes paramétrées (/:id) pour éviter le routage accidentel.
// ========================================================

// @desc    Obtenir les données complètes du tableau de bord PME
// @route   GET /api/pme/dashboard
router.get('/dashboard', authorize('pme'), pmeController.getDashboard);

// @desc    Obtenir les statistiques financières et de collecte
// @route   GET /api/pme/stats
router.get('/stats', authorize('pme'), pmeController.getStats);

// @desc    Obtenir la liste des citoyens abonnés à la PME
// @route   GET /api/pme/clients
router.get('/clients', authorize('pme'), pmeController.getClients);

// @desc    Obtenir l'historique des paiements / abonnements perçus
// @route   GET /api/pme/payments
router.get('/payments', authorize('pme'), pmeController.getPaymentHistory);

// @desc    Mettre à jour le profil de la structure PME
// @route   PUT /api/pme/profile
router.put('/profile', authorize('pme'), pmeController.updateProfile);

// @desc    Prestations événementielles reçues par la PME
// @route   GET /api/pme/prestations
router.get('/prestations', authorize('pme'), abonnementController.getPmePrestations);

// @desc    Mettre à jour le statut d'une prestation
// @route   PUT /api/pme/prestations/:id/status
router.put('/prestations/:id/status', authorize('pme'), abonnementController.updatePrestationStatus);

// @desc    Collecteurs assignés à la PME
// @route   GET /api/pme/collectors
router.get('/collectors', authorize('pme'), pmeController.getCollectors);

// @desc    Ajouter un collecteur
// @route   POST /api/pme/collectors
router.post('/collectors', authorize('pme'), addCollectorValidation, validate, pmeController.addCollector);

// @desc    Obtenir les abonnements de la PME
// @route   GET /api/pme/subscriptions
router.get('/subscriptions', authorize('pme'), pmeController.getSubscriptions);

// @desc    Obtenir les factures de la PME
// @route   GET /api/pme/invoices
router.get('/invoices', authorize('pme'), pmeController.getInvoices);

// ========================================================
// ROUTE PARAMÉTRÉE PUBLIQUE (Accessible aux citoyens authentifiés)
// Doit impérativement être en dernière position !
// ========================================================

// @desc    Obtenir les détails publics d'une PME (pour souscription citoyen)
// @route   GET /api/pme/:id
router.get('/:id', pmeController.getPmeById);

module.exports = router;
