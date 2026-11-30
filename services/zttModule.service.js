const mongoose = require('mongoose');
const User = require('../models/User.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const StockMovement = require('../models/StockMovement.model');
const Collection = require('../models/Collection.model');
const CitizenReport = require('../models/CitizenReport.model');
const AuditLog = require('../models/AuditLog.model');
const { PROFILES } = require('../config/zttPermissions');
const { createNotification } = require('../utils/notifications');
const factoryModule = require('./factoryModule.service');
const { principal } = require('../utils/orgAccounts');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const MATERIALS = ['plastique', 'papier', 'métal', 'verre', 'organique', 'électronique', 'textile', 'autre'];
const QUALITIES = ['excellente', 'bonne', 'moyenne', 'faible'];
const ACTIVE_LOT = ['disponible', 'demandé', 'réservé', 'prêt', 'bloqué'];
const REFUSAL_REASONS = ['non_conforme', 'dangereux', 'mélangé', 'écart_poids', 'souillé', 'sans_référence', 'autre'];

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function shortRef(prefix, id) {
  return `${prefix}-${String(id).slice(-6).toUpperCase()}`;
}

function assertId(id, label) {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, `${label} introuvable.`);
}

function siteId(req) {
  return new mongoose.Types.ObjectId(String(req.ztt.id));
}

function agentName(req) {
  return req.user.name;
}

async function audit(req, data) {
  await AuditLog.create({ ztt: req.ztt.id, user: req.user._id, userName: req.user.name, ...data });
}

async function movement(req, data) {
  await StockMovement.create({ ztt: req.ztt.id, by: req.user._id, byName: req.user.name, ...data });
}

function pmeLabel(pme) {
  return pme?.pmeInfo?.businessName || pme?.name || 'PME';
}

async function siteOf(req) {
  const site = await User.findById(req.ztt.id).select('-password').lean();
  if (!site || site.role !== 'ztt') throw httpError(404, 'ZTT introuvable.');
  return site;
}

function settingsOf(site) {
  const z = site?.zttInfo ?? {};
  return {
    gapThresholdPercent: z.gapThresholdPercent ?? 5,
    reservationDays: z.reservationDays ?? 7,
    lowStockKg: z.lowStockKg ?? 50,
    capacity: z.capacity ?? 0,
  };
}

/* ---------- Contexte, site et utilisateurs ---------- */

exports.getContext = async (req) => {
  const [site, pmes, factories] = await Promise.all([
    siteOf(req),
    User.find(principal('pme', { isActive: { $ne: false } })).select('name phone pmeInfo.businessName').lean(),
    User.find(principal('factory', { isActive: { $ne: false } })).select('name phone factoryInfo.factoryName factoryInfo.materialsAccepted').lean(),
  ]);
  return {
    site,
    settings: settingsOf(site),
    profile: req.ztt.profile,
    profileLabel: PROFILES[req.ztt.profile]?.label,
    permissions: req.ztt.permissions,
    profiles: Object.entries(PROFILES).map(([value, p]) => ({ value, label: p.label, permissions: p.permissions })),
    pmes,
    factories,
  };
};

const SITE_FIELDS = ['prices', 'centerName', 'siteCode', 'address', 'commune', 'quartier', 'phone', 'email', 'contacts', 'openingHours', 'accessRules', 'acceptedCategories', 'subCategories', 'referenceUnit', 'gapThresholdPercent', 'reservationDays', 'lowStockKg', 'capacity', 'storageAreas', 'partnerPmes', 'partnerFactories'];

exports.updateSite = async (req, body) => {
  const site = await User.findById(req.ztt.id);
  if (!site) throw httpError(404, 'ZTT introuvable.');
  const changes = Object.fromEntries(SITE_FIELDS.filter((f) => body[f] !== undefined).map((f) => [f, body[f]]));
  if (changes.centerName !== undefined && !String(changes.centerName).trim()) throw httpError(400, 'Le nom du site est obligatoire.');
  if (changes.gapThresholdPercent !== undefined && !(Number(changes.gapThresholdPercent) >= 0)) throw httpError(400, 'Seuil d’écart invalide.');
  const before = Object.fromEntries(Object.keys(changes).map((k) => [k, site.zttInfo?.[k]]));
  Object.entries(changes).forEach(([key, value]) => site.set(`zttInfo.${key}`, value));
  if (body.location?.coordinates?.length === 2) site.set('location.coordinates', body.location.coordinates.map(Number));
  await site.save();
  await audit(req, { action: 'site.update', entityType: 'site', entityId: site._id, entityLabel: site.zttInfo?.centerName, before, after: changes });
  return exports.getContext(req);
};

exports.listUsers = async (req) => {
  const users = await User.find({ role: 'ztt', $or: [{ _id: req.ztt.id }, { 'zttInfo.site': req.ztt.id }] }).select('name phone email zttInfo.profile zttInfo.site isActive lastLogin createdAt').sort({ createdAt: 1 }).lean();
  return users.map((u) => ({ ...u, profile: String(u._id) === String(req.ztt.id) ? 'admin_ztt' : u.zttInfo?.profile || 'lecteur', isOwner: String(u._id) === String(req.ztt.id) }));
};

exports.createUser = async (req, { name, phone, password, profile, email }) => {
  if (!name?.trim() || !phone?.trim()) throw httpError(400, 'Nom et téléphone obligatoires.');
  if (!PROFILES[profile]) throw httpError(400, 'Profil inconnu.');
  if (!password || password.length < 6) throw httpError(400, 'Le mot de passe doit contenir au moins 6 caractères.');
  if (await User.findOne({ phone: phone.trim() })) throw httpError(400, 'Ce numéro est déjà utilisé par un compte.');
  const site = await siteOf(req);
  const user = await User.create({
    name: name.trim(),
    phone: phone.trim(),
    email: email?.trim() || undefined,
    password,
    role: 'ztt',
    isPhoneVerified: true,
    location: site.location ?? { type: 'Point', coordinates: [0, 0] },
    zttInfo: { site: site._id, profile, createdBy: req.user._id, centerName: site.zttInfo?.centerName },
  });
  await audit(req, { action: 'user.create', entityType: 'user', entityId: user._id, entityLabel: user.name, after: { profile, phone: user.phone } });
  return exports.listUsers(req);
};

exports.updateUser = async (req, id, { profile, isActive }) => {
  assertId(id, 'Utilisateur');
  if (String(id) === String(req.user._id)) throw httpError(400, 'Vous ne pouvez pas modifier votre propre profil ou statut.');
  if (String(id) === String(req.ztt.id)) throw httpError(400, 'Le compte principal du site ne peut pas être modifié.');
  const user = await User.findOne({ _id: id, role: 'ztt', 'zttInfo.site': req.ztt.id });
  if (!user) throw httpError(404, 'Utilisateur introuvable sur ce site.');
  const before = { profile: user.zttInfo?.profile, isActive: user.isActive };
  if (profile !== undefined) {
    if (!PROFILES[profile]) throw httpError(400, 'Profil inconnu.');
    user.set('zttInfo.profile', profile);
  }
  if (isActive !== undefined) user.isActive = Boolean(isActive);
  await user.save();
  await audit(req, { action: 'user.update', entityType: 'user', entityId: user._id, entityLabel: user.name, before, after: { profile: user.zttInfo?.profile, isActive: user.isActive } });
  return exports.listUsers(req);
};

exports.getAudit = async (req) => AuditLog.find({ ztt: req.ztt.id }).sort({ createdAt: -1 }).limit(300).lean();
exports.listMovements = async (req) => StockMovement.find({ ztt: req.ztt.id }).sort({ createdAt: -1 }).limit(300).lean();

/* ---------- Réception des livraisons ---------- */

const ENTRY_POPULATE = [
  { path: 'pme', select: 'name phone pmeInfo.businessName' },
  { path: 'pmeCollection', select: 'ref wasteType client location delivery origin team vehicle', populate: { path: 'team', select: 'name' } },
  { path: 'report', select: 'category location status' },
];

function presentEntry(entry) {
  const sortingStatus = entry.sortingCompleted ? 'terminé' : entry.sortingStatus || 'à_trier';
  const declared = entry.declaredWeight ?? entry.pmeCollection?.delivery?.declaredWeight;
  const net = entry.weighing?.netWeight;
  return {
    ...entry,
    // Réceptions enregistrées avant le module : acceptées directement, PME indiquée dans les notes
    status: entry.status || 'acceptée',
    sourceLabel: entry.pme ? pmeLabel(entry.pme) : entry.notes?.split('·')[0]?.trim() || null,
    ref: entry.ref || shortRef('R', entry._id),
    sortingStatus,
    declaredWeight: declared,
    gap: net != null && declared ? net - declared : null,
    gapPercent: net != null && declared ? ((net - declared) / declared) * 100 : null,
  };
}

exports.listDeliveries = async (req) => {
  const [announced, entries] = await Promise.all([
    Collection.find({ 'delivery.ztt': siteId(req), status: 'livrée_ztt', 'delivery.zttEntry': null })
      .populate('pme', 'name phone pmeInfo.businessName')
      .populate('team', 'name')
      .sort({ 'delivery.declaredAt': 1 })
      .lean(),
    ZTTEntry.find({ ztt: req.ztt.id }).populate(ENTRY_POPULATE).sort({ createdAt: -1 }).limit(300).lean(),
  ]);
  return { announced, entries: entries.map(presentEntry) };
};

async function loadEntry(req, id) {
  assertId(id, 'Livraison');
  const entry = await ZTTEntry.findOne({ _id: id, ztt: req.ztt.id });
  if (!entry) throw httpError(404, 'Livraison introuvable sur ce site.');
  return entry;
}

async function entryView(id) {
  return presentEntry(await ZTTEntry.findById(id).populate(ENTRY_POPULATE).lean());
}

exports.registerArrival = async (req, collectionId, body) => {
  assertId(collectionId, 'Livraison');
  const collection = await Collection.findOne({ _id: collectionId, 'delivery.ztt': siteId(req), status: 'livrée_ztt' });
  if (!collection) throw httpError(404, 'Livraison annoncée introuvable.');
  if (collection.delivery.zttEntry) throw httpError(400, 'L’arrivée de cette livraison est déjà enregistrée.');

  const entry = new ZTTEntry({
    ztt: req.ztt.id,
    report: collection.report,
    pmeCollection: collection._id,
    pme: collection.pme,
    declaredWeight: collection.delivery.declaredWeight,
    declaredCategories: [collection.wasteType],
    status: 'en_attente_controle',
    arrivedAt: new Date(),
    receivedDate: new Date(),
    vehicle: body.vehicle || collection.vehicle,
    driver: { name: body.driverName, phone: body.driverPhone },
    sortingStatus: 'non_disponible',
    history: [{ action: 'Arrivée', detail: body.vehicle || collection.vehicle, by: agentName(req) }],
  });
  entry.ref = shortRef('R', entry._id);
  await entry.save();
  collection.delivery.zttEntry = entry._id;
  collection.history.push({ status: 'livrée_ztt', action: 'Arrivée à la ZTT', by: req.user._id, byName: agentName(req), byRole: 'ztt', at: new Date() });
  await collection.save();
  await audit(req, { action: 'delivery.arrival', entityType: 'delivery', entityId: entry._id, entityLabel: `${entry.ref} · ${collection.ref}` });
  return entryView(entry._id);
};

exports.registerUnannounced = async (req, body) => {
  const reason = String(body.reason ?? '').trim();
  if (reason.length < 3) throw httpError(400, 'Justifiez la réception d’une livraison non annoncée.');
  assertId(body.pmeId, 'PME');
  const pme = await User.findOne(principal('pme', { _id: body.pmeId }));
  if (!pme) throw httpError(400, 'Choisissez la PME expéditrice.');
  const entry = new ZTTEntry({
    ztt: req.ztt.id,
    pme: pme._id,
    unannounced: true,
    unannouncedReason: reason,
    declaredWeight: Number(body.declaredWeight) || undefined,
    declaredCategories: body.categories?.length ? body.categories : ['autre'],
    status: 'en_attente_controle',
    arrivedAt: new Date(),
    receivedDate: new Date(),
    vehicle: body.vehicle,
    driver: { name: body.driverName, phone: body.driverPhone },
    sortingStatus: 'non_disponible',
    notes: `${pmeLabel(pme)} · non annoncée`,
    history: [{ action: 'Arrivée non annoncée', detail: reason, by: agentName(req) }],
  });
  entry.ref = shortRef('R', entry._id);
  await entry.save();
  await audit(req, { action: 'delivery.unannounced', entityType: 'delivery', entityId: entry._id, entityLabel: entry.ref, reason });
  await createNotification(pme._id, 'system_alert', 'Livraison non annoncée', `La ZTT a reçu une livraison de votre part sans annonce préalable (${entry.ref}). Déclarez vos livraisons dans CoVaDeS.`, null, 'medium');
  return entryView(entry._id);
};

const TONNE = 1000;

exports.weigh = async (req, id, body) => {
  const entry = await loadEntry(req, id);
  if (!['en_attente_controle', 'en_pesée', 'arrivée'].includes(entry.status)) throw httpError(400, 'Cette livraison a déjà été traitée.');
  const factor = body.unit === 'tonne' ? TONNE : 1;
  const gross = body.grossWeight !== undefined && body.grossWeight !== '' ? Number(body.grossWeight) * factor : undefined;
  const tare = body.tareWeight !== undefined && body.tareWeight !== '' ? Number(body.tareWeight) * factor : undefined;
  let net = body.netWeight !== undefined && body.netWeight !== '' ? Number(body.netWeight) * factor : undefined;
  if (net === undefined && gross !== undefined && tare !== undefined) net = gross - tare;
  if (!(net > 0)) throw httpError(400, 'Indiquez le poids net, ou le poids brut et la tare.');
  if (gross !== undefined && tare !== undefined && tare >= gross) throw httpError(400, 'La tare doit être inférieure au poids brut.');

  entry.weighing = { grossWeight: gross, tareWeight: tare, netWeight: Math.round(net * 10) / 10, unit: body.unit === 'tonne' ? 'tonne' : 'kg', scale: body.scale, weighedBy: agentName(req), weighedAt: new Date() };
  entry.status = 'en_pesée';
  entry.history.push({ action: 'Pesée', detail: `${entry.weighing.netWeight} kg net${gross !== undefined ? ` (brut ${gross}, tare ${tare})` : ''}`, by: agentName(req) });
  await entry.save();
  await audit(req, { action: 'delivery.weigh', entityType: 'delivery', entityId: entry._id, entityLabel: entry.ref, after: entry.weighing });
  return entryView(entry._id);
};

const DECISION_STATUS = { acceptée: 'acceptée', acceptée_réserve: 'acceptée_réserve', refus_partiel: 'refusée_partielle', refus_total: 'refusée' };

exports.decide = async (req, id, body) => {
  const entry = await loadEntry(req, id);
  const site = await siteOf(req);
  const settings = settingsOf(site);
  const type = body.decision;
  if (!DECISION_STATUS[type]) throw httpError(400, 'Décision inconnue.');
  if (!['en_attente_controle', 'en_pesée'].includes(entry.status)) throw httpError(400, 'Cette livraison a déjà fait l’objet d’une décision.');
  const net = entry.weighing?.netWeight;
  if (type !== 'refus_total' && !(net > 0)) throw httpError(400, 'Pesez la livraison avant de l’accepter.');

  const reasons = (body.reasons ?? []).filter((r) => REFUSAL_REASONS.includes(r));
  const note = String(body.note ?? '').trim();
  const gapReason = String(body.gapReason ?? '').trim();
  if (['refus_partiel', 'refus_total'].includes(type) && !reasons.length) throw httpError(400, 'Indiquez le motif du refus.');
  if (['acceptée_réserve', 'refus_partiel', 'refus_total'].includes(type) && note.length < 3) throw httpError(400, 'Décrivez la réserve ou l’anomalie constatée.');

  let refused = 0;
  if (type === 'refus_partiel') {
    refused = Number(body.refusedWeight);
    if (!(refused > 0) || refused >= net) throw httpError(400, 'La quantité refusée doit être comprise entre 0 et le poids net.');
  }
  if (type === 'refus_total') refused = net || 0;

  const declared = entry.declaredWeight;
  const gapPercent = declared && net ? Math.abs(net - declared) / declared * 100 : 0;
  if (type !== 'refus_total' && gapPercent > settings.gapThresholdPercent && gapReason.length < 3) {
    throw httpError(400, `Écart de ${Math.round(gapPercent)} % avec la déclaration (seuil : ${settings.gapThresholdPercent} %) : précisez le motif.`);
  }

  const accepted = type === 'refus_total' ? 0 : Math.round((net - refused) * 10) / 10;
  entry.receivedWeight = accepted;
  entry.status = DECISION_STATUS[type];
  entry.decision = { type, reasons, refusedWeight: refused || undefined, note: note || undefined, by: agentName(req), at: new Date() };
  entry.gapReason = gapReason || undefined;
  entry.confirmedBy = agentName(req);
  entry.sortingStatus = accepted > 0 ? 'à_trier' : 'non_disponible';
  entry.history.push({ action: { acceptée: 'Acceptée', acceptée_réserve: 'Acceptée avec réserve', refus_partiel: 'Refus partiel', refus_total: 'Refusée' }[type], detail: [note, gapReason && `écart : ${gapReason}`].filter(Boolean).join(' · '), by: agentName(req) });
  await entry.save();

  if (accepted > 0) await movement(req, { type: 'réception', entry: entry._id, ref: entry.ref, material: entry.declaredCategories?.[0], quantity: accepted, reason: 'Livraison acceptée' });
  if (refused > 0) await movement(req, { type: 'refus', entry: entry._id, ref: entry.ref, quantity: refused, reason: [reasons.join(', '), note].filter(Boolean).join(' · ') });

  // Répercussion sur la collecte de la PME : la quantité déclarée n'est jamais modifiée
  if (entry.pmeCollection) {
    const collection = await Collection.findById(entry.pmeCollection);
    if (collection) {
      collection.delivery.receivedWeight = accepted;
      collection.delivery.confirmedAt = new Date();
      collection.delivery.confirmedBy = `${site.zttInfo?.centerName || site.name} · ${agentName(req)}`;
      collection.delivery.gapReason = [gapReason, type === 'refus_partiel' ? `${refused} kg refusés : ${note}` : null, type === 'acceptée_réserve' ? `Réserve : ${note}` : null].filter(Boolean).join(' · ') || undefined;
      collection.delivery.zttEntry = entry._id;
      const from = collection.status;
      if (type === 'refus_total') {
        collection.status = 'contestée';
        collection.statusReason = note;
        collection.delivery.contestReason = `Refusée : ${note}`;
      } else {
        collection.status = 'réception_confirmée';
      }
      collection.history.push({ status: collection.status, from, action: entry.history[entry.history.length - 1].action, reason: note || gapReason || undefined, by: req.user._id, byName: site.zttInfo?.centerName || site.name, byRole: 'ztt', at: new Date() });
      await collection.save();
    }
  }
  if (entry.report) await CitizenReport.updateOne({ _id: entry.report }, { zttEntry: entry._id });

  if (entry.pme) {
    const messages = {
      acceptée: `${entry.ref} : ${accepted} kg reçus${declared ? ` (déclaré : ${declared} kg)` : ''}.`,
      acceptée_réserve: `${entry.ref} acceptée avec réserve : ${note}.`,
      refus_partiel: `${entry.ref} : ${refused} kg refusés (${note}), ${accepted} kg acceptés.`,
      refus_total: `${entry.ref} refusée : ${note}.`,
    };
    await createNotification(entry.pme, type === 'refus_total' ? 'delivery_contested' : 'delivery_confirmed', type === 'refus_total' ? 'Livraison refusée par la ZTT' : 'Réception enregistrée par la ZTT', messages[type], entry.pmeCollection ? { type: 'collection', id: entry.pmeCollection } : null, type.startsWith('refus') ? 'high' : 'medium', '/pme/collectes');
  }

  await audit(req, { action: `delivery.${type}`, entityType: 'delivery', entityId: entry._id, entityLabel: entry.ref, after: { accepted, refused, net, declared }, reason: [note, gapReason].filter(Boolean).join(' · ') || undefined });
  return entryView(entry._id);
};

/* ---------- Tri ---------- */

exports.startSorting = async (req, id, body) => {
  const entry = await loadEntry(req, id);
  const status = entry.sortingCompleted ? 'terminé' : entry.sortingStatus;
  if (status !== 'à_trier') throw httpError(400, 'Ce lot n’est pas en attente de tri.');
  entry.sortingStatus = 'en_cours';
  entry.sortingOperation = { startedAt: new Date(), team: body.team, agent: body.agent || agentName(req), station: body.station };
  entry.history.push({ action: 'Tri démarré', detail: [body.station, body.team].filter(Boolean).join(' · '), by: agentName(req) });
  await entry.save();
  await audit(req, { action: 'sorting.start', entityType: 'delivery', entityId: entry._id, entityLabel: entry.ref || shortRef('R', entry._id) });
  return entryView(entry._id);
};

exports.completeSorting = async (req, id, body) => {
  const entry = await loadEntry(req, id);
  const status = entry.sortingCompleted ? 'terminé' : entry.sortingStatus;
  if (!['à_trier', 'en_cours'].includes(status)) throw httpError(400, 'Ce lot n’est pas en cours de tri.');
  if (!(entry.receivedWeight > 0)) throw httpError(400, 'Aucune quantité acceptée à trier.');

  const materials = (body.materials ?? [])
    .map((m) => ({ material: m.material, subCategory: m.subCategory?.trim() || undefined, quantity: Number(m.quantity), quality: QUALITIES.includes(m.quality) ? m.quality : 'moyenne', storageArea: m.storageArea }))
    .filter((m) => m.quantity > 0);
  if (!materials.length) throw httpError(400, 'Saisissez au moins une matière triée.');
  if (materials.some((m) => !MATERIALS.includes(m.material))) throw httpError(400, 'Matière inconnue.');
  const residues = Number(body.residuesWeight) || 0;
  const losses = Number(body.lossWeight) || 0;
  const total = materials.reduce((s, m) => s + m.quantity, 0) + residues + losses;
  const received = entry.receivedWeight;
  if (total > received * 1.05) throw httpError(400, `Le total trié (${Math.round(total)} kg) dépasse la quantité reçue (${received} kg).`);
  if (total < received * 0.95 && String(body.notes ?? '').trim().length < 3) throw httpError(400, `Il manque ${Math.round(received - total)} kg par rapport à la quantité reçue : expliquez l’écart.`);

  entry.sortedMaterials = materials.map(({ material, subCategory, quantity, quality }) => ({ material, subCategory, quantity, unit: 'kg', quality }));
  entry.residuesWeight = residues;
  entry.lossWeight = losses;
  entry.sortingNotes = body.notes;
  entry.sortingStatus = 'terminé';
  entry.sortingCompleted = true;
  entry.sortingCompletedDate = new Date();
  entry.history.push({ action: 'Tri terminé', detail: `${Math.round(total - residues - losses)} kg valorisables · ${residues} kg résidus · ${losses} kg pertes`, by: agentName(req) });

  const report = entry.report ? await CitizenReport.findById(entry.report) : null;
  const collection = entry.pmeCollection ? await Collection.findById(entry.pmeCollection).lean() : null;
  const location = report?.location ?? collection?.location;
  const lots = [];
  for (const m of materials) {
    const lot = new MaterialAvailable({ ztt: req.ztt.id, zttEntry: entry._id, material: m.material, subCategory: m.subCategory, quantity: m.quantity, unit: 'kg', quality: m.quality, status: 'disponible', storageArea: m.storageArea, location: location?.coordinates ? { type: 'Point', coordinates: location.coordinates, address: location.address } : undefined });
    lot.lotRef = shortRef('L', lot._id);
    await lot.save();
    lots.push(lot);
    entry.materialsAvailable.push(lot._id);
    await movement(req, { type: 'tri', lot: lot._id, entry: entry._id, ref: lot.lotRef, material: m.material, quantity: m.quantity, after: m.quantity, reason: `Issu de ${entry.ref || shortRef('R', entry._id)}` });
  }
  if (losses > 0) await movement(req, { type: 'perte', entry: entry._id, ref: entry.ref, quantity: losses, reason: 'Pertes au tri' });
  if (residues > 0) await require('./zttAdvanced.service').recordSortingResidue(req.ztt.id, entry, residues, req.user.name);
  await entry.save();

  if (report) {
    report.status = 'disponible_matière';
    report.sortedMaterials = entry.sortedMaterials;
    await report.save();
  }

  const factories = await User.find(principal('factory', { isActive: true })).select('_id');
  await Promise.all(factories.map((f) => createNotification(f._id, 'material_available', 'Nouvelles matières disponibles', `${lots.length} lot(s) disponible(s) au centre de tri.`, { type: 'material', id: lots[0]._id }, 'medium', '/usine/lots')));
  await audit(req, { action: 'sorting.complete', entityType: 'delivery', entityId: entry._id, entityLabel: entry.ref || shortRef('R', entry._id), after: { materials: materials.length, total, residues, losses } });
  return entryView(entry._id);
};

/* ---------- Stock ---------- */

async function releaseExpired(req) {
  const expired = await MaterialAvailable.find({ ztt: req.ztt.id, status: 'réservé', 'reservedBy.expiresAt': { $lt: new Date() } });
  for (const lot of expired) {
    const factory = lot.reservedBy?.factory;
    lot.status = 'disponible';
    lot.reservedBy = undefined;
    lot.request = undefined;
    await lot.save();
    await factoryModule.syncFromZtt(lot, 'release', { reason: 'Réservation expirée', by: 'Système' });
    await StockMovement.create({ ztt: req.ztt.id, type: 'libération', lot: lot._id, ref: lot.lotRef, material: lot.material, quantity: lot.quantity, reason: 'Réservation expirée', byName: 'Système' });
    if (factory) await createNotification(factory, 'system_alert', 'Réservation expirée', `Le lot ${lot.lotRef} n’a pas été retiré à temps : il est de nouveau disponible.`, { type: 'material', id: lot._id }, 'medium');
  }
}

const LOT_POPULATE = [
  { path: 'request.factory', select: 'name factoryInfo.factoryName phone' },
  { path: 'reservedBy.factory', select: 'name factoryInfo.factoryName phone' },
  { path: 'recoveredBy.factory', select: 'name factoryInfo.factoryName phone' },
  { path: 'zttEntry', select: 'ref pme receivedDate', populate: { path: 'pme', select: 'name pmeInfo.businessName' } },
];

function presentLot(lot) {
  return { ...lot, lotRef: lot.lotRef || shortRef('L', lot._id) };
}

exports.getStock = async (req) => {
  await releaseExpired(req);
  const [lots, toSort] = await Promise.all([
    MaterialAvailable.find({ ztt: req.ztt.id, $or: [{ status: { $in: ACTIVE_LOT } }, { updatedAt: { $gte: new Date(Date.now() - 30 * DAY) } }] }).populate(LOT_POPULATE).sort({ createdAt: -1 }).lean(),
    ZTTEntry.find({ ztt: req.ztt.id, sortingCompleted: { $ne: true }, sortingStatus: { $in: ['à_trier', 'en_cours'] }, receivedWeight: { $gt: 0 } }).select('receivedWeight').lean(),
  ]);
  const summary = MATERIALS.map((material) => {
    const own = lots.filter((l) => l.material === material);
    const sum = (statuses) => own.filter((l) => statuses.includes(l.status)).reduce((s, l) => s + (l.unit === 'tonnes' ? l.quantity * 1000 : l.quantity), 0);
    return { material, physical: sum(ACTIVE_LOT), available: sum(['disponible', 'demandé']), reserved: sum(['réservé', 'prêt']), blocked: sum(['bloqué']), shipped30: sum(['sorti', 'récupéré']) };
  }).filter((m) => m.physical || m.shipped30);
  return { lots: lots.map(presentLot), summary, toSortKg: toSort.reduce((s, e) => s + e.receivedWeight, 0) };
};

async function loadLot(req, id) {
  assertId(id, 'Lot');
  const lot = await MaterialAvailable.findOne({ _id: id, ztt: req.ztt.id });
  if (!lot) throw httpError(404, 'Lot introuvable sur ce site.');
  if (!lot.lotRef) lot.lotRef = shortRef('L', lot._id);
  return lot;
}

exports.lotAction = async (req, id, body) => {
  const lot = await loadLot(req, id);
  const reason = String(body.reason ?? '').trim();
  const before = lot.quantity;

  switch (body.action) {
    case 'block':
      if (lot.status !== 'disponible') throw httpError(400, 'Seul un lot disponible peut être mis en quarantaine.');
      if (reason.length < 3) throw httpError(400, 'Indiquez le motif de la quarantaine.');
      lot.status = 'bloqué';
      lot.blockedReason = reason;
      await movement(req, { type: 'blocage', lot: lot._id, ref: lot.lotRef, material: lot.material, quantity: lot.quantity, reason });
      break;
    case 'unblock':
      if (lot.status !== 'bloqué') throw httpError(400, 'Ce lot n’est pas en quarantaine.');
      lot.status = 'disponible';
      lot.blockedReason = undefined;
      await movement(req, { type: 'déblocage', lot: lot._id, ref: lot.lotRef, material: lot.material, quantity: lot.quantity, reason: reason || 'Nouvelle vérification conforme' });
      break;
    case 'correct':
    case 'loss': {
      if (!['disponible', 'bloqué'].includes(lot.status)) throw httpError(400, 'Un lot demandé, réservé ou sorti ne peut pas être corrigé.');
      if (reason.length < 3) throw httpError(400, 'Le motif de la correction est obligatoire.');
      const after = body.action === 'loss' ? before - Number(body.quantity) : Number(body.quantity);
      if (!(after >= 0) || (body.action === 'loss' && !(Number(body.quantity) > 0))) throw httpError(400, 'Quantité invalide.');
      lot.quantity = Math.round(after * 10) / 10;
      if (lot.quantity === 0) lot.status = 'sorti';
      await movement(req, { type: body.action === 'loss' ? 'perte' : 'correction', lot: lot._id, ref: lot.lotRef, material: lot.material, quantity: lot.quantity - before, before, after: lot.quantity, reason });
      break;
    }
    case 'move':
      // Déplacement contrôlé (emplacement déclaré, capacité, zone des résidus interdite) et tracé
      return require('./zttAdvanced.service').moveLot(req, id, body);
    default:
      throw httpError(400, 'Action inconnue.');
  }
  await lot.save();
  await audit(req, { action: `lot.${body.action}`, entityType: 'lot', entityId: lot._id, entityLabel: lot.lotRef, before: { quantity: before }, after: { quantity: lot.quantity, status: lot.status, storageArea: lot.storageArea }, reason: reason || undefined });
  return presentLot(await MaterialAvailable.findById(lot._id).populate(LOT_POPULATE).lean());
};

/* ---------- Demandes des usines, réservations et sorties ---------- */

exports.listRequests = async (req) => {
  await releaseExpired(req);
  const lots = await MaterialAvailable.find({ ztt: req.ztt.id, $or: [{ status: { $in: ['demandé', 'réservé', 'prêt'] } }, { status: { $in: ['sorti', 'récupéré'] }, 'exit.validatedAt': { $gte: new Date(Date.now() - 60 * DAY) } }] })
    .populate(LOT_POPULATE)
    .sort({ updatedAt: -1 })
    .lean();
  return lots.map(presentLot);
};

function factoryName(f) {
  return f?.factoryInfo?.factoryName || f?.name || 'Usine';
}

async function reserve(req, lot, factoryId, quantity, answer) {
  const site = await siteOf(req);
  if (quantity < lot.quantity) {
    // Seule la quantité réservée est retirée du stock disponible : le reste forme un nouveau lot
    const rest = new MaterialAvailable({ ...lot.toObject(), _id: new mongoose.Types.ObjectId(), quantity: Math.round((lot.quantity - quantity) * 10) / 10, status: 'disponible', parentLot: lot._id, request: undefined, reservedBy: undefined, lotRef: undefined });
    rest.lotRef = shortRef('L', rest._id);
    await rest.save();
    lot.quantity = quantity;
  }
  lot.status = 'réservé';
  lot.reservedBy = { factory: factoryId, reservedDate: new Date(), pickupRequestDate: lot.request?.requestedAt, expiresAt: new Date(Date.now() + settingsOf(site).reservationDays * DAY) };
  if (lot.request) lot.request.answer = answer;
  await movement(req, { type: 'réservation', lot: lot._id, ref: lot.lotRef, material: lot.material, quantity, reason: answer, partner: String(factoryId) });
}

exports.requestAction = async (req, id, body) => {
  const lot = await loadLot(req, id);
  const reason = String(body.reason ?? '').trim();
  const factoryId = lot.request?.factory || lot.reservedBy?.factory;

  switch (body.action) {
    case 'accept':
    case 'propose': {
      if (lot.status !== 'demandé') throw httpError(400, 'Ce lot ne fait pas l’objet d’une demande en attente.');
      const quantity = body.action === 'propose' ? Number(body.quantity) : Math.min(lot.request?.quantity || lot.quantity, lot.quantity);
      if (!(quantity > 0) || quantity > lot.quantity) throw httpError(400, `La quantité doit être comprise entre 0 et ${lot.quantity} kg.`);
      if (body.action === 'propose' && reason.length < 3) throw httpError(400, 'Justifiez la quantité proposée.');
      await reserve(req, lot, factoryId, quantity, body.action === 'propose' ? `Proposition : ${quantity} kg · ${reason}` : 'Demande acceptée');
      await createNotification(factoryId, 'material_request', 'Réservation confirmée', `Lot ${lot.lotRef} : ${quantity} kg réservés pour vous jusqu’au ${lot.reservedBy.expiresAt.toLocaleDateString('fr-FR')}.${body.action === 'propose' ? ` ${reason}` : ''}`, { type: 'material', id: lot._id }, 'high', '/usine/reservations');
      break;
    }
    case 'refuse':
      if (lot.status !== 'demandé') throw httpError(400, 'Ce lot ne fait pas l’objet d’une demande en attente.');
      if (reason.length < 3) throw httpError(400, 'Le motif du refus est obligatoire.');
      lot.status = 'disponible';
      lot.request = undefined;
      await createNotification(factoryId, 'material_request', 'Demande refusée', `Lot ${lot.lotRef} : ${reason}`, { type: 'material', id: lot._id }, 'medium', '/usine/lots');
      break;
    case 'ready':
      if (lot.status !== 'réservé') throw httpError(400, 'Seul un lot réservé peut être préparé.');
      lot.status = 'prêt';
      lot.reservedBy.readyAt = new Date();
      if (body.storageArea) lot.storageArea = body.storageArea;
      await movement(req, { type: 'préparation', lot: lot._id, ref: lot.lotRef, material: lot.material, quantity: lot.quantity, reason: reason || 'Lot préparé' });
      await createNotification(factoryId, 'material_ready', 'Matière prête à récupérer', `Le lot ${lot.lotRef} (${lot.quantity} kg) est prêt au centre de tri.`, { type: 'material', id: lot._id }, 'high', '/usine/reservations');
      break;
    case 'release':
      if (!['réservé', 'prêt'].includes(lot.status)) throw httpError(400, 'Ce lot n’est pas réservé.');
      if (reason.length < 3) throw httpError(400, 'Indiquez pourquoi la réservation est annulée.');
      lot.status = 'disponible';
      lot.reservedBy = undefined;
      lot.request = undefined;
      await movement(req, { type: 'libération', lot: lot._id, ref: lot.lotRef, material: lot.material, quantity: lot.quantity, reason });
      if (factoryId) await createNotification(factoryId, 'system_alert', 'Réservation annulée', `Lot ${lot.lotRef} : ${reason}`, { type: 'material', id: lot._id }, 'medium');
      break;
    case 'exit': {
      if (!['réservé', 'prêt'].includes(lot.status)) throw httpError(400, 'Seul un lot réservé pour une usine peut sortir.');
      const weight = Number(body.weight);
      if (!(weight > 0)) throw httpError(400, 'Pesez la quantité sortante.');
      if (!String(body.pickedBy ?? '').trim()) throw httpError(400, 'Indiquez la personne qui récupère la matière.');
      const before = lot.quantity;
      lot.status = 'sorti';
      lot.exit = { ref: shortRef('BS', lot._id), weight, vehicle: body.vehicle, transporter: body.transporter, pickedBy: body.pickedBy, validatedBy: agentName(req), validatedAt: new Date() };
      lot.recoveredBy = { factory: factoryId, recoveredDate: new Date() };
      await movement(req, { type: 'sortie', lot: lot._id, ref: lot.exit.ref, material: lot.material, quantity: -before, before, after: 0, reason: `${weight} kg pesés à la sortie${Math.abs(weight - before) > 0.5 ? ` (stock : ${before} kg)` : ''}`, partner: String(factoryId) });
      await createNotification(factoryId, 'material_ready', 'Sortie validée par la ZTT', `Bon de sortie ${lot.exit.ref} : ${weight} kg remis à ${body.pickedBy}. Confirmez la réception à l’usine.`, { type: 'material', id: lot._id }, 'medium', '/usine/reservations');
      break;
    }
    default:
      throw httpError(400, 'Action inconnue.');
  }
  await lot.save();
  await factoryModule.syncFromZtt(lot, body.action, { quantity: lot.quantity, reason: reason || undefined, by: agentName(req), exitWeight: lot.exit?.weight });
  await audit(req, { action: `exit.${body.action}`, entityType: 'lot', entityId: lot._id, entityLabel: lot.lotRef, after: { status: lot.status, quantity: lot.quantity }, reason: reason || undefined });
  return presentLot(await MaterialAvailable.findById(lot._id).populate(LOT_POPULATE).lean());
};

/* ---------- Tableau de bord ---------- */

exports.getOverview = async (req) => {
  await releaseExpired(req);
  const site = await siteOf(req);
  const settings = settingsOf(site);
  const now = Date.now();
  const today = new Date(new Date().setHours(0, 0, 0, 0));
  const week = new Date(now - 7 * DAY);
  const month = new Date(now - 30 * DAY);

  const [announced, entries, lots, movements] = await Promise.all([
    Collection.find({ 'delivery.ztt': siteId(req), status: 'livrée_ztt', 'delivery.zttEntry': null }).populate('pme', 'name pmeInfo.businessName').lean(),
    ZTTEntry.find({ ztt: req.ztt.id, createdAt: { $gte: new Date(now - 90 * DAY) } }).populate('pme', 'name pmeInfo.businessName').lean(),
    MaterialAvailable.find({ ztt: req.ztt.id }).populate('request.factory', 'name factoryInfo.factoryName').populate('reservedBy.factory', 'name factoryInfo.factoryName').lean(),
    StockMovement.find({ ztt: req.ztt.id }).sort({ createdAt: -1 }).limit(12).lean(),
  ]);

  const dateOf = (e) => e.arrivedAt || e.receivedDate || e.createdAt;
  const kgSince = (from) => entries.filter((e) => new Date(dateOf(e)) >= from).reduce((s, e) => s + (e.receivedWeight || 0), 0);
  const sum = (list) => list.reduce((s, l) => s + (l.unit === 'tonnes' ? l.quantity * 1000 : l.quantity), 0);
  const presented = entries.map(presentEntry);
  const sortedMonth = presented.filter((e) => e.sortingCompletedDate && new Date(e.sortingCompletedDate) >= month);

  const sortedByMaterial = MATERIALS.map((m) => ({
    label: m,
    value: Math.round(sortedMonth.reduce((s, e) => s + (e.sortedMaterials ?? []).filter((x) => x.material === m).reduce((a, x) => a + x.quantity, 0), 0)),
  })).filter((m) => m.value > 0);

  const receivedMonth = presented.filter((e) => new Date(dateOf(e)) >= month);
  const acceptedMonth = receivedMonth.reduce((s, e) => s + (e.receivedWeight || 0), 0);
  const refusedMonth = receivedMonth.reduce((s, e) => s + (e.decision?.refusedWeight || 0), 0);
  const valorisedMonth = sortedMonth.reduce((s, e) => s + (e.sortedMaterials ?? []).reduce((a, x) => a + x.quantity, 0), 0);
  const sortedInputMonth = sortedMonth.reduce((s, e) => s + (e.receivedWeight || 0), 0);
  const delays = sortedMonth.map((e) => (new Date(e.sortingCompletedDate) - new Date(dateOf(e))) / HOUR).filter((h) => h >= 0);
  const gaps = receivedMonth.filter((e) => e.gapPercent != null).map((e) => Math.abs(e.gapPercent));

  const alerts = [];
  announced.forEach((c) => {
    if (now - new Date(c.delivery.declaredAt).getTime() > DAY) alerts.push({ id: `late-${c._id}`, level: 'moyenne', type: 'Livraison en retard', title: `${c.ref} · ${pmeLabel(c.pme)} · annoncée il y a ${Math.round((now - new Date(c.delivery.declaredAt)) / DAY)} j`, date: c.delivery.declaredAt });
  });
  presented.filter((e) => ['en_attente_controle', 'en_pesée'].includes(e.status)).forEach((e) => alerts.push({ id: `ctrl-${e._id}`, level: 'élevée', type: e.status === 'en_pesée' ? 'Décision à prendre' : 'Véhicule en attente', title: `${e.ref} · ${pmeLabel(e.pme)}`, date: dateOf(e), entryId: e._id }));
  presented.filter((e) => new Date(dateOf(e)) >= week && e.gapPercent != null && Math.abs(e.gapPercent) > settings.gapThresholdPercent).forEach((e) => alerts.push({ id: `gap-${e._id}`, level: 'moyenne', type: 'Écart de pesée', title: `${e.ref} · ${Math.round(e.gapPercent)} % (${pmeLabel(e.pme)})`, date: dateOf(e), entryId: e._id }));
  presented.filter((e) => new Date(dateOf(e)) >= week && e.decision?.type?.startsWith('refus')).forEach((e) => alerts.push({ id: `ref-${e._id}`, level: 'élevée', type: e.decision.type === 'refus_total' ? 'Livraison refusée' : 'Refus partiel', title: `${e.ref} · ${e.decision.note ?? ''}`, date: e.decision.at, entryId: e._id }));
  lots.filter((l) => l.status === 'réservé' && l.reservedBy?.expiresAt && new Date(l.reservedBy.expiresAt).getTime() - now < DAY).forEach((l) => alerts.push({ id: `exp-${l._id}`, level: 'moyenne', type: 'Réservation bientôt expirée', title: `${l.lotRef} · ${l.reservedBy.factory?.factoryInfo?.factoryName ?? 'usine'}`, date: l.reservedBy.expiresAt }));
  const toSortKg = presented.filter((e) => ['à_trier', 'en_cours'].includes(e.sortingStatus) && e.receivedWeight > 0).reduce((s, e) => s + e.receivedWeight, 0);
  if (settings.capacity && kgSince(today) >= settings.capacity * 0.9) alerts.push({ id: 'cap', level: 'urgente', type: 'Capacité presque atteinte', title: `${Math.round(kgSince(today))} kg reçus aujourd’hui pour ${settings.capacity} kg de capacité`, date: new Date() });
  const physical = lots.filter((l) => ACTIVE_LOT.includes(l.status));
  MATERIALS.forEach((m) => {
    const available = sum(physical.filter((l) => l.material === m && ['disponible', 'demandé'].includes(l.status)));
    const had = lots.some((l) => l.material === m);
    if (had && available < settings.lowStockKg) alerts.push({ id: `low-${m}`, level: 'moyenne', type: 'Stock faible', title: `${m} : ${Math.round(available)} kg disponibles`, date: new Date() });
  });
  const rank = { urgente: 0, élevée: 1, moyenne: 2 };
  alerts.sort((a, b) => rank[a.level] - rank[b.level]);

  return {
    site: { name: site.zttInfo?.centerName || site.name, capacity: settings.capacity },
    deliveries: {
      expected: announced.length,
      receivedToday: presented.filter((e) => new Date(dateOf(e)) >= today).length,
      late: announced.filter((c) => now - new Date(c.delivery.declaredAt).getTime() > DAY).length,
      pendingControl: presented.filter((e) => ['en_attente_controle', 'en_pesée'].includes(e.status)).length,
    },
    quantities: { today: kgSince(today), week: kgSince(week), month: kgSince(month) },
    stock: {
      available: sum(physical.filter((l) => ['disponible', 'demandé'].includes(l.status))),
      reserved: sum(physical.filter((l) => ['réservé', 'prêt'].includes(l.status))),
      blocked: sum(physical.filter((l) => l.status === 'bloqué')),
      toSort: toSortKg,
      shippedMonth: sum(lots.filter((l) => ['sorti', 'récupéré'].includes(l.status) && l.exit?.validatedAt && new Date(l.exit.validatedAt) >= month)),
    },
    requests: { pending: lots.filter((l) => l.status === 'demandé').length, ready: lots.filter((l) => l.status === 'prêt').length },
    sortedByMaterial,
    kpis: {
      avgSortingHours: delays.length ? delays.reduce((a, b) => a + b, 0) / delays.length : null,
      valorisationRate: sortedInputMonth ? (valorisedMonth / sortedInputMonth) * 100 : null,
      refusalRate: acceptedMonth + refusedMonth ? (refusedMonth / (acceptedMonth + refusedMonth)) * 100 : null,
      avgGapPercent: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null,
    },
    alerts,
    movements,
    chart: Array.from({ length: 14 }, (_, i) => {
      const start = new Date(today.getTime() - (13 - i) * DAY);
      const end = new Date(start.getTime() + DAY);
      return { label: start.toLocaleDateString('fr-FR', { day: 'numeric' }), value: Math.round(entries.filter((e) => new Date(dateOf(e)) >= start && new Date(dateOf(e)) < end).reduce((s, e) => s + (e.receivedWeight || 0), 0)) };
    }),
  };
};
