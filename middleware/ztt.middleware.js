const { permissionsFor, profileOf } = require('../config/zttPermissions');

// Contexte ZTT : un agent travaille pour le site auquel il est rattaché (zttInfo.site) ;
// le compte principal du site est lui-même le site. Un administrateur CoVaDeS précise ?ztt=<id>.
exports.zttContext = (req, res, next) => {
  if (req.user.role === 'admin') {
    if (!req.query.ztt) return res.status(400).json({ success: false, message: 'Précisez la ZTT concernée (paramètre ztt).' });
    req.ztt = { id: req.query.ztt, profile: 'admin_ztt', permissions: permissionsFor({}) };
    return next();
  }
  req.ztt = { id: req.user.zttInfo?.site || req.user._id, profile: profileOf(req.user), permissions: permissionsFor(req.user) };
  next();
};

exports.can = (permission) => (req, res, next) => {
  if ([].concat(permission).some((p) => req.ztt?.permissions.includes(p))) return next();
  return res.status(403).json({ success: false, message: 'Votre profil ne permet pas cette action.' });
};
