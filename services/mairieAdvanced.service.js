// Module Mairie, priorité 2 : plaintes et incidents, planning et campagnes, contrôle des prestations,
// synthèse pour les rapports et préférences d'alertes.
// Règles : données limitées à la commune ; chaque décision est motivée et historisée ; un acteur visé
// (PME ou ZTT) doit intervenir dans la commune ; la PME répond depuis son espace, la mairie vérifie et clôt.
const mongoose = require('mongoose');
const MairieCase = require('../models/MairieCase.model');
const MairieCampaign = require('../models/MairieCampaign.model');
const MairieInspection = require('../models/MairieInspection.model');
const ActorObservation = require('../models/ActorObservation.model');
const CitizenReport = require('../models/CitizenReport.model');
const PmeTour = require('../models/PmeTour.model');
const Zone = require('../models/Zone.model');
const User = require('../models/User.model');
const AuditLog = require('../models/AuditLog.model');
const { permissionsFor } = require('../config/mairiePermissions');
const { httpError } = require('../utils/httpError');
const { communeMatch, reportFilter, zoneFilter } = require('../utils/commune');
const { createNotification } = require('../utils/notifications');
const { notifyMairie, PREFS } = require('../utils/mairieStaff');
const { communeActors, settingsOf } = require('./mairieModule.service');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const URGENT_CATEGORIES = ['inondation', 'dechets_dangereux'];
const CLOSED_CASE = ['résolue', 'clôturée', 'rejetée'];
const OPEN_ACTION = ['action_demandée', 'répondu'];

const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0);
const nameOf = (u) => u?.pmeInfo?.businessName || u?.zttInfo?.centerName || u?.name || '—';
const entry = (req, action, detail) => ({ action, detail, byName: req.user.name, at: new Date() });

function assertId(id, label) {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, `${label} introuvable.`);
}

function needCommune(req) {
  if (!req.mairie.commune) throw httpError(400, 'Précisez la commune concernée (paramètre commune).');
  return req.mairie.commune;
}

function scope(req) {
  return req.mairie.commune ? { commune: communeMatch(req.mairie.commune) } : {};
}

async function audit(req, data) {
  await AuditLog.create({ commune: req.mairie.commune, user: req.user._id, userName: req.user.name, ...data });
}

function parseDate(value, label) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) throw httpError(400, `Indiquez ${label}.`);
  return date;
}

async function communeQuartiers(commune) {
  const zones = await Zone.find(zoneFilter(commune)).select('_id quartier name assignedPME collectionFrequency priority floodRisk').populate('assignedPME', 'name pmeInfo.businessName').lean();
  return zones.map((z) => ({ ...z, label: z.quartier || z.name }));
}

async function findZone(commune, quartier) {
  const zones = await communeQuartiers(commune);
  return zones.find((z) => z.label.toLowerCase() === String(quartier).trim().toLowerCase()) ?? null;
}

// Acteur (PME ou ZTT) qui intervient dans la commune, ou erreur explicite
async function communeActor(commune, id, roles = ['pme', 'ztt']) {
  assertId(id, 'Acteur');
  const { pmes, ztts } = await communeActors(commune);
  const pool = [...(roles.includes('pme') ? pmes.map((p) => ({ ...p, role: 'pme' })) : []), ...(roles.includes('ztt') ? ztts.map((z) => ({ ...z, role: 'ztt' })) : [])];
  const actor = pool.find((a) => String(a._id) === String(id));
  if (!actor) throw httpError(400, roles.length === 1 && roles[0] === 'pme' ? 'Cette PME n’intervient pas dans votre commune.' : 'Cet acteur n’intervient pas dans votre commune.');
  return actor;
}

/* ---------- Plaintes et incidents ---------- */

const CASE_POPULATE = [
  { path: 'target', select: 'name role pmeInfo.businessName zttInfo.centerName' },
  { path: 'assignedTo', select: 'name' },
  { path: 'report', select: 'status location.quartier createdAt' }
];

function maskPhone(phone) {
  return phone ? `${phone.slice(0, 7)} •• •• ${phone.slice(-2)}` : null;
}

function presentCase(doc, permissions) {
  const c = doc.toObject ? doc.toObject() : doc;
  c.overdue = !CLOSED_CASE.includes(c.status) && c.dueAt && new Date(c.dueAt) < new Date();
  if (!permissions.includes('cases.manage') && c.complainant?.phone) c.complainant = { ...c.complainant, phone: maskPhone(c.complainant.phone) };
  return c;
}

async function findCase(req, id) {
  assertId(id, 'Dossier');
  const doc = await MairieCase.findOne({ _id: id, ...scope(req) });
  if (!doc) throw httpError(404, 'Dossier introuvable dans votre commune.');
  return doc;
}

exports.listCases = async (req) => {
  const docs = await MairieCase.find(scope(req)).populate(CASE_POPULATE).sort({ createdAt: -1 }).limit(2000);
  return docs.map((d) => presentCase(d, req.mairie.permissions));
};

exports.getCase = async (req, id) => {
  const doc = await findCase(req, id);
  await doc.populate(CASE_POPULATE);
  return presentCase(doc, req.mairie.permissions);
};

exports.createCase = async (req, body) => {
  const commune = needCommune(req);
  const kind = MairieCase.KINDS.includes(body.kind) ? body.kind : 'plainte';
  if (!MairieCase.CATEGORIES.includes(body.category)) throw httpError(400, 'Choisissez le motif.');
  const description = str(body.description, 2000);
  if (description.length < 10) throw httpError(400, 'Décrivez le problème (10 caractères au moins).');
  const quartier = str(body.quartier, 120);
  if (!quartier) throw httpError(400, 'Indiquez le quartier concerné.');
  const zone = await findZone(commune, quartier);

  const settings = await settingsOf(commune);
  const priority = URGENT_CATEGORIES.includes(body.category) ? 'urgente' : MairieCase.PRIORITIES.includes(body.priority) ? body.priority : 'moyenne';
  const delay = priority === 'urgente' ? settings.urgentDelayHours : settings.normalDelayHours;

  let report = null;
  if (body.report) {
    assertId(body.report, 'Signalement');
    report = await CitizenReport.findOne({ _id: body.report, ...reportFilter(commune) }).select('_id');
    if (!report) throw httpError(400, 'Ce signalement n’appartient pas à votre commune.');
  }

  const doc = await MairieCase.create({
    commune,
    kind,
    category: body.category,
    channel: MairieCase.CHANNELS.includes(body.channel) ? body.channel : 'guichet',
    complainant: { name: str(body.complainant?.name, 120) || undefined, phone: str(body.complainant?.phone, 20) || undefined },
    quartier: zone?.label ?? quartier,
    zone: zone?._id ?? null,
    address: str(body.address, 300) || undefined,
    description,
    priority,
    dueAt: new Date(Date.now() + delay * HOUR),
    report: report?._id ?? null,
    createdBy: req.user._id,
    createdByName: req.user.name,
    history: [entry(req, 'Enregistrement', `${kind === 'incident' ? 'Incident' : 'Plainte'} · ${priority}`)]
  });
  await audit(req, { action: 'case.create', entityType: 'case', entityId: doc._id, entityLabel: doc.ref, after: { category: doc.category, priority, quartier: doc.quartier } });

  const urgent = priority === 'urgente';
  await notifyMairie(commune, {
    permission: 'cases.manage',
    pref: urgent ? 'urgentCases' : 'newCases',
    title: urgent ? `Urgence : ${doc.ref}` : `Nouveau dossier ${doc.ref}`,
    message: `${doc.quartier} · ${description.slice(0, 120)}`,
    entity: { type: 'other', id: doc._id },
    priority: urgent ? 'urgent' : 'medium',
    url: '/mairie/plaintes',
    except: req.user._id
  });
  return exports.getCase(req, doc._id);
};

const CASE_ACTIONS = {
  assign: { from: ['reçue', 'en_traitement', 'transmise'] },
  transmit: { from: ['reçue', 'en_traitement', 'transmise'] },
  priority: { from: ['reçue', 'en_traitement', 'transmise'] },
  note: { from: MairieCase.STATUSES, text: true },
  resolve: { from: ['reçue', 'en_traitement', 'transmise'], text: true },
  close: { from: ['résolue'] },
  reject: { from: ['reçue', 'en_traitement', 'transmise'], text: true },
  reopen: { from: ['résolue', 'clôturée', 'rejetée'], text: true }
};

exports.caseAction = async (req, id, body) => {
  const rule = CASE_ACTIONS[body.action];
  if (!rule) throw httpError(400, 'Action inconnue.');
  const doc = await findCase(req, id);
  if (!rule.from.includes(doc.status)) throw httpError(400, `Action impossible : le dossier est « ${doc.status} ».`);
  const text = str(body.text, 1000);
  if (rule.text && text.length < 3) throw httpError(400, 'Précisez le motif ou le détail.');
  const before = { status: doc.status, priority: doc.priority, target: doc.target, assignedTo: doc.assignedTo };

  switch (body.action) {
    case 'assign': {
      assertId(body.userId, 'Agent');
      const agent = await User.findOne({ _id: body.userId, role: 'mairie', isActive: true, 'mairieInfo.commune': communeMatch(doc.commune) });
      if (!agent || !permissionsFor(agent).includes('cases.manage')) throw httpError(400, 'Cet agent ne peut pas traiter les dossiers.');
      doc.assignedTo = agent._id;
      doc.assignedName = agent.name;
      if (doc.status === 'reçue') doc.status = 'en_traitement';
      doc.history.push(entry(req, 'Affectation', agent.name));
      if (String(agent._id) !== String(req.user._id)) {
        await createNotification(agent._id, 'system_alert', `Dossier ${doc.ref} à traiter`, `${doc.quartier} · ${doc.description.slice(0, 100)}`, { type: 'other', id: doc._id }, doc.priority === 'urgente' ? 'urgent' : 'medium', '/mairie/plaintes');
      }
      break;
    }
    case 'transmit': {
      let targetId = body.target;
      if (!targetId) {
        const zone = doc.zone ? await Zone.findById(doc.zone).select('assignedPME') : null;
        targetId = zone?.assignedPME;
        if (!targetId) throw httpError(400, 'Aucune PME n’est attribuée à ce quartier : choisissez l’acteur concerné.');
      }
      const actor = await communeActor(doc.commune, targetId);
      doc.target = actor._id;
      doc.targetRole = actor.role;
      doc.status = 'transmise';
      doc.actorResponse = undefined;
      doc.history.push(entry(req, 'Transmission', `${nameOf(actor)}${text ? ` · ${text}` : ''}`));
      await createNotification(actor._id, 'system_alert', `Mairie : dossier ${doc.ref} transmis`, `${doc.quartier} · ${doc.description.slice(0, 120)}${text ? ` · ${text}` : ''}`, { type: 'other', id: doc._id }, doc.priority === 'urgente' ? 'urgent' : 'high', actor.role === 'pme' ? '/pme/mairie' : null);
      break;
    }
    case 'priority': {
      if (!MairieCase.PRIORITIES.includes(body.priority)) throw httpError(400, 'Priorité inconnue.');
      if (body.priority === doc.priority) return exports.getCase(req, id);
      const settings = await settingsOf(doc.commune);
      doc.priority = body.priority;
      doc.dueAt = new Date(doc.createdAt.getTime() + (body.priority === 'urgente' ? settings.urgentDelayHours : settings.normalDelayHours) * HOUR);
      doc.history.push(entry(req, 'Priorité', `${before.priority} → ${body.priority}${text ? ` · ${text}` : ''}`));
      break;
    }
    case 'note':
      doc.history.push(entry(req, 'Note', text));
      break;
    case 'resolve':
      doc.status = 'résolue';
      doc.resolution = text;
      doc.resolvedAt = new Date();
      doc.history.push(entry(req, 'Résolution', text));
      break;
    case 'close': {
      const answer = str(body.answer, 1000);
      if ((doc.complainant?.name || doc.complainant?.phone) && answer.length < 3) throw httpError(400, 'Indiquez la réponse donnée au plaignant.');
      doc.status = 'clôturée';
      doc.answer = answer || undefined;
      doc.history.push(entry(req, 'Clôture', answer || 'Sans plaignant identifié'));
      break;
    }
    case 'reject':
      doc.status = 'rejetée';
      doc.resolution = text;
      doc.history.push(entry(req, 'Rejet', text));
      break;
    case 'reopen':
      doc.status = 'en_traitement';
      doc.resolvedAt = undefined;
      doc.history.push(entry(req, 'Réouverture', text));
      break;
    default:
  }
  await doc.save();
  await audit(req, { action: `case.${body.action}`, entityType: 'case', entityId: doc._id, entityLabel: doc.ref, before, after: { status: doc.status, priority: doc.priority, target: doc.target, assignedTo: doc.assignedTo }, reason: text || undefined });
  return exports.getCase(req, id);
};

/* ---------- Campagnes et planning ---------- */

const CAMPAIGN_POPULATE = { path: 'pmes', select: 'name pmeInfo.businessName' };
const RAINY_MONTHS = [5, 6, 7, 8]; // juin à septembre

function presentCampaign(doc) {
  const c = doc.toObject ? doc.toObject() : doc;
  const sum = (key) => (c.progress ?? []).reduce((s, p) => s + (p[key] || 0), 0);
  c.totals = { kg: sum('kg'), points: sum('points'), participants: sum('participants'), spent: sum('spent') };
  c.totals.kgRate = c.targetKg ? Math.round((c.totals.kg / c.targetKg) * 100) : null;
  c.totals.pointsRate = c.targetPoints ? Math.round((c.totals.points / c.targetPoints) * 100) : null;
  c.rainySeason = c.type === 'curage_caniveaux' && RAINY_MONTHS.includes(new Date(c.startDate).getMonth());
  c.late = c.status === 'planifiée' && new Date(c.startDate) < new Date(Date.now() - DAY);
  return c;
}

async function findCampaign(req, id) {
  assertId(id, 'Campagne');
  const doc = await MairieCampaign.findOne({ _id: id, ...scope(req) });
  if (!doc) throw httpError(404, 'Campagne introuvable dans votre commune.');
  return doc;
}

async function campaignFields(commune, body, current) {
  const data = {};
  if (body.title !== undefined || !current) {
    data.title = str(body.title, 150);
    if (data.title.length < 3) throw httpError(400, 'Donnez un intitulé à la campagne.');
  }
  if (body.type !== undefined || !current) {
    if (!MairieCampaign.TYPES.includes(body.type)) throw httpError(400, 'Choisissez le type de campagne.');
    data.type = body.type;
  }
  if (body.quartiers !== undefined || !current) {
    const known = await communeQuartiers(commune);
    const wanted = [...new Set([].concat(body.quartiers ?? []).map((q) => str(q, 120)).filter(Boolean))];
    if (!wanted.length) throw httpError(400, 'Choisissez au moins un quartier.');
    const unknown = wanted.filter((q) => !known.some((z) => z.label.toLowerCase() === q.toLowerCase()));
    if (unknown.length) throw httpError(400, `Quartier inconnu dans la commune : ${unknown.join(', ')}.`);
    data.quartiers = wanted.map((q) => known.find((z) => z.label.toLowerCase() === q.toLowerCase()).label);
  }
  const start = body.startDate !== undefined || !current ? parseDate(body.startDate, 'la date de début') : current.startDate;
  const end = body.endDate !== undefined || !current ? parseDate(body.endDate, 'la date de fin') : current.endDate;
  if (end < start) throw httpError(400, 'La date de fin précède la date de début.');
  if ((end - start) / DAY > 92) throw httpError(400, 'Une campagne dure au plus trois mois : découpez-la.');
  data.startDate = start;
  data.endDate = end;
  if (body.pmes !== undefined) {
    const ids = [...new Set([].concat(body.pmes ?? []).map(String))];
    const pmes = await Promise.all(ids.map((pid) => communeActor(commune, pid, ['pme'])));
    data.pmes = pmes.map((p) => p._id);
  }
  ['partners', 'notes'].forEach((k) => body[k] !== undefined && (data[k] = str(body[k], 1000)));
  ['targetKg', 'targetPoints', 'budget'].forEach((k) => body[k] !== undefined && (data[k] = num(body[k])));
  return data;
}

exports.listCampaigns = async (req) => {
  const docs = await MairieCampaign.find(scope(req)).populate(CAMPAIGN_POPULATE).sort({ startDate: -1 }).limit(500);
  return docs.map(presentCampaign);
};

exports.createCampaign = async (req, body) => {
  const commune = needCommune(req);
  const data = await campaignFields(commune, body, null);
  const doc = await MairieCampaign.create({ ...data, commune, createdByName: req.user.name, history: [entry(req, 'Planification', `${data.quartiers.join(', ')}`)] });
  await audit(req, { action: 'campaign.create', entityType: 'campaign', entityId: doc._id, entityLabel: doc.ref, after: { title: doc.title, type: doc.type, quartiers: doc.quartiers, startDate: doc.startDate, endDate: doc.endDate } });
  const when = `du ${doc.startDate.toLocaleDateString('fr-FR')} au ${doc.endDate.toLocaleDateString('fr-FR')}`;
  await Promise.all((doc.pmes ?? []).map((pid) => createNotification(pid, 'system_alert', `Campagne de la mairie : ${doc.title}`, `Vous êtes mobilisé ${when} · ${doc.quartiers.join(', ')}.`, { type: 'other', id: doc._id }, 'high', '/pme/mairie')));
  await notifyMairie(commune, { permission: 'planning.view', pref: 'campaigns', title: `Campagne planifiée : ${doc.title}`, message: `${when} · ${doc.quartiers.join(', ')}`, entity: { type: 'other', id: doc._id }, url: '/mairie/planning', except: req.user._id });
  return presentCampaign(await doc.populate(CAMPAIGN_POPULATE));
};

exports.updateCampaign = async (req, id, body) => {
  const doc = await findCampaign(req, id);
  if (doc.status !== 'planifiée') throw httpError(400, 'Seule une campagne planifiée se modifie. Utilisez le suivi pour une campagne en cours.');
  const data = await campaignFields(doc.commune, body, doc);
  const before = {};
  const after = {};
  Object.entries(data).forEach(([k, v]) => {
    if (JSON.stringify(doc[k]) !== JSON.stringify(v)) {
      before[k] = doc[k];
      after[k] = v;
      doc[k] = v;
    }
  });
  if (!Object.keys(after).length) return presentCampaign(await doc.populate(CAMPAIGN_POPULATE));
  doc.history.push(entry(req, 'Modification', Object.keys(after).join(', ')));
  await doc.save();
  await audit(req, { action: 'campaign.update', entityType: 'campaign', entityId: doc._id, entityLabel: doc.ref, before, after });
  return presentCampaign(await doc.populate(CAMPAIGN_POPULATE));
};

exports.campaignAction = async (req, id, body) => {
  const doc = await findCampaign(req, id);
  const text = str(body.text, 1000);
  const before = doc.status;
  switch (body.action) {
    case 'start':
      if (doc.status !== 'planifiée') throw httpError(400, 'Seule une campagne planifiée peut démarrer.');
      doc.status = 'en_cours';
      doc.history.push(entry(req, 'Démarrage', text || undefined));
      break;
    case 'progress': {
      if (doc.status !== 'en_cours') throw httpError(400, 'Démarrez la campagne avant d’en saisir le suivi.');
      const date = parseDate(body.date || new Date(), 'la date');
      if (date > new Date()) throw httpError(400, 'La date du suivi ne peut pas être dans le futur.');
      const quartier = str(body.quartier, 120);
      if (!doc.quartiers.includes(quartier)) throw httpError(400, 'Choisissez un quartier de la campagne.');
      const line = { date, quartier, kg: num(body.kg), points: num(body.points), participants: num(body.participants), spent: num(body.spent), note: text || undefined, byName: req.user.name };
      if (!line.kg && !line.points && !line.participants) throw httpError(400, 'Saisissez au moins une quantité, un nombre de points traités ou de participants.');
      doc.progress.push(line);
      doc.history.push(entry(req, 'Suivi', `${quartier} · ${line.kg} kg · ${line.points} point(s)`));
      break;
    }
    case 'finish':
      if (doc.status !== 'en_cours') throw httpError(400, 'Seule une campagne en cours peut être terminée.');
      if (text.length < 3) throw httpError(400, 'Rédigez le bilan de la campagne.');
      if (!doc.progress.length) throw httpError(400, 'Saisissez au moins un suivi avant de terminer la campagne.');
      doc.status = 'terminée';
      doc.result = text;
      doc.history.push(entry(req, 'Bilan', text));
      break;
    case 'cancel':
      if (!['planifiée', 'en_cours'].includes(doc.status)) throw httpError(400, 'Cette campagne est déjà close.');
      if (text.length < 3) throw httpError(400, 'Précisez le motif de l’annulation.');
      doc.status = 'annulée';
      doc.cancelReason = text;
      doc.history.push(entry(req, 'Annulation', text));
      await Promise.all((doc.pmes ?? []).map((pid) => createNotification(pid, 'system_alert', `Campagne annulée : ${doc.title}`, text, { type: 'other', id: doc._id }, 'high', '/pme/mairie')));
      break;
    default:
      throw httpError(400, 'Action inconnue.');
  }
  await doc.save();
  await audit(req, { action: `campaign.${body.action}`, entityType: 'campaign', entityId: doc._id, entityLabel: doc.ref, before: { status: before }, after: { status: doc.status }, reason: text || undefined });
  return presentCampaign(await doc.populate(CAMPAIGN_POPULATE));
};

// Planning du mois : campagnes, tournées prévues par les PME sur les quartiers de la commune, contrôles,
// et fréquence de passage déclarée pour chaque quartier.
exports.getPlanning = async (req, month) => {
  const commune = req.mairie.commune;
  const [y, m] = /^\d{4}-\d{2}$/.test(month || '') ? month.split('-').map(Number) : [new Date().getFullYear(), new Date().getMonth() + 1];
  const from = new Date(y, m - 1, 1);
  const to = new Date(y, m, 1);
  const zones = await communeQuartiers(commune);
  const { pmes } = commune ? await communeActors(commune) : { pmes: [] };
  const labels = zones.map((z) => z.label);

  const [campaigns, tours, inspections] = await Promise.all([
    MairieCampaign.find({ ...scope(req), startDate: { $lt: to }, endDate: { $gte: from } }).populate(CAMPAIGN_POPULATE).sort({ startDate: 1 }),
    PmeTour.find({ date: { $gte: from, $lt: to }, ...(commune ? { pme: { $in: pmes.map((p) => p._id) }, quartiers: { $in: labels } } : {}) })
      .select('ref date startTime kind status quartiers pme')
      .populate('pme', 'name pmeInfo.businessName')
      .sort({ date: 1 })
      .limit(2000)
      .lean(),
    MairieInspection.find({ ...scope(req), date: { $gte: from, $lt: to } }).select('ref date quartier pme score result status').populate('pme', 'name pmeInfo.businessName').lean()
  ]);

  return {
    month: `${y}-${String(m).padStart(2, '0')}`,
    campaigns: campaigns.map(presentCampaign),
    tours: tours.map((t) => ({ ...t, quartiers: commune ? t.quartiers.filter((q) => labels.includes(q)) : t.quartiers })),
    inspections,
    zones: zones.map((z) => ({ _id: z._id, quartier: z.label, frequency: z.collectionFrequency || null, priority: z.priority, floodRisk: z.floodRisk, pme: z.assignedPME ? nameOf(z.assignedPME) : null }))
  };
};

/* ---------- Contrôle des prestations ---------- */

const INSPECTION_POPULATE = [
  { path: 'pme', select: 'name pmeInfo.businessName' },
  { path: 'tour', select: 'ref date' }
];

function presentInspection(doc) {
  const i = doc.toObject ? doc.toObject() : doc;
  i.overdue = OPEN_ACTION.includes(i.status) && i.correctiveAction?.dueDate && new Date(i.correctiveAction.dueDate) < new Date();
  return i;
}

async function findInspection(req, id) {
  assertId(id, 'Contrôle');
  const doc = await MairieInspection.findOne({ _id: id, ...scope(req) });
  if (!doc) throw httpError(404, 'Contrôle introuvable dans votre commune.');
  return doc;
}

exports.listInspections = async (req) => {
  const docs = await MairieInspection.find(scope(req)).populate(INSPECTION_POPULATE).sort({ date: -1 }).limit(1000);
  return { criteria: MairieInspection.CRITERIA, inspections: docs.map(presentInspection) };
};

exports.createInspection = async (req, body) => {
  const commune = needCommune(req);
  const pme = await communeActor(commune, body.pme, ['pme']);
  const date = parseDate(body.date || new Date(), 'la date du contrôle');
  if (date > new Date(Date.now() + HOUR)) throw httpError(400, 'Un contrôle se saisit après le passage sur le terrain.');
  const quartier = str(body.quartier, 120);
  if (!quartier) throw httpError(400, 'Indiquez le quartier contrôlé.');
  const zone = await findZone(commune, quartier);

  const given = new Map([].concat(body.items ?? []).map((it) => [it?.key, it]));
  const items = MairieInspection.CRITERIA.map(({ key, label }) => {
    const it = given.get(key);
    if (!it || !['conforme', 'non_conforme', 'na'].includes(it.result)) throw httpError(400, `Évaluez le critère « ${label} ».`);
    const comment = str(it.comment, 300);
    if (it.result === 'non_conforme' && comment.length < 3) throw httpError(400, `Décrivez l’écart constaté : « ${label} ».`);
    return { key, label, result: it.result, comment: comment || undefined };
  });
  const applicable = items.filter((it) => it.result !== 'na');
  if (!applicable.length) throw httpError(400, 'Au moins un critère doit être évalué.');
  const score = Math.round((applicable.filter((it) => it.result === 'conforme').length / applicable.length) * 100);
  const result = score >= 80 ? 'conforme' : score >= 50 ? 'à_améliorer' : 'non_conforme';

  let tour = null;
  if (body.tour) {
    assertId(body.tour, 'Tournée');
    tour = await PmeTour.findOne({ _id: body.tour, pme: pme._id }).select('_id');
    if (!tour) throw httpError(400, 'Cette tournée n’appartient pas à la PME contrôlée.');
  }

  const data = { commune, date, quartier: zone?.label ?? quartier, zone: zone?._id ?? null, pme: pme._id, tour: tour?._id ?? null, items, score, result, observations: str(body.observations, 1000) || undefined, inspector: req.user._id, inspectorName: req.user.name, status: 'clos' };
  if (result !== 'conforme') {
    const text = str(body.correctiveAction?.text, 1000);
    if (text.length < 3) throw httpError(400, 'Précisez l’action corrective demandée à la PME.');
    const dueDate = parseDate(body.correctiveAction?.dueDate, 'l’échéance de l’action corrective');
    if (dueDate < new Date(new Date().setHours(0, 0, 0, 0))) throw httpError(400, 'L’échéance de l’action corrective est déjà passée.');
    data.correctiveAction = { text, dueDate };
    data.status = 'action_demandée';
  }
  data.history = [entry(req, 'Contrôle', `${score} % · ${result.replace('_', ' ')}`)];
  const doc = await MairieInspection.create(data);

  await ActorObservation.create({ commune, actor: pme._id, author: req.user._id, authorName: req.user.name, text: `Contrôle ${doc.ref} (${doc.quartier}) : ${score} % · ${result.replace('_', ' ')}${data.correctiveAction ? ` · action demandée : ${data.correctiveAction.text}` : ''}` });
  await audit(req, { action: 'inspection.create', entityType: 'inspection', entityId: doc._id, entityLabel: doc.ref, after: { pme: pme._id, score, result } });

  if (data.correctiveAction) {
    await createNotification(pme._id, 'system_alert', `Contrôle de la mairie : ${result === 'non_conforme' ? 'non conforme' : 'à améliorer'}`, `${doc.ref} · ${doc.quartier} · ${score} %. Action demandée avant le ${data.correctiveAction.dueDate.toLocaleDateString('fr-FR')} : ${data.correctiveAction.text}`, { type: 'other', id: doc._id }, 'high', '/pme/mairie');
    await notifyMairie(commune, { permission: 'inspections.validate', pref: 'inspections', title: `Contrôle ${doc.ref} : ${score} %`, message: `${nameOf(pme)} · ${doc.quartier}`, entity: { type: 'other', id: doc._id }, url: '/mairie/controles', except: req.user._id });
  }
  return presentInspection(await doc.populate(INSPECTION_POPULATE));
};

exports.inspectionAction = async (req, id, body) => {
  const doc = await findInspection(req, id);
  const text = str(body.text, 1000);
  if (body.action !== 'lift') throw httpError(400, 'Action inconnue.');
  if (!OPEN_ACTION.includes(doc.status)) throw httpError(400, 'Aucune action corrective n’est en attente sur ce contrôle.');
  if (text.length < 3) throw httpError(400, 'Indiquez la vérification faite avant de lever la non-conformité.');
  doc.status = 'levé';
  doc.liftNote = text;
  doc.history.push(entry(req, 'Levée', text));
  await doc.save();
  await audit(req, { action: 'inspection.lift', entityType: 'inspection', entityId: doc._id, entityLabel: doc.ref, before: { status: 'action_demandée' }, after: { status: 'levé' }, reason: text });
  await createNotification(doc.pme, 'system_alert', `Contrôle ${doc.ref} : non-conformité levée`, text, { type: 'other', id: doc._id }, 'medium', '/pme/mairie');
  return presentInspection(await doc.populate(INSPECTION_POPULATE));
};

/* ---------- Synthèse pour les rapports ---------- */

function count(list, key) {
  const out = {};
  list.forEach((x) => {
    const k = typeof key === 'function' ? key(x) : x[key];
    out[k] = (out[k] || 0) + 1;
  });
  return Object.entries(out).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

exports.getSummary = async (req, query) => {
  const to = query.to ? new Date(query.to) : new Date();
  const from = query.from ? new Date(query.from) : new Date(to.getTime() - 30 * DAY);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to < from) throw httpError(400, 'Période invalide.');
  const range = { $gte: from, $lte: to };
  const [cases, inspections, campaigns] = await Promise.all([
    MairieCase.find({ ...scope(req), createdAt: range }).populate('target', 'name pmeInfo.businessName zttInfo.centerName').lean(),
    MairieInspection.find({ ...scope(req), date: range }).populate('pme', 'name pmeInfo.businessName').lean(),
    MairieCampaign.find({ ...scope(req), startDate: { $lte: to }, endDate: { $gte: from } }).lean()
  ]);

  const solved = cases.filter((c) => c.resolvedAt);
  const now = new Date();
  const pmeScores = {};
  inspections.forEach((i) => {
    const k = nameOf(i.pme);
    pmeScores[k] = pmeScores[k] || { label: k, count: 0, total: 0, open: 0 };
    pmeScores[k].count += 1;
    pmeScores[k].total += i.score;
    if (OPEN_ACTION.includes(i.status)) pmeScores[k].open += 1;
  });
  const criteria = MairieInspection.CRITERIA.map(({ key, label }) => {
    const evaluated = inspections.map((i) => i.items.find((it) => it.key === key)).filter((it) => it && it.result !== 'na');
    const failed = evaluated.filter((it) => it.result === 'non_conforme').length;
    return { key, label, evaluated: evaluated.length, failed, rate: evaluated.length ? Math.round((failed / evaluated.length) * 100) : null };
  });
  const campaignPresented = campaigns.map(presentCampaign);
  const sum = (key) => campaignPresented.reduce((s, c) => s + c.totals[key], 0);

  return {
    from,
    to,
    cases: {
      total: cases.length,
      complaints: cases.filter((c) => c.kind === 'plainte').length,
      incidents: cases.filter((c) => c.kind === 'incident').length,
      open: cases.filter((c) => !CLOSED_CASE.includes(c.status)).length,
      overdue: cases.filter((c) => !CLOSED_CASE.includes(c.status) && c.dueAt && new Date(c.dueAt) < now).length,
      solved: solved.length,
      solvedOnTime: solved.filter((c) => !c.dueAt || new Date(c.resolvedAt) <= new Date(c.dueAt)).length,
      avgHours: solved.length ? Math.round(solved.reduce((s, c) => s + (new Date(c.resolvedAt) - new Date(c.createdAt)) / HOUR, 0) / solved.length) : null,
      byCategory: count(cases, 'category'),
      byQuartier: count(cases, 'quartier').slice(0, 8),
      byChannel: count(cases, 'channel'),
      byActor: count(cases.filter((c) => c.target), (c) => nameOf(c.target))
    },
    inspections: {
      total: inspections.length,
      avgScore: inspections.length ? Math.round(inspections.reduce((s, i) => s + i.score, 0) / inspections.length) : null,
      byResult: count(inspections, 'result'),
      openActions: inspections.filter((i) => OPEN_ACTION.includes(i.status)).length,
      byPme: Object.values(pmeScores).map((p) => ({ label: p.label, count: p.count, avgScore: Math.round(p.total / p.count), open: p.open })).sort((a, b) => a.avgScore - b.avgScore),
      criteria
    },
    campaigns: {
      total: campaigns.length,
      byStatus: count(campaigns, 'status'),
      kg: sum('kg'),
      points: sum('points'),
      participants: sum('participants'),
      spent: sum('spent'),
      budget: campaigns.filter((c) => c.status !== 'annulée').reduce((s, c) => s + (c.budget || 0), 0)
    }
  };
};

/* ---------- Préférences d'alertes de l'agent connecté ---------- */

exports.getPreferences = async (req) => {
  if (req.user.role !== 'mairie') return Object.fromEntries(PREFS.map((k) => [k, true]));
  const user = await User.findById(req.user._id).select('mairieInfo.notificationPrefs').lean();
  return Object.fromEntries(PREFS.map((k) => [k, user?.mairieInfo?.notificationPrefs?.[k] !== false]));
};

exports.updatePreferences = async (req, body) => {
  if (req.user.role !== 'mairie') throw httpError(400, 'Les préférences d’alertes concernent les agents de la mairie.');
  const set = {};
  PREFS.forEach((k) => {
    if (typeof body[k] === 'boolean') set[`mairieInfo.notificationPrefs.${k}`] = body[k];
  });
  if (!Object.keys(set).length) throw httpError(400, 'Aucune préférence à enregistrer.');
  await User.updateOne({ _id: req.user._id }, { $set: set });
  return exports.getPreferences(req);
};

/* ---------- Volet PME : dossiers transmis, campagnes et contrôles qui la concernent ---------- */

exports.pmeOverview = async (req) => {
  const pme = req.pme.id;
  const [cases, inspections, campaigns] = await Promise.all([
    MairieCase.find({ target: pme, status: { $ne: 'reçue' } }).select('-complainant -createdBy -assignedTo').sort({ updatedAt: -1 }).limit(300).lean(),
    MairieInspection.find({ pme }).select('-inspector').sort({ date: -1 }).limit(300).lean(),
    MairieCampaign.find({ pmes: pme, status: { $ne: 'annulée' } }).select('ref commune title type quartiers startDate endDate status targetKg targetPoints progress result').sort({ startDate: -1 }).limit(100).lean()
  ]);
  return { cases, inspections: inspections.map(presentInspection), campaigns: campaigns.map(presentCampaign) };
};

exports.pmeRespond = async (req, kind, id, text) => {
  const message = str(text, 1000);
  if (message.length < 3) throw httpError(400, 'Rédigez votre réponse à la mairie.');
  assertId(id, 'Dossier');
  const by = { text: message, byName: req.user.name, at: new Date() };
  if (kind === 'cases') {
    const doc = await MairieCase.findOne({ _id: id, target: req.pme.id });
    if (!doc) throw httpError(404, 'Dossier introuvable.');
    if (doc.status !== 'transmise') throw httpError(400, 'Ce dossier n’attend plus de réponse de votre part.');
    doc.actorResponse = by;
    doc.history.push({ action: 'Réponse de la PME', detail: message, byName: req.user.name });
    await doc.save();
    await notifyMairie(doc.commune, { permission: 'cases.manage', pref: 'actorResponses', title: `Réponse de la PME sur ${doc.ref}`, message: message.slice(0, 140), entity: { type: 'other', id: doc._id }, url: '/mairie/plaintes' });
    return doc;
  }
  if (kind === 'inspections') {
    const doc = await MairieInspection.findOne({ _id: id, pme: req.pme.id });
    if (!doc) throw httpError(404, 'Contrôle introuvable.');
    if (!OPEN_ACTION.includes(doc.status)) throw httpError(400, 'Aucune action corrective n’est attendue sur ce contrôle.');
    doc.pmeResponse = by;
    doc.status = 'répondu';
    doc.history.push({ action: 'Réponse de la PME', detail: message, byName: req.user.name });
    await doc.save();
    await notifyMairie(doc.commune, { permission: 'inspections.validate', pref: 'actorResponses', title: `Réponse de la PME sur ${doc.ref}`, message: message.slice(0, 140), entity: { type: 'other', id: doc._id }, url: '/mairie/controles' });
    return presentInspection(doc);
  }
  throw httpError(404, 'Ressource inconnue.');
};

// Choix proposés pour traiter un dossier : agents habilités et acteurs de la commune
exports.caseOptions = async (req) => {
  const commune = needCommune(req);
  const staff = await User.find({ role: 'mairie', isActive: true, 'mairieInfo.commune': communeMatch(commune) }).select('name mairieInfo').lean();
  const { pmes, ztts } = await communeActors(commune);
  return {
    agents: staff.filter((u) => permissionsFor(u).includes('cases.manage')).map((u) => ({ _id: u._id, name: u.name })),
    actors: [...pmes.filter((p) => p.isActive).map((p) => ({ _id: p._id, name: nameOf(p), role: 'pme' })), ...ztts.filter((z) => z.isActive !== false).map((z) => ({ _id: z._id, name: nameOf(z), role: 'ztt' }))]
  };
};
