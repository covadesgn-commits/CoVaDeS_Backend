const mongoose = require('mongoose');
const CitizenReport = require('../models/CitizenReport.model');
const Zone = require('../models/Zone.model');
const User = require('../models/User.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const Commune = require('../models/Commune.model');
const AuditLog = require('../models/AuditLog.model');
const ActorObservation = require('../models/ActorObservation.model');
const MairieCase = require('../models/MairieCase.model');
const MairieInspection = require('../models/MairieInspection.model');
const { PROFILES } = require('../config/mairiePermissions');
const { communeMatch, reportFilter, zoneFilter } = require('../utils/commune');
const { createNotification } = require('../utils/notifications');
const { principal } = require('../utils/orgAccounts');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const DONE = ['collectée', 'livrée_ztt', 'tri_effectué', 'disponible_matière', 'récupéré_usine'];
const CLOSED = [...DONE, 'rejetée', 'annulée'];
const PERIODS = { jour: 1, semaine: 7, mois: 30, trimestre: 90, annee: 365 };

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function toKg(item) {
  const quantity = Number(item?.quantity) || 0;
  return item?.unit === 'tonnes' ? quantity * 1000 : quantity;
}

function reference(id) {
  return `S-${String(id).slice(-4).toUpperCase()}`;
}

function actorName(user) {
  return user?.pmeInfo?.businessName || user?.zttInfo?.centerName || user?.factoryInfo?.factoryName || user?.name || '—';
}

async function audit(req, data) {
  await AuditLog.create({ commune: req.mairie.commune, user: req.user._id, userName: req.user.name, ...data });
}

exports.settingsOf = settingsOf;
async function settingsOf(commune) {
  const doc = commune ? await Commune.findOne({ name: communeMatch(commune) }).lean() : null;
  return { ...new Commune().toObject().settings, ...(doc?.settings ?? {}) };
}

/* ---------- Contexte et paramètres de la commune ---------- */

exports.getContext = async (req) => {
  const { commune, profile, permissions } = req.mairie;
  let doc = commune ? await Commune.findOne({ name: communeMatch(commune) }).lean() : null;
  if (commune && !doc) doc = (await Commune.create({ name: commune })).toObject();
  return {
    commune,
    communeInfo: doc,
    profile,
    profileLabel: PROFILES[profile]?.label,
    permissions,
    profiles: Object.entries(PROFILES).map(([value, p]) => ({ value, label: p.label, permissions: p.permissions }))
  };
};

const COMMUNE_FIELDS = ['code', 'region', 'prefecture', 'address', 'phone', 'email', 'responsible', 'sanitationService'];
const SETTING_FIELDS = ['urgentDelayHours', 'normalDelayHours', 'uncollectedAlertDays', 'zttSaturationPercent', 'unit'];

exports.updateCommune = async (req, body) => {
  const doc = (await Commune.findOne({ name: communeMatch(req.mairie.commune) })) || new Commune({ name: req.mairie.commune });
  const before = doc.toObject();
  COMMUNE_FIELDS.forEach((field) => {
    if (body[field] !== undefined) doc[field] = body[field];
  });
  SETTING_FIELDS.forEach((field) => {
    if (body.settings?.[field] !== undefined) doc.settings[field] = body.settings[field];
  });
  await doc.save();
  await audit(req, {
    action: 'commune.update',
    entityType: 'commune',
    entityId: doc._id,
    entityLabel: doc.name,
    before: pick(before, [...COMMUNE_FIELDS, 'settings']),
    after: pick(doc.toObject(), [...COMMUNE_FIELDS, 'settings'])
  });
  return doc;
};

function pick(obj, fields) {
  return fields.reduce((acc, f) => ({ ...acc, [f]: obj?.[f] }), {});
}

/* ---------- Signalements ---------- */

const REPORT_POPULATE = [
  { path: 'citizen', select: 'name phone' },
  { path: 'assignedPME', select: 'name phone pmeInfo.businessName' },
  { path: 'assignedCollector', select: 'name phone' },
  { path: 'assignedZone', select: 'name quartier priority' },
  { path: 'zttEntry', select: 'receivedWeight receivedDate sortingCompleted sortingCompletedDate sortedMaterials ztt', populate: { path: 'ztt', select: 'name zttInfo.centerName' } }
];

function maskPhone(phone) {
  return phone ? `${phone.slice(0, 7)} •• •• ${phone.slice(-2)}` : null;
}

function presentReport(report, permissions) {
  const r = report.toObject ? report.toObject() : report;
  if (r.citizen && !permissions.includes('reports.act')) {
    r.citizen = { _id: r.citizen._id, name: r.citizen.name ? `${r.citizen.name.split(' ')[0]} ${'•'.repeat(3)}` : 'Citoyen', phone: maskPhone(r.citizen.phone) };
  }
  r.reference = reference(r._id);
  return r;
}

exports.listReports = async (req) => {
  const reports = await CitizenReport.find(reportFilter(req.mairie.commune))
    .populate(REPORT_POPULATE)
    .sort({ createdAt: -1 })
    .limit(3000);
  return reports.map((r) => presentReport(r, req.mairie.permissions));
};

async function findCommuneReport(req, id) {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, 'Signalement introuvable.');
  const report = await CitizenReport.findOne({ _id: id, ...reportFilter(req.mairie.commune) });
  if (!report) throw httpError(404, 'Signalement introuvable dans votre commune.');
  return report;
}

exports.getReport = async (req, id) => {
  const report = await findCommuneReport(req, id);
  await report.populate(REPORT_POPULATE);
  const history = await AuditLog.find({ entityType: 'report', entityId: report._id }).sort({ createdAt: -1 }).lean();
  return { report: presentReport(report, req.mairie.permissions), history };
};

const ACTIONS = {
  observation: { label: 'Observation administrative', needsText: true },
  demande_information: { label: 'Demande d’informations', needsText: true, state: 'information_demandée', notify: true },
  urgence: { label: 'Signalement d’urgence', needsText: false, state: 'urgence_signalée', notify: true },
  verification: { label: 'Demande de vérification terrain', needsText: true, state: 'vérification_demandée', notify: true },
  contestation: { label: 'Contestation de la clôture', needsText: true, state: 'contesté', notify: true },
  reouverture: { label: 'Réouverture du dossier', needsText: true, state: 'rouvert', notify: true },
  transmission: { label: 'Transmission à la PME compétente', needsText: false, notify: true }
};

exports.reportAction = async (req, id, { action, text }) => {
  const rule = ACTIONS[action];
  if (!rule) throw httpError(400, 'Action inconnue.');
  const message = (text || '').trim();
  if (rule.needsText && message.length < 3) throw httpError(400, 'Précisez le motif de cette action.');

  const report = await findCommuneReport(req, id);
  const before = { status: report.status, priority: report.priority, assignedPME: report.assignedPME, followUp: report.mairieFollowUp?.state };

  if (action === 'urgence') {
    if (CLOSED.includes(report.status)) throw httpError(400, 'Ce signalement est déjà clôturé.');
    report.priority = 'urgente';
  }

  if (action === 'contestation' && !CLOSED.includes(report.status)) {
    throw httpError(400, 'Seule une clôture (résolu, rejeté ou annulé) peut être contestée.');
  }

  if (action === 'reouverture') {
    if (['rejetée', 'annulée'].includes(report.status)) report.status = 'reçu';
    else if (report.status === 'collectée' && report.mairieFollowUp?.state === 'contesté') report.status = 'acceptée';
    else throw httpError(400, 'Seul un dossier rejeté, annulé ou dont la collecte est contestée peut être rouvert.');
  }

  if (action === 'transmission') {
    const zone = report.assignedZone
      ? await Zone.findById(report.assignedZone)
      : await Zone.findOne(zoneFilter(req.mairie.commune, { quartier: communeMatch(report.location?.quartier || '') }));
    if (!zone?.assignedPME) throw httpError(400, 'Aucune PME n’est attribuée au quartier de ce signalement.');
    report.assignedZone = zone._id;
    report.assignedPME = zone.assignedPME;
    if (['rejetée', 'annulée'].includes(report.status)) report.status = 'reçu';
  }

  if (rule.state) report.mairieFollowUp = { state: rule.state, updatedAt: new Date() };
  report.mairieNotes.push({ action, text: message || rule.label, author: req.user._id, authorName: req.user.name });
  await report.save();

  const after = { status: report.status, priority: report.priority, assignedPME: report.assignedPME, followUp: report.mairieFollowUp?.state };
  await audit(req, { action: `report.${action}`, entityType: 'report', entityId: report._id, entityLabel: reference(report._id), before, after, reason: message || rule.label });

  if (rule.notify && report.assignedPME) {
    await createNotification(
      report.assignedPME,
      'system_alert',
      `Mairie : ${rule.label.toLowerCase()}`,
      `${reference(report._id)}${message ? ` · ${message}` : ''}`,
      { type: 'report', id: report._id },
      action === 'urgence' ? 'urgent' : 'high',
      '/pme/signalements'
    );
  }

  return exports.getReport(req, id);
};

/* ---------- Zones et quartiers ---------- */

const ZONE_FIELDS = ['name', 'quartier', 'code', 'sectors', 'population', 'households', 'area', 'accessibility', 'collectionFrequency', 'priority', 'floodRisk', 'gatheringPoints', 'mainProblems', 'notes'];

exports.listZones = async (req) => {
  const zones = await Zone.find(zoneFilter(req.mairie.commune)).populate('assignedPME', 'name phone pmeInfo.businessName').sort({ quartier: 1 }).lean();
  const reports = await CitizenReport.find({ ...reportFilter(req.mairie.commune), assignedZone: { $in: zones.map((z) => z._id) } })
    .select('assignedZone status collectionDate updatedAt')
    .lean();

  return zones.map((zone) => {
    const own = reports.filter((r) => String(r.assignedZone) === String(zone._id));
    const done = own.filter((r) => DONE.includes(r.status));
    const last = done.map((r) => r.collectionDate || r.updatedAt).sort((a, b) => new Date(b) - new Date(a))[0] || null;
    return { ...zone, stats: { total: own.length, open: own.filter((r) => !CLOSED.includes(r.status)).length, done: done.length, lastIntervention: last } };
  });
};

function square([lng, lat], d = 0.005) {
  return [[[lng - d, lat - d], [lng + d, lat - d], [lng + d, lat + d], [lng - d, lat + d], [lng - d, lat - d]]];
}

function sanitizeZone(body) {
  const data = pick(body, ZONE_FIELDS);
  Object.keys(data).forEach((k) => data[k] === undefined && delete data[k]);
  if (data.sectors) data.sectors = data.sectors.map((s) => String(s).trim()).filter(Boolean);
  if (data.mainProblems) data.mainProblems = data.mainProblems.map((s) => String(s).trim()).filter(Boolean);
  if (data.gatheringPoints) data.gatheringPoints = data.gatheringPoints.filter((p) => p?.name);
  return data;
}

async function checkPme(pmeId) {
  if (!pmeId) return null;
  const pme = await User.findOne(principal('pme', { _id: pmeId, isActive: true }));
  if (!pme) throw httpError(400, 'PME introuvable ou inactive.');
  return pme._id;
}

exports.createZone = async (req, body) => {
  const data = sanitizeZone(body);
  if (!data.quartier) throw httpError(400, 'Indiquez le nom du quartier.');
  const lng = Number(body.longitude);
  const lat = Number(body.latitude);
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || (!lng && !lat)) throw httpError(400, 'Indiquez la position du quartier (latitude et longitude).');

  const zone = await Zone.create({
    ...data,
    name: data.name || `Zone ${data.quartier}`,
    commune: req.mairie.commune,
    center: { type: 'Point', coordinates: [lng, lat] },
    boundaries: { type: 'Polygon', coordinates: square([lng, lat]) },
    assignedPME: await checkPme(body.assignedPME)
  });
  await audit(req, { action: 'zone.create', entityType: 'zone', entityId: zone._id, entityLabel: zone.quartier, after: data });
  return zone;
};

exports.updateZone = async (req, id, body) => {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, 'Quartier introuvable.');
  const zone = await Zone.findOne({ _id: id, ...zoneFilter(req.mairie.commune) });
  if (!zone) throw httpError(404, 'Quartier introuvable dans votre commune.');

  const data = sanitizeZone(body);
  const before = {};
  const after = {};
  Object.entries(data).forEach(([key, value]) => {
    if (JSON.stringify(zone[key]) !== JSON.stringify(value)) {
      before[key] = zone[key];
      after[key] = value;
      zone[key] = value;
    }
  });
  if (body.assignedPME !== undefined) {
    const pmeId = await checkPme(body.assignedPME);
    if (String(zone.assignedPME || '') !== String(pmeId || '')) {
      before.assignedPME = zone.assignedPME;
      after.assignedPME = pmeId;
      zone.assignedPME = pmeId;
      if (pmeId) {
        await createNotification(pmeId, 'system_alert', 'Nouvelle zone attribuée', `La mairie vous attribue le quartier ${zone.quartier || zone.name}.`, { type: 'other', id: zone._id }, 'high', '/pme');
      }
    }
  }
  if (!Object.keys(after).length) return zone;

  await zone.save();
  await audit(req, { action: 'zone.update', entityType: 'zone', entityId: zone._id, entityLabel: zone.quartier || zone.name, before, after, reason: body.reason });
  return zone;
};

/* ---------- ZTT et traitement ---------- */

async function communeEntries(commune) {
  const reportIds = await CitizenReport.find(reportFilter(commune)).distinct('_id');
  return ZTTEntry.find({ report: { $in: reportIds } })
    .populate('ztt', 'name phone zttInfo location isActive')
    .populate({ path: 'report', select: 'category location estimatedWeight actualWeight assignedPME status', populate: { path: 'assignedPME', select: 'name pmeInfo.businessName' } })
    .sort({ receivedDate: -1 })
    .lean();
}

exports.getZtt = async (req) => {
  const commune = req.mairie.commune;
  const settings = await settingsOf(commune);
  const entries = await communeEntries(commune);
  const materials = await MaterialAvailable.find({ zttEntry: { $in: entries.map((e) => e._id) } })
    .populate('reservedBy.factory', 'name factoryInfo.factoryName')
    .populate('recoveredBy.factory', 'name factoryInfo.factoryName')
    .sort({ createdAt: -1 })
    .lean();

  const located = await User.find({ ...principal('ztt'), ...(commune ? { 'location.commune': communeMatch(commune) } : {}) }).select('name phone zttInfo location isActive').lean();
  const byId = new Map(located.map((z) => [String(z._id), z]));
  entries.forEach((e) => e.ztt && byId.set(String(e.ztt._id), e.ztt));

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const ztts = [...byId.values()].map((ztt) => {
    const own = entries.filter((e) => String(e.ztt?._id) === String(ztt._id));
    const receivedToday = own.filter((e) => new Date(e.receivedDate) >= today).reduce((s, e) => s + (e.receivedWeight || 0), 0);
    const capacity = ztt.zttInfo?.capacity || 0;
    const usage = capacity ? Math.round((receivedToday / capacity) * 100) : null;
    return {
      ...ztt,
      stats: {
        entries: own.length,
        received: own.reduce((s, e) => s + (e.receivedWeight || 0), 0),
        pendingSorting: own.filter((e) => !e.sortingCompleted).reduce((s, e) => s + (e.receivedWeight || 0), 0),
        receivedToday,
        usage,
        saturated: usage !== null && usage >= settings.zttSaturationPercent
      }
    };
  });

  return { settings, ztts, entries, materials };
};

/* ---------- Acteurs et partenaires ---------- */

exports.communeActors = communeActors;
async function communeActors(commune) {
  const zones = await Zone.find(zoneFilter(commune)).select('_id assignedPME quartier name').lean();
  const pmeQuery = principal('pme');
  if (commune) {
    pmeQuery.$or = [
      { _id: { $in: zones.map((z) => z.assignedPME).filter(Boolean) } },
      { 'pmeInfo.zone': { $in: zones.map((z) => z._id) } },
      { 'location.commune': communeMatch(commune) }
    ];
  }
  const pmes = await User.find(pmeQuery).select('name phone email location pmeInfo isActive createdAt').lean();
  const { ztts, materials } = await exports.getZtt({ mairie: { commune } });
  const factoryIds = new Set(materials.flatMap((m) => [m.reservedBy?.factory?._id, m.recoveredBy?.factory?._id]).filter(Boolean).map(String));
  const factories = await User.find({
    ...principal('factory'),
    $or: [{ _id: { $in: [...factoryIds] } }, ...(commune ? [{ 'location.commune': communeMatch(commune) }] : [{}])]
  })
    .select('name phone email location factoryInfo isActive createdAt')
    .lean();

  return {
    pmes: pmes.map((p) => ({ ...p, zones: zones.filter((z) => String(z.assignedPME) === String(p._id)).map((z) => z.quartier || z.name) })),
    ztts,
    factories: factories.map((f) => ({
      ...f,
      stats: {
        reserved: materials.filter((m) => String(m.reservedBy?.factory?._id) === String(f._id)).length,
        recovered: materials.filter((m) => String(m.recoveredBy?.factory?._id) === String(f._id)).reduce((s, m) => s + toKg(m), 0)
      }
    }))
  };
}

exports.getActors = async (req) => {
  const actors = await communeActors(req.mairie.commune);
  const observations = await ActorObservation.find(req.mairie.commune ? { commune: communeMatch(req.mairie.commune) } : {}).sort({ createdAt: -1 }).lean();
  return { ...actors, observations };
};

exports.addObservation = async (req, actorId, text) => {
  const message = (text || '').trim();
  if (message.length < 3) throw httpError(400, 'Rédigez l’observation.');
  const { pmes, ztts, factories } = await communeActors(req.mairie.commune);
  const actor = [...pmes, ...ztts, ...factories].find((a) => String(a._id) === String(actorId));
  if (!actor) throw httpError(404, 'Cet acteur n’intervient pas dans votre commune.');

  const observation = await ActorObservation.create({ commune: req.mairie.commune, actor: actor._id, author: req.user._id, authorName: req.user.name, text: message });
  await audit(req, { action: 'actor.observation', entityType: 'actor', entityId: actor._id, entityLabel: actorName(actor), reason: message });
  return observation;
};

/* ---------- Utilisateurs de la mairie ---------- */

function staffFilter(commune) {
  return { role: 'mairie', $or: [{ 'mairieInfo.commune': communeMatch(commune) }, { 'location.commune': communeMatch(commune) }] };
}

exports.listUsers = async (req) => {
  const users = await User.find(staffFilter(req.mairie.commune)).select('name phone email mairieInfo isActive lastLogin createdAt').sort({ createdAt: 1 }).lean();
  return users.map((u) => ({ ...u, profile: PROFILES[u.mairieInfo?.profile] ? u.mairieInfo.profile : 'admin_communal' }));
};

exports.createUser = async (req, { name, phone, password, profile, email }) => {
  if (!name?.trim() || !phone?.trim()) throw httpError(400, 'Nom et téléphone obligatoires.');
  if (!PROFILES[profile]) throw httpError(400, 'Profil inconnu.');
  if (!password || password.length < 6) throw httpError(400, 'Le mot de passe doit contenir au moins 6 caractères.');
  if (await User.findOne({ phone: phone.trim() })) throw httpError(400, 'Ce numéro est déjà utilisé par un compte.');

  const user = await User.create({
    name: name.trim(),
    phone: phone.trim(),
    email: email?.trim() || undefined,
    password,
    role: 'mairie',
    isPhoneVerified: true,
    location: { type: 'Point', coordinates: [0, 0], commune: req.mairie.commune },
    mairieInfo: { commune: req.mairie.commune, profile, createdBy: req.user._id }
  });
  await audit(req, { action: 'user.create', entityType: 'user', entityId: user._id, entityLabel: user.name, after: { profile, phone: user.phone } });
  return exports.listUsers(req);
};

exports.updateUser = async (req, id, { profile, isActive }) => {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, 'Utilisateur introuvable.');
  if (String(id) === String(req.user._id)) throw httpError(400, 'Vous ne pouvez pas modifier votre propre profil ou statut.');
  const user = await User.findOne({ _id: id, ...staffFilter(req.mairie.commune) });
  if (!user) throw httpError(404, 'Utilisateur introuvable dans votre commune.');

  const before = { profile: user.mairieInfo?.profile, isActive: user.isActive };
  if (profile !== undefined) {
    if (!PROFILES[profile]) throw httpError(400, 'Profil inconnu.');
    user.mairieInfo = { ...(user.mairieInfo?.toObject?.() ?? user.mairieInfo ?? {}), commune: user.mairieInfo?.commune || req.mairie.commune, profile };
  }
  if (isActive !== undefined) user.isActive = Boolean(isActive);
  await user.save();
  await audit(req, { action: 'user.update', entityType: 'user', entityId: user._id, entityLabel: user.name, before, after: { profile: user.mairieInfo?.profile, isActive: user.isActive } });
  return exports.listUsers(req);
};

exports.getAudit = async (req, { entityType, limit }) => {
  const query = req.mairie.commune ? { commune: communeMatch(req.mairie.commune) } : {};
  if (entityType) query.entityType = entityType;
  return AuditLog.find(query).sort({ createdAt: -1 }).limit(Math.min(Number(limit) || 300, 1000)).lean();
};

/* ---------- Tableau de bord ---------- */

function bucketsFor(period, start) {
  if (period === 'annee') {
    return Array.from({ length: 12 }, (_, i) => {
      const d = new Date();
      d.setDate(1);
      d.setHours(0, 0, 0, 0);
      d.setMonth(d.getMonth() - (11 - i));
      const end = new Date(d);
      end.setMonth(end.getMonth() + 1);
      return { label: d.toLocaleDateString('fr-FR', { month: 'short' }), start: d, end };
    });
  }
  if (period === 'jour') {
    return Array.from({ length: 24 }, (_, i) => {
      const d = new Date(start.getTime() + i * HOUR);
      return { label: `${d.getHours()} h`, start: d, end: new Date(d.getTime() + HOUR) };
    });
  }
  const days = PERIODS[period];
  const step = period === 'trimestre' ? 7 : 1;
  const count = Math.ceil(days / step);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(start.getTime() + i * step * DAY);
    return { label: d.toLocaleDateString('fr-FR', { day: 'numeric', month: step > 1 ? 'short' : undefined }), start: d, end: new Date(d.getTime() + step * DAY) };
  });
}

const inRange = (date, from, to = new Date(8.64e15)) => date && new Date(date) >= from && new Date(date) < to;

exports.getOverview = async (req, period = 'mois') => {
  const commune = req.mairie.commune;
  const key = PERIODS[period] ? period : 'mois';
  const now = new Date();
  const start = key === 'jour' ? new Date(new Date().setHours(0, 0, 0, 0)) : new Date(now.getTime() - PERIODS[key] * DAY);
  const settings = await settingsOf(commune);

  const reports = await CitizenReport.find(reportFilter(commune)).populate('assignedPME', 'name pmeInfo.businessName').populate('assignedZone', 'quartier name').lean();
  const zones = await Zone.find(zoneFilter(commune)).populate('assignedPME', 'name pmeInfo.businessName').lean();
  const { ztts, entries, materials } = await exports.getZtt(req);
  const actors = await communeActors(commune);
  const logs = await AuditLog.find(commune ? { commune: communeMatch(commune) } : {}).sort({ createdAt: -1 }).limit(30).lean();

  const open = reports.filter((r) => !CLOSED.includes(r.status));
  const created = reports.filter((r) => inRange(r.createdAt, start));
  const doneInPeriod = reports.filter((r) => DONE.includes(r.status) && inRange(r.collectionDate || r.updatedAt, start));
  const ageHours = (r) => (now - new Date(r.createdAt)) / HOUR;

  const collectedKg = doneInPeriod.reduce((s, r) => s + (r.actualWeight || r.estimatedWeight || 0), 0);
  const weighed = doneInPeriod.filter((r) => r.actualWeight > 0).length;
  const periodEntries = entries.filter((e) => inRange(e.receivedDate, start));
  const sortedEntries = entries.filter((e) => e.sortingCompleted && inRange(e.sortingCompletedDate, start));
  const recovered = materials.filter((m) => m.status === 'récupéré' && inRange(m.recoveredBy?.recoveredDate || m.updatedAt, start));

  const place = (r) => r.location?.quartier || r.assignedZone?.quartier || 'Lieu non précisé';
  const owner = (r) => (r.assignedPME ? actorName(r.assignedPME) : 'Mairie (aucune PME)');

  const alerts = [];
  open
    .filter((r) => r.priority === 'urgente' && ageHours(r) > settings.urgentDelayHours)
    .forEach((r) => alerts.push({ id: `u-${r._id}`, level: 'urgente', type: 'Urgence non traitée', title: `${reference(r._id)} · urgent depuis ${Math.round(ageHours(r))} h`, location: place(r), date: r.createdAt, origin: 'Citoyen', owner: owner(r), status: r.status, reportId: r._id }));
  open
    .filter((r) => r.priority !== 'urgente' && ageHours(r) > settings.normalDelayHours)
    .forEach((r) => alerts.push({ id: `d-${r._id}`, level: 'élevée', type: 'Délai dépassé', title: `${reference(r._id)} · ouvert depuis ${Math.round(ageHours(r) / 24)} j`, location: place(r), date: r.createdAt, origin: 'Citoyen', owner: owner(r), status: r.status, reportId: r._id }));
  open
    .filter((r) => !r.assignedPME)
    .forEach((r) => alerts.push({ id: `h-${r._id}`, level: 'élevée', type: 'Hors zone', title: `${reference(r._id)} · aucune PME ne couvre ce quartier`, location: place(r), date: r.createdAt, origin: 'Citoyen', owner: 'Mairie', status: r.status, reportId: r._id }));
  zones.forEach((zone) => {
    const own = reports.filter((r) => String(r.assignedZone?._id) === String(zone._id));
    const lastDone = own.filter((r) => DONE.includes(r.status)).map((r) => new Date(r.collectionDate || r.updatedAt)).sort((a, b) => b - a)[0];
    if (!zone.assignedPME) {
      alerts.push({ id: `z-${zone._id}`, level: 'élevée', type: 'Quartier sans PME', title: `${zone.quartier || zone.name} n’est couvert par aucune PME`, location: zone.quartier || zone.name, date: zone.updatedAt, origin: 'Système', owner: 'Mairie', status: 'à attribuer' });
    } else if (own.some((r) => !CLOSED.includes(r.status)) && (!lastDone || now - lastDone > settings.uncollectedAlertDays * DAY)) {
      alerts.push({ id: `c-${zone._id}`, level: 'moyenne', type: 'Sans collecte', title: `${zone.quartier || zone.name} sans collecte depuis plus de ${settings.uncollectedAlertDays} j`, location: zone.quartier || zone.name, date: lastDone || zone.updatedAt, origin: 'Système', owner: actorName(zone.assignedPME), status: 'à suivre' });
    }
  });
  ztts
    .filter((z) => z.stats.saturated)
    .forEach((z) => alerts.push({ id: `t-${z._id}`, level: 'urgente', type: 'ZTT saturée', title: `${actorName(z)} à ${z.stats.usage} % de sa capacité journalière`, location: z.zttInfo?.address || '—', date: now, origin: 'Système', owner: actorName(z), status: 'à surveiller' }));
  reports
    .filter((r) => r.mairieFollowUp?.state === 'contesté')
    .forEach((r) => alerts.push({ id: `k-${r._id}`, level: 'moyenne', type: 'Clôture contestée', title: `${reference(r._id)} · clôture contestée par la mairie`, location: place(r), date: r.mairieFollowUp.updatedAt, origin: 'Mairie', owner: owner(r), status: r.status, reportId: r._id }));
  // Priorité 2 : plaintes en retard et actions correctives échues
  const scope = commune ? { commune: communeMatch(commune) } : {};
  const [lateCases, lateActions] = await Promise.all([
    MairieCase.find({ ...scope, status: { $in: MairieCase.OPEN }, dueAt: { $lt: now } }).select('ref quartier priority dueAt status target').populate('target', 'name pmeInfo.businessName zttInfo.centerName').lean(),
    MairieInspection.find({ ...scope, status: { $in: ['action_demandée', 'répondu'] }, 'correctiveAction.dueDate': { $lt: now } }).select('ref quartier pme correctiveAction status').populate('pme', 'name pmeInfo.businessName').lean()
  ]);
  lateCases.forEach((c) => alerts.push({ id: `p-${c._id}`, level: c.priority === 'urgente' ? 'urgente' : 'élevée', type: 'Plainte en retard', title: `${c.ref} · délai de traitement dépassé`, location: c.quartier, date: c.dueAt, origin: 'Mairie', owner: c.target ? actorName(c.target) : 'Mairie', status: c.status, link: '/mairie/plaintes' }));
  lateActions.forEach((i) => alerts.push({ id: `a-${i._id}`, level: 'moyenne', type: 'Action corrective échue', title: `${i.ref} · ${i.status === 'répondu' ? 'réponse à vérifier' : 'sans réponse de la PME'}`, location: i.quartier, date: i.correctiveAction.dueDate, origin: 'Contrôle', owner: actorName(i.pme), status: i.status, link: '/mairie/controles' }));

  const rank = { urgente: 0, élevée: 1, moyenne: 2 };
  alerts.sort((a, b) => rank[a.level] - rank[b.level] || new Date(b.date) - new Date(a.date));

  const activities = [];
  reports.forEach((r) => {
    activities.push({ date: r.createdAt, type: 'report', label: `Nouveau signalement ${reference(r._id)}`, detail: place(r) });
    if (r.collectionDate) activities.push({ date: r.collectionDate, type: 'collect', label: `Collecte effectuée ${reference(r._id)}`, detail: owner(r) });
    if (r.status === 'rejetée') activities.push({ date: r.updatedAt, type: 'reject', label: `Signalement rejeté ${reference(r._id)}`, detail: owner(r) });
  });
  entries.forEach((e) => {
    activities.push({ date: e.receivedDate, type: 'ztt', label: `Réception en ZTT · ${Math.round(e.receivedWeight)} kg`, detail: actorName(e.ztt) });
    if (e.sortingCompleted) activities.push({ date: e.sortingCompletedDate, type: 'sort', label: 'Tri terminé', detail: actorName(e.ztt) });
  });
  materials
    .filter((m) => m.status === 'récupéré')
    .forEach((m) => activities.push({ date: m.recoveredBy?.recoveredDate || m.updatedAt, type: 'factory', label: `Matières récupérées · ${Math.round(toKg(m))} kg de ${m.material}`, detail: actorName(m.recoveredBy?.factory) }));
  logs.forEach((l) => activities.push({ date: l.createdAt, type: 'mairie', action: l.action, label: `Mairie · ${l.action}`, detail: `${l.entityLabel || ''} · ${l.userName || ''}` }));
  activities.sort((a, b) => new Date(b.date) - new Date(a.date));

  const buckets = bucketsFor(key, start);
  const byCategory = {};
  created.forEach((r) => (byCategory[r.category] = (byCategory[r.category] || 0) + 1));
  const byQuartier = {};
  open.forEach((r) => (byQuartier[place(r)] = (byQuartier[place(r)] || 0) + 1));

  return {
    commune,
    period: key,
    from: start,
    settings,
    reports: {
      received: created.length,
      pending: open.filter((r) => r.status === 'reçu').length,
      accepted: open.filter((r) => r.status === 'acceptée').length,
      inProgress: open.filter((r) => r.status === 'en_route').length,
      collected: doneInPeriod.length,
      unresolved: open.filter((r) => ageHours(r) > (r.priority === 'urgente' ? settings.urgentDelayHours : settings.normalDelayHours)).length,
      urgent: open.filter((r) => r.priority === 'urgente').length,
      open: open.length
    },
    quantities: {
      collected: { kg: collectedKg, quality: doneInPeriod.length === 0 ? 'manquant' : weighed === doneInPeriod.length ? 'déclaré' : 'estimé' },
      transferred: { kg: periodEntries.reduce((s, e) => s + (e.receivedWeight || 0), 0), quality: periodEntries.length ? 'confirmé' : 'manquant' },
      sorted: { kg: sortedEntries.reduce((s, e) => s + (e.sortedMaterials || []).reduce((t, m) => t + toKg(m), 0), 0), quality: sortedEntries.length ? 'confirmé' : 'manquant' },
      recovered: { kg: recovered.reduce((s, m) => s + toKg(m), 0), quality: recovered.length ? 'confirmé' : 'manquant' }
    },
    actors: {
      pmes: actors.pmes.filter((p) => p.isActive).length,
      ztts: ztts.filter((z) => z.isActive !== false).length,
      factories: actors.factories.filter((f) => f.isActive).length,
      zonesCovered: zones.filter((z) => z.assignedPME).length,
      zonesTotal: zones.length
    },
    alerts,
    activities: activities.slice(0, 25),
    charts: {
      reports: buckets.map((b) => ({ label: b.label, value: reports.filter((r) => inRange(r.createdAt, b.start, b.end)).length })),
      collected: buckets.map((b) => ({
        label: b.label,
        value: Math.round(reports.filter((r) => DONE.includes(r.status) && inRange(r.collectionDate || r.updatedAt, b.start, b.end)).reduce((s, r) => s + (r.actualWeight || r.estimatedWeight || 0), 0))
      })),
      byCategory: Object.entries(byCategory).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
      topQuartiers: Object.entries(byQuartier).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 8)
    }
  };
};
