const express = require('express');
const router = express.Router();
const paymentController = require('../controllers/payment.controller');
const { protect } = require('../middleware/auth.middleware');
const { createPaymentValidation, validate } = require('../utils/validation');

// All routes are protected
router.use(protect);

router.post('/', createPaymentValidation, validate, paymentController.createPayment);
router.post('/:id/verify', paymentController.verifyPayment);
router.get('/', paymentController.getPayments);

module.exports = router;

