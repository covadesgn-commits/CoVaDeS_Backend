const { permissionsFor, profileOf } = require('../config/factoryPermissions');

// Contexte usine : un agent travaille pour l'usine à laquelle il est rattaché (factoryInfo.site) ;
// le compte principal est lui-même l'usine. Un administrateur CoVaDeS précise ?factory=<id>.
exports.factoryContext = (req, res, next) => {
  if (req.user.role === 'admin') {
    if (!req.query.factory) return res.status(400).json({ success: false, message: 'Précisez l’usine concernée (paramètre factory).' });
    req.factory = { id: req.query.factory, profile: 'admin_usine', permissions: permissionsFor({}) };
    return next();
  }
  req.factory = { id: req.user.factoryInfo?.site || req.user._id, profile: profileOf(req.user), permissions: permissionsFor(req.user) };
  next();
};

exports.can = (permission) => (req, res, next) => {
  if ([].concat(permission).some((p) => req.factory?.permissions.includes(p))) return next();
  return res.status(403).json({ success: false, message: 'Votre profil ne permet pas cette action.' });
};
