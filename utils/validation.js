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
  body('name').trim().notEmpty().withMessage('Le nom est requis'),
  body('phone').trim().notEmpty().withMessage('Le numéro de téléphone est requis'),
  body('email')
    .optional({ checkFalsy: true })
    .trim()
    .isEmail()
    .withMessage('Adresse email invalide')
    .normalizeEmail(),
  body('role')
    .trim()
    .customSanitizer(val => {
      if (typeof val !== 'string') return val;
      const v = val.toLowerCase().trim();
      if (v === 'usine') return 'factory';
      if (v === 'citoyen') return 'citizen';
      return v;
    })
    .isIn(['citizen', 'pme', 'ztt', 'factory', 'mairie'])
    .withMessage('Rôle invalide ou non autorisé pour l\'inscription publique'),
  body('password').optional().isLength({ min: 6 }).withMessage('Le mot de passe doit contenir au moins 6 caractères')
];

exports.verifyOTPValidation = [
  body('phone').trim().notEmpty().withMessage('Le numéro de téléphone est requis'),
  body('otp').trim().notEmpty().withMessage('Le code OTP est requis')
];

exports.resendOTPValidation = [
  body('phone').trim().notEmpty().withMessage('Le numéro de téléphone est requis')
];

exports.forgotPasswordValidation = [
  body('phone').trim().notEmpty().withMessage('Le numéro de téléphone est requis')
];

exports.resetPasswordValidation = [
  body('phone').trim().notEmpty().withMessage('Le numéro de téléphone est requis'),
  body('otp').trim().notEmpty().withMessage('Le code de réinitialisation est requis'),
  body('newPassword')
    .isLength({ min: 6 })
    .withMessage('Le nouveau mot de passe doit contenir au moins 6 caractères')
];

exports.changePasswordValidation = [
  body('currentPassword').notEmpty().withMessage('Le mot de passe actuel est requis'),
  body('newPassword')
    .isLength({ min: 6 })
    .withMessage('Le nouveau mot de passe doit contenir au moins 6 caractères')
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
const REPORT_CATEGORY_ALIASES = {
  electronique: 'électronique',
  metal: 'métal',
  dechet: 'autre',
  dechets: 'autre',
  déchets: 'autre'
};

const REPORT_SIZE_ALIASES = {
  tres_grand: 'très_grand'
};

exports.reportValidation = [
  (req, res, next) => {
    // Normalisation de la catégorie
    if (req.body.category) {
      const cat = String(req.body.category).toLowerCase().trim();
      req.body.category = REPORT_CATEGORY_ALIASES[cat] || cat;
    }

    if (req.body.size) {
      const sz = String(req.body.size).toLowerCase().trim();
      req.body.size = REPORT_SIZE_ALIASES[sz] || sz;
    }

    if (req.body.priority) {
      req.body.priority = String(req.body.priority).toLowerCase().trim();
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
  body('category')
    .isIn(['plastique', 'papier', 'métal', 'verre', 'organique', 'électronique', 'textile', 'autre'])
    .withMessage('Catégorie de déchet invalide'),
  body('size')
    .optional()
    .isIn(['petit', 'moyen', 'grand', 'très_grand'])
    .withMessage('Taille de déchet invalide'),
  body('priority')
    .optional()
    .isIn(['faible', 'moyenne', 'haute', 'urgente'])
    .withMessage('Priorité invalide')
];

exports.updateReportStatusValidation = [
  body('status')
    .trim()
    .isIn(['reçu', 'acceptée', 'en_route', 'collectée', 'livrée_ztt', 'rejetée'])
    .withMessage('Statut de signalement invalide')
];

exports.assignCollectorValidation = [
  body('collectorId')
    .trim()
    .notEmpty()
    .withMessage('collectorId est requis')
    .isMongoId()
    .withMessage('Identifiant de collecteur invalide')
];

exports.addCollectorValidation = [
  body().custom((value, { req }) => {
    const hasId = Boolean(req.body.collectorId);
    const hasDetails = Boolean(req.body.name && String(req.body.name).trim() && req.body.phone && String(req.body.phone).trim());
    if (!hasId && !hasDetails) {
      throw new Error('Fournissez collectorId ou les informations du collecteur (name et phone)');
    }
    return true;
  })
];

// Product validation rules
exports.productValidation = [
  body('name').trim().notEmpty().withMessage('Le nom du produit est requis'),
  body('price').isFloat({ min: 0 }).withMessage('Le prix doit être un nombre positif'),
  body('stock').isInt({ min: 0 }).withMessage('Le stock doit être un nombre entier positif ou nul'),
  body('category')
    .trim()
    .customSanitizer(val => (typeof val === 'string' ? val.toLowerCase().trim() : val))
    .isIn(['meuble', 'meubles', 'décoration', 'vêtement', 'accessoire', 'outil', 'briques', 'autre'])
    .withMessage('Catégorie invalide'),
  body('currency')
    .optional()
    .isIn(['GNF', 'XOF', 'EUR', 'USD'])
    .withMessage('Devise invalide'),
  body('promoDiscount')
    .optional()
    .isFloat({ min: 0, max: 100 })
    .withMessage('La remise promo doit être comprise entre 0 et 100'),
  body('promoPrice')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('Le prix promo doit être positif')
];

// ZTT validation rules
exports.zttEntryValidation = [
  body('reportId')
    .trim()
    .notEmpty()
    .withMessage('reportId est requis')
    .isMongoId()
    .withMessage('Identifiant signalement invalide'),
  body('receivedWeight')
    .isFloat({ gt: 0 })
    .withMessage('Le poids reçu doit être strictement positif')
];

exports.zttSortValidation = [
  body('selections')
    .isArray({ min: 1 })
    .withMessage('Au moins une matière triée (selections) est requise'),
  body('factoryId')
    .optional({ checkFalsy: true })
    .isMongoId()
    .withMessage('Identifiant usine invalide')
];

// Order validation rules
exports.createOrderValidation = [
  body('items')
    .isArray({ min: 1 })
    .withMessage('Le panier doit contenir au moins un article'),
  body('items.*.productId')
    .trim()
    .notEmpty()
    .withMessage('productId est requis pour chaque article')
    .isMongoId()
    .withMessage('productId invalide'),
  body('items.*.quantity')
    .isInt({ min: 1 })
    .withMessage('La quantité doit être supérieure ou égale à 1'),
  body('shippingAddress.address')
    .trim()
    .notEmpty()
    .withMessage('L\'adresse de livraison est requise'),
  body('shippingAddress.commune')
    .trim()
    .notEmpty()
    .withMessage('La commune de livraison est requise'),
  body('shippingAddress.phone')
    .trim()
    .notEmpty()
    .withMessage('Le téléphone de livraison est requis'),
  body('paymentMethod')
    .optional()
    .isIn(['orange_money', 'mtn_momo', 'momo', 'cash_on_delivery', 'cash', 'simulation'])
    .withMessage('Méthode de paiement invalide')
];

exports.updateOrderStatusValidation = [
  body('status')
    .trim()
    .isIn(['confirmed', 'processing', 'shipped', 'delivered', 'cancelled'])
    .withMessage('Statut de commande invalide')
];

// Messaging & Public Contact validation rules
exports.sendMessageValidation = [
  body('receiverId')
    .trim()
    .notEmpty()
    .withMessage('receiverId est requis')
    .isMongoId()
    .withMessage('Identifiant destinataire invalide'),
  body('content')
    .trim()
    .notEmpty()
    .withMessage('Le message ne peut pas être vide')
    .isLength({ max: 2000 })
    .withMessage('Le message ne doit pas dépasser 2000 caractères')
];

exports.contactValidation = [
  body('name').trim().notEmpty().withMessage('Le nom ou l\'entité est requis'),
  body('phone').trim().notEmpty().withMessage('Le numéro de téléphone est requis'),
  body('message').trim().notEmpty().withMessage('Le message est requis'),
  body('email').optional({ checkFalsy: true }).trim().isEmail().withMessage('Adresse email invalide'),
  body('entityType')
    .optional()
    .isIn(['pme', 'mairie', 'ztt', 'factory', 'autre'])
    .withMessage('Type d\'entité invalide')
];

// Payment & Abonnement validation rules
exports.createPaymentValidation = [
  body('amount').isFloat({ gt: 0 }).withMessage('Le montant doit être strictement positif'),
  body('type')
    .trim()
    .isIn(['orange_money', 'mtn_momo', 'momo', 'cash', 'simulation', 'other'])
    .withMessage('Mode de paiement invalide'),
  body('purpose')
    .trim()
    .isIn(['product_purchase', 'service_fee', 'subscription', 'other'])
    .withMessage('Objet du paiement invalide')
];

exports.paySubscriptionValidation = [
  body('pmeId')
    .trim()
    .notEmpty()
    .withMessage('L\'identifiant de la PME (pmeId) est obligatoire')
    .isMongoId()
    .withMessage('Identifiant PME invalide'),
  body('amount')
    .optional()
    .isFloat({ gt: 0 })
    .withMessage('Le montant de l\'abonnement doit être positif'),
  body('paymentMethod')
    .optional()
    .isIn(['orange_money', 'mtn_momo', 'momo', 'cash', 'simulation'])
    .withMessage('Mode de paiement invalide')
];

exports.prestationRequestValidation = [
  body('pmeId')
    .trim()
    .notEmpty()
    .withMessage('L\'identifiant de la PME (pmeId) est obligatoire')
    .isMongoId()
    .withMessage('Identifiant PME invalide')
];

