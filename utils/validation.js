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
// Seuls les citoyens et les partenaires (PME, ZTT, usine) s'inscrivent en ligne ;
// les comptes mairie et administrateur sont créés par l'administration.
const PHONE_GN = /^\+224\d{9}$/;

exports.registerValidation = [
  body('name').trim().notEmpty().withMessage('Le nom est obligatoire.').isLength({ max: 120 }).withMessage('Le nom est trop long.'),
  body('phone').trim().matches(PHONE_GN).withMessage('Le numéro doit être au format +224 suivi de 9 chiffres.'),
  body('role').isIn(['citizen', 'pme', 'ztt', 'factory']).withMessage('Ce type de compte ne peut pas être créé en ligne.'),
  body('email').optional({ values: 'falsy' }).isEmail().withMessage('Adresse e-mail invalide.'),
  body('password').isLength({ min: 8 }).withMessage('Le mot de passe doit contenir au moins 8 caractères.')
    .matches(/[A-Za-z]/).withMessage('Le mot de passe doit contenir au moins une lettre.')
    .matches(/\d/).withMessage('Le mot de passe doit contenir au moins un chiffre.')
];

exports.loginValidation = [
  body('phone').trim().notEmpty().withMessage('Le numéro de téléphone est obligatoire.'),
  body('password').notEmpty().withMessage('Le mot de passe est obligatoire.')
];

// Report validation rules
exports.reportValidation = [
  body('category').isIn(['plastique', 'papier', 'métal', 'verre', 'organique', 'électronique', 'textile', 'autre']).withMessage('Catégorie inconnue.'),
  body('location.coordinates').isArray({ min: 2, max: 2 }).withMessage('La position doit contenir longitude et latitude.'),
  body('location.coordinates.*').isFloat().withMessage('La position doit être numérique.')
];

// Product validation rules
exports.productValidation = [
  body('name').trim().notEmpty().withMessage('Le nom du produit est obligatoire.'),
  body('price').isFloat({ min: 0 }).withMessage('Le prix doit être un nombre positif.'),
  body('stock').isInt({ min: 0 }).withMessage('Le stock doit être un nombre entier positif.'),
  body('category').isIn(['meuble', 'décoration', 'vêtement', 'accessoire', 'outil', 'autre']).withMessage('Catégorie inconnue.')
];

