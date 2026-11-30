// Profils d'une PME de collecte et permissions associées.
// Le compte principal gère l'entreprise ; chaque collecteur a son propre compte (décision produit)
// et ne voit sur le terrain que les missions qui lui sont confiées, ou celles de son équipe s'il la dirige.
const OFFICE_VIEW = ['dashboard.view', 'reports.view', 'collections.view', 'teams.view', 'zones.view', 'clients.view', 'fleet.view', 'incidents.view', 'tours.view', 'stats.view'];

const PROFILES = {
  admin_pme: {
    label: 'Gérant de la PME',
    field: false,
    permissions: [...OFFICE_VIEW, 'reports.manage', 'collections.manage', 'teams.manage', 'zones.manage', 'site.manage', 'users.manage', 'audit.view', 'field.missions', 'clients.manage', 'finance.manage', 'fleet.manage', 'incidents.manage', 'incidents.report', 'tours.manage']
  },
  superviseur: {
    label: 'Superviseur',
    field: false,
    permissions: [...OFFICE_VIEW, 'reports.manage', 'collections.manage', 'teams.manage', 'field.missions', 'clients.manage', 'fleet.manage', 'incidents.manage', 'incidents.report', 'tours.manage']
  },
  chef_equipe: { label: 'Chef d’équipe', field: true, permissions: ['field.home', 'field.missions', 'field.team', 'incidents.report'] },
  chauffeur: { label: 'Chauffeur', field: true, permissions: ['field.home', 'field.missions', 'field.team', 'incidents.report'] },
  collecteur: { label: 'Collecteur', field: true, permissions: ['field.home', 'field.missions', 'incidents.report'] }
};

// Rôle de l'employé (fiche PME) -> profil du compte
const PROFILE_FOR_EMPLOYEE_ROLE = { collecteur: 'collecteur', chauffeur: 'chauffeur', chef_equipe: 'chef_equipe', superviseur: 'superviseur', autre: 'collecteur' };

// Le compte qui a créé la PME (sans rattachement) en est le gérant
function profileOf(user) {
  if (!user?.pmeInfo?.site) return 'admin_pme';
  return PROFILES[user.pmeInfo.profile] ? user.pmeInfo.profile : 'collecteur';
}

function permissionsFor(user) {
  return PROFILES[profileOf(user)].permissions;
}

module.exports = { PROFILES, PROFILE_FOR_EMPLOYEE_ROLE, profileOf, permissionsFor };
