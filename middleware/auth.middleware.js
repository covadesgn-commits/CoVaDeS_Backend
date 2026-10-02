const jwt = require('jsonwebtoken');
const User = require('../models/User.model');

// Protect routes - verify JWT token
exports.protect = async (req, res, next) => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Not authorized to access this route'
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
        message: 'User not found'
      });
    }

    if (!req.user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'User account is deactivated'
      });
    }

    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'Not authorized to access this route'
    });
  }
};

// Grant access to specific roles
exports.authorize = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `User role '${req.user.role}' is not authorized to access this route`
      });
    }
    next();
  };
};

// Ensure ZTT is validated and approved by Mairie before performing sorting operations
exports.requireApprovedZtt = (req, res, next) => {
  if (req.user.role === 'ztt') {
    const status = req.user.zttInfo?.validationStatus;
    if (status !== 'approved' || !req.user.isActive) {
      return res.status(403).json({
        success: false,
        message: "Opération refusée : votre centre ZTT n'a pas encore été validé par la Mairie de votre commune."
      });
    }
  }
  next();
};

// Ensure PME is validated and approved by Mairie before operational collection
exports.requireApprovedPme = (req, res, next) => {
  if (req.user.role === 'pme') {
    const status = req.user.pmeInfo?.validationStatus;
    if (status !== 'approved' || !req.user.isActive) {
      return res.status(403).json({
        success: false,
        message: "Opération refusée : votre PME n'a pas encore été validée par la Mairie de votre commune."
      });
    }
  }
  next();
};


