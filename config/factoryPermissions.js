// Profils internes d'une usine (cahier des charges Usine, §6.6) et permissions associées.
// Un opérateur saisit la production mais ne corrige pas le stock ; seul le responsable qualité valide les produits.
const VIEW = ['dashboard.view', 'supply.view', 'stock.view', 'production.view', 'products.view', 'orders.view', 'clients.view', 'invoices.view', 'machines.view', 'staff.view', 'hse.view', 'hse.report'];
// Priorité 2 : clients et fournisseurs, devis et factures, machines, personnel, hygiène-sécurité
const SALES = ['clients.manage', 'quotes.manage', 'invoices.manage'];
const FIELD = ['dashboard.view', 'machines.view', 'hse.view', 'hse.report'];

const PROFILES = {
  admin_usine: {
    label: 'Administrateur usine',
    permissions: [...VIEW, 'supply.manage', 'reception.manage', 'stock.manage', 'production.manage', 'production.record', 'quality.manage', 'products.manage', 'orders.manage', 'payments.manage', 'users.manage', 'site.manage', 'audit.view', ...SALES, 'suppliers.manage', 'machines.manage', 'staff.manage', 'hse.manage']
  },
  directeur: { label: 'Directeur', permissions: [...VIEW, 'audit.view'] },
  resp_appro: { label: 'Responsable approvisionnement', permissions: [...VIEW, 'supply.manage', 'suppliers.manage'] },
  resp_reception: { label: 'Responsable réception', permissions: [...VIEW, 'reception.manage'] },
  resp_stock: { label: 'Responsable stock', permissions: [...VIEW, 'stock.manage'] },
  resp_production: { label: 'Responsable production', permissions: [...VIEW, 'production.manage', 'production.record', 'machines.manage', 'staff.manage', 'hse.manage'] },
  operateur: { label: 'Opérateur', permissions: [...FIELD, 'stock.view', 'production.view', 'production.record'] },
  resp_qualite: { label: 'Responsable qualité', permissions: [...VIEW, 'reception.manage', 'quality.manage', 'hse.manage'] },
  resp_commercial: { label: 'Responsable commercial', permissions: [...VIEW, 'products.manage', 'orders.manage', ...SALES] },
  comptable: { label: 'Comptable', permissions: [...VIEW, 'payments.manage'] },
  technicien: { label: 'Technicien maintenance', permissions: [...FIELD, 'production.view', 'machines.manage'] },
  lecteur: { label: 'Consultation seule', permissions: [...VIEW] }
};

// Le compte qui a créé l'usine (sans profil) en est l'administrateur
function profileOf(user) {
  return PROFILES[user?.factoryInfo?.profile] ? user.factoryInfo.profile : 'admin_usine';
}

function permissionsFor(user) {
  return PROFILES[profileOf(user)].permissions;
}

module.exports = { PROFILES, profileOf, permissionsFor };
