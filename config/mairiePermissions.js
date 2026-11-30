const VIEW = ['dashboard.view', 'reports.view', 'map.view', 'zones.view', 'operations.view', 'ztt.view', 'actors.view', 'reports.pdf', 'cases.view', 'planning.view', 'inspections.view'];
// Priorité 2 : plaintes et incidents (cases), planning et campagnes (planning), contrôle des prestations (inspections)
const P2_LEAD = ['cases.manage', 'planning.manage', 'inspections.manage', 'inspections.validate'];

const PROFILES = {
  admin_communal: {
    label: 'Administrateur communal',
    permissions: [...VIEW, ...P2_LEAD, 'reports.act', 'zones.manage', 'actors.observe', 'partners.validate', 'data.export', 'users.manage', 'commune.manage', 'audit.view']
  },
  maire: {
    label: 'Maire ou responsable exécutif',
    permissions: [...VIEW, ...P2_LEAD, 'reports.act', 'zones.manage', 'actors.observe', 'partners.validate', 'data.export', 'audit.view']
  },
  resp_assainissement: {
    label: 'Responsable assainissement',
    permissions: [...VIEW, ...P2_LEAD, 'reports.act', 'zones.manage', 'actors.observe', 'partners.validate', 'data.export']
  },
  agent_technique: {
    label: 'Agent technique',
    permissions: [...VIEW, 'reports.act', 'actors.observe', 'cases.manage', 'inspections.manage']
  },
  agent_terrain: {
    label: 'Agent de terrain',
    permissions: ['dashboard.view', 'reports.view', 'reports.act', 'map.view', 'zones.view', 'cases.view', 'cases.manage', 'planning.view', 'inspections.view', 'inspections.manage']
  },
  resp_statistiques: {
    label: 'Responsable statistiques',
    permissions: [...VIEW, 'data.export']
  },
  resp_financier: {
    label: 'Responsable financier',
    permissions: ['dashboard.view', 'actors.view', 'reports.pdf', 'data.export', 'planning.view']
  },
  lecteur: {
    label: 'Lecteur / observateur',
    permissions: [...VIEW]
  }
};

const ALL_PERMISSIONS = [...new Set(Object.values(PROFILES).flatMap((p) => p.permissions))];

function permissionsFor(user) {
  if (user.role === 'admin') return ALL_PERMISSIONS;
  const profile = PROFILES[user.mairieInfo?.profile] ? user.mairieInfo.profile : 'admin_communal';
  return PROFILES[profile].permissions;
}

function profileOf(user) {
  if (user.role === 'admin') return 'admin_communal';
  return PROFILES[user.mairieInfo?.profile] ? user.mairieInfo.profile : 'admin_communal';
}

module.exports = { PROFILES, ALL_PERMISSIONS, permissionsFor, profileOf };
