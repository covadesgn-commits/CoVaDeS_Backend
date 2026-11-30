const express = require('express');
const router = express.Router();
const site = require('../controllers/publicSite.controller');
const { contactLimiter, guestOrderLimiter, recoveryLimiter } = require('../middleware/security.middleware');
const orders = require('../controllers/order.controller');

// Site public : aucune connexion requise, aucune donnée personnelle exposée
router.get('/stats', site.stats);
router.get('/partners', site.partners);
router.get('/articles', site.listArticles);
router.get('/articles/:slug', site.getArticle);
router.post('/contact', contactLimiter, site.contact);

// Achat express sans compte (nom et téléphone), suivi par lien privé, récupération par code SMS
router.post('/orders', guestOrderLimiter, orders.placeGuestOrder);
router.post('/orders/recover', recoveryLimiter, orders.requestRecovery);
router.post('/orders/recover/verify', recoveryLimiter, orders.verifyRecovery);
router.get('/orders/:ref', orders.getGuestOrder);
router.post('/orders/:ref/cancel', orders.guestCancel);
router.post('/orders/:ref/payments', orders.guestDeclarePayment);

module.exports = router;
