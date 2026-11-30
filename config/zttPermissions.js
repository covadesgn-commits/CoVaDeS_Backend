// Profils internes d'une ZTT (cahier des charges, §17) et permissions associées.
// Les permissions sont séparées : saisir une pesée ne donne pas le droit de corriger un stock ou de valider une sortie.
const VIEW = ['dashboard.view', 'deliveries.view', 'sorting.view', 'stock.view', 'exits.view', 'site.view', 'stats.view', 'incidents.report'];

const PROFILES = {
  admin_ztt: {
    label: 'Administrateur ZTT',
    permissions: [...VIEW, 'deliveries.receive', 'deliveries.weigh', 'deliveries.decide', 'sorting.manage', 'sorting.record', 'stock.manage', 'exits.manage', 'exits.validate', 'users.manage', 'site.manage', 'audit.view', 'quality.manage', 'inventory.manage', 'inventory.validate', 'residues.manage', 'equipment.manage', 'staff.manage', 'incidents.manage']
  },
  responsable: {
    label: 'Responsable ZTT',
    permissions: [...VIEW, 'deliveries.receive', 'deliveries.weigh', 'deliveries.decide', 'sorting.manage', 'sorting.record', 'stock.manage', 'exits.manage', 'exits.validate', 'audit.view', 'quality.manage', 'inventory.manage', 'inventory.validate', 'residues.manage', 'equipment.manage', 'staff.manage', 'incidents.manage']
  },
  agent_reception: {
    label: 'Agent de réception',
    permissions: [...VIEW, 'deliveries.receive', 'deliveries.decide']
  },
  peseur: {
    label: 'Peseur',
    permissions: [...VIEW, 'deliveries.weigh']
  },
  resp_tri: {
    label: 'Responsable de tri',
    permissions: [...VIEW, 'sorting.manage', 'sorting.record', 'quality.manage', 'residues.manage']
  },
  agent_tri: {
    label: 'Agent de tri',
    permissions: [...VIEW, 'sorting.record']
  },
  magasinier: {
    label: 'Magasinier',
    permissions: [...VIEW, 'stock.manage', 'inventory.manage', 'residues.manage']
  },
  agent_expedition: {
    label: 'Agent d’expédition',
    permissions: [...VIEW, 'exits.manage', 'exits.validate']
  },
  lecteur: {
    label: 'Consultation seule',
    permissions: ['dashboard.view', 'deliveries.view', 'sorting.view', 'stock.view', 'exits.view', 'site.view', 'stats.view']
  }
};

// Le compte qui a créé le site (sans profil) en est l'administrateur
function profileOf(user) {
  return PROFILES[user?.zttInfo?.profile] ? user.zttInfo.profile : 'admin_ztt';
}

function permissionsFor(user) {
  return PROFILES[profileOf(user)].permissions;
}

module.exports = { PROFILES, profileOf, permissionsFor };
