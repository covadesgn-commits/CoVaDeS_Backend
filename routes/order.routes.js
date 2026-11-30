const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth.middleware');
const orders = require('../controllers/order.controller');

// Commandes de la marketplace côté acheteur (citoyen, entreprise, collectivité…).
// L'usine gère ses ventes depuis /api/factory/module/sales ; l'administration supervise depuis /api/admin.
router.use(protect);

router.get('/mine', orders.listMine);
router.post('/', authorize('citizen', 'pme', 'ztt', 'factory', 'mairie'), orders.placeOrder);
router.get('/:id', orders.getOrder);
router.post('/:id/cancel', orders.cancel);
router.post('/:id/payments', orders.declarePayment);

module.exports = router;
