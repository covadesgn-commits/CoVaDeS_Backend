const express = require('express');
const router = express.Router();
const orderController = require('../controllers/order.controller');
const { protect, authorize } = require('../middleware/auth.middleware');
const { createOrderValidation, validate } = require('../utils/validation');

router.use(protect);
router.use(authorize('citizen'));

router.post('/', createOrderValidation, validate, orderController.createOrder);
router.get('/my-orders', orderController.getMyOrders);

module.exports = router;
