// API terrain des PME : missions du collecteur connecté, avancement, photos et synchronisation hors ligne.
// Utilisée à l'identique par l'application mobile (Flutter) et par la page web « Mes missions ».
const fs = require('fs');
const mongoose = require('mongoose');
const Collection = require('../models/Collection.model');
const PmeEmployee = require('../models/PmeEmployee.model');
const PmeTeam = require('../models/PmeTeam.model');
const User = require('../models/User.model');
const cloudinary = require('../config/cloudinary');
const pmeModule = require('./pmeModule.service');
const { PROFILES } = require('../config/pmePermissions');
const { principal } = require('../utils/orgAccounts');
const { httpError } = require('../utils/httpError');
const { reserve, complete, IdempotencyError } = require('../utils/idempotency');

const DAY = 24 * 3600 * 1000;
const TERMINAL = ['clôturée', 'refusée', 'annulée', 'impossible'];
const FINISHED = [...TERMINAL, 'réception_confirmée'];

// Étapes qu'un agent peut déclarer depuis le terrain. Planifier, affecter ou clôturer reste au bureau.
const FIELD_STATUSES = ['en_route', 'sur_site', 'collecte_en_cours', 'collectée', 'en_transport', 'livrée_ztt', 'reportée', 'impossible'];

const MAX_SYNC_OPERATIONS = 50;

/* ---------- Périmètre : ce que l'agent connecté a le droit de voir ---------- */

async function teamsOf(req) {
  if (!req.pme.employee) return [];
  const asLeader = PROFILES[req.pme.profile]?.permissions.includes('field.team');
  const filter = { pme: req.pme.id, isActive: true, $or: [{ members: req.pme.employee }, { leader: req.pme.employee }] };
  const teams = await PmeTeam.find(filter).select('name leader members vehicle').lean();
  return teams.map((t) => ({ ...t, isLeader: asLeader || String(t.leader) === String(req.pme.employee) }));
}

// Bureau (gérant, superviseur) : toutes les collectes de la PME.
// Chef d'équipe, chauffeur : celles de ses équipes. Collecteur : les siennes, et celles de son équipe sans collecteur désigné.
async function scopeFilter(req) {
  const base = { pme: new mongoose.Types.ObjectId(String(req.pme.id)) };
  if (!PROFILES[req.pme.profile]?.field) return base;
  if (!req.pme.employee) return { ...base, _id: null };
  const teams = await teamsOf(req);
  const led = teams.filter((t) => t.isLeader).map((t) => t._id);
  const member = teams.map((t) => t._id);
  return {
    ...base,
    $or: [{ collector: req.pme.employee }, { team: { $in: led } }, { team: { $in: member }, collector: null }]
  };
}

const MISSION_POPULATE = [
  { path: 'team', select: 'name vehicle' },
  { path: 'collector', select: 'name phone' },
  { path: 'destinationZtt', select: 'name phone zttInfo.centerName zttInfo.address location' },
  { path: 'report', select: 'category description photos priority size' },
  { path: 'zone', select: 'name quartier commune' }
];

// Ce dont l'agent a besoin sur le terrain, sans les champs internes de la PME
function presentMission(c) {
  return {
    _id: c._id,
    ref: c.ref,
    status: c.status,
    statusReason: c.statusReason,
    origin: c.origin,
    scheduledDate: c.scheduledDate,
    slot: c.slot,
    client: c.client,
    location: c.location,
    zone: c.zone,
    wasteType: c.wasteType,
    hazardous: c.hazardous,
    estimatedWeight: c.estimatedWeight,
    report: c.report ? { category: c.report.category, description: c.report.description, photos: c.report.photos, priority: c.report.priority, size: c.report.size } : null,
    team: c.team,
    collector: c.collector,
    vehicle: c.vehicle,
    destinationZtt: c.destinationZtt,
    collectedWeight: c.collectedWeight,
    collectedAt: c.collectedAt,
    observations: c.observations,
    photosBefore: c.photosBefore ?? [],
    photosAfter: c.photosAfter ?? [],
    delivery: c.delivery ? { declaredWeight: c.delivery.declaredWeight, declaredAt: c.delivery.declaredAt, receivedWeight: c.delivery.receivedWeight, confirmedAt: c.delivery.confirmedAt, contestReason: c.delivery.contestReason } : null,
    history: (c.history ?? []).map((h) => ({ status: h.status, from: h.from, action: h.action, reason: h.reason, byName: h.byName, at: h.at, clientAt: h.clientAt })),
    updatedAt: c.updatedAt
  };
}

async function findMission(req, id) {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, 'Mission introuvable.', 'MISSION_NOT_FOUND');
  const mission = await Collection.findOne({ ...(await scopeFilter(req)), _id: id }).populate(MISSION_POPULATE).lean();
  if (!mission) throw httpError(404, 'Mission introuvable ou non affectée à vous.', 'MISSION_NOT_FOUND');
  return mission;
}

/* ---------- Lecture ---------- */

exports.me = async (req) => {
  const [pme, employee, teams, ztts] = await Promise.all([
    User.findById(req.pme.id).select('name phone pmeInfo.businessName pmeInfo.defaultZtt').lean(),
    req.pme.employee ? PmeEmployee.findById(req.pme.employee).select('name phone role availability').lean() : null,
    teamsOf(req),
    User.find(principal('ztt', { isActive: { $ne: false } })).select('name phone zttInfo.centerName zttInfo.address location').lean()
  ]);
  return {
    user: { _id: req.user._id, name: req.user.name, phone: req.user.phone },
    pme: { _id: pme?._id, name: pme?.pmeInfo?.businessName || pme?.name, phone: pme?.phone, defaultZtt: pme?.pmeInfo?.defaultZtt ?? null },
    profile: req.pme.profile,
    profileLabel: PROFILES[req.pme.profile]?.label,
    permissions: req.pme.permissions,
    employee,
    teams: teams.map((t) => ({ _id: t._id, name: t.name, vehicle: t.vehicle, isLeader: t.isLeader })),
    ztts,
    fieldStatuses: FIELD_STATUSES,
    serverTime: new Date()
  };
};

// Missions à faire et récemment terminées. Avec ?since=<date>, seulement celles modifiées depuis
// (synchronisation incrémentale) ; « activeIds » permet à l'application de retirer celles qui ne la concernent plus.
exports.listMissions = async (req) => {
  const scope = await scopeFilter(req);
  const recent = new Date(Date.now() - 3 * DAY);
  const visible = { ...scope, $and: [{ $or: [{ status: { $nin: FINISHED } }, { updatedAt: { $gte: recent } }] }] };
  const since = req.query.since ? new Date(req.query.since) : null;
  const filter = since && !Number.isNaN(since.getTime()) ? { ...visible, updatedAt: { $gt: since } } : visible;
  const serverTime = new Date();
  const [missions, ids] = await Promise.all([
    Collection.find(filter).populate(MISSION_POPULATE).sort({ scheduledDate: 1, createdAt: 1 }).limit(300).lean(),
    Collection.find(visible).select('_id').limit(1000).lean()
  ]);
  return { missions: missions.map(presentMission), activeIds: ids.map((m) => m._id), serverTime };
};

exports.getMission = async (req, id) => presentMission(await findMission(req, id));

/* ---------- Avancement ---------- */

exports.missionStatus = async (req, id, body = {}) => {
  if (!FIELD_STATUSES.includes(body.status)) throw httpError(400, 'Cette étape ne se déclare pas depuis le terrain.', 'STATUS_NOT_ALLOWED');
  await findMission(req, id);
  const payload = {
    status: body.status,
    reason: body.reason,
    scheduledDate: body.status === 'reportée' ? body.scheduledDate : undefined,
    collectedWeight: body.collectedWeight,
    observations: body.observations,
    declaredWeight: body.declaredWeight,
    ztt: body.ztt,
    clientAt: body.clientAt,
    via: body.via === 'web' ? 'web' : 'app'
  };
  await pmeModule.changeStatus(req, id, payload);
  return exports.getMission(req, id);
};

exports.addPhotos = async (req, id, files = [], kind) => {
  if (!['before', 'after'].includes(kind)) throw httpError(400, 'Précisez s’il s’agit des photos avant ou après la collecte.');
  if (!files.length) throw httpError(400, 'Ajoutez au moins une photo.');
  const mission = await findMission(req, id);
  if (TERMINAL.includes(mission.status)) throw httpError(400, 'Cette mission est terminée.');
  const urls = [];
  try {
    for (const file of files) {
      const result = await cloudinary.uploader.upload(file.path, { folder: 'covades/collections', resource_type: 'image' });
      urls.push(result.secure_url);
    }
  } catch (error) {
    throw httpError(502, 'Les photos n’ont pas pu être enregistrées. Réessayez.', 'PHOTO_UPLOAD_FAILED');
  } finally {
    // Les fichiers reçus ne restent pas sur le serveur : ils sont hébergés sur Cloudinary
    await Promise.all(files.map((file) => fs.promises.unlink(file.path).catch(() => {})));
  }
  const field = kind === 'before' ? 'photosBefore' : 'photosAfter';
  await Collection.updateOne({ _id: mission._id }, { $push: { [field]: { $each: urls }, history: { status: mission.status, action: `${urls.length} photo(s) ${kind === 'before' ? 'avant' : 'après'} collecte`, by: req.user._id, byName: req.user.name, byRole: req.user.role, at: new Date() } } });
  return exports.getMission(req, id);
};

/* ---------- Synchronisation hors ligne ---------- */

const OPERATIONS = {
  'mission.status': (req, op) => exports.missionStatus(req, op.missionId, { ...op.payload, clientAt: op.clientAt ?? op.payload?.clientAt })
};

// Rejoue, dans l'ordre, les actions enregistrées hors ligne. Chaque opération porte un identifiant
// unique choisi par l'application : renvoyée deux fois, elle n'est exécutée qu'une fois.
// Une opération refusée n'arrête pas les suivantes ; l'application affiche le motif à l'agent.
exports.sync = async (req, body = {}) => {
  const operations = Array.isArray(body.operations) ? body.operations : null;
  if (!operations) throw httpError(400, 'Liste d’opérations manquante.');
  if (operations.length > MAX_SYNC_OPERATIONS) throw httpError(400, `${MAX_SYNC_OPERATIONS} opérations au plus par envoi.`);

  const results = [];
  for (const op of operations) {
    const id = op?.id;
    const handler = OPERATIONS[op?.type];
    if (!handler) {
      results.push({ id, ok: false, status: 400, code: 'UNKNOWN_OPERATION', message: 'Type d’opération inconnu.' });
      continue;
    }
    let reservation;
    try {
      reservation = await reserve(req.user._id, id, `sync ${op.type}`);
    } catch (error) {
      if (!(error instanceof IdempotencyError)) throw error;
      results.push({ id, ok: false, status: error.statusCode, code: error.code, message: error.message });
      continue;
    }
    if (reservation.replay) {
      results.push({ ...reservation.replay.body, id, duplicate: true });
      continue;
    }
    try {
      const data = await handler(req, op);
      const result = { id, ok: true, status: 200, data };
      await complete(reservation.record, 200, result);
      results.push(result);
    } catch (error) {
      const status = error.statusCode || 500;
      const result = { id, ok: false, status, code: error.code || (status === 400 ? 'REJECTED' : undefined), message: status >= 500 ? 'Erreur du serveur : l’opération sera renvoyée.' : error.message };
      await complete(reservation.record, status, result);
      results.push(result);
    }
  }
  return { results, serverTime: new Date() };
};
