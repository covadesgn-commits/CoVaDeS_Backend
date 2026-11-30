const { permissionsFor, profileOf } = require('../config/mairiePermissions');

exports.mairieContext = (req, res, next) => {
  const isAdmin = req.user.role === 'admin';
  const commune = isAdmin ? req.query.commune || null : req.user.mairieInfo?.commune || req.user.location?.commune;

  if (!isAdmin && !commune) {
    return res.status(403).json({ success: false, message: 'Aucune commune n’est rattachée à ce compte mairie.' });
  }

  req.mairie = { commune, profile: profileOf(req.user), permissions: permissionsFor(req.user) };
  next();
};

exports.can = (permission) => (req, res, next) => {
  if ([].concat(permission).some((p) => req.mairie?.permissions.includes(p))) return next();
  return res.status(403).json({ success: false, message: 'Votre profil ne permet pas cette action.' });
};

exports.requireCommune = (req, res, next) => {
  if (req.mairie?.commune) return next();
  return res.status(400).json({ success: false, message: 'Précisez la commune concernée (paramètre commune).' });
};
