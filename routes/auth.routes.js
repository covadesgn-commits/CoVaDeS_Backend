const express = require('express');
const router = express.Router();
const authController = require('../controllers/auth.controller');
const { protect } = require('../middleware/auth.middleware');
const {
  registerValidation,
  loginValidation,
  verifyOTPValidation,
  resendOTPValidation,
  forgotPasswordValidation,
  resetPasswordValidation,
  changePasswordValidation,
  validate
} = require('../utils/validation');

// Public routes
router.post('/register', registerValidation, validate, authController.register);
router.post('/verify-otp', verifyOTPValidation, validate, authController.verifyOTP);
router.post('/resend-otp', resendOTPValidation, validate, authController.resendOTP);
router.post('/forgot-password', forgotPasswordValidation, validate, authController.forgotPassword);
router.post('/reset-password', resetPasswordValidation, validate, authController.resetPassword);
router.post('/login', loginValidation, validate, authController.login);

// Protected routes
router.get('/me', protect, authController.getMe);
router.put('/profile', protect, authController.updateProfile);
router.put('/change-password', protect, changePasswordValidation, validate, authController.changePassword);

module.exports = router;

