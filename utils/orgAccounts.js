// Une organisation (PME, ZTT, usine) a un compte principal et des comptes d'agents rattachés
// par <role>Info.site. Les listes d'organisations ne doivent contenir que les comptes principaux.
const SITE_FIELD = { pme: 'pmeInfo.site', ztt: 'zttInfo.site', factory: 'factoryInfo.site' };

// Filtre MongoDB : comptes principaux d'un rôle (champ site absent ou nul)
function principal(role, extra = {}) {
  return { role, [SITE_FIELD[role]]: null, ...extra };
}

// Identifiant de l'organisation d'un utilisateur (lui-même s'il est le compte principal)
function orgIdOf(user) {
  const field = SITE_FIELD[user?.role];
  if (!field) return user?._id;
  const [info] = field.split('.');
  return user[info]?.site || user._id;
}

module.exports = { SITE_FIELD, principal, orgIdOf };
