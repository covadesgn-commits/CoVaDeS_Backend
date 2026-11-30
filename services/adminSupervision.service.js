// Administration CoVaDeS : supervision de toute la chaîne (signalement → collecte → ZTT → usine → vente),
// journal d'audit global, communes et comptes. Lecture seule sur les données métier : l'administration
// supervise et débloque, elle ne fait pas le travail des acteurs à leur place.
const mongoose = require('mongoose');
const User = require('../models/User.model');
const Zone = require('../models/Zone.model');
const Commune = require('../models/Commune.model');
const CitizenReport = require('../models/CitizenReport.model');
const Collection = require('../models/Collection.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const SupplyRequest = require('../models/SupplyRequest.model');
const ProductionOrder = require('../models/ProductionOrder.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const Order = require('../models/Order.model');
const AuditLog = require('../models/AuditLog.model');
const { httpError } = require('../utils/httpError');
const { communeMatch } = require('../utils/commune');
const { principal, SITE_FIELD } = require('../utils/orgAccounts');

// Libellés des profils de chaque type d'organisation
const PROFILE_LABELS = {
  mairie: require('../config/mairiePermissions').PROFILES,
  pme: require('../config/pmePermissions').PROFILES,
  ztt: require('../config/zttPermissions').PROFILES,
  factory: require('../config/factoryPermissions').PROFILES,
};

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const PERIODS = { jour: 1, semaine: 7, mois: 30, trimestre: 90, annee: 365 };
const TREATED = ['collectée', 'livrée_ztt', 'tri_effectué', 'disponible_matière', 'récupéré_usine'];
const OPEN_REPORT = ['reçu', 'acceptée', 'en_route'];
const DEFAULT_DELAY_HOURS = 72;

const sum = (list, fn) => Math.round(list.reduce((s, x) => s + (Number(fn(x)) || 0), 0) * 10) / 10;
const norm = (v) => String(v ?? '').trim().toLowerCase();

async function adminAudit(req, data) {
  await AuditLog.create({ user: req.user._id, userName: req.user.name, ...data });
}
exports.adminAudit = adminAudit;

/* ---------- Vue d'ensemble de la chaîne ---------- */

exports.getOverview = async (req) => {
  const days = PERIODS[req.query.period] ?? 30;
  const now = Date.now();
  const since = new Date(now - days * DAY);

  const [reports, collections, entries, lots, requests, productions, orders, pendingListings, partnerRequests, communes, zones, newUsers] = await Promise.all([
    CitizenReport.find({ $or: [{ createdAt: { $gte: since } }, { status: { $in: OPEN_REPORT } }] }).select('status createdAt updatedAt collectionDate location.commune assignedPME').lean(),
    Collection.find({ $or: [{ createdAt: { $gte: since } }, { status: { $in: ['en_route', 'sur_site', 'collecte_en_cours', 'collectée', 'en_transport', 'livrée_ztt', 'contestée'] } }] }).select('status collectedWeight delivery updatedAt createdAt location.commune').lean(),
    ZTTEntry.find({ receivedDate: { $gte: since } }).select('receivedWeight sortingCompleted').lean(),
    MaterialAvailable.find({ status: { $in: ['disponible', 'demandé', 'réservé', 'prêt'] } }).select('quantity status').lean(),
    SupplyRequest.find({ $or: [{ createdAt: { $gte: since } }, { status: { $in: ['envoyée', 'acceptée', 'partiellement_acceptée', 'prête', 'récupérée'] } }] }).select('status createdAt updatedAt reception.receivedQty reception.at').lean(),
    ProductionOrder.find({ $or: [{ finishedAt: { $gte: since } }, { status: { $in: ['planifiée', 'en_cours', 'suspendue'] } }] }).select('status produced finishedAt').lean(),
    Order.find({ $or: [{ createdAt: { $gte: since } }, { status: { $in: ['en_attente', 'confirmée', 'prête', 'expédiée'] } }] }).select('status total paid createdAt updatedAt payments').lean(),
    FactoryProduct.find({ 'listing.status': 'en_attente' }).select('listing.submittedAt').lean(),
    User.find({ accountStatus: 'pending' }).select('createdAt').lean(),
    Commune.find().lean(),
    Zone.find({ isActive: true }).select('commune assignedPME').lean(),
    User.countDocuments({ createdAt: { $gte: since } }),
  ]);

  const delayOf = (commune) => communes.find((c) => norm(c.name) === norm(commune))?.settings?.normalDelayHours ?? DEFAULT_DELAY_HOURS;
  const overdue = (r) => OPEN_REPORT.includes(r.status) && now - new Date(r.createdAt).getTime() > delayOf(r.location?.commune) * HOUR;
  const inPeriod = (d) => d && new Date(d) >= since;
  const periodReports = reports.filter((r) => inPeriod(r.createdAt));
  const treated = periodReports.filter((r) => TREATED.includes(r.status));
  const resolution = treated.map((r) => (new Date(r.collectionDate || r.updatedAt) - new Date(r.createdAt)) / HOUR).filter((h) => h > 0);

  // Par commune : là où la chaîne bloque
  const names = new Map();
  [...communes.map((c) => c.name), ...reports.map((r) => r.location?.commune), ...zones.map((z) => z.commune)].filter(Boolean).forEach((n) => names.set(norm(n), names.get(norm(n)) ?? n));
  const byCommune = [...names.entries()].map(([key, name]) => {
    const own = reports.filter((r) => norm(r.location?.commune) === key);
    const ownPeriod = own.filter((r) => inPeriod(r.createdAt));
    const ownZones = zones.filter((z) => norm(z.commune) === key);
    return {
      commune: name,
      hasMairie: communes.some((c) => norm(c.name) === key),
      received: ownPeriod.length,
      treated: ownPeriod.filter((r) => TREATED.includes(r.status)).length,
      pending: own.filter((r) => OPEN_REPORT.includes(r.status)).length,
      overdue: own.filter(overdue).length,
      unassigned: own.filter((r) => r.status === 'reçu' && !r.assignedPME).length,
      zones: ownZones.length,
      zonesWithoutPme: ownZones.filter((z) => !z.assignedPME).length,
      delayHours: delayOf(name),
    };
  }).sort((a, b) => b.overdue - a.overdue || b.pending - a.pending);

  // Points de blocage : ce qui attend un acteur depuis trop longtemps
  const older = (d, hours) => now - new Date(d).getTime() > hours * HOUR;
  const blockers = [
    { key: 'reports', label: 'Signalements en retard de traitement', count: reports.filter(overdue).length, level: 'élevée' },
    { key: 'unassigned', label: 'Signalements sans PME (hors zone)', count: reports.filter((r) => r.status === 'reçu' && !r.assignedPME).length, level: 'élevée' },
    { key: 'deliveries', label: 'Livraisons à la ZTT non confirmées depuis 48 h', count: collections.filter((c) => c.status === 'livrée_ztt' && older(c.delivery?.declaredAt || c.updatedAt, 48)).length, level: 'moyenne' },
    { key: 'contested', label: 'Livraisons contestées par une ZTT', count: collections.filter((c) => c.status === 'contestée').length, level: 'moyenne' },
    { key: 'supply', label: 'Demandes d’usine sans réponse de la ZTT depuis 72 h', count: requests.filter((r) => r.status === 'envoyée' && older(r.createdAt, 72)).length, level: 'moyenne' },
    { key: 'orders', label: 'Commandes à confirmer depuis 24 h', count: orders.filter((o) => o.status === 'en_attente' && older(o.createdAt, 24)).length, level: 'moyenne' },
    { key: 'payments', label: 'Paiements déclarés à vérifier depuis 48 h', count: orders.reduce((n, o) => n + o.payments.filter((p) => p.state === 'déclaré' && older(p.at, 48)).length, 0), level: 'moyenne' },
    { key: 'listings', label: 'Annonces à valider', count: pendingListings.length, link: '/admin/marketplace', level: pendingListings.some((l) => older(l.listing?.submittedAt, 48)) ? 'élevée' : 'moyenne' },
    { key: 'partners', label: 'Comptes partenaires à valider', count: partnerRequests.length, link: '/admin/utilisateurs', level: partnerRequests.some((u) => older(u.createdAt, 72)) ? 'élevée' : 'moyenne' },
  ].filter((b) => b.count > 0);

  const delivered = orders.filter((o) => o.status === 'livrée' && inPeriod(o.updatedAt));
  return {
    period: { days, since },
    chain: {
      reports: { received: periodReports.length, treated: treated.length, pending: reports.filter((r) => OPEN_REPORT.includes(r.status)).length, overdue: reports.filter(overdue).length, avgResolutionHours: resolution.length ? Math.round(resolution.reduce((a, b) => a + b, 0) / resolution.length) : null },
      collections: { active: collections.filter((c) => ['en_route', 'sur_site', 'collecte_en_cours', 'collectée', 'en_transport'].includes(c.status)).length, collectedKg: sum(collections.filter((c) => inPeriod(c.createdAt)), (c) => c.collectedWeight), awaitingZtt: collections.filter((c) => c.status === 'livrée_ztt').length, contested: collections.filter((c) => c.status === 'contestée').length },
      ztt: { receivedKg: sum(entries, (e) => e.receivedWeight), entries: entries.length, toSort: entries.filter((e) => !e.sortingCompleted).length, availableKg: sum(lots, (l) => l.quantity) },
      factory: { openRequests: requests.filter((r) => ['envoyée', 'acceptée', 'partiellement_acceptée', 'prête', 'récupérée'].includes(r.status)).length, receivedKg: sum(requests.filter((r) => inPeriod(r.reception?.at)), (r) => r.reception?.receivedQty), producing: productions.filter((p) => ['planifiée', 'en_cours', 'suspendue'].includes(p.status)).length, producedUnits: sum(productions.filter((p) => p.status === 'terminée' && inPeriod(p.finishedAt)), (p) => p.produced) },
      sales: { placed: orders.filter((o) => inPeriod(o.createdAt)).length, open: orders.filter((o) => ['en_attente', 'confirmée', 'prête', 'expédiée'].includes(o.status)).length, deliveredRevenue: sum(delivered, (o) => o.total), collected: sum(orders.filter((o) => inPeriod(o.createdAt)), (o) => o.paid) },
    },
    accounts: { pending: partnerRequests.length, newUsers },
    byCommune,
    blockers,
  };
};

/* ---------- Journal d'audit global ---------- */

const SCOPES = {
  mairie: { commune: { $nin: [null, ''] }, pme: null, ztt: null, factory: null },
  pme: { pme: { $ne: null } },
  ztt: { ztt: { $ne: null } },
  factory: { factory: { $ne: null } },
  admin: { commune: { $in: [null, ''] }, pme: null, ztt: null, factory: null },
};

exports.getAudit = async (req) => {
  const { scope, search, from, to, action } = req.query;
  const limit = Math.min(Number(req.query.limit) || 100, 300);
  const filter = { ...(SCOPES[scope] ?? {}) };
  if (action) filter.action = new RegExp(`^${String(action).replace(/[^a-z_.]/gi, '')}`);
  if (from || to) filter.createdAt = { ...(from ? { $gte: new Date(from) } : {}), ...(to ? { $lte: new Date(`${to}T23:59:59`) } : {}) };
  if (search && String(search).trim()) {
    const pattern = new RegExp(String(search).trim().slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ userName: pattern }, { entityLabel: pattern }, { reason: pattern }, { commune: pattern }];
  }
  if (req.query.before) filter._id = { $lt: req.query.before };
  const entries = await AuditLog.find(filter)
    .populate('pme', 'name pmeInfo.businessName')
    .populate('ztt', 'name zttInfo.centerName')
    .populate('factory', 'name factoryInfo.factoryName')
    .populate('user', 'role')
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();
  const more = entries.length > limit;
  const items = entries.slice(0, limit).map((e) => ({
    ...e,
    scope: e.pme ? 'pme' : e.ztt ? 'ztt' : e.factory ? 'factory' : e.commune ? 'mairie' : 'admin',
    byAdmin: e.user?.role === 'admin',
    user: e.user?._id,
    organisation: e.pme?.pmeInfo?.businessName || e.pme?.name || e.ztt?.zttInfo?.centerName || e.ztt?.name || e.factory?.factoryInfo?.factoryName || e.factory?.name || (e.commune ? `Mairie de ${e.commune}` : 'CoVaDeS'),
  }));
  return { items, next: more ? items[items.length - 1]._id : null };
};

/* ---------- Communes ---------- */

exports.listCommunes = async () => {
  const [communes, mairies, zones, pmes, reports] = await Promise.all([
    Commune.find().sort({ name: 1 }).lean(),
    User.find({ role: 'mairie' }).select('name phone isActive lastLogin mairieInfo.commune mairieInfo.profile').lean(),
    Zone.find({ isActive: true }).select('commune assignedPME').lean(),
    User.find(principal('pme', { isActive: true, accountStatus: 'active' })).select('location.commune').lean(),
    CitizenReport.aggregate([{ $group: { _id: { $toLower: '$location.commune' }, total: { $sum: 1 }, open: { $sum: { $cond: [{ $in: ['$status', OPEN_REPORT] }, 1, 0] } } } }]),
  ]);
  return communes.map((c) => {
    const key = norm(c.name);
    const ownZones = zones.filter((z) => norm(z.commune) === key);
    const stats = reports.find((r) => r._id === key);
    return {
      ...c,
      mairieAccounts: mairies.filter((m) => norm(m.mairieInfo?.commune) === key).map((m) => ({ _id: m._id, name: m.name, phone: m.phone, isActive: m.isActive, lastLogin: m.lastLogin, profile: m.mairieInfo?.profile || 'admin_communal' })),
      zones: ownZones.length,
      zonesWithoutPme: ownZones.filter((z) => !z.assignedPME).length,
      pmes: new Set(ownZones.map((z) => String(z.assignedPME)).filter((id) => id !== 'null' && id !== 'undefined')).size || pmes.filter((p) => norm(p.location?.commune) === key).length,
      reports: stats?.total ?? 0,
      openReports: stats?.open ?? 0,
    };
  });
};

const COMMUNE_FIELDS = ['code', 'region', 'prefecture', 'address', 'phone', 'email', 'responsible', 'sanitationService'];
const SETTING_FIELDS = ['urgentDelayHours', 'normalDelayHours', 'uncollectedAlertDays', 'zttSaturationPercent'];

function applyCommune(doc, body) {
  COMMUNE_FIELDS.forEach((f) => body[f] !== undefined && doc.set(f, String(body[f]).trim()));
  SETTING_FIELDS.forEach((f) => {
    if (body.settings?.[f] === undefined) return;
    const value = Number(body.settings[f]);
    if (!Number.isFinite(value) || value < 1) throw httpError(400, 'Les délais et seuils doivent être des nombres positifs.');
    doc.set(`settings.${f}`, value);
  });
}

exports.createCommune = async (req, body = {}) => {
  const name = String(body.name ?? '').trim();
  if (name.length < 2) throw httpError(400, 'Indiquez le nom de la commune.');
  if (await Commune.exists({ name: communeMatch(name) })) throw httpError(409, 'Cette commune existe déjà.');
  const doc = new Commune({ name });
  applyCommune(doc, body);
  await doc.save();
  await adminAudit(req, { action: 'commune.create', entityType: 'commune', entityId: doc._id, entityLabel: name });
  return doc.toObject();
};

exports.updateCommune = async (req, id, body = {}) => {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, 'Commune introuvable.');
  const doc = await Commune.findById(id);
  if (!doc) throw httpError(404, 'Commune introuvable.');
  const before = doc.toObject();
  applyCommune(doc, body);
  await doc.save();
  await adminAudit(req, { action: 'commune.update', entityType: 'commune', entityId: doc._id, entityLabel: doc.name, before: { settings: before.settings }, after: { settings: doc.settings } });
  return doc.toObject();
};

/* ---------- Comptes ---------- */

// Comptes avec leur rattachement (agent d'une PME, d'une ZTT, d'une usine) pour que l'administration sache à qui elle parle
exports.listUsers = async (req) => {
  const { role, status, commune, search } = req.query;
  const filter = {};
  if (role) filter.role = role;
  if (status === 'pending') filter.accountStatus = 'pending';
  if (status === 'rejected') filter.accountStatus = 'rejected';
  if (status === 'suspended') filter.isActive = false;
  if (status === 'active') Object.assign(filter, { isActive: { $ne: false }, accountStatus: { $nin: ['pending', 'rejected'] } });
  if (commune) filter.$or = [{ 'location.commune': communeMatch(commune) }, { 'mairieInfo.commune': communeMatch(commune) }];
  if (search && String(search).trim()) {
    const pattern = new RegExp(String(search).trim().slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$and = [{ $or: [{ name: pattern }, { phone: pattern }, { email: pattern }, { 'pmeInfo.businessName': pattern }, { 'zttInfo.centerName': pattern }, { 'factoryInfo.factoryName': pattern }] }];
  }
  const users = await User.find(filter)
    .select('name phone email role isActive accountStatus isPhoneVerified lastLogin createdAt location.commune mairieInfo pmeInfo.businessName pmeInfo.site pmeInfo.profile zttInfo.centerName zttInfo.site zttInfo.profile factoryInfo.factoryName factoryInfo.site factoryInfo.profile validation')
    .populate('pmeInfo.site', 'name pmeInfo.businessName')
    .populate('zttInfo.site', 'name zttInfo.centerName')
    .populate('factoryInfo.site', 'name factoryInfo.factoryName')
    .sort({ createdAt: -1 })
    .limit(1000)
    .lean();
  return users.map((u) => {
    const info = u.role === 'pme' ? u.pmeInfo : u.role === 'ztt' ? u.zttInfo : u.role === 'factory' ? u.factoryInfo : null;
    const site = info?.site;
    const orgName = (o) => o?.pmeInfo?.businessName || o?.zttInfo?.centerName || o?.factoryInfo?.factoryName || o?.name;
    return {
      _id: u._id, name: u.name, phone: u.phone, email: u.email, role: u.role, isActive: u.isActive !== false, accountStatus: u.accountStatus || 'active',
      isPhoneVerified: u.isPhoneVerified, lastLogin: u.lastLogin, createdAt: u.createdAt, validation: u.validation,
      commune: u.mairieInfo?.commune || u.location?.commune || null,
      organisation: site ? orgName(site) : orgName(u) !== u.name ? orgName(u) : null,
      isAgent: Boolean(site),
      profile: u.mairieInfo?.profile || info?.profile || null,
      profileLabel: PROFILE_LABELS[u.role]?.[u.mairieInfo?.profile || info?.profile]?.label || null,
    };
  });
};

exports.setUserActive = async (req, id, isActive) => {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, 'Utilisateur introuvable.');
  if (String(id) === String(req.user._id)) throw httpError(400, 'Vous ne pouvez pas suspendre votre propre compte.');
  const user = await User.findById(id);
  if (!user) throw httpError(404, 'Utilisateur introuvable.');
  if (Boolean(isActive) === (user.isActive !== false)) return { _id: user._id, isActive: user.isActive !== false, agentsSuspended: 0 };
  user.isActive = Boolean(isActive);
  if (!user.isActive) user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  // Suspendre le compte principal d'une organisation suspend aussi ses agents
  let agents = 0;
  const field = SITE_FIELD[user.role];
  if (!user.isActive && field && !user.get(field)) {
    const res = await User.updateMany({ [field]: user._id, isActive: { $ne: false } }, { $set: { isActive: false }, $inc: { tokenVersion: 1 } });
    agents = res.modifiedCount;
  }
  await adminAudit(req, { action: user.isActive ? 'account.reactivate' : 'account.suspend', entityType: 'user', entityId: user._id, entityLabel: `${user.name} (${user.role})`, reason: req.body?.reason || undefined, after: agents ? { agentsSuspended: agents } : undefined });
  return { _id: user._id, isActive: user.isActive, agentsSuspended: agents };
};

exports.resetPassword = async (req, id, password) => {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, 'Utilisateur introuvable.');
  if (!password || password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) throw httpError(400, 'Le mot de passe doit contenir au moins 8 caractères, dont une lettre et un chiffre.');
  const user = await User.findById(id).select('+password');
  if (!user) throw httpError(404, 'Utilisateur introuvable.');
  if (user.role === 'admin' && String(user._id) !== String(req.user._id)) throw httpError(403, 'Le mot de passe d’un autre administrateur ne se réinitialise pas ici.');
  user.password = password;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  await adminAudit(req, { action: 'account.password_reset', entityType: 'user', entityId: user._id, entityLabel: `${user.name} (${user.role})` });
  return { _id: user._id };
};
