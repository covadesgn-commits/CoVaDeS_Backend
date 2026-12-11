const jwt = require('jsonwebtoken');
const User = require('../models/User.model');

function getJwtSecret() {
  if (process.env.JWT_SECRET) {
    return process.env.JWT_SECRET;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be defined in production');
  }
  throw new Error('JWT_SECRET must be defined in environment variables (.env).');
}

// Protect routes - verify JWT token
exports.protect = async (req, res, next) => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Accès non autorisé. Veuillez vous reconnecter.'
    });
  }

  try {
    // Verify token
    const secret = getJwtSecret();
    const decoded = jwt.verify(token, secret);

    // Get user from token
    req.user = await User.findById(decoded.id).select('-password');

    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Utilisateur introuvable.'
      });
    }

    if (!req.user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'Votre compte est désactivé.'
      });
    }

    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'Accès non autorisé. Veuillez vous reconnecter.'
    });
  }
};

// Grant access to specific roles
exports.authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Accès non autorisé. Veuillez vous reconnecter.'
      });
    }

    const userRole = req.user.role === 'usine' ? 'factory' : req.user.role;
    if (!roles.includes(userRole) && !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Le rôle « ${req.user.role} » n'est pas autorisé à accéder à cette ressource.`
      });
    }
    next();
  };
};

