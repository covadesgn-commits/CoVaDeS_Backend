const { body, validationResult } = require('express-validator');

// Validation result handler
exports.validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const errorList = errors.array();
    const firstMsg = errorList[0]?.msg || 'Données saisies invalides';
    return res.status(400).json({
      success: false,
      message: firstMsg,
      errors: errorList
    });
  }
  next();
};

// Auth validation rules
exports.registerValidation = [
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('phone').trim().notEmpty().withMessage('Phone is required'),
  body('role')
    .trim()
    .customSanitizer(val => {
      if (typeof val !== 'string') return val;
      const v = val.toLowerCase().trim();
      if (v === 'usine') return 'factory';
      if (v === 'citoyen') return 'citizen';
      return v;
    })
    .isIn(['citizen', 'pme', 'ztt', 'factory', 'mairie', 'marketplace', 'admin'])
    .withMessage('Invalid role'),
  body('password').optional().isLength({ min: 6 }).withMessage('Password must be at least 6 characters')
];

exports.loginValidation = [
  body().custom((value, { req }) => {
    const phone = req.body.phone ? String(req.body.phone).trim() : '';
    const email = req.body.email ? String(req.body.email).trim() : '';
    const identifier = req.body.identifier ? String(req.body.identifier).trim() : '';

    if (!phone && !email && !identifier) {
      throw new Error('Un numéro de téléphone ou une adresse email est requis');
    }
    return true;
  }),
  body('password').notEmpty().withMessage('Le mot de passe est requis')
];

// Report validation rules
exports.reportValidation = [
  (req, res, next) => {
    // Normalisation de la catégorie
    if (req.body.category) {
      req.body.category = req.body.category.toLowerCase().trim();
    }

    // Normalisation de l'objet location depuis formulaire plat ou imbriqué
    if (!req.body.location || typeof req.body.location !== 'object') {
      req.body.location = {};
    }

    let lng = null;
    let lat = null;

    if (Array.isArray(req.body.location.coordinates) && req.body.location.coordinates.length === 2) {
      lng = parseFloat(req.body.location.coordinates[0]);
      lat = parseFloat(req.body.location.coordinates[1]);
    } else if (req.body['location.coordinates[0]'] !== undefined && req.body['location.coordinates[1]'] !== undefined) {
      lng = parseFloat(req.body['location.coordinates[0]']);
      lat = parseFloat(req.body['location.coordinates[1]']);
    } else if (req.body.longitude !== undefined && req.body.latitude !== undefined) {
      lng = parseFloat(req.body.longitude);
      lat = parseFloat(req.body.latitude);
    } else if (req.body.lng !== undefined && req.body.lat !== undefined) {
      lng = parseFloat(req.body.lng);
      lat = parseFloat(req.body.lat);
    }

    if (lng !== null && lat !== null && !isNaN(lng) && !isNaN(lat)) {
      req.body.location.coordinates = [lng, lat];
    } else {
      // Coordonnées par défaut (Conakry) si non disponibles ou désactivées
      req.body.location.coordinates = [-13.6785, 9.5370];
      req.body.isAmbiguousLocation = true;
    }

    req.body.location.type = 'Point';
    req.body.location.address = req.body.address || req.body.location.address || 'Localisation non renseignée';
    req.body.location.commune = (req.body.commune || req.body.location.commune || '').trim();
    req.body.location.quartier = (req.body.quartier || req.body.location.quartier || '').trim();

    next();
  },
  body('category').isIn(['plastique', 'papier', 'métal', 'verre', 'organique', 'électronique', 'textile', 'autre']).withMessage('Catégorie de déchet invalide')
];

// Product validation rules
exports.productValidation = [
  body('name').trim().notEmpty().withMessage('Product name is required'),
  body('price').isFloat({ min: 0 }).withMessage('Price must be a positive number'),
  body('stock').isInt({ min: 0 }).withMessage('Stock must be a non-negative integer'),
  body('category').isIn(['meuble', 'décoration', 'vêtement', 'accessoire', 'outil', 'autre']).withMessage('Invalid category')
];

