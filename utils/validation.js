const { body, validationResult } = require('express-validator');

// Validation result handler
exports.validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      errors: errors.array()
    });
  }
  next();
};

// Auth validation rules
exports.registerValidation = [
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('phone').trim().notEmpty().withMessage('Phone is required'),
  body('role').isIn(['citizen', 'pme', 'ztt', 'factory', 'mairie', 'marketplace', 'admin']).withMessage('Invalid role'),
  body('password').optional().isLength({ min: 6 }).withMessage('Password must be at least 6 characters')
];

exports.loginValidation = [
  body('phone').optional().trim(),
  body('email').optional().trim(),
  body('password').notEmpty().withMessage('Password is required for password login'),
  body().custom((value, { req }) => {
    if (!req.body.phone && !req.body.email) {
      throw new Error('Either phone or email is required');
    }
    return true;
  })
];

// Report validation rules
exports.reportValidation = [
  body('category').isIn(['plastique', 'papier', 'métal', 'verre', 'organique', 'électronique', 'textile', 'autre']).withMessage('Invalid category'),
  body('location.coordinates').isArray({ min: 2, max: 2 }).withMessage('Coordinates must be [longitude, latitude]'),
  body('location.coordinates.*').isFloat().withMessage('Coordinates must be numbers')
];

// Product validation rules
exports.productValidation = [
  body('name').trim().notEmpty().withMessage('Product name is required'),
  body('price').isFloat({ min: 0 }).withMessage('Price must be a positive number'),
  body('stock').isInt({ min: 0 }).withMessage('Stock must be a non-negative integer'),
  body('category').isIn(['meuble', 'décoration', 'vêtement', 'accessoire', 'outil', 'autre']).withMessage('Invalid category')
];

