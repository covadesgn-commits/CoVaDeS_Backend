const express = require('express');
const router = express.Router();
const marketplaceController = require('../controllers/marketplace.controller');

// All routes are public
router.get('/products', marketplaceController.getProducts);
router.get('/products/:id', marketplaceController.getProduct);
router.get('/categories', marketplaceController.getCategories);
router.get('/search', marketplaceController.searchProducts);

module.exports = router;

