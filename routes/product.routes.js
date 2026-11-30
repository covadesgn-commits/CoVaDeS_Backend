const express = require('express');
const router = express.Router();
const marketplaceController = require('../controllers/marketplace.controller');

// Public routes
router.get('/', marketplaceController.getProducts);
router.get('/categories', marketplaceController.getCategories);
router.get('/search', marketplaceController.searchProducts);
router.get('/:id', marketplaceController.getProduct);

module.exports = router;

