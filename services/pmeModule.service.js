const mongoose = require('mongoose');
const CitizenReport = require('../models/CitizenReport.model');
const Collection = require('../models/Collection.model');
const PmeEmployee = require('../models/PmeEmployee.model');
const PmeTeam = require('../models/PmeTeam.model');
const Zone = require('../models/Zone.model');
const User = require('../models/User.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const AuditLog = require('../models/AuditLog.model');
const { createNotification } = require('../utils/notifications');
const { PROFILES, PROFILE_FOR_EMPLOYEE_ROLE } = require('../config/pmePermissions');
const { principal } = require('../utils/orgAccounts');

const { COLLECTION_ORIGINS } = Collection;
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const PERIODS = { jour: 1, semaine: 7, mois: 30, trimestre: 90, annee: 365 };

// Parcours principal d'une collecte, dans l'ordre
const FLOW = ['en_attente', 'acceptée', 'planifiée', 'équipe_affectée', 'en_route', 'sur_site', 'collecte_en_cours', 'collectée', 'en_transport', 'livrée_ztt', 'réception_confirmée', 'clôturée'];
const SIDE = ['refusée', 'annulée', 'reportée', 'impossible', 'contestée'];
const TERMINAL = ['clôturée', 'refusée', 'annulée', 'impossible'];
const ACTIVE = ['en_route', 'sur_site', 'collecte_en_cours', 'collectée', 'en_transport'];
const PLANNED = ['acceptée', 'planifiée', 'équipe_affectée', 'reportée'];
const DONE = ['livrée_ztt', 'réception_confirmée', 'clôturée'];

// Statut du signalement citoyen correspondant à chaque étape de la collecte
const REPORT_SYNC = { en_route: 'en_route', sur_site: 'en_route', collecte_en_cours: 'en_route', collectée: 'collectée', en_transport: 'collectée', livrée_ztt: 'livrée_ztt' };

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function pick(obj = {}, fields) {
  return Object.fromEntries(fields.filter((f) => obj[f] !== undefined).map((f) => [f, obj[f]]));
}

function reportRef(id) {
  return `S-${String(id).slice(-4).toUpperCase()}`;
}

function escapeRegex(value) {
  return String(value).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function assertId(id, label) {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, `${label} introuvable.`);
}

async function audit(req, data) {
  await AuditLog.create({ pme: req.pme.id, user: req.user._id, userName: req.user.name, ...data });
}

function historyEntry(req, data) {
  return { by: req.user._id, byName: req.user.name, byRole: req.user.role, at: new Date(), ...data };
}

// Heure à laquelle l'action a réellement eu lieu sur le terrain (saisie hors ligne puis synchronisée).
// Acceptée seulement si elle est plausible : pas dans le futur, pas plus vieille que 7 jours.
function clientTime(value) {
  if (!value) return null;
  const date = new Date(value);
  const now = Date.now();
  if (Number.isNaN(date.getTime()) || date.getTime() > now + 5 * 60 * 1000 || date.getTime() < now - 7 * DAY) return null;
  return date;
}
exports.clientTime = clientTime;

const COLLECTION_POPULATE = [
  { path: 'team', select: 'name vehicle' },
  { path: 'collector', select: 'name phone role' },
  { path: 'destinationZtt', select: 'name zttInfo.centerName' },
  { path: 'report', select: 'category description photos priority status createdAt citizen', populate: { path: 'citizen', select: 'name phone' } },
  { path: 'zone', select: 'name quartier commune' },
];

/* ---------- Contexte, profil et zones ---------- */

async function pmeZones(pmeId) {
  return Zone.find({ assignedPME: pmeId, isActive: true }).sort({ quartier: 1, name: 1 }).lean();
}

exports.getContext = async (req) => {
  const [pme, zones, ztts] = await Promise.all([
    User.findById(req.pme.id).select('-password').lean(),
    pmeZones(req.pme.id),
    User.find(principal('ztt', { isActive: { $ne: false } })).select('name phone zttInfo location').lean(),
  ]);
  if (!pme || pme.role !== 'pme') throw httpError(404, 'PME introuvable.');
  const access = { profile: req.pme.profile, profileLabel: PROFILES[req.pme.profile]?.label, permissions: req.pme.permissions, employee: req.pme.employee, field: Boolean(PROFILES[req.pme.profile]?.field) };
  // Un agent de terrain n'a besoin que de l'identité de sa PME et de ses droits
  if (access.field) return { pme: { _id: pme._id, name: pme.name, pmeInfo: { businessName: pme.pmeInfo?.businessName } }, zones: [], ztts: [], ...access };
  return { pme, zones, ztts, ...access };
};

const PROFILE_FIELDS = ['businessName', 'legalName', 'logo', 'address', 'email', 'rccm', 'nif', 'licenseNumber', 'contacts', 'services', 'openingHours', 'collectionDays', 'defaultZtt'];

exports.updateProfile = async (req, body) => {
  const pme = await User.findById(req.pme.id);
  if (!pme) throw httpError(404, 'PME introuvable.');
  const before = pick(pme.pmeInfo?.toObject?.() ?? {}, PROFILE_FIELDS);
  const changes = pick(body, PROFILE_FIELDS);
  if (changes.businessName !== undefined && !String(changes.businessName).trim()) throw httpError(400, 'Le nom commercial est obligatoire.');
  if (changes.defaultZtt === '') changes.defaultZtt = null;
  Object.entries(changes).forEach(([key, value]) => pme.set(`pmeInfo.${key}`, value));
  if (body.name) pme.name = String(body.name).trim();
  await pme.save();
  await audit(req, { action: 'profile.update', entityType: 'pme', entityId: pme._id, entityLabel: pme.pmeInfo?.businessName, before, after: changes });
  return User.findById(pme._id).select('-password').lean();
};

exports.listZones = async (req) => {
  const [zones, pme] = await Promise.all([pmeZones(req.pme.id), User.findById(req.pme.id).select('pmeInfo.zoneSettings').lean()]);
  const ids = zones.map((z) => z._id);
  const since = new Date(Date.now() - 30 * DAY);
  const [openReports, collections] = await Promise.all([
    CitizenReport.aggregate([{ $match: { assignedPME: new mongoose.Types.ObjectId(String(req.pme.id)), assignedZone: { $in: ids }, status: { $in: ['reçu', 'acceptée', 'en_route'] } } }, { $group: { _id: '$assignedZone', count: { $sum: 1 } } }]),
    Collection.aggregate([{ $match: { pme: new mongoose.Types.ObjectId(String(req.pme.id)), zone: { $in: ids }, createdAt: { $gte: since } } }, { $group: { _id: '$zone', count: { $sum: 1 }, kg: { $sum: { $ifNull: ['$collectedWeight', 0] } } } }]),
  ]);
  const settings = pme?.pmeInfo?.zoneSettings ?? [];
  return zones.map((zone) => ({
    ...zone,
    pmeSettings: settings.find((s) => String(s.zone) === String(zone._id)) ?? null,
    stats: {
      openReports: openReports.find((o) => String(o._id) === String(zone._id))?.count ?? 0,
      collections30: collections.find((c) => String(c._id) === String(zone._id))?.count ?? 0,
      kg30: collections.find((c) => String(c._id) === String(zone._id))?.kg ?? 0,
    },
  }));
};

const ZONE_SETTING_FIELDS = ['teams', 'vehicleTypes', 'frequency', 'serviceTypes', 'constraints', 'authorizationRef', 'authorizationEnd'];

exports.updateZoneSettings = async (req, zoneId, body) => {
  assertId(zoneId, 'Zone');
  const zone = await Zone.findOne({ _id: zoneId, assignedPME: req.pme.id });
  if (!zone) throw httpError(403, 'Cette zone ne vous est pas attribuée.');
  const pme = await User.findById(req.pme.id);
  const list = pme.pmeInfo.zoneSettings ?? [];
  const current = list.find((s) => String(s.zone) === String(zoneId));
  const changes = pick(body, ZONE_SETTING_FIELDS);
  if (changes.authorizationEnd === '') changes.authorizationEnd = null;
  if (current) Object.assign(current, changes);
  else list.push({ zone: zoneId, ...changes });
  pme.set('pmeInfo.zoneSettings', list);
  await pme.save();
  await audit(req, { action: 'zone.settings', entityType: 'zone', entityId: zone._id, entityLabel: zone.quartier || zone.name, after: changes });
  return exports.listZones(req);
};

/* ---------- Signalements ---------- */

const REPORT_POPULATE = [
  { path: 'citizen', select: 'name phone' },
  { path: 'assignedZone', select: 'name quartier commune' },
  { path: 'pmeCollection', select: 'ref status team collector scheduledDate slot vehicle', populate: [{ path: 'team', select: 'name' }, { path: 'collector', select: 'name' }] },
];

exports.listReports = async (req) => {
  const filter = { assignedPME: req.pme.id };
  if (req.query.status) filter.status = req.query.status;
  return CitizenReport.find(filter).populate(REPORT_POPULATE).sort({ createdAt: -1 }).limit(500).lean();
};

exports.getReport = async (req, id) => {
  assertId(id, 'Signalement');
  const report = await CitizenReport.findOne({ _id: id, assignedPME: req.pme.id }).populate(REPORT_POPULATE).lean();
  if (!report) throw httpError(404, 'Signalement introuvable pour votre PME.');
  return report;
};

async function zoneForQuartier(pmeId, quartier) {
  if (!quartier) return null;
  return Zone.findOne({ assignedPME: pmeId, isActive: true, $or: [{ quartier: new RegExp(`^${escapeRegex(quartier)}$`, 'i') }, { name: new RegExp(`^${escapeRegex(quartier)}$`, 'i') }] });
}

async function collectionFromReport(req, report) {
  if (report.pmeCollection) return Collection.findById(report.pmeCollection);
  const pme = await User.findById(req.pme.id).select('pmeInfo.defaultZtt').lean();
  const collection = await Collection.create({
    pme: req.pme.id,
    origin: 'signalement',
    report: report._id,
    zone: report.assignedZone,
    client: { name: report.citizen?.name, phone: report.citizen?.phone },
    location: report.location,
    wasteType: report.category,
    estimatedWeight: report.estimatedWeight || 0,
    destinationZtt: pme?.pmeInfo?.defaultZtt ?? null,
    status: 'acceptée',
    history: [historyEntry(req, { status: 'acceptée', from: 'en_attente', action: 'Signalement accepté' })],
  });
  report.pmeCollection = collection._id;
  return collection;
}

function pushReportHistory(req, report, data) {
  report.pmeHistory.push({ by: req.user._id, byName: req.user.name, at: new Date(), ...data });
}

async function applyAssignment(req, collection, { teamId, collectorId, vehicle, scheduledDate, slot }) {
  if (teamId) {
    assertId(teamId, 'Équipe');
    const team = await PmeTeam.findOne({ _id: teamId, pme: req.pme.id, isActive: true });
    if (!team) throw httpError(400, 'Équipe introuvable.');
    collection.team = team._id;
    if (!vehicle && team.vehicle) collection.vehicle = team.vehicle;
  }
  if (collectorId) {
    assertId(collectorId, 'Collecteur');
    const employee = await PmeEmployee.findOne({ _id: collectorId, pme: req.pme.id, isActive: true });
    if (!employee) throw httpError(400, 'Collecteur introuvable.');
    if (employee.availability !== 'disponible') throw httpError(400, `${employee.name} n’est pas disponible.`);
    collection.collector = employee._id;
  }
  if (vehicle !== undefined) collection.vehicle = vehicle;
  if (scheduledDate) collection.scheduledDate = new Date(scheduledDate);
  if (slot !== undefined) collection.slot = slot;
}

const REPORT_FLAGS = { doublon: 'Doublon', mauvaise_localisation: 'Mauvaise localisation', hors_zone: 'Hors zone' };

exports.reportAction = async (req, id, body) => {
  assertId(id, 'Signalement');
  const report = await CitizenReport.findOne({ _id: id, assignedPME: req.pme.id }).populate('citizen', 'name phone');
  if (!report) throw httpError(404, 'Signalement introuvable pour votre PME.');
  const reason = String(body.reason ?? '').trim();
  const ref = reportRef(report._id);

  switch (body.action) {
    case 'accept': {
      if (report.status !== 'reçu') throw httpError(400, 'Seul un signalement en attente peut être accepté.');
      const collection = await collectionFromReport(req, report);
      report.status = 'acceptée';
      report.pmeFlag = null;
      pushReportHistory(req, report, { action: 'acceptation', from: 'reçu', to: 'acceptée' });
      await report.save();
      await createNotification(report.citizen._id, 'report_status_update', 'Signalement pris en charge', `Votre signalement ${ref} a été accepté par une PME de collecte.`, { type: 'report', id: report._id }, 'medium');
      await audit(req, { action: 'report.accept', entityType: 'report', entityId: report._id, entityLabel: ref, after: { collection: collection.ref } });
      break;
    }
    case 'refuse':
    case 'flag': {
      if (reason.length < 3) throw httpError(400, 'Le motif est obligatoire.');
      if (!['reçu', 'acceptée'].includes(report.status)) throw httpError(400, 'Ce signalement est déjà en cours de collecte.');
      const flag = body.action === 'flag' ? body.flag : null;
      if (body.action === 'flag' && !REPORT_FLAGS[flag]) throw httpError(400, 'Type de signalement inconnu.');
      const collection = report.pmeCollection ? await Collection.findById(report.pmeCollection) : null;

      if (flag === 'mauvaise_localisation') {
        // Le dossier reste à la PME, en attente d'une meilleure localisation
        report.pmeFlag = flag;
        pushReportHistory(req, report, { action: 'mauvaise_localisation', reason });
        await createNotification(report.citizen._id, 'report_status_update', 'Précisez la localisation', `La PME n’arrive pas à localiser votre signalement ${ref} : ${reason}`, { type: 'report', id: report._id }, 'high');
      } else if (flag === 'doublon') {
        pushReportHistory(req, report, { action: 'doublon', from: report.status, to: 'annulée', reason });
        report.pmeFlag = flag;
        report.status = 'annulée';
        if (collection && !TERMINAL.includes(collection.status)) {
          collection.history.push(historyEntry(req, { status: 'annulée', from: collection.status, reason: `Doublon : ${reason}` }));
          collection.status = 'annulée';
          collection.statusReason = reason;
          await collection.save();
        }
        await createNotification(report.citizen._id, 'report_status_update', 'Signalement classé en doublon', `Votre signalement ${ref} correspond à un signalement déjà traité.`, { type: 'report', id: report._id }, 'low');
      } else {
        // Refus ou hors zone : le dossier redevient « sans PME » pour que la mairie le réattribue
        report.pmeFlag = flag;
        report.pmeRefusals.push({ pme: req.pme.id, reason });
        pushReportHistory(req, report, { action: flag ? 'hors_zone' : 'refus', from: report.status, to: 'reçu', reason });
        report.status = 'reçu';
        report.assignedPME = null;
        report.pmeCollection = null;
        if (collection && !TERMINAL.includes(collection.status)) {
          collection.history.push(historyEntry(req, { status: 'refusée', from: collection.status, reason }));
          collection.status = 'refusée';
          collection.statusReason = reason;
          await collection.save();
        }
      }
      await report.save();
      await audit(req, { action: `report.${flag ?? 'refuse'}`, entityType: 'report', entityId: report._id, entityLabel: ref, reason });
      break;
    }
    case 'assign': {
      if (!['reçu', 'acceptée'].includes(report.status) && !report.pmeCollection) throw httpError(400, 'Ce signalement ne peut plus être affecté.');
      if (!body.teamId && !body.collectorId) throw httpError(400, 'Choisissez une équipe ou un collecteur.');
      const collection = await collectionFromReport(req, report);
      if (TERMINAL.includes(collection.status) || FLOW.indexOf(collection.status) > FLOW.indexOf('équipe_affectée')) throw httpError(400, 'La collecte est déjà en cours.');
      await applyAssignment(req, collection, body);
      const from = collection.status;
      collection.status = 'équipe_affectée';
      collection.history.push(historyEntry(req, { status: 'équipe_affectée', from, action: 'Affectation' }));
      await collection.save();
      if (report.status === 'reçu') {
        report.status = 'acceptée';
        pushReportHistory(req, report, { action: 'acceptation', from: 'reçu', to: 'acceptée' });
      }
      pushReportHistory(req, report, { action: 'affectation', to: 'équipe_affectée' });
      await report.save();
      await audit(req, { action: 'report.assign', entityType: 'report', entityId: report._id, entityLabel: ref, after: pick(body, ['teamId', 'collectorId', 'vehicle', 'scheduledDate']) });
      break;
    }
    default:
      throw httpError(400, 'Action inconnue.');
  }

  return CitizenReport.findById(report._id).populate(REPORT_POPULATE).lean();
};

/* ---------- Collectes ---------- */

exports.listCollections = async (req) => {
  const filter = { pme: req.pme.id };
  const { status, origin, team, from, to } = req.query;
  if (status) filter.status = { $in: String(status).split(',') };
  if (origin) filter.origin = origin;
  if (team && mongoose.isValidObjectId(team)) filter.team = team;
  if (from || to) {
    const range = {};
    if (from) range.$gte = new Date(from);
    if (to) range.$lte = new Date(`${to}T23:59:59`);
    filter.$or = [{ scheduledDate: range }, { scheduledDate: null, createdAt: range }];
  }
  return Collection.find(filter).populate(COLLECTION_POPULATE).sort({ createdAt: -1 }).limit(500).lean();
};

exports.getCollection = async (req, id) => {
  assertId(id, 'Collecte');
  const collection = await Collection.findOne({ _id: id, pme: req.pme.id }).populate(COLLECTION_POPULATE).lean();
  if (!collection) throw httpError(404, 'Collecte introuvable.');
  return collection;
};

exports.createCollection = async (req, body) => {
  const origin = body.origin;
  if (!COLLECTION_ORIGINS.includes(origin) || origin === 'signalement') throw httpError(400, 'Origine invalide : un signalement se traite depuis la liste des signalements.');
  const quartier = String(body.quartier ?? '').trim();
  const zone = await zoneForQuartier(req.pme.id, quartier);
  if (!zone) throw httpError(403, 'Ce quartier ne fait pas partie de vos zones d’intervention.');
  if (!String(body.clientName ?? '').trim() && origin !== 'tournée') throw httpError(400, 'Indiquez le client ou le demandeur.');

  const pme = await User.findById(req.pme.id).select('pmeInfo.defaultZtt').lean();
  const coordinates = Array.isArray(body.coordinates) && body.coordinates.length === 2 ? body.coordinates.map(Number) : zone.center?.coordinates;
  const collection = new Collection({
    pme: req.pme.id,
    origin,
    zone: zone._id,
    client: { name: body.clientName, phone: body.clientPhone },
    location: { type: 'Point', coordinates, address: body.address, commune: zone.commune, quartier: zone.quartier || zone.name, sector: body.sector, landmark: body.landmark },
    wasteType: body.wasteType || 'autre',
    hazardous: Boolean(body.hazardous),
    estimatedWeight: Number(body.estimatedWeight) || 0,
    destinationZtt: body.destinationZtt || pme?.pmeInfo?.defaultZtt || null,
    status: body.scheduledDate ? 'planifiée' : 'acceptée',
    history: [historyEntry(req, { status: body.scheduledDate ? 'planifiée' : 'acceptée', action: 'Création' })],
  });
  await applyAssignment(req, collection, body);
  if (collection.team || collection.collector) collection.status = 'équipe_affectée';
  await collection.save();
  await audit(req, { action: 'collection.create', entityType: 'collection', entityId: collection._id, entityLabel: collection.ref, after: { origin, quartier: collection.location.quartier } });
  return exports.getCollection(req, collection._id);
};

exports.updateCollection = async (req, id, body) => {
  assertId(id, 'Collecte');
  const collection = await Collection.findOne({ _id: id, pme: req.pme.id });
  if (!collection) throw httpError(404, 'Collecte introuvable.');
  if (TERMINAL.includes(collection.status) || DONE.includes(collection.status)) throw httpError(400, 'Cette collecte ne peut plus être modifiée.');
  const before = pick(collection.toObject(), ['scheduledDate', 'slot', 'team', 'collector', 'vehicle', 'destinationZtt', 'estimatedWeight']);
  await applyAssignment(req, collection, body);
  if (body.destinationZtt !== undefined) collection.destinationZtt = body.destinationZtt || null;
  if (body.estimatedWeight !== undefined) collection.estimatedWeight = Number(body.estimatedWeight) || 0;
  if (body.hazardous !== undefined) collection.hazardous = Boolean(body.hazardous);
  collection.history.push(historyEntry(req, { status: collection.status, action: 'Planification modifiée' }));
  await collection.save();
  await audit(req, { action: 'collection.update', entityType: 'collection', entityId: collection._id, entityLabel: collection.ref, before, after: pick(body, Object.keys(before)) });
  return exports.getCollection(req, collection._id);
};

exports.changeStatus = async (req, id, body) => {
  assertId(id, 'Collecte');
  const collection = await Collection.findOne({ _id: id, pme: req.pme.id });
  if (!collection) throw httpError(404, 'Collecte introuvable.');
  const target = body.status;
  const current = collection.status;
  const reason = String(body.reason ?? '').trim();

  if (TERMINAL.includes(current)) throw httpError(400, 'Cette collecte est terminée.');
  if (target === 'réception_confirmée') throw httpError(403, 'Seule la ZTT peut confirmer la réception.');
  if (target === 'contestée') throw httpError(403, 'Seule la ZTT peut contester une livraison.');
  if (![...FLOW, ...SIDE].includes(target) || target === 'en_attente') throw httpError(400, 'Statut inconnu.');

  if (SIDE.includes(target)) {
    if (reason.length < 3) throw httpError(400, 'Le motif est obligatoire pour ce statut.');
    if (DONE.includes(current) && target !== 'reportée') throw httpError(400, 'La collecte a déjà été livrée à la ZTT.');
    if (target === 'reportée' && body.scheduledDate) collection.scheduledDate = new Date(body.scheduledDate);
  } else if (current === 'contestée') {
    if (target !== 'livrée_ztt') throw httpError(400, 'Après une contestation, déclarez à nouveau la livraison.');
  } else if (current !== 'reportée' && FLOW.indexOf(target) <= FLOW.indexOf(current)) {
    throw httpError(400, 'Une collecte ne peut pas revenir à une étape précédente.');
  }

  if (target === 'planifiée' && !collection.scheduledDate && !body.scheduledDate) throw httpError(400, 'Indiquez la date prévue.');
  if (body.scheduledDate && target === 'planifiée') collection.scheduledDate = new Date(body.scheduledDate);
  if (target === 'équipe_affectée' && !collection.team && !collection.collector && !body.teamId && !body.collectorId) throw httpError(400, 'Affectez une équipe ou un collecteur.');
  if (target === 'équipe_affectée') await applyAssignment(req, collection, body);

  // Preuve de réalisation : quantité collectée obligatoire
  if (target === 'collectée' || (FLOW.indexOf(target) > FLOW.indexOf('collectée') && !collection.collectedWeight)) {
    const weight = Number(body.collectedWeight ?? collection.collectedWeight);
    if (!(weight > 0)) throw httpError(400, 'Indiquez la quantité collectée (preuve de réalisation).');
    collection.collectedWeight = weight;
    collection.collectedAt = collection.collectedAt ?? clientTime(body.clientAt) ?? new Date();
    if (body.observations) collection.observations = body.observations;
  }

  if (target === 'livrée_ztt') {
    const ztt = body.ztt || collection.destinationZtt;
    if (!ztt || !mongoose.isValidObjectId(ztt)) throw httpError(400, 'Choisissez la ZTT destinataire.');
    const zttUser = await User.findOne(principal('ztt', { _id: ztt }));
    if (!zttUser) throw httpError(400, 'ZTT introuvable.');
    const declared = Number(body.declaredWeight ?? collection.collectedWeight);
    if (!(declared > 0)) throw httpError(400, 'Indiquez la quantité livrée.');
    collection.destinationZtt = zttUser._id;
    collection.delivery = { ztt: zttUser._id, declaredWeight: declared, declaredAt: new Date(), declaredBy: req.user.name };
    await createNotification(zttUser._id, 'delivery_declared', 'Livraison à confirmer', `${collection.ref} : ${declared} kg déclarés par une PME. Confirmez la quantité reçue.`, { type: 'collection', id: collection._id }, 'high', '/ztt/arrivages');
  }

  if (target === 'clôturée' && current !== 'réception_confirmée') throw httpError(400, 'La collecte ne peut être clôturée qu’après confirmation de la ZTT.');

  const doneAt = clientTime(body.clientAt);
  collection.history.push(historyEntry(req, { status: target, from: current, reason: reason || undefined, ...(doneAt ? { clientAt: doneAt } : {}), ...(body.via ? { via: body.via } : {}) }));
  collection.status = target;
  if (SIDE.includes(target)) collection.statusReason = reason;
  await collection.save();

  // Synchronisation avec le signalement citoyen
  if (collection.report) {
    const report = await CitizenReport.findById(collection.report);
    const mapped = REPORT_SYNC[target];
    if (report && mapped && report.status !== mapped) {
      report.status = mapped;
      if (mapped === 'collectée') {
        report.collectionDate = collection.collectedAt;
        report.actualWeight = collection.collectedWeight;
        report.collectionNotes = collection.observations;
      }
      if (mapped === 'livrée_ztt') {
        report.deliveredToZTTDate = new Date();
        report.actualWeight = collection.delivery.declaredWeight;
      }
      pushReportHistory(req, report, { action: 'collecte', to: mapped });
      await report.save();
      if (['en_route', 'collectée'].includes(mapped)) {
        await createNotification(report.citizen, 'report_status_update', mapped === 'en_route' ? 'Équipe en route' : 'Déchets collectés', `Signalement ${reportRef(report._id)} : ${mapped === 'en_route' ? 'une équipe est en route.' : 'les déchets ont été collectés. Merci !'}`, { type: 'report', id: report._id }, 'medium');
      }
    }
  }

  await audit(req, { action: 'collection.status', entityType: 'collection', entityId: collection._id, entityLabel: collection.ref, before: { status: current }, after: { status: target }, reason: reason || undefined });
  return exports.getCollection(req, collection._id);
};

/* ---------- Employés et équipes ---------- */

const EMPLOYEE_FIELDS = ['name', 'phone', 'role', 'availability', 'equipment', 'trainings', 'notes', 'isActive'];

exports.listEmployees = async (req) =>
  PmeEmployee.find({ pme: req.pme.id }).populate('account', 'phone isActive lastLogin pmeInfo.profile').sort({ isActive: -1, name: 1 }).lean();

exports.createEmployee = async (req, body) => {
  if (!String(body.name ?? '').trim()) throw httpError(400, 'Le nom est obligatoire.');
  const employee = await PmeEmployee.create({ pme: req.pme.id, ...pick(body, EMPLOYEE_FIELDS) });
  await audit(req, { action: 'employee.create', entityType: 'employee', entityId: employee._id, entityLabel: employee.name });
  return employee;
};

exports.updateEmployee = async (req, id, body) => {
  assertId(id, 'Employé');
  const employee = await PmeEmployee.findOne({ _id: id, pme: req.pme.id });
  if (!employee) throw httpError(404, 'Employé introuvable.');
  const before = pick(employee.toObject(), Object.keys(pick(body, EMPLOYEE_FIELDS)));
  Object.assign(employee, pick(body, EMPLOYEE_FIELDS));
  await employee.save();
  // Un employé désactivé perd aussi l'accès à son compte (sessions fermées)
  if (body.isActive === false && employee.account) {
    await User.updateOne({ _id: employee.account, isActive: true }, { $set: { isActive: false }, $inc: { tokenVersion: 1 } });
  }
  await audit(req, { action: 'employee.update', entityType: 'employee', entityId: employee._id, entityLabel: employee.name, before, after: pick(body, EMPLOYEE_FIELDS) });
  return employee;
};

/* ---------- Comptes personnels des employés (un compte par collecteur) ---------- */

const PHONE_RE = /^\+224\d{9}$/;

function checkPassword(password) {
  if (!password || password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw httpError(400, 'Le mot de passe doit contenir au moins 8 caractères, dont une lettre et un chiffre.');
  }
}

async function employeeOf(req, id) {
  assertId(id, 'Employé');
  const employee = await PmeEmployee.findOne({ _id: id, pme: req.pme.id });
  if (!employee) throw httpError(404, 'Employé introuvable.');
  return employee;
}

exports.createEmployeeAccount = async (req, id, body) => {
  const employee = await employeeOf(req, id);
  if (!employee.isActive) throw httpError(400, 'Cet employé est désactivé.');
  if (employee.account) throw httpError(409, 'Cet employé a déjà un compte.');
  const phone = String(body.phone ?? employee.phone ?? '').trim();
  if (!PHONE_RE.test(phone)) throw httpError(400, 'Le numéro doit être au format +224 suivi de 9 chiffres.');
  checkPassword(body.password);
  const profile = body.profile || PROFILE_FOR_EMPLOYEE_ROLE[employee.role] || 'collecteur';
  if (!PROFILES[profile] || profile === 'admin_pme') throw httpError(400, 'Profil inconnu.');
  if (await User.exists({ phone })) throw httpError(409, 'Un compte existe déjà avec ce numéro.');
  const pme = await User.findById(req.pme.id).select('location pmeInfo.businessName').lean();
  const account = await User.create({
    name: employee.name,
    phone,
    password: body.password,
    role: 'pme',
    isPhoneVerified: true,
    accountStatus: 'active',
    location: pme?.location ?? { type: 'Point', coordinates: [0, 0] },
    pmeInfo: { site: req.pme.id, profile, employee: employee._id, createdBy: req.user._id, businessName: pme?.pmeInfo?.businessName },
  });
  employee.account = account._id;
  if (!employee.phone) employee.phone = phone;
  await employee.save();
  await audit(req, { action: 'account.create', entityType: 'employee', entityId: employee._id, entityLabel: employee.name, after: { phone, profile } });
  return PmeEmployee.findById(employee._id).populate('account', 'phone isActive lastLogin pmeInfo.profile').lean();
};

exports.updateEmployeeAccount = async (req, id, body) => {
  const employee = await employeeOf(req, id);
  if (!employee.account) throw httpError(404, 'Cet employé n’a pas de compte.');
  const account = await User.findOne({ _id: employee.account, 'pmeInfo.site': req.pme.id }).select('+password');
  if (!account) throw httpError(404, 'Compte introuvable.');
  const changes = {};
  if (body.profile !== undefined) {
    if (!PROFILES[body.profile] || body.profile === 'admin_pme') throw httpError(400, 'Profil inconnu.');
    account.set('pmeInfo.profile', body.profile);
    changes.profile = body.profile;
  }
  if (body.password !== undefined) {
    checkPassword(body.password);
    account.password = body.password;
    account.tokenVersion = (account.tokenVersion || 0) + 1;
    changes.password = 'réinitialisé';
  }
  if (body.isActive !== undefined) {
    if (body.isActive && !employee.isActive) throw httpError(400, 'Réactivez d’abord la fiche de l’employé.');
    if (account.isActive && !body.isActive) account.tokenVersion = (account.tokenVersion || 0) + 1;
    account.isActive = Boolean(body.isActive);
    changes.isActive = account.isActive;
  }
  await account.save();
  await audit(req, { action: 'account.update', entityType: 'employee', entityId: employee._id, entityLabel: employee.name, after: changes });
  return PmeEmployee.findById(employee._id).populate('account', 'phone isActive lastLogin pmeInfo.profile').lean();
};

const TEAM_FIELDS = ['name', 'leader', 'members', 'availability', 'vehicle', 'zones', 'sharedPhone', 'isActive'];

async function checkTeamMembers(req, body) {
  const ids = [...new Set([...(body.members ?? []), body.leader].filter(Boolean).map(String))];
  if (!ids.length) return;
  const count = await PmeEmployee.countDocuments({ _id: { $in: ids }, pme: req.pme.id });
  if (count !== ids.length) throw httpError(400, 'Certains membres n’appartiennent pas à votre PME.');
  if (body.zones?.length) {
    const zoneCount = await Zone.countDocuments({ _id: { $in: body.zones }, assignedPME: req.pme.id });
    if (zoneCount !== body.zones.length) throw httpError(400, 'Une équipe ne peut couvrir que vos zones.');
  }
}

exports.listTeams = async (req) => {
  const [teams, busy] = await Promise.all([
    PmeTeam.find({ pme: req.pme.id }).populate('leader', 'name phone').populate('members', 'name phone role availability').populate('zones', 'name quartier').sort({ isActive: -1, name: 1 }).lean(),
    Collection.aggregate([{ $match: { pme: new mongoose.Types.ObjectId(String(req.pme.id)), status: { $in: ACTIVE } } }, { $group: { _id: '$team', count: { $sum: 1 } } }]),
  ]);
  return teams.map((team) => {
    const active = busy.find((b) => String(b._id) === String(team._id))?.count ?? 0;
    return { ...team, activeMissions: active, state: team.availability === 'indisponible' || !team.isActive ? 'indisponible' : active ? 'en_mission' : 'disponible' };
  });
};

exports.createTeam = async (req, body) => {
  if (!String(body.name ?? '').trim()) throw httpError(400, 'Le nom de l’équipe est obligatoire.');
  await checkTeamMembers(req, body);
  const team = await PmeTeam.create({ pme: req.pme.id, ...pick(body, TEAM_FIELDS), leader: body.leader || null });
  await audit(req, { action: 'team.create', entityType: 'team', entityId: team._id, entityLabel: team.name });
  return team;
};

exports.updateTeam = async (req, id, body) => {
  assertId(id, 'Équipe');
  const team = await PmeTeam.findOne({ _id: id, pme: req.pme.id });
  if (!team) throw httpError(404, 'Équipe introuvable.');
  await checkTeamMembers(req, body);
  const changes = pick(body, TEAM_FIELDS);
  if (changes.leader === '') changes.leader = null;
  Object.assign(team, changes);
  await team.save();
  await audit(req, { action: 'team.update', entityType: 'team', entityId: team._id, entityLabel: team.name, after: changes });
  return team;
};

/* ---------- Historique des actions ---------- */

exports.getAudit = async (req) => AuditLog.find({ pme: req.pme.id }).sort({ createdAt: -1 }).limit(200).lean();

/* ---------- Tableau de bord ---------- */

exports.getOverview = async (req, period = 'mois') => {
  const days = PERIODS[period] ?? 30;
  const since = new Date(Date.now() - days * DAY);
  const now = Date.now();
  const pmeId = new mongoose.Types.ObjectId(String(req.pme.id));

  const [reports, refusedCount, collections, teams, employees, pme] = await Promise.all([
    CitizenReport.find({ assignedPME: pmeId }).select('status priority createdAt location category pmeFlag').lean(),
    CitizenReport.countDocuments({ pmeRefusals: { $elemMatch: { pme: pmeId, at: { $gte: since } } } }),
    Collection.find({ pme: pmeId }).populate('team', 'name').populate('collector', 'name').populate('destinationZtt', 'name zttInfo.centerName').lean(),
    exports.listTeams(req),
    PmeEmployee.find({ pme: pmeId, isActive: true }).lean(),
    User.findById(pmeId).select('name pmeInfo').lean(),
  ]);

  const inPeriod = (date) => date && new Date(date) >= since;
  const periodReports = reports.filter((r) => inPeriod(r.createdAt));
  const periodCollections = collections.filter((c) => inPeriod(c.createdAt) || inPeriod(c.scheduledDate));
  const countIn = (list, statuses) => list.filter((c) => statuses.includes(c.status)).length;

  const collectedKg = collections.filter((c) => inPeriod(c.collectedAt)).reduce((s, c) => s + (c.collectedWeight || 0), 0);
  const declaredKg = collections.filter((c) => inPeriod(c.delivery?.declaredAt)).reduce((s, c) => s + (c.delivery.declaredWeight || 0), 0);
  const receivedKg = collections.filter((c) => inPeriod(c.delivery?.confirmedAt)).reduce((s, c) => s + (c.delivery.receivedWeight || 0), 0);

  const alerts = [];
  collections.forEach((c) => {
    if (['planifiée', 'équipe_affectée'].includes(c.status) && c.scheduledDate && new Date(c.scheduledDate).getTime() + DAY < now) {
      alerts.push({ id: `late-${c._id}`, level: 'élevée', type: 'Mission en retard', title: `${c.ref} prévue le ${new Date(c.scheduledDate).toLocaleDateString('fr-FR')}`, location: c.location?.quartier, collectionId: c._id, date: c.scheduledDate });
    }
    if (c.status === 'livrée_ztt' && c.delivery?.declaredAt && new Date(c.delivery.declaredAt).getTime() + DAY < now) {
      alerts.push({ id: `ztt-${c._id}`, level: 'moyenne', type: 'Livraison non confirmée', title: `${c.ref} · ${c.delivery.declaredWeight} kg en attente de la ZTT`, location: c.destinationZtt?.zttInfo?.centerName || c.destinationZtt?.name, collectionId: c._id, date: c.delivery.declaredAt });
    }
    if (c.status === 'contestée') {
      alerts.push({ id: `contest-${c._id}`, level: 'urgente', type: 'Livraison contestée', title: `${c.ref} · ${c.delivery?.contestReason || 'contestée par la ZTT'}`, location: c.location?.quartier, collectionId: c._id, date: c.updatedAt });
    }
    if (c.hazardous && !TERMINAL.includes(c.status) && !DONE.includes(c.status)) {
      alerts.push({ id: `haz-${c._id}`, level: 'urgente', type: 'Déchets dangereux', title: `${c.ref} nécessite une procédure spécifique`, location: c.location?.quartier, collectionId: c._id, date: c.createdAt });
    }
  });
  reports.forEach((r) => {
    if (r.status === 'reçu' && now - new Date(r.createdAt).getTime() > (r.priority === 'urgente' ? 6 : 24) * HOUR) {
      alerts.push({ id: `rep-${r._id}`, level: r.priority === 'urgente' ? 'urgente' : 'élevée', type: 'Signalement non traité', title: `${reportRef(r._id)} en attente depuis ${Math.round((now - new Date(r.createdAt)) / HOUR)} h`, location: r.location?.quartier, reportId: r._id, date: r.createdAt });
    }
  });
  const rank = { urgente: 0, élevée: 1, moyenne: 2 };
  alerts.sort((a, b) => rank[a.level] - rank[b.level] || new Date(a.date) - new Date(b.date));

  const activities = collections
    .flatMap((c) => (c.history ?? []).map((h) => ({ ...h, ref: c.ref, collectionId: c._id, quartier: c.location?.quartier })))
    .sort((a, b) => new Date(b.at) - new Date(a.at))
    .slice(0, 12);

  const upcoming = collections
    .filter((c) => PLANNED.includes(c.status) && c.scheduledDate && new Date(c.scheduledDate).getTime() >= now - DAY)
    .sort((a, b) => new Date(a.scheduledDate) - new Date(b.scheduledDate))
    .slice(0, 8);

  const buckets = days <= 31 ? days : Math.ceil(days / 7);
  const step = days <= 31 ? DAY : 7 * DAY;
  const chart = Array.from({ length: Math.min(buckets, 31) }, (_, i) => {
    const start = now - (Math.min(buckets, 31) - i) * step;
    const end = start + step;
    const kg = collections.filter((c) => c.collectedAt && new Date(c.collectedAt) >= start && new Date(c.collectedAt) < end).reduce((s, c) => s + (c.collectedWeight || 0), 0);
    return { label: new Date(end - 1).toLocaleDateString('fr-FR', step === DAY ? { day: 'numeric' } : { day: 'numeric', month: 'short' }), value: Math.round(kg) };
  });

  return {
    period,
    pme: { name: pme?.pmeInfo?.businessName || pme?.name },
    reports: {
      received: periodReports.length,
      pending: reports.filter((r) => r.status === 'reçu').length,
      accepted: reports.filter((r) => ['acceptée', 'en_route'].includes(r.status)).length,
      refused: refusedCount,
      closed: periodReports.filter((r) => ['collectée', 'livrée_ztt', 'tri_effectué', 'disponible_matière', 'récupéré_usine', 'annulée', 'rejetée'].includes(r.status)).length,
    },
    collections: {
      planned: countIn(collections, ['acceptée', 'planifiée', 'équipe_affectée']),
      inProgress: countIn(collections, ACTIVE),
      done: countIn(periodCollections, DONE),
      postponed: countIn(collections, ['reportée']),
      cancelled: countIn(periodCollections, ['annulée', 'impossible', 'refusée']),
    },
    teams: {
      available: teams.filter((t) => t.state === 'disponible').length,
      onMission: teams.filter((t) => t.state === 'en_mission').length,
      unavailable: teams.filter((t) => t.state === 'indisponible').length,
      employees: employees.length,
      employeesAvailable: employees.filter((e) => e.availability === 'disponible').length,
    },
    quantities: { collectedKg, declaredKg, receivedKg, awaitingConfirmation: countIn(collections, ['livrée_ztt']) },
    alerts,
    activities,
    upcoming,
    chart,
  };
};

/* ---------- Côté ZTT : confirmation des livraisons ---------- */

exports.listZttDeliveries = async (zttId, status = 'livrée_ztt') => {
  return Collection.find({ 'delivery.ztt': zttId, status: { $in: String(status).split(',') } })
    .populate('pme', 'name phone pmeInfo.businessName')
    .populate('team', 'name')
    .sort({ 'delivery.declaredAt': -1 })
    .limit(200)
    .lean();
};

exports.confirmZttDelivery = async (zttUser, id, body) => {
  assertId(id, 'Livraison');
  const collection = await Collection.findOne({ _id: id, 'delivery.ztt': zttUser._id });
  if (!collection) throw httpError(404, 'Livraison introuvable.');
  if (collection.status !== 'livrée_ztt') throw httpError(400, 'Cette livraison n’est pas en attente de confirmation.');
  const received = Number(body.receivedWeight);
  if (!(received >= 0)) throw httpError(400, 'Indiquez la quantité réellement reçue.');
  const declared = collection.delivery.declaredWeight;
  const gapReason = String(body.gapReason ?? '').trim();
  if (Math.abs(received - declared) > 0.5 && gapReason.length < 3) throw httpError(400, 'Précisez le motif de l’écart entre la quantité déclarée et la quantité reçue.');

  const entry = await ZTTEntry.create({
    ztt: zttUser._id,
    report: collection.report,
    pmeCollection: collection._id,
    pme: collection.pme,
    receivedWeight: received,
    declaredWeight: declared,
    gapReason: gapReason || undefined,
    confirmedBy: zttUser.name,
    notes: [collection.client?.name, collection.ref, body.notes].filter(Boolean).join(' · '),
  });

  collection.delivery.receivedWeight = received;
  collection.delivery.confirmedAt = new Date();
  collection.delivery.confirmedBy = zttUser.name;
  collection.delivery.gapReason = gapReason || undefined;
  collection.delivery.zttEntry = entry._id;
  collection.history.push({ status: 'réception_confirmée', from: 'livrée_ztt', reason: gapReason || undefined, by: zttUser._id, byName: zttUser.zttInfo?.centerName || zttUser.name, byRole: 'ztt', at: new Date() });
  collection.status = 'réception_confirmée';
  await collection.save();

  if (collection.report) await CitizenReport.updateOne({ _id: collection.report }, { zttEntry: entry._id });

  await createNotification(collection.pme, 'delivery_confirmed', 'Réception confirmée par la ZTT', `${collection.ref} : ${received} kg reçus${Math.abs(received - declared) > 0.5 ? ` (déclaré : ${declared} kg)` : ''}. Vous pouvez clôturer la collecte.`, { type: 'collection', id: collection._id }, 'medium', '/pme/collectes');
  return collection;
};

exports.contestZttDelivery = async (zttUser, id, body) => {
  assertId(id, 'Livraison');
  const collection = await Collection.findOne({ _id: id, 'delivery.ztt': zttUser._id });
  if (!collection) throw httpError(404, 'Livraison introuvable.');
  if (collection.status !== 'livrée_ztt') throw httpError(400, 'Cette livraison n’est pas en attente de confirmation.');
  const reason = String(body.reason ?? '').trim();
  if (reason.length < 3) throw httpError(400, 'Le motif de la contestation est obligatoire.');
  collection.delivery.contestReason = reason;
  collection.history.push({ status: 'contestée', from: 'livrée_ztt', reason, by: zttUser._id, byName: zttUser.zttInfo?.centerName || zttUser.name, byRole: 'ztt', at: new Date() });
  collection.status = 'contestée';
  collection.statusReason = reason;
  await collection.save();
  await createNotification(collection.pme, 'delivery_contested', 'Livraison contestée', `${collection.ref} : ${reason}`, { type: 'collection', id: collection._id }, 'urgent', '/pme/collectes');
  return collection;
};
