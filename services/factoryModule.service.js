const mongoose = require('mongoose');
const User = require('../models/User.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const SupplyRequest = require('../models/SupplyRequest.model');
const RawMaterialLot = require('../models/RawMaterialLot.model');
const ProductionOrder = require('../models/ProductionOrder.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const Order = require('../models/Order.model');
const StockMovement = require('../models/StockMovement.model');
const AuditLog = require('../models/AuditLog.model');
const CitizenReport = require('../models/CitizenReport.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const { PROFILES } = require('../config/factoryPermissions');
const { createNotification } = require('../utils/notifications');
const { httpError } = require('../utils/httpError');
const cloudinary = require('../config/cloudinary');
const fs = require('fs');

const DAY = 24 * 3600 * 1000;
const MATERIALS = ['plastique', 'papier', 'métal', 'verre', 'organique', 'électronique', 'textile', 'autre'];
const OPEN_REQUESTS = ['envoyée', 'acceptée', 'partiellement_acceptée', 'prête', 'récupérée'];

const round = (n) => Math.round(Number(n) * 10) / 10;

function assertId(id, label) {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, `${label} introuvable.`);
}

function siteId(req) {
  return new mongoose.Types.ObjectId(String(req.factory.id));
}

async function audit(req, data) {
  await AuditLog.create({ factory: req.factory.id, user: req.user._id, userName: req.user.name, ...data });
}

async function movement(req, data) {
  await StockMovement.create({ factory: req.factory.id, by: req.user._id, byName: req.user.name, ...data });
}

// Une machine déclarée qui n'est pas en service bloque le démarrage d'une production (nom libre accepté sinon)
async function assertMachineReady(req, name) {
  if (!name) return;
  const FactoryMachine = require('../models/FactoryMachine.model');
  const escaped = String(name).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const machine = await FactoryMachine.findOne({ factory: req.factory.id, name: new RegExp(`^${escaped}$`, 'i') }).lean();
  if (machine && machine.status !== 'en_service') {
    const state = { en_maintenance: 'en maintenance', en_panne: 'en panne', hors_service: 'hors service' }[machine.status];
    throw httpError(409, `La machine « ${machine.name} » est ${state}${machine.statusReason ? ` (${machine.statusReason})` : ''}. Changez de machine ou remettez-la en service.`, 'MACHINE_UNAVAILABLE');
  }
}

async function siteOf(req) {
  const site = await User.findById(req.factory.id).select('-password').lean();
  if (!site || site.role !== 'factory') throw httpError(404, 'Usine introuvable.');
  return site;
}

function zttName(ztt) {
  return ztt?.zttInfo?.centerName || ztt?.name || 'ZTT';
}

/* ---------- Contexte, profil, matières recherchées et utilisateurs ---------- */

exports.getContext = async (req) => {
  const [site, ztts] = await Promise.all([
    siteOf(req),
    User.find({ role: 'ztt', isActive: { $ne: false }, 'zttInfo.site': { $exists: false } }).select('name phone zttInfo.centerName zttInfo.address location').lean(),
  ]);
  return {
    site,
    profile: req.factory.profile,
    profileLabel: PROFILES[req.factory.profile]?.label,
    permissions: req.factory.permissions,
    profiles: Object.entries(PROFILES).map(([value, p]) => ({ value, label: p.label, permissions: p.permissions })),
    ztts,
  };
};

const SITE_FIELDS = ['factoryName', 'legalName', 'description', 'industryType', 'address', 'region', 'prefecture', 'commune', 'quartier', 'phone', 'email', 'responsible', 'storageCapacityKg', 'productionCapacity', 'rccm', 'nif', 'billingInfo', 'pickupAddress', 'orangeMoney', 'mtnMomo', 'lowStockKg', 'materialsAccepted'];

exports.updateSite = async (req, body) => {
  const site = await User.findById(req.factory.id);
  if (!site) throw httpError(404, 'Usine introuvable.');
  const changes = Object.fromEntries(SITE_FIELDS.filter((f) => body[f] !== undefined).map((f) => [f, body[f]]));
  if (changes.factoryName !== undefined && !String(changes.factoryName).trim()) throw httpError(400, 'Le nom de l’usine est obligatoire.');
  Object.entries(changes).forEach(([key, value]) => site.set(`factoryInfo.${key}`, value));
  if (body.location?.coordinates?.length === 2) site.set('location.coordinates', body.location.coordinates.map(Number));
  await site.save();
  await audit(req, { action: 'site.update', entityType: 'site', entityId: site._id, entityLabel: site.factoryInfo?.factoryName, after: changes });
  return exports.getContext(req);
};

exports.saveWanted = async (req, list) => {
  if (!Array.isArray(list)) throw httpError(400, 'Liste de matières invalide.');
  const wanted = list.map((w) => {
    if (!MATERIALS.includes(w.category)) throw httpError(400, 'Catégorie de matière inconnue.');
    if (w.minQty != null && w.maxQty != null && Number(w.minQty) > Number(w.maxQty)) throw httpError(400, 'La quantité minimale dépasse la quantité maximale.');
    return {
      name: String(w.name || w.category).trim(),
      category: w.category,
      subCategory: w.subCategory?.trim() || undefined,
      quantityWanted: Number(w.quantityWanted) || undefined,
      unit: w.unit || 'kg',
      quality: w.quality || undefined,
      cleanliness: w.cleanliness || undefined,
      minQty: Number(w.minQty) || undefined,
      maxQty: Number(w.maxQty) || undefined,
      frequency: w.frequency || undefined,
      priceProposed: Number(w.priceProposed) || undefined,
      requirements: w.requirements || undefined,
      active: w.active !== false,
    };
  });
  const site = await User.findById(req.factory.id);
  site.set('factoryInfo.wanted', wanted);
  site.set('factoryInfo.materialsAccepted', [...new Set(wanted.filter((w) => w.active).map((w) => w.category))]);
  await site.save();
  await audit(req, { action: 'wanted.update', entityType: 'site', entityId: site._id, entityLabel: 'Matières recherchées', after: { count: wanted.length } });
  return wanted;
};

exports.listUsers = async (req) => {
  const users = await User.find({ role: 'factory', $or: [{ _id: req.factory.id }, { 'factoryInfo.site': req.factory.id }] }).select('name phone email factoryInfo.profile isActive lastLogin createdAt').sort({ createdAt: 1 }).lean();
  return users.map((u) => ({ ...u, profile: String(u._id) === String(req.factory.id) ? 'admin_usine' : u.factoryInfo?.profile || 'lecteur', isOwner: String(u._id) === String(req.factory.id) }));
};

exports.createUser = async (req, { name, phone, password, profile, email }) => {
  if (!name?.trim()) throw httpError(400, 'Le nom est obligatoire.');
  if (!/^\+224\d{9}$/.test(String(phone ?? '').trim())) throw httpError(400, 'Le numéro doit être au format +224 suivi de 9 chiffres.');
  if (!PROFILES[profile]) throw httpError(400, 'Profil inconnu.');
  if (!password || password.length < 8) throw httpError(400, 'Le mot de passe doit contenir au moins 8 caractères.');
  if (await User.exists({ phone: phone.trim() })) throw httpError(409, 'Un compte existe déjà avec ce numéro.');
  const site = await siteOf(req);
  await User.create({
    name: name.trim(),
    phone: phone.trim(),
    email: email?.trim() || undefined,
    password,
    role: 'factory',
    isPhoneVerified: true,
    accountStatus: 'active',
    location: site.location ?? { type: 'Point', coordinates: [0, 0] },
    factoryInfo: { site: site._id, profile, createdBy: req.user._id, factoryName: site.factoryInfo?.factoryName },
  });
  await audit(req, { action: 'user.create', entityType: 'user', entityLabel: name.trim(), after: { profile } });
  return exports.listUsers(req);
};

exports.updateUser = async (req, id, { profile, isActive }) => {
  assertId(id, 'Utilisateur');
  if (String(id) === String(req.user._id)) throw httpError(400, 'Vous ne pouvez pas modifier votre propre profil ou statut.');
  if (String(id) === String(req.factory.id)) throw httpError(400, 'Le compte principal de l’usine ne peut pas être modifié.');
  const user = await User.findOne({ _id: id, role: 'factory', 'factoryInfo.site': req.factory.id });
  if (!user) throw httpError(404, 'Utilisateur introuvable dans votre usine.');
  if (profile !== undefined) {
    if (!PROFILES[profile]) throw httpError(400, 'Profil inconnu.');
    user.set('factoryInfo.profile', profile);
  }
  if (isActive !== undefined) {
    if (user.isActive && !isActive) user.tokenVersion = (user.tokenVersion || 0) + 1;
    user.isActive = Boolean(isActive);
  }
  await user.save();
  await audit(req, { action: 'user.update', entityType: 'user', entityId: user._id, entityLabel: user.name, after: { profile, isActive } });
  return exports.listUsers(req);
};

exports.getAudit = async (req) => AuditLog.find({ factory: req.factory.id }).sort({ createdAt: -1 }).limit(300).lean();
exports.listMovements = async (req) => StockMovement.find({ factory: req.factory.id }).sort({ createdAt: -1 }).limit(300).lean();

/* ---------- Approvisionnement auprès des ZTT ---------- */

exports.listZttMaterials = async (req) => {
  const site = await siteOf(req);
  const wanted = (site.factoryInfo?.wanted ?? []).filter((w) => w.active !== false);
  const query = { status: 'disponible' };
  if (req.query.material) query.material = req.query.material;
  if (req.query.quality) query.quality = req.query.quality;
  if (req.query.ztt && mongoose.isValidObjectId(req.query.ztt)) query.ztt = req.query.ztt;
  if (Number(req.query.minQty) > 0) query.quantity = { $gte: Number(req.query.minQty) };
  const lots = await MaterialAvailable.find(query).populate('ztt', 'name phone zttInfo.centerName zttInfo.address zttInfo.prices location').sort({ createdAt: -1 }).limit(300).lean();
  return lots.map((lot) => ({
    ...lot,
    lotRef: lot.lotRef || `L-${String(lot._id).slice(-6).toUpperCase()}`,
    pricePerKg: lot.pricePerUnit || lot.ztt?.zttInfo?.prices?.[lot.material] || null,
    matchesWanted: wanted.some((w) => w.category === lot.material && (!w.subCategory || w.subCategory === lot.subCategory) && (!w.minQty || lot.quantity >= w.minQty)),
  }));
};

const REQUEST_POPULATE = [
  { path: 'ztt', select: 'name phone zttInfo.centerName zttInfo.address' },
  { path: 'lot', select: 'lotRef material subCategory quality quantity status reservedBy exit storageArea' },
];

exports.listRequests = async (req) => SupplyRequest.find({ factory: req.factory.id }).populate(REQUEST_POPULATE).sort({ updatedAt: -1 }).limit(300).lean();

async function loadRequest(req, id) {
  assertId(id, 'Demande');
  const request = await SupplyRequest.findOne({ _id: id, factory: req.factory.id });
  if (!request) throw httpError(404, 'Demande introuvable.');
  return request;
}

// Une demande est toujours liée à une matière et à une ZTT (RG-U03)
exports.createRequest = async (req, lotId, body) => {
  assertId(lotId, 'Lot');
  const lot = await MaterialAvailable.findById(lotId);
  if (!lot) throw httpError(404, 'Lot introuvable.');
  if (lot.status !== 'disponible') throw httpError(400, 'Ce lot n’est plus disponible.');
  const quantity = Number(body.quantity) > 0 ? Math.min(Number(body.quantity), lot.quantity) : lot.quantity;

  const request = new SupplyRequest({
    factory: req.factory.id,
    ztt: lot.ztt,
    lot: lot._id,
    material: lot.material,
    subCategory: lot.subCategory,
    quantityRequested: quantity,
    qualityRequirement: body.qualityRequirement,
    priceProposed: Number(body.priceProposed) || undefined,
    note: body.note,
    history: [{ status: 'envoyée', action: 'Demande envoyée', detail: `${quantity} kg`, by: req.user.name }],
  });
  await request.save();

  lot.status = 'demandé';
  lot.request = { factory: req.factory.id, quantity, note: [body.note, body.priceProposed ? `Prix proposé : ${body.priceProposed} GNF/kg` : null].filter(Boolean).join(' · ') || undefined, requestedAt: new Date() };
  await lot.save();

  await createNotification(lot.ztt, 'material_request', 'Demande de matière', `${request.ref} : une usine demande ${quantity} kg du lot ${lot.lotRef || ''}.`, { type: 'material', id: lot._id }, 'high', '/ztt/sorties');
  await audit(req, { action: 'supply.create', entityType: 'supply', entityId: request._id, entityLabel: request.ref, after: { quantity, lot: lot.lotRef } });
  return SupplyRequest.findById(request._id).populate(REQUEST_POPULATE).lean();
};

const TRANSPORTS = ['camion', 'tricycle', 'utilitaire', 'prestataire'];

exports.requestAction = async (req, id, body) => {
  const request = await loadRequest(req, id);
  switch (body.action) {
    case 'cancel': {
      if (request.status !== 'envoyée') throw httpError(400, 'Seule une demande en attente de réponse peut être annulée par l’usine.');
      const lot = await MaterialAvailable.findById(request.lot);
      if (lot && lot.status === 'demandé') {
        lot.status = 'disponible';
        lot.request = undefined;
        await lot.save();
      }
      request.status = 'annulée';
      request.history.push({ status: 'annulée', action: 'Demande annulée par l’usine', detail: body.reason, by: req.user.name });
      await createNotification(request.ztt, 'material_request', 'Demande annulée', `${request.ref} a été annulée par l’usine.`, null, 'low');
      break;
    }
    case 'pickup': {
      if (!['acceptée', 'partiellement_acceptée', 'prête'].includes(request.status)) throw httpError(400, 'L’enlèvement se planifie une fois la demande acceptée par la ZTT.');
      if (!body.plannedAt) throw httpError(400, 'Indiquez la date et l’heure de l’enlèvement.');
      if (!TRANSPORTS.includes(body.transport)) throw httpError(400, 'Choisissez le moyen de transport.');
      if (!String(body.driver ?? '').trim()) throw httpError(400, 'Indiquez le chauffeur.');
      request.pickup = {
        plannedAt: new Date(body.plannedAt),
        transport: body.transport,
        driver: body.driver.trim(),
        driverPhone: body.driverPhone,
        vehicle: body.vehicle,
        slipRef: request.pickup?.slipRef || `BR-${String(request._id).slice(-6).toUpperCase()}`,
      };
      request.history.push({ status: request.status, action: 'Enlèvement planifié', detail: `${new Date(body.plannedAt).toLocaleString('fr-FR')} · ${body.transport} · ${body.driver}`, by: req.user.name });
      await createNotification(request.ztt, 'material_request', 'Enlèvement planifié', `${request.ref} : passage prévu le ${new Date(body.plannedAt).toLocaleString('fr-FR')} (${body.driver}).`, null, 'medium', '/ztt/sorties');
      break;
    }
    default:
      throw httpError(400, 'Action inconnue.');
  }
  await request.save();
  await audit(req, { action: `supply.${body.action}`, entityType: 'supply', entityId: request._id, entityLabel: request.ref });
  return SupplyRequest.findById(request._id).populate(REQUEST_POPULATE).lean();
};

// Appelé par le module ZTT : la demande de l'usine suit les décisions de la ZTT
exports.syncFromZtt = async (lot, action, { quantity, reason, by, exitWeight } = {}) => {
  const request = await SupplyRequest.findOne({ lot: lot._id, status: { $in: OPEN_REQUESTS } }).sort({ createdAt: -1 });
  if (!request) return;
  const map = {
    accept: ['acceptée', 'Demande acceptée par la ZTT'],
    propose: ['partiellement_acceptée', `La ZTT propose ${quantity} kg`],
    refuse: ['refusée', 'Demande refusée par la ZTT'],
    ready: ['prête', 'Lot prêt à enlever'],
    release: ['annulée', 'Réservation annulée par la ZTT'],
    exit: ['récupérée', 'Sortie validée par la ZTT'],
  };
  const [status, label] = map[action] ?? [];
  if (!status) return;
  request.status = status;
  if (['accept', 'propose'].includes(action)) request.quantityAccepted = quantity;
  if (reason) request.answer = reason;
  if (action === 'exit') request.reception = { ...(request.reception?.toObject?.() ?? {}), shippedQty: exitWeight };
  request.history.push({ status, action: label, detail: [reason, exitWeight ? `${exitWeight} kg pesés à la sortie` : null].filter(Boolean).join(' · ') || undefined, by });
  await request.save();
};

/* ---------- Réception et contrôle à l'usine ---------- */

const DECISIONS = ['acceptée', 'acceptée_réserve', 'quarantaine', 'refusée'];
const CHECKS = ['cleanliness', 'conformity', 'humidity', 'foreignMatter', 'contamination', 'overall'];

exports.receive = async (req, id, body) => {
  const request = await loadRequest(req, id);
  if (request.status !== 'récupérée') throw httpError(400, 'La ZTT doit d’abord valider la sortie de ce lot.');
  if (!DECISIONS.includes(body.decision)) throw httpError(400, 'Choisissez une décision.');
  const received = Number(body.receivedQty);
  if (body.decision !== 'refusée' && !(received > 0)) throw httpError(400, 'Indiquez la quantité réellement reçue.');
  const checks = Object.fromEntries(CHECKS.map((c) => [c, body.checks?.[c] !== false]));
  const note = String(body.note ?? '').trim();
  const problem = body.decision !== 'acceptée' || Object.values(checks).some((v) => !v);
  if (problem && note.length < 3) throw httpError(400, 'Décrivez le problème constaté : la ZTT en sera informée.');

  const lot = await MaterialAvailable.findById(request.lot);
  let rawLot = null;
  if (body.decision !== 'refusée') {
    rawLot = new RawMaterialLot({
      factory: req.factory.id,
      material: request.material,
      subCategory: request.subCategory,
      quality: lot?.quality,
      available: round(received),
      blocked: body.decision === 'quarantaine',
      blockedReason: body.decision === 'quarantaine' ? note : undefined,
      location: body.location,
      sourceZtt: request.ztt,
      sourceLot: request.lot,
      supplyRequest: request._id,
    });
    await rawLot.save();
    await movement(req, { type: 'réception', rawLot: rawLot._id, ref: rawLot.ref, material: rawLot.material, quantity: rawLot.available, after: rawLot.available, reason: `${request.ref} · ${body.decision.replace('_', ' ')}` });
  }

  request.reception = {
    shippedQty: request.reception?.shippedQty,
    receivedQty: body.decision === 'refusée' ? 0 : round(received),
    checks,
    decision: body.decision,
    note: note || undefined,
    by: req.user.name,
    at: new Date(),
    rawLot: rawLot?._id,
  };
  request.status = 'clôturée';
  request.history.push({ status: 'clôturée', action: { acceptée: 'Réception acceptée', acceptée_réserve: 'Acceptée avec réserve', quarantaine: 'Mise en quarantaine', refusée: 'Livraison refusée' }[body.decision], detail: note || `${received} kg reçus`, by: req.user.name });
  await request.save();

  // La ZTT voit que la matière est arrivée ; le signalement d'origine est tracé jusqu'à l'usine
  if (lot) {
    lot.status = 'récupéré';
    lot.set('exit.factoryConfirmedAt', new Date());
    lot.recoveredBy = { factory: req.factory.id, recoveredDate: lot.recoveredBy?.recoveredDate || new Date() };
    await lot.save();
    const entry = await ZTTEntry.findById(lot.zttEntry).select('report').lean();
    if (entry?.report) await CitizenReport.updateOne({ _id: entry.report }, { status: 'récupéré_usine', factoryRecovery: { factory: req.factory.id, material: lot._id, recoveredDate: new Date() } });
  }

  const shipped = request.reception.shippedQty;
  const gap = shipped && body.decision !== 'refusée' ? round(received - shipped) : 0;
  if (problem || Math.abs(gap) > 0.5) {
    await createNotification(request.ztt, 'system_alert', body.decision === 'refusée' ? 'Livraison refusée par l’usine' : 'Remarque de l’usine sur une livraison', `${request.ref} : ${note || ''}${gap ? ` Écart de ${gap > 0 ? '+' : ''}${gap} kg (expédié ${shipped} kg).` : ''}`.trim(), null, 'high', '/ztt/sorties');
  }
  await audit(req, { action: `reception.${body.decision}`, entityType: 'supply', entityId: request._id, entityLabel: request.ref, after: { received, shipped, decision: body.decision }, reason: note || undefined });
  return SupplyRequest.findById(request._id).populate(REQUEST_POPULATE).lean();
};

/* ---------- Stock de matières premières ---------- */

exports.getStock = async (req) => {
  const site = await siteOf(req);
  const lots = await RawMaterialLot.find({ factory: req.factory.id, $or: [{ available: { $gt: 0 } }, { reserved: { $gt: 0 } }, { updatedAt: { $gte: new Date(Date.now() - 30 * DAY) } }] })
    .populate('sourceZtt', 'name zttInfo.centerName')
    .populate('supplyRequest', 'ref')
    .sort({ receivedAt: -1 })
    .lean();
  const threshold = site.factoryInfo?.lowStockKg ?? 100;
  const summary = MATERIALS.map((material) => {
    const own = lots.filter((l) => l.material === material);
    const sum = (fn) => round(own.reduce((s, l) => s + fn(l), 0));
    return {
      material,
      available: sum((l) => (l.blocked ? 0 : l.available)),
      reserved: sum((l) => l.reserved),
      blocked: sum((l) => (l.blocked ? l.available : 0)),
      consumed: sum((l) => l.consumed),
    };
  }).filter((m) => m.available || m.reserved || m.blocked || m.consumed);
  return { lots, summary, threshold };
};

async function loadRawLot(req, id) {
  assertId(id, 'Lot');
  const lot = await RawMaterialLot.findOne({ _id: id, factory: req.factory.id });
  if (!lot) throw httpError(404, 'Lot introuvable dans votre stock.');
  return lot;
}

exports.lotAction = async (req, id, body) => {
  const lot = await loadRawLot(req, id);
  const reason = String(body.reason ?? '').trim();
  const before = lot.available;
  switch (body.action) {
    case 'block':
      if (lot.blocked) throw httpError(400, 'Ce lot est déjà en quarantaine.');
      if (reason.length < 3) throw httpError(400, 'Indiquez le motif de la quarantaine.');
      lot.blocked = true;
      lot.blockedReason = reason;
      await movement(req, { type: 'blocage', rawLot: lot._id, ref: lot.ref, material: lot.material, quantity: lot.available, reason });
      break;
    case 'unblock':
      if (!lot.blocked) throw httpError(400, 'Ce lot n’est pas en quarantaine.');
      lot.blocked = false;
      lot.blockedReason = undefined;
      await movement(req, { type: 'déblocage', rawLot: lot._id, ref: lot.ref, material: lot.material, quantity: lot.available, reason: reason || 'Nouvelle vérification conforme' });
      break;
    case 'correct':
    case 'loss': {
      // Toute correction a un motif et conserve l'ancienne et la nouvelle valeur (RG-U14)
      if (reason.length < 3) throw httpError(400, 'Le motif est obligatoire.');
      const after = body.action === 'loss' ? before - Number(body.quantity) : Number(body.quantity);
      if (!(after >= 0) || (body.action === 'loss' && !(Number(body.quantity) > 0))) throw httpError(400, 'Quantité invalide.');
      lot.available = round(after);
      await movement(req, { type: body.action === 'loss' ? 'perte' : 'correction', rawLot: lot._id, ref: lot.ref, material: lot.material, quantity: round(after - before), before, after: lot.available, reason });
      break;
    }
    case 'move':
      if (!String(body.location ?? '').trim()) throw httpError(400, 'Indiquez l’emplacement.');
      lot.location = body.location.trim();
      break;
    default:
      throw httpError(400, 'Action inconnue.');
  }
  await lot.save();
  await audit(req, { action: `raw_lot.${body.action}`, entityType: 'raw_lot', entityId: lot._id, entityLabel: lot.ref, before: { available: before }, after: { available: lot.available, blocked: lot.blocked }, reason: reason || undefined });
  return RawMaterialLot.findById(lot._id).populate('sourceZtt', 'name zttInfo.centerName').lean();
};

/* ---------- Produits finis ---------- */

const PRODUCT_FIELDS = ['name', 'description', 'category', 'unit', 'dimensions', 'weightKg', 'price', 'materials'];
// Changer ce que l'acheteur voit (nom, description, photos, catégorie, matières) renvoie l'annonce en validation
const LISTING_FIELDS = ['name', 'description', 'category', 'materials', 'dimensions', 'unit'];
const MAX_IMAGES = 5;

async function notifyAdmins(title, message, productId) {
  const admins = await User.find({ role: 'admin', isActive: true }).select('_id').lean();
  await Promise.all(admins.map((a) => createNotification(a._id, 'listing_review', title, message, { type: 'product', id: productId }, 'medium', '/admin/marketplace')));
}

function submitListing(product) {
  product.listing = { status: 'en_attente', submittedAt: new Date() };
  product.isPublished = false;
}

function presentProduct(p) {
  const status = p.isAvailable === false ? 'retiré' : p.stock > 0 ? 'disponible' : p.pendingQc > 0 ? 'en_attente_controle' : p.quantityProduced > 0 ? 'épuisé' : 'en_production';
  return { ...p, ref: p.ref || `PF-${String(p._id).slice(-6).toUpperCase()}`, status };
}

exports.listProducts = async (req) => {
  const products = await FactoryProduct.find({ factory: req.factory.id }).sort({ createdAt: -1 }).lean();
  return products.map(presentProduct);
};

exports.createProduct = async (req, body) => {
  if (!String(body.name ?? '').trim()) throw httpError(400, 'Le nom du produit est obligatoire.');
  if (!(Number(body.price) >= 0)) throw httpError(400, 'Le prix doit être un nombre positif.');
  const data = Object.fromEntries(PRODUCT_FIELDS.filter((f) => body[f] !== undefined).map((f) => [f, body[f]]));
  const product = new FactoryProduct({ ...data, factory: req.factory.id, currency: 'GNF', stock: 0, category: data.category || 'autre', isPublished: false });
  product.ref = `PF-${String(product._id).slice(-6).toUpperCase()}`;
  await product.save();
  await audit(req, { action: 'product.create', entityType: 'product', entityId: product._id, entityLabel: product.name });
  return presentProduct(product.toObject());
};

exports.updateProduct = async (req, id, body) => {
  assertId(id, 'Produit');
  const product = await FactoryProduct.findOne({ _id: id, factory: req.factory.id });
  if (!product) throw httpError(404, 'Produit introuvable.');
  // Le stock ne se modifie jamais à la main : il vient de la production validée par la qualité
  const visibleChange = LISTING_FIELDS.some((f) => body[f] !== undefined && JSON.stringify(body[f]) !== JSON.stringify(product[f]));
  PRODUCT_FIELDS.filter((f) => body[f] !== undefined).forEach((f) => product.set(f, body[f]));
  // Photos : on ne peut ici qu'en retirer ou les réordonner (l'ajout passe par l'envoi de fichiers)
  if (Array.isArray(body.images)) {
    if (body.images.some((url) => !product.images.includes(url))) throw httpError(400, 'Photo inconnue.');
    product.images = body.images;
  }
  if (body.isAvailable !== undefined) product.isAvailable = Boolean(body.isAvailable);
  const listing = product.listing?.status || 'brouillon';
  let submitted = false;
  if (body.isPublished === true) {
    if (!(product.stock > 0)) throw httpError(400, 'Un produit ne peut être proposé à la vente que s’il a un stock validé disponible.');
    if (!product.images?.length) throw httpError(400, 'Ajoutez au moins une photo du produit avant de demander la publication.');
    if (listing === 'suspendue') throw httpError(400, 'Annonce suspendue par CoVaDeS : contactez l’administration.');
    if (!['en_attente', 'publiée'].includes(listing)) {
      submitListing(product);
      submitted = true;
    }
  } else if (body.isPublished === false) {
    product.isPublished = false;
    if (listing !== 'suspendue') product.listing = { status: 'brouillon' };
  } else if (visibleChange && listing === 'publiée') {
    // Une annonce publiée modifiée repasse en validation avant d'être à nouveau visible
    submitListing(product);
    submitted = true;
  }
  await product.save();
  if (submitted) await notifyAdmins('Annonce à valider', `${product.name} : demande de publication sur la marketplace.`, product._id);
  await audit(req, { action: 'product.update', entityType: 'product', entityId: product._id, entityLabel: product.name, after: body });
  return presentProduct(product.toObject());
};

exports.addProductImages = async (req, id, files = []) => {
  assertId(id, 'Produit');
  try {
    const product = await FactoryProduct.findOne({ _id: id, factory: req.factory.id });
    if (!product) throw httpError(404, 'Produit introuvable.');
    if (!files.length) throw httpError(400, 'Ajoutez au moins une photo.');
    if ((product.images?.length ?? 0) + files.length > MAX_IMAGES) throw httpError(400, `${MAX_IMAGES} photos au plus par produit.`);
    const urls = [];
    for (const file of files) {
      const result = await cloudinary.uploader.upload(file.path, { folder: 'covades/products', resource_type: 'image' }).catch(() => {
        throw httpError(502, 'Les photos n’ont pas pu être enregistrées. Réessayez.', 'PHOTO_UPLOAD_FAILED');
      });
      urls.push(result.secure_url);
    }
    product.images = [...(product.images ?? []), ...urls];
    // Nouvelle photo sur une annonce publiée : elle repasse en validation
    const resubmit = product.listing?.status === 'publiée';
    if (resubmit) submitListing(product);
    await product.save();
    if (resubmit) await notifyAdmins('Annonce à valider', `${product.name} : nouvelles photos.`, product._id);
    await audit(req, { action: 'product.images', entityType: 'product', entityId: product._id, entityLabel: product.name, after: { added: urls.length } });
    return presentProduct(product.toObject());
  } finally {
    await Promise.all(files.map((file) => fs.promises.unlink(file.path).catch(() => {})));
  }
};

/* ---------- Ordres de production ---------- */

const ORDER_POPULATE = [
  { path: 'product', select: 'name ref unit weightKg category' },
  { path: 'materials.lot', select: 'ref material subCategory available reserved blocked sourceZtt', populate: { path: 'sourceZtt', select: 'zttInfo.centerName name' } },
];

exports.listOrders = async (req) => ProductionOrder.find({ factory: req.factory.id }).populate(ORDER_POPULATE).sort({ createdAt: -1 }).limit(300).lean();

async function loadOrder(req, id) {
  assertId(id, 'Ordre');
  const order = await ProductionOrder.findOne({ _id: id, factory: req.factory.id });
  if (!order) throw httpError(404, 'Ordre de production introuvable.');
  return order;
}

exports.createOrder = async (req, body) => {
  assertId(body.productId, 'Produit');
  const product = await FactoryProduct.findOne({ _id: body.productId, factory: req.factory.id });
  if (!product) throw httpError(404, 'Produit introuvable.');
  if (!(Number(body.quantityPlanned) > 0)) throw httpError(400, 'Indiquez la quantité à produire.');
  const materials = (body.materials ?? []).filter((m) => Number(m.plannedQty) > 0);
  if (!materials.length) throw httpError(400, 'Indiquez au moins une matière à consommer.');
  const ids = materials.map((m) => m.lot);
  if (ids.some((x) => !mongoose.isValidObjectId(x))) throw httpError(400, 'Lot de matière invalide.');
  const lots = await RawMaterialLot.find({ _id: { $in: ids }, factory: req.factory.id }).lean();
  if (lots.length !== new Set(ids.map(String)).size) throw httpError(400, 'Certains lots n’appartiennent pas à votre stock.');

  const order = new ProductionOrder({
    factory: req.factory.id,
    product: product._id,
    quantityPlanned: Number(body.quantityPlanned),
    materials: materials.map((m) => ({ lot: m.lot, plannedQty: round(m.plannedQty) })),
    team: body.team,
    machine: body.machine,
    plannedStart: body.plannedStart || undefined,
    plannedEnd: body.plannedEnd || undefined,
    status: body.draft ? 'brouillon' : 'à_planifier',
    history: [{ status: body.draft ? 'brouillon' : 'à_planifier', action: 'Ordre créé', by: req.user.name }],
  });
  await order.save();
  await audit(req, { action: 'production.create', entityType: 'production', entityId: order._id, entityLabel: order.ref, after: { product: product.name, quantity: order.quantityPlanned } });
  return ProductionOrder.findById(order._id).populate(ORDER_POPULATE).lean();
};

async function releaseReservations(req, order) {
  for (const m of order.materials) {
    if (!(m.reservedQty > 0)) continue;
    const lot = await RawMaterialLot.findById(m.lot);
    if (lot) {
      lot.reserved = round(lot.reserved - m.reservedQty);
      lot.available = round(lot.available + m.reservedQty);
      await lot.save();
      await movement(req, { type: 'libération', rawLot: lot._id, ref: lot.ref, material: lot.material, quantity: m.reservedQty, reason: `${order.ref} annulé` });
    }
    m.reservedQty = 0;
  }
}

exports.orderAction = async (req, id, body) => {
  const order = await loadOrder(req, id);
  const has = (p) => req.factory.permissions.includes(p);
  const reason = String(body.reason ?? '').trim();
  const push = (status, action, detail) => order.history.push({ status, action, detail, by: req.user.name });

  switch (body.action) {
    case 'plan': {
      if (!has('production.manage')) throw httpError(403, 'Votre profil ne permet pas cette action.');
      if (!['brouillon', 'à_planifier'].includes(order.status)) throw httpError(400, 'Cet ordre est déjà planifié.');
      if (body.plannedStart) order.plannedStart = body.plannedStart;
      if (body.plannedEnd) order.plannedEnd = body.plannedEnd;
      // Les matières sont réservées pour la production : elles ne sont plus disponibles ailleurs
      const lots = await RawMaterialLot.find({ _id: { $in: order.materials.map((m) => m.lot) } });
      for (const m of order.materials) {
        const lot = lots.find((l) => String(l._id) === String(m.lot));
        if (!lot || lot.blocked) throw httpError(400, `Le lot ${lot?.ref ?? ''} est en quarantaine ou introuvable.`);
        if (lot.available < m.plannedQty) throw httpError(400, `Stock insuffisant dans le lot ${lot.ref} : ${lot.available} kg disponibles pour ${m.plannedQty} kg prévus.`);
      }
      for (const m of order.materials) {
        const lot = lots.find((l) => String(l._id) === String(m.lot));
        lot.available = round(lot.available - m.plannedQty);
        lot.reserved = round(lot.reserved + m.plannedQty);
        await lot.save();
        m.reservedQty = m.plannedQty;
        await movement(req, { type: 'réservation', rawLot: lot._id, ref: lot.ref, material: lot.material, quantity: m.plannedQty, reason: `Réservé pour ${order.ref}` });
      }
      order.status = 'planifiée';
      push('planifiée', 'Matières réservées et ordre planifié');
      break;
    }
    case 'start':
      if (!has('production.record')) throw httpError(403, 'Votre profil ne permet pas cette action.');
      if (order.status !== 'planifiée') throw httpError(400, 'Seul un ordre planifié peut démarrer.');
      await assertMachineReady(req, order.machine);
      order.status = 'en_cours';
      order.startedAt = new Date();
      push('en_cours', 'Production démarrée', [order.team, order.machine].filter(Boolean).join(' · ') || undefined);
      break;
    case 'suspend':
      if (!has('production.record')) throw httpError(403, 'Votre profil ne permet pas cette action.');
      if (order.status !== 'en_cours') throw httpError(400, 'Seule une production en cours peut être suspendue.');
      if (reason.length < 3) throw httpError(400, 'Indiquez le motif : coupure d’électricité, panne, manque de matière…');
      order.status = 'suspendue';
      push('suspendue', 'Production suspendue', reason);
      break;
    case 'resume':
      if (!has('production.record')) throw httpError(403, 'Votre profil ne permet pas cette action.');
      if (order.status !== 'suspendue') throw httpError(400, 'Cette production n’est pas suspendue.');
      await assertMachineReady(req, order.machine);
      order.status = 'en_cours';
      push('en_cours', 'Production reprise');
      break;
    case 'finish': {
      if (!has('production.record')) throw httpError(403, 'Votre profil ne permet pas cette action.');
      if (order.status !== 'en_cours') throw httpError(400, 'Seule une production en cours peut être terminée.');
      const produced = Number(body.produced) || 0;
      const rejected = Number(body.rejected) || 0;
      const lost = Number(body.lost) || 0;
      if (produced < 0 || rejected < 0 || lost < 0) throw httpError(400, 'Les quantités ne peuvent pas être négatives.');
      if (!(produced + rejected > 0)) throw httpError(400, 'Indiquez la quantité produite.');
      const consumptions = Object.fromEntries((body.consumptions ?? []).map((c) => [String(c.lot), Number(c.qty)]));
      let totalConsumed = 0;
      const lots = await RawMaterialLot.find({ _id: { $in: order.materials.map((m) => m.lot) } });
      for (const m of order.materials) {
        const lot = lots.find((l) => String(l._id) === String(m.lot));
        const qty = consumptions[String(m.lot)] ?? m.reservedQty;
        if (!(qty >= 0)) throw httpError(400, 'Consommation invalide.');
        if (qty > m.reservedQty + lot.available) throw httpError(400, `La consommation du lot ${lot.ref} dépasse la quantité disponible.`);
      }
      for (const m of order.materials) {
        const lot = lots.find((l) => String(l._id) === String(m.lot));
        const qty = round(consumptions[String(m.lot)] ?? m.reservedQty);
        lot.reserved = round(lot.reserved - m.reservedQty);
        lot.available = round(lot.available + m.reservedQty - qty);
        lot.consumed = round(lot.consumed + qty);
        await lot.save();
        m.consumedQty = qty;
        m.reservedQty = 0;
        totalConsumed += qty;
        await movement(req, { type: 'consommation', rawLot: lot._id, ref: lot.ref, material: lot.material, quantity: -qty, reason: `Consommé par ${order.ref}` });
      }
      const product = await FactoryProduct.findById(order.product);
      order.produced = produced;
      order.rejected = rejected;
      order.lost = lost;
      order.observations = body.observations;
      order.finishedAt = new Date();
      order.status = 'terminée';
      // Rendement massique : poids des produits conformes sur poids des matières consommées
      order.yieldPercent = product?.weightKg && totalConsumed ? round(((produced * product.weightKg) / totalConsumed) * 100) : undefined;
      order.qc = { status: produced > 0 ? 'en_attente' : 'non_applicable' };
      product.quantityProduced = (product.quantityProduced || 0) + produced;
      product.pendingQc = (product.pendingQc || 0) + produced;
      await product.save();
      await movement(req, { type: 'production', ref: order.ref, quantity: produced, reason: `${produced} ${product.unit || 'pièce'}(s) de ${product.name}${rejected ? ` · ${rejected} rebuts` : ''}${lost ? ` · ${lost} pertes` : ''}` });
      push('terminée', 'Production terminée', `${produced} produits · ${rejected} rebuts · ${lost} pertes · ${round(totalConsumed)} kg consommés`);
      break;
    }
    case 'cancel':
      if (!has('production.manage')) throw httpError(403, 'Votre profil ne permet pas cette action.');
      if (!['brouillon', 'à_planifier', 'planifiée', 'suspendue'].includes(order.status)) throw httpError(400, 'Cet ordre ne peut plus être annulé.');
      if (reason.length < 3) throw httpError(400, 'Indiquez le motif de l’annulation.');
      await releaseReservations(req, order);
      order.status = 'annulée';
      push('annulée', 'Ordre annulé', reason);
      break;
    case 'qc': {
      // Seuls les produits validés par la qualité deviennent vendables (RG-U10)
      if (!has('quality.manage')) throw httpError(403, 'Seul le responsable qualité valide les produits.');
      if (order.qc?.status !== 'en_attente') throw httpError(400, 'Aucun contrôle qualité en attente pour cet ordre.');
      const validated = Number(body.validatedQty) || 0;
      const defective = Number(body.defectiveQty) || 0;
      if (validated < 0 || defective < 0 || round(validated + defective) !== round(order.produced)) throw httpError(400, `Les quantités validée et défectueuse doivent totaliser ${order.produced}.`);
      if (defective > 0 && String(body.note ?? '').trim().length < 3) throw httpError(400, 'Décrivez les défauts constatés.');
      const product = await FactoryProduct.findById(order.product);
      product.pendingQc = Math.max(0, (product.pendingQc || 0) - order.produced);
      product.stock = (product.stock || 0) + validated;
      product.defective = (product.defective || 0) + defective;
      await product.save();
      order.qc = { status: validated > 0 ? 'validé' : 'rejeté', validatedQty: validated, defectiveQty: defective, note: body.note, by: req.user.name, at: new Date() };
      push('terminée', 'Contrôle qualité', `${validated} validés · ${defective} défectueux${body.note ? ` · ${body.note}` : ''}`);
      break;
    }
    default:
      throw httpError(400, 'Action inconnue.');
  }
  await order.save();
  await audit(req, { action: `production.${body.action}`, entityType: 'production', entityId: order._id, entityLabel: order.ref, reason: reason || undefined });
  return ProductionOrder.findById(order._id).populate(ORDER_POPULATE).lean();
};

/* ---------- Tableau de bord ---------- */

exports.getOverview = async (req) => {
  const site = await siteOf(req);
  const now = Date.now();
  const month = new Date(now - 30 * DAY);
  const [requests, lots, orders, products, sales] = await Promise.all([
    SupplyRequest.find({ factory: req.factory.id }).populate('ztt', 'name zttInfo.centerName').populate('lot', 'reservedBy').lean(),
    RawMaterialLot.find({ factory: req.factory.id }).lean(),
    ProductionOrder.find({ factory: req.factory.id }).populate('product', 'name category unit').lean(),
    FactoryProduct.find({ factory: req.factory.id }).lean(),
    Order.find({ factory: req.factory.id, $or: [{ status: { $in: ['en_attente', 'confirmée', 'prête', 'expédiée'] } }, { updatedAt: { $gte: month } }] }).select('status total paid payments updatedAt').lean(),
  ]);
  const threshold = site.factoryInfo?.lowStockKg ?? 100;
  const count = (statuses) => requests.filter((r) => statuses.includes(r.status)).length;
  const sum = (list, fn) => round(list.reduce((s, x) => s + (fn(x) || 0), 0));

  const alerts = [];
  const wanted = (site.factoryInfo?.wanted ?? []).filter((w) => w.active !== false);
  wanted.forEach((w) => {
    const available = sum(lots.filter((l) => l.material === w.category && !l.blocked), (l) => l.available);
    if (available < (w.minQty || threshold)) alerts.push({ id: `low-${w.category}`, level: available === 0 ? 'élevée' : 'moyenne', type: available === 0 ? 'Stock épuisé' : 'Stock faible', title: `${w.name} : ${available} kg disponibles`, date: new Date() });
  });
  sales.filter((o) => o.status === 'en_attente' && now - new Date(o.updatedAt).getTime() > DAY).forEach((o) => alerts.push({ id: `sale-${o._id}`, level: 'élevée', type: 'Commande à confirmer', title: `Commande en attente depuis plus de 24 h`, date: o.updatedAt, saleId: o._id }));
  lots.filter((l) => l.blocked && l.available > 0).forEach((l) => alerts.push({ id: `block-${l._id}`, level: 'moyenne', type: 'Matière bloquée', title: `${l.ref} · ${l.blockedReason ?? ''}`, date: l.updatedAt }));
  requests.filter((r) => ['acceptée', 'partiellement_acceptée', 'prête'].includes(r.status) && r.lot?.reservedBy?.expiresAt && new Date(r.lot.reservedBy.expiresAt).getTime() - now < 2 * DAY).forEach((r) => alerts.push({ id: `exp-${r._id}`, level: 'élevée', type: 'Réservation bientôt expirée', title: `${r.ref} · ${zttName(r.ztt)} · avant le ${new Date(r.lot.reservedBy.expiresAt).toLocaleDateString('fr-FR')}`, date: r.lot.reservedBy.expiresAt, requestId: r._id }));
  requests.filter((r) => r.status === 'récupérée').forEach((r) => alerts.push({ id: `rcv-${r._id}`, level: 'élevée', type: 'Livraison à contrôler', title: `${r.ref} · ${r.reception?.shippedQty ?? '?'} kg expédiés par ${zttName(r.ztt)}`, date: r.updatedAt, requestId: r._id }));
  orders.filter((o) => ['planifiée', 'en_cours', 'suspendue'].includes(o.status) && o.plannedEnd && new Date(o.plannedEnd).getTime() < now).forEach((o) => alerts.push({ id: `late-${o._id}`, level: 'moyenne', type: 'Production en retard', title: `${o.ref} · ${o.product?.name ?? ''}`, date: o.plannedEnd, orderId: o._id }));
  orders.filter((o) => o.qc?.status === 'en_attente').forEach((o) => alerts.push({ id: `qc-${o._id}`, level: 'moyenne', type: 'Contrôle qualité en attente', title: `${o.ref} · ${o.produced} ${o.product?.name ?? ''}`, date: o.finishedAt, orderId: o._id }));
  const rank = { urgente: 0, élevée: 1, moyenne: 2 };
  alerts.sort((a, b) => rank[a.level] - rank[b.level]);

  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date();
    d.setDate(1);
    d.setHours(0, 0, 0, 0);
    d.setMonth(d.getMonth() - (5 - i));
    const end = new Date(d);
    end.setMonth(end.getMonth() + 1);
    return { label: d.toLocaleDateString('fr-FR', { month: 'short' }), start: d, end };
  });

  const activities = [...requests.flatMap((r) => (r.history ?? []).map((h) => ({ ...h, ref: r.ref }))), ...orders.flatMap((o) => (o.history ?? []).map((h) => ({ ...h, ref: o.ref })))]
    .sort((a, b) => new Date(b.at) - new Date(a.at))
    .slice(0, 12);

  return {
    site: { name: site.factoryInfo?.factoryName || site.name },
    supply: {
      sent: count(['envoyée']),
      accepted: count(['acceptée', 'partiellement_acceptée', 'prête']),
      refused: count(['refusée']),
      toReceive: count(['récupérée']),
      reservedKg: sum(requests.filter((r) => ['acceptée', 'partiellement_acceptée', 'prête'].includes(r.status)), (r) => r.quantityAccepted),
      receivedMonthKg: sum(requests.filter((r) => r.reception?.at && new Date(r.reception.at) >= month), (r) => r.reception.receivedQty),
    },
    stock: {
      availableKg: sum(lots.filter((l) => !l.blocked), (l) => l.available),
      reservedKg: sum(lots, (l) => l.reserved),
      blockedKg: sum(lots.filter((l) => l.blocked), (l) => l.available),
    },
    production: {
      inProgress: orders.filter((o) => ['planifiée', 'en_cours', 'suspendue'].includes(o.status)).length,
      producedMonth: sum(orders.filter((o) => o.finishedAt && new Date(o.finishedAt) >= month), (o) => o.produced),
      pendingQc: sum(products, (p) => p.pendingQc),
      avgYield: (() => {
        const values = orders.filter((o) => o.yieldPercent != null && o.finishedAt && new Date(o.finishedAt) >= month).map((o) => o.yieldPercent);
        return values.length ? round(values.reduce((a, b) => a + b, 0) / values.length) : null;
      })(),
    },
    products: { available: products.filter((p) => p.isAvailable !== false && p.stock > 0).length, published: products.filter((p) => p.isPublished && p.stock > 0).length, pendingReview: products.filter((p) => p.listing?.status === 'en_attente').length, stockUnits: sum(products, (p) => p.stock) },
    sales: {
      toConfirm: sales.filter((o) => o.status === 'en_attente').length,
      inProgress: sales.filter((o) => ['confirmée', 'prête', 'expédiée'].includes(o.status)).length,
      paymentsToCheck: sales.reduce((n, o) => n + o.payments.filter((p) => p.state === 'déclaré').length, 0),
      revenueMonth: sales.filter((o) => o.status === 'livrée' && new Date(o.updatedAt) >= month).reduce((s, o) => s + o.total, 0),
    },
    alerts,
    activities,
    charts: {
      supplyByMonth: months.map((m) => ({ label: m.label, value: Math.round(sum(requests.filter((r) => r.reception?.at && new Date(r.reception.at) >= m.start && new Date(r.reception.at) < m.end), (r) => r.reception.receivedQty)) })),
      consumptionByMaterial: MATERIALS.map((m) => ({ label: m, value: Math.round(sum(lots.filter((l) => l.material === m), (l) => l.consumed)) })).filter((x) => x.value > 0),
      productionByProduct: Object.values(orders.filter((o) => o.status === 'terminée').reduce((acc, o) => {
        const key = o.product?.name ?? 'Produit';
        acc[key] = { label: key, value: (acc[key]?.value ?? 0) + (o.produced || 0) };
        return acc;
      }, {})).sort((a, b) => b.value - a.value),
    },
  };
};
