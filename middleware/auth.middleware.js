const jwt = require('jsonwebtoken');
const User = require('../models/User.model');
const { idempotencyMiddleware } = require('../utils/idempotency');

// Protect routes - verify JWT token
exports.protect = async (req, res, next) => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Votre session a expiré. Reconnectez-vous.'
    });
  }

  try {
    // Verify token
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Get user from token
    req.user = await User.findById(decoded.id).select('-password');

    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Votre session a expiré. Reconnectez-vous.'
      });
    }

    if (!req.user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'Ce compte est suspendu. Contactez l’administration.'
      });
    }

    // Session fermée à distance (changement de mot de passe, « déconnecter partout », désactivation)
    if ((decoded.tv || 0) !== (req.user.tokenVersion || 0)) {
      return res.status(401).json({ success: false, message: 'Votre session a expiré. Reconnectez-vous.' });
    }

    // Un compte partenaire non validé n'accède à aucun espace
    if (req.user.accountStatus && req.user.accountStatus !== 'active') {
      return res.status(403).json({ success: false, code: 'ACCOUNT_PENDING', message: 'Votre compte n’est pas encore validé.' });
    }
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'Votre session a expiré. Reconnectez-vous.'
    });
  }

  // Envoi répété d'une même opération (en-tête Idempotency-Key) : exécutée une seule fois
  return idempotencyMiddleware(req, res, next);
};

// Grant access to specific roles
exports.authorize = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Votre compte ne permet pas d’accéder à cette rubrique.'
      });
    }
    next();
  };
};

