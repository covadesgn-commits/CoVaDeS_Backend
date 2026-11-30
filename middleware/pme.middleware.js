const { permissionsFor, profileOf } = require('../config/pmePermissions');

// Contexte PME : chaque PME ne voit que ses propres données (espace isolé).
// Un agent (collecteur, chef d'équipe…) travaille pour la PME à laquelle il est rattaché (pmeInfo.site).
// Un administrateur peut consulter une PME précise avec le paramètre ?pme=<id>.
exports.pmeContext = (req, res, next) => {
  if (req.user.role === 'admin') {
    if (!req.query.pme) {
      return res.status(400).json({ success: false, message: 'Précisez la PME concernée (paramètre pme).' });
    }
    req.pme = { id: req.query.pme, isAdmin: true, profile: 'admin_pme', permissions: permissionsFor({}), employee: null };
    return next();
  }

  req.pme = {
    id: req.user.pmeInfo?.site || req.user._id,
    isAdmin: false,
    profile: profileOf(req.user),
    permissions: permissionsFor(req.user),
    employee: req.user.pmeInfo?.employee || null
  };
  next();
};

exports.can = (permission) => (req, res, next) => {
  if ([].concat(permission).some((p) => req.pme?.permissions.includes(p))) return next();
  return res.status(403).json({ success: false, message: 'Votre profil ne permet pas cette action.' });
};
