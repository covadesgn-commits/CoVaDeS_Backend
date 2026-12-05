const paymentService = require('../utils/payment');

// @desc    Create payment
// @route   POST /api/payments
// @access  Private
exports.createPayment = async (req, res, next) => {
  try {
    const { amount, type, purpose, relatedEntity, phoneNumber } = req.body;
    
    const result = await paymentService.createPayment(
      req.user.id,
      amount,
      type,
      purpose,
      relatedEntity
    );

    if (phoneNumber && result.payment) {
      result.payment.phoneNumber = phoneNumber;
      await result.payment.save();
    }

    res.status(201).json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Verify payment
// @route   POST /api/payments/:id/verify
// @access  Private
exports.verifyPayment = async (req, res, next) => {
  try {
    const { transactionId } = req.body;
    const result = await paymentService.verifyPayment(
      req.params.id,
      transactionId,
      req.user.id
    );
    res.status(200).json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get user payments
// @route   GET /api/payments
// @access  Private
exports.getPayments = async (req, res, next) => {
  try {
    const Payment = require('../models/Payment.model');
    const query = { user: req.user.id };

    if (req.query.status) {
      query.status = req.query.status;
    }

    const payments = await Payment.find(query)
      .sort({ createdAt: -1 })
      .limit(parseInt(req.query.limit) || 50);

    res.status(200).json({
      success: true,
      count: payments.length,
      data: payments
    });
  } catch (error) {
    next(error);
  }
};

