const { body, validationResult } = require('express-validator');

// Validation result handler
exports.validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const mainMsg = errors.array().map(e => e.msg).join('; ');
    return res.status(400).json({
      success: false,
      message: mainMsg || 'Données invalides',
      errors: errors.array()
    });
  }
  next();
};

// Auth validation rules
exports.registerValidation = [
  body('name').trim().notEmpty().withMessage('Le nom est requis'),
  body('phone').trim().notEmpty().withMessage('Le numéro de téléphone est requis'),
  body('role').isIn(['citizen', 'citoyen', 'pme', 'ztt', 'factory', 'usine', 'mairie', 'marketplace', 'admin']).withMessage('Rôle invalide'),
  body('password').optional().isLength({ min: 6 }).withMessage('Le mot de passe doit contenir au moins 6 caractères')
];

exports.loginValidation = [
  body('password').notEmpty().withMessage('Le mot de passe est requis')
];

// Report validation rules
exports.reportValidation = [
  body('category').isIn(['plastique', 'papier', 'métal', 'verre', 'organique', 'électronique', 'textile', 'autre']).withMessage('Catégorie de déchet invalide'),
  body().custom((val, { req }) => {
    let lat = req.body.latitude || req.body.lat;
    let lng = req.body.longitude || req.body.lng;
    if (req.body.location) {
      let loc = req.body.location;
      if (typeof loc === 'string') {
        try { loc = JSON.parse(loc); } catch (e) {}
      }
      if (loc && Array.isArray(loc.coordinates)) {
        lng = loc.coordinates[0];
        lat = loc.coordinates[1];
      }
    }
    if (lat === undefined || lng === undefined || isNaN(parseFloat(lat)) || isNaN(parseFloat(lng))) {
      throw new Error('Localisation requise (latitude et longitude)');
    }
    return true;
  })
];

// Product validation rules
exports.productValidation = [
  body('name').trim().notEmpty().withMessage('Product name is required'),
  body('price').isFloat({ min: 0 }).withMessage('Price must be a positive number'),
  body('stock').isInt({ min: 0 }).withMessage('Stock must be a non-negative integer'),
  body('category').optional().isIn(['meuble', 'meubles', 'décoration', 'vêtement', 'accessoire', 'outil', 'briques', 'matériaux', 'pavés', 'autre']).withMessage('Invalid category')
];

