const express = require('express');
const router = express.Router();
const factoryController = require('../controllers/factory.controller');
const orderController = require('../controllers/order.controller');
const { protect, authorize } = require('../middleware/auth.middleware');
const upload = require('../middleware/upload.middleware');
const { productValidation, validate } = require('../utils/validation');

// All routes are protected and require Factory/Usine role
router.use(protect);
router.use(authorize('factory', 'usine'));

router.get('/orders', orderController.getFactoryOrders);
router.put('/orders/:id/status', orderController.updateOrderStatus);
router.get('/materials', factoryController.getAvailableMaterials);
router.post('/materials/:id/request-pickup', factoryController.requestPickup);
router.put('/materials/:id/recover', factoryController.markRecovered);
router.post('/products', upload.array('images', 5), productValidation, validate, factoryController.createProduct);
router.get('/products', factoryController.getProducts);
router.put('/products/:id', factoryController.updateProduct);
router.delete('/products/:id', factoryController.deleteProduct);
router.get('/stats', factoryController.getStats);

module.exports = router;

