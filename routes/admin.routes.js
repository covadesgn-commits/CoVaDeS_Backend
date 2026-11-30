const express = require('express');
const router = express.Router();
const adminController = require('../controllers/admin.controller');
const { protect, authorize } = require('../middleware/auth.middleware');

// All routes are protected and require Admin role
router.use(protect);
router.use(authorize('admin'));

const supervision = require('../controllers/adminSupervision.controller');

// Supervision de la chaîne et journal d'audit global
router.get('/overview', supervision.overview);
router.get('/audit', supervision.audit);

// Communes
router.get('/communes', supervision.listCommunes);
router.post('/communes', supervision.createCommune);
router.put('/communes/:id', supervision.updateCommune);

// User management
router.get('/users', supervision.listUsers);
router.post('/users/:id/active', supervision.setUserActive);
router.post('/users/:id/password', supervision.resetPassword);
router.post('/users', adminController.createUser);
router.get('/partner-requests', adminController.listPartnerRequests);
router.post('/partner-requests/:id/decision', adminController.decidePartner);
router.get('/users/:id', adminController.getUser);
router.put('/users/:id', adminController.updateUser);
router.delete('/users/:id', supervision.deactivateUser);

// Zone management
router.get('/zones', adminController.getAllZones);
router.post('/zones', adminController.createZone);
router.put('/zones/:id', adminController.updateZone);
router.delete('/zones/:id', adminController.deleteZone);
router.put('/zones/:id/assign-pme', adminController.assignPMEToZone);

// Marketplace : validation des annonces et supervision des ventes
const orders = require('../controllers/order.controller');
router.get('/listings', orders.listListings);
router.post('/listings/:id/decision', orders.decideListing);
router.get('/orders', orders.listAllOrders);

// Site public : actualités et messages de contact
const site = require('../controllers/publicSite.controller');
const upload = require('../middleware/upload.middleware');
router.get('/articles', site.adminListArticles);
router.post('/articles', site.createArticle);
router.put('/articles/:id', site.updateArticle);
router.post('/articles/:id/cover', upload.single('cover'), site.setArticleCover);
router.delete('/articles/:id', site.deleteArticle);
router.get('/messages', site.listMessages);
router.put('/messages/:id', site.updateMessage);

module.exports = router;

