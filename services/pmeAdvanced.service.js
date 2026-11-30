// Module PME, priorité 2 : clients et abonnements, factures, véhicules et équipements,
// incidents et réclamations, tournées, statistiques détaillées.
// Règles : données isolées par PME ; montants en GNF ; paiements jamais effacés (annulation motivée) ;
// changements importants historisés ; une tournée réorganisée garde le motif de chaque changement.
const mongoose = require('mongoose');
const PmeClient = require('../models/PmeClient.model');
const PmePlan = require('../models/PmePlan.model');
const PmeSubscription = require('../models/PmeSubscription.model');
const PmeInvoice = require('../models/PmeInvoice.model');
const PmeVehicle = require('../models/PmeVehicle.model');
const PmeEquipment = require('../models/PmeEquipment.model');
const PmeIncident = require('../models/PmeIncident.model');
const PmeTour = require('../models/PmeTour.model');
const PmeTeam = require('../models/PmeTeam.model');
const PmeEmployee = require('../models/PmeEmployee.model');
const Collection = require('../models/Collection.model');
const CitizenReport = require('../models/CitizenReport.model');
const Zone = require('../models/Zone.model');
const User = require('../models/User.model');
const AuditLog = require('../models/AuditLog.model');
const { httpError } = require('../utils/httpError');
const { principal } = require('../utils/orgAccounts');

const DAY = 24 * 3600 * 1000;
const TERMINAL = ['clôturée', 'refusée', 'annulée', 'impossible'];
const DONE = ['collectée', 'en_transport', 'livrée_ztt', 'réception_confirmée', 'clôturée'];
const DAY_NAMES = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const METHODS = ['cash', 'orange_money', 'mtn_momo', 'virement'];

const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const oid = (v) => new mongoose.Types.ObjectId(String(v));

function assertId(id, label) {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, `${label} introuvable.`);
}

async function audit(req, data) {
  await AuditLog.create({ pme: req.pme.id, user: req.user._id, userName: req.user.name, ...data });
}

async function own(Model, req, id, label, populate) {
  assertId(id, label);
  const query = Model.findOne({ _id: id, pme: req.pme.id });
  if (populate) query.populate(populate);
  const doc = await query;
  if (!doc) throw httpError(404, `${label} introuvable.`);
  return doc;
}

async function checkOwned(Model, req, ids, label) {
  const list = [...new Set([].concat(ids ?? []).filter(Boolean).map(String))];
  if (!list.length) return [];
  list.forEach((id) => assertId(id, label));
  const count = await Model.countDocuments({ _id: { $in: list }, pme: req.pme.id });
  if (count !== list.length) throw httpError(400, `${label} introuvable dans votre PME.`);
  return list;
}

function escapeRegex(value) {
  return String(value).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/* =====================================================================
 * Clients
 * ===================================================================== */

const CLIENT_FIELDS = ['name', 'kind', 'phone', 'contactName', 'address', 'commune', 'quartier', 'landmark', 'wasteTypes', 'notes', 'isActive'];

function cleanClient(body) {
  const data = Object.fromEntries(CLIENT_FIELDS.filter((f) => body[f] !== undefined).map((f) => [f, body[f]]));
  if (data.phone !== undefined) {
    data.phone = String(data.phone).replace(/[\s.-]/g, '');
    if (data.phone && !/^\+?\d{8,15}$/.test(data.phone)) throw httpError(400, 'Numéro de téléphone invalide.');
  }
  if (data.kind !== undefined && !PmeClient.KINDS.includes(data.kind)) throw httpError(400, 'Type de client inconnu.');
  return data;
}

exports.listClients = async (req) => {
  const pmeId = oid(req.pme.id);
  const [clients, subs, balances] = await Promise.all([
    PmeClient.find({ pme: req.pme.id }).sort({ isActive: -1, name: 1 }).lean(),
    PmeSubscription.aggregate([{ $match: { pme: pmeId, status: { $in: ['active', 'suspendue'] } } }, { $group: { _id: '$client', count: { $sum: 1 } } }]),
    PmeInvoice.aggregate([{ $match: { pme: pmeId, status: { $in: ['impayée', 'partielle'] } } }, { $group: { _id: '$client', due: { $sum: { $subtract: ['$amount', '$paid'] } } } }]),
  ]);
  const subOf = new Map(subs.map((s) => [String(s._id), s.count]));
  const dueOf = new Map(balances.map((b) => [String(b._id), b.due]));
  return clients.map((c) => ({ ...c, subscriptions: subOf.get(String(c._id)) ?? 0, due: dueOf.get(String(c._id)) ?? 0 }));
};

exports.createClient = async (req, body = {}) => {
  const data = cleanClient(body);
  if (str(data.name).length < 2) throw httpError(400, 'Indiquez le nom du client.');
  const client = await PmeClient.create({ ...data, pme: req.pme.id });
  await audit(req, { action: 'client.create', entityType: 'client', entityId: client._id, entityLabel: client.name });
  return client.toObject();
};

exports.updateClient = async (req, id, body = {}) => {
  const client = await own(PmeClient, req, id, 'Client');
  const data = cleanClient(body);
  const before = Object.fromEntries(Object.keys(data).map((k) => [k, client[k]]));
  Object.assign(client, data);
  await client.save();
  await audit(req, { action: 'client.update', entityType: 'client', entityId: client._id, entityLabel: client.name, before, after: data });
  return client.toObject();
};

// Fiche complète : abonnements, visites (collectes liées), factures et paiements
exports.getClient = async (req, id) => {
  const client = await own(PmeClient, req, id, 'Client');
  const [subscriptions, invoices, visits] = await Promise.all([
    PmeSubscription.find({ client: client._id, pme: req.pme.id }).populate('team', 'name').sort({ createdAt: -1 }).lean(),
    PmeInvoice.find({ client: client._id, pme: req.pme.id }).sort({ createdAt: -1 }).lean(),
    Collection.find({ pme: req.pme.id, pmeClient: client._id }).select('ref status scheduledDate collectedWeight statusReason subscription').sort({ scheduledDate: -1 }).limit(100).lean(),
  ]);
  return { client: client.toObject(), subscriptions, invoices, visits };
};

/* =====================================================================
 * Formules et abonnements
 * ===================================================================== */

const PLAN_FIELDS = ['name', 'frequency', 'visitsPerWeek', 'price', 'billing', 'description', 'isActive'];

exports.listPlans = async (req) => PmePlan.find({ pme: req.pme.id }).sort({ isActive: -1, price: 1 }).lean();

function cleanPlan(body) {
  const data = Object.fromEntries(PLAN_FIELDS.filter((f) => body[f] !== undefined).map((f) => [f, body[f]]));
  if (data.price !== undefined && !(Number.isInteger(Number(data.price)) && Number(data.price) >= 0)) throw httpError(400, 'Le prix doit être un montant en GNF.');
  if (data.frequency !== undefined && !PmePlan.FREQUENCIES.includes(data.frequency)) throw httpError(400, 'Fréquence inconnue.');
  return data;
}

exports.createPlan = async (req, body = {}) => {
  const data = cleanPlan(body);
  if (str(data.name).length < 2 || data.price === undefined || !data.frequency) throw httpError(400, 'Nom, fréquence et prix sont obligatoires.');
  const plan = await PmePlan.create({ ...data, pme: req.pme.id });
  await audit(req, { action: 'plan.create', entityType: 'subscription', entityId: plan._id, entityLabel: plan.name, after: { price: plan.price } });
  return plan.toObject();
};

exports.updatePlan = async (req, id, body = {}) => {
  const plan = await own(PmePlan, req, id, 'Formule');
  const data = cleanPlan(body);
  const before = { price: plan.price, frequency: plan.frequency };
  Object.assign(plan, data);
  await plan.save();
  // Les abonnements en cours gardent le prix souscrit : seul un nouvel abonnement prend le nouveau tarif
  await audit(req, { action: 'plan.update', entityType: 'subscription', entityId: plan._id, entityLabel: plan.name, before, after: data });
  return plan.toObject();
};

exports.listSubscriptions = async (req) => {
  const filter = { pme: req.pme.id };
  if (req.query.status) filter.status = { $in: String(req.query.status).split(',') };
  if (req.query.client && mongoose.isValidObjectId(req.query.client)) filter.client = req.query.client;
  const subs = await PmeSubscription.find(filter).populate('client', 'name phone quartier').populate('team', 'name').sort({ createdAt: -1 }).limit(500).lean();
  // Les abonnements arrivés à échéance passent « expirés »
  const now = Date.now();
  return subs.map((s) => (s.status === 'active' && s.endDate && new Date(s.endDate).getTime() < now ? { ...s, status: 'expirée' } : s));
};

exports.createSubscription = async (req, body = {}) => {
  const client = await own(PmeClient, req, body.client, 'Client');
  const plan = await own(PmePlan, req, body.plan, 'Formule');
  if (!plan.isActive) throw httpError(400, 'Cette formule n’est plus proposée.');
  const days = [].concat(body.days ?? []).filter((d) => PmeSubscription.DAYS.includes(d));
  if (plan.frequency !== 'ponctuelle' && plan.frequency !== 'quotidienne' && !days.length) throw httpError(400, 'Choisissez les jours de passage.');
  const startDate = body.startDate ? new Date(body.startDate) : new Date();
  const endDate = body.endDate ? new Date(body.endDate) : null;
  if (endDate && endDate <= startDate) throw httpError(400, 'La date de fin doit suivre la date de début.');
  if (body.team) await checkOwned(PmeTeam, req, body.team, 'Équipe');
  const sub = await PmeSubscription.create({
    pme: req.pme.id,
    client: client._id,
    plan: plan._id,
    planName: plan.name,
    frequency: plan.frequency,
    price: plan.price,
    billing: plan.billing,
    days: plan.frequency === 'quotidienne' ? PmeSubscription.DAYS.slice(0, 6) : days,
    slot: str(body.slot, 20) || undefined,
    team: body.team || null,
    startDate,
    endDate,
    conditions: str(body.conditions, 1000) || undefined,
    history: [{ action: 'Souscription', detail: `${plan.name} · ${plan.price.toLocaleString('fr-FR')} GNF`, byName: req.user.name }],
  });
  await audit(req, { action: 'subscription.create', entityType: 'subscription', entityId: sub._id, entityLabel: `${sub.ref} · ${client.name}` });
  return sub.toObject();
};

const SUB_ACTIONS = {
  suspend: { from: ['active'], to: 'suspendue', label: 'Suspension', reason: true },
  resume: { from: ['suspendue'], to: 'active', label: 'Reprise' },
  terminate: { from: ['active', 'suspendue', 'expirée'], to: 'résiliée', label: 'Résiliation', reason: true },
  renew: { from: ['active', 'suspendue', 'expirée'], to: 'active', label: 'Renouvellement' },
};

exports.subscriptionAction = async (req, id, body = {}) => {
  const sub = await own(PmeSubscription, req, id, 'Abonnement');
  const def = SUB_ACTIONS[body.action];
  if (!def) throw httpError(400, 'Action inconnue.');
  const current = sub.status === 'active' && sub.endDate && sub.endDate < new Date() ? 'expirée' : sub.status;
  if (!def.from.includes(current)) throw httpError(400, 'Action impossible pour cet abonnement.');
  const reason = str(body.reason);
  if (def.reason && reason.length < 3) throw httpError(400, 'Indiquez le motif.');
  let detail = reason || undefined;
  if (body.action === 'renew') {
    const endDate = new Date(body.endDate);
    if (Number.isNaN(endDate.getTime()) || endDate <= new Date()) throw httpError(400, 'Indiquez la nouvelle date de fin.');
    sub.endDate = endDate;
    detail = `Jusqu’au ${endDate.toLocaleDateString('fr-FR')}`;
  }
  sub.status = def.to;
  sub.history.push({ action: def.label, detail, byName: req.user.name });
  await sub.save();
  // Une suspension ou une résiliation annule les visites prévues non commencées
  if (['suspendue', 'résiliée'].includes(def.to)) {
    await Collection.updateMany(
      { pme: req.pme.id, subscription: sub._id, status: { $in: ['acceptée', 'planifiée', 'équipe_affectée'] }, scheduledDate: { $gte: new Date() } },
      { $set: { status: 'annulée', statusReason: `Abonnement ${def.label.toLowerCase()} : ${reason}` }, $push: { history: { status: 'annulée', action: def.label, reason, byName: req.user.name, at: new Date() } } }
    );
  }
  await audit(req, { action: `subscription.${body.action}`, entityType: 'subscription', entityId: sub._id, entityLabel: sub.ref, before: { status: current }, after: { status: sub.status }, reason: reason || undefined });
  return sub.toObject();
};

// Crée les visites (collectes « abonnement ») des prochains jours selon les jours de passage de l'abonnement
exports.scheduleVisits = async (req, id, body = {}) => {
  const sub = await own(PmeSubscription, req, id, 'Abonnement');
  if (sub.status !== 'active') throw httpError(400, 'Seul un abonnement actif peut être planifié.');
  const client = await PmeClient.findById(sub.client).lean();
  const quartier = str(client.quartier);
  const zone = quartier && (await Zone.findOne({ assignedPME: req.pme.id, isActive: true, $or: [{ quartier: new RegExp(`^${escapeRegex(quartier)}$`, 'i') }, { name: new RegExp(`^${escapeRegex(quartier)}$`, 'i') }] }));
  if (!zone) throw httpError(403, 'Le quartier du client ne fait pas partie de vos zones d’intervention.');
  const horizon = Math.min(Math.max(Number(body.days) || 7, 1), 31);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const dates = [];
  for (let i = 1; i <= horizon; i += 1) {
    const d = new Date(start.getTime() + i * DAY);
    if (sub.endDate && d > sub.endDate) break;
    if (d < sub.startDate) continue;
    if (sub.frequency === 'ponctuelle' ? i === 1 : sub.days.includes(DAY_NAMES[d.getDay()])) dates.push(d);
  }
  const existing = await Collection.find({ pme: req.pme.id, subscription: sub._id, scheduledDate: { $in: dates } }).select('scheduledDate').lean();
  const taken = new Set(existing.map((c) => new Date(c.scheduledDate).toDateString()));
  const pme = await User.findById(req.pme.id).select('pmeInfo.defaultZtt').lean();
  const created = [];
  for (const date of dates.filter((d) => !taken.has(d.toDateString()))) {
    created.push(await Collection.create({
      pme: req.pme.id,
      origin: 'abonnement',
      subscription: sub._id,
      pmeClient: client._id,
      zone: zone._id,
      client: { name: client.name, phone: client.phone },
      location: { type: 'Point', coordinates: zone.center?.coordinates, address: client.address, commune: zone.commune, quartier: zone.quartier || zone.name, landmark: client.landmark },
      wasteType: client.wasteTypes?.[0] || 'autre',
      scheduledDate: date,
      slot: sub.slot,
      team: sub.team,
      destinationZtt: pme?.pmeInfo?.defaultZtt ?? null,
      status: sub.team ? 'équipe_affectée' : 'planifiée',
      history: [{ status: 'planifiée', action: `Visite de l’abonnement ${sub.ref}`, by: req.user._id, byName: req.user.name, byRole: req.user.role, at: new Date() }],
    }));
  }
  if (created.length) await audit(req, { action: 'subscription.schedule', entityType: 'subscription', entityId: sub._id, entityLabel: sub.ref, after: { visits: created.length } });
  return { created: created.length, skipped: dates.length - created.length };
};

/* =====================================================================
 * Factures et paiements (GNF, jamais effacés)
 * ===================================================================== */

function refreshInvoice(inv) {
  inv.paid = inv.payments.filter((p) => !p.cancelled).reduce((s, p) => s + p.amount, 0);
  if (inv.status !== 'annulée') inv.status = inv.paid <= 0 ? 'impayée' : inv.paid >= inv.amount ? 'payée' : 'partielle';
}

exports.listInvoices = async (req) => {
  const filter = { pme: req.pme.id };
  if (req.query.status) filter.status = { $in: String(req.query.status).split(',') };
  if (req.query.client && mongoose.isValidObjectId(req.query.client)) filter.client = req.query.client;
  return PmeInvoice.find(filter).populate('client', 'name phone').sort({ createdAt: -1 }).limit(500).lean();
};

exports.createInvoice = async (req, body = {}) => {
  let client;
  let sub = null;
  let { label, amount } = body;
  if (body.subscription) {
    sub = await own(PmeSubscription, req, body.subscription, 'Abonnement');
    client = await own(PmeClient, req, sub.client, 'Client');
    amount = amount ?? sub.price;
    label = label || `${sub.planName} · ${str(body.period, 40) || new Date().toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}`;
  } else {
    client = await own(PmeClient, req, body.client, 'Client');
  }
  const value = Number(amount);
  if (!Number.isInteger(value) || value < 1) throw httpError(400, 'Montant invalide (en GNF).');
  if (str(label).length < 2) throw httpError(400, 'Indiquez l’objet de la facture.');
  const invoice = await PmeInvoice.create({ pme: req.pme.id, client: client._id, subscription: sub?._id ?? null, label: str(label, 160), amount: value, dueDate: body.dueDate ? new Date(body.dueDate) : undefined, createdBy: req.user.name });
  await audit(req, { action: 'invoice.create', entityType: 'invoice', entityId: invoice._id, entityLabel: `${invoice.ref} · ${client.name}`, after: { amount: value } });
  return invoice.toObject();
};

exports.invoiceAction = async (req, id, body = {}) => {
  const inv = await own(PmeInvoice, req, id, 'Facture');
  const reason = str(body.reason);
  if (body.action === 'pay') {
    if (inv.status === 'annulée') throw httpError(400, 'Facture annulée.');
    if (!METHODS.includes(body.method)) throw httpError(400, 'Moyen de paiement inconnu.');
    const value = Number(body.amount);
    if (!Number.isInteger(value) || value < 1) throw httpError(400, 'Montant invalide.');
    if (value > inv.amount - inv.paid) throw httpError(400, `Le montant dépasse le reste dû (${(inv.amount - inv.paid).toLocaleString('fr-FR')} GNF).`);
    const reference = str(body.reference, 60);
    if (body.method !== 'cash' && reference.length < 4) throw httpError(400, 'Indiquez la référence de la transaction.');
    const payment = inv.payments.create({ method: body.method, amount: value, reference: reference || undefined, byName: req.user.name });
    payment.receiptRef = `REC-${String(payment._id).slice(-6).toUpperCase()}`;
    inv.payments.push(payment);
  } else if (body.action === 'cancel_payment') {
    const payment = inv.payments.id(body.paymentId);
    if (!payment || payment.cancelled) throw httpError(404, 'Paiement introuvable.');
    if (reason.length < 3) throw httpError(400, 'Indiquez le motif de l’annulation.');
    Object.assign(payment, { cancelled: true, cancelReason: reason, cancelledBy: req.user.name });
  } else if (body.action === 'cancel') {
    if (inv.payments.some((p) => !p.cancelled)) throw httpError(400, 'Annulez d’abord les paiements de cette facture.');
    if (reason.length < 3) throw httpError(400, 'Indiquez le motif de l’annulation.');
    inv.status = 'annulée';
    inv.cancelReason = reason;
  } else {
    throw httpError(400, 'Action inconnue.');
  }
  refreshInvoice(inv);
  await inv.save();
  await audit(req, { action: `invoice.${body.action}`, entityType: 'invoice', entityId: inv._id, entityLabel: inv.ref, after: { paid: inv.paid, status: inv.status }, reason: reason || undefined });
  return PmeInvoice.findById(inv._id).populate('client', 'name phone').lean();
};

/* =====================================================================
 * Véhicules et équipements
 * ===================================================================== */

exports.listVehicles = async (req) => {
  const [vehicles, tours] = await Promise.all([
    PmeVehicle.find({ pme: req.pme.id }).populate('team', 'name').sort({ code: 1 }).lean(),
    PmeTour.aggregate([{ $match: { pme: oid(req.pme.id), status: { $ne: 'annulée' }, vehicle: { $ne: null } } }, { $group: { _id: '$vehicle', tours: { $sum: 1 }, last: { $max: '$date' } } }]),
  ]);
  const byVehicle = new Map(tours.map((t) => [String(t._id), t]));
  return vehicles.map((v) => {
    const costs = (v.logs ?? []).reduce((s, l) => s + (l.cost || 0), 0);
    return { ...v, tours: byVehicle.get(String(v._id))?.tours ?? 0, lastTour: byVehicle.get(String(v._id))?.last ?? null, totalCost: costs, maintenanceDue: Boolean(v.nextMaintenance && new Date(v.nextMaintenance) <= new Date(Date.now() + 3 * DAY)) };
  });
};

exports.saveVehicle = async (req, id, body = {}) => {
  const vehicle = id ? await own(PmeVehicle, req, id, 'Véhicule') : new PmeVehicle({ pme: req.pme.id });
  const before = id ? { status: vehicle.status } : undefined;
  if (body.code !== undefined) vehicle.code = str(body.code, 30);
  if (body.type !== undefined) {
    if (!PmeVehicle.TYPES.includes(body.type)) throw httpError(400, 'Type de véhicule inconnu.');
    vehicle.type = body.type;
  }
  if (body.plate !== undefined) vehicle.plate = str(body.plate, 30);
  if (body.capacityKg !== undefined) vehicle.capacityKg = Number(body.capacityKg) || undefined;
  if (body.nextMaintenance !== undefined) vehicle.nextMaintenance = body.nextMaintenance ? new Date(body.nextMaintenance) : undefined;
  if (body.team !== undefined) vehicle.team = body.team ? (await checkOwned(PmeTeam, req, body.team, 'Équipe'))[0] : null;
  if (body.status !== undefined) {
    if (!PmeVehicle.STATUSES.includes(body.status)) throw httpError(400, 'État inconnu.');
    if (body.status !== 'disponible' && str(body.reason).length < 3) throw httpError(400, 'Indiquez pourquoi le véhicule est indisponible.');
    vehicle.status = body.status;
    vehicle.statusReason = body.status === 'disponible' ? undefined : str(body.reason);
  }
  if (!vehicle.code || !vehicle.type) throw httpError(400, 'Identifiant et type sont obligatoires.');
  try {
    await vehicle.save();
  } catch (error) {
    if (error.code === 11000) throw httpError(409, 'Un véhicule porte déjà cet identifiant.');
    throw error;
  }
  await audit(req, { action: id ? 'vehicle.update' : 'vehicle.create', entityType: 'vehicle', entityId: vehicle._id, entityLabel: vehicle.code, before, after: body.status ? { status: vehicle.status } : undefined, reason: vehicle.statusReason });
  return vehicle.toObject();
};

exports.addVehicleLog = async (req, id, body = {}) => {
  const vehicle = await own(PmeVehicle, req, id, 'Véhicule');
  if (!['carburant', 'entretien', 'réparation', 'panne'].includes(body.kind)) throw httpError(400, 'Type d’opération inconnu.');
  const cost = body.cost === undefined || body.cost === '' ? undefined : Number(body.cost);
  if (cost !== undefined && !(Number.isInteger(cost) && cost >= 0)) throw httpError(400, 'Coût invalide (en GNF).');
  if (body.kind === 'panne' && str(body.note).length < 3) throw httpError(400, 'Décrivez la panne.');
  vehicle.logs.push({ kind: body.kind, date: body.date ? new Date(body.date) : new Date(), cost, liters: Number(body.liters) || undefined, odometer: Number(body.odometer) || undefined, note: str(body.note) || undefined, byName: req.user.name });
  // Une panne rend le véhicule indisponible ; un entretien ou une réparation le remet en service
  if (body.kind === 'panne') Object.assign(vehicle, { status: 'en_panne', statusReason: str(body.note) });
  if (['entretien', 'réparation'].includes(body.kind) && body.backInService) Object.assign(vehicle, { status: 'disponible', statusReason: undefined });
  if (body.kind === 'entretien' && body.nextMaintenance) vehicle.nextMaintenance = new Date(body.nextMaintenance);
  await vehicle.save();
  await audit(req, { action: `vehicle.${body.kind}`, entityType: 'vehicle', entityId: vehicle._id, entityLabel: vehicle.code, after: { cost } });
  return vehicle.toObject();
};

exports.listEquipment = async (req) => PmeEquipment.find({ pme: req.pme.id }).sort({ name: 1 }).lean();

exports.saveEquipment = async (req, id, body = {}) => {
  const item = id ? await own(PmeEquipment, req, id, 'Équipement') : new PmeEquipment({ pme: req.pme.id, quantity: 0 });
  if (body.name !== undefined) item.name = str(body.name, 60);
  if (body.minQty !== undefined) item.minQty = Math.max(0, Number(body.minQty) || 0);
  if (!item.name) throw httpError(400, 'Indiquez le nom de l’équipement.');
  try {
    await item.save();
  } catch (error) {
    if (error.code === 11000) throw httpError(409, 'Cet équipement existe déjà.');
    throw error;
  }
  return item.toObject();
};

exports.equipmentMovement = async (req, id, body = {}) => {
  const item = await own(PmeEquipment, req, id, 'Équipement');
  const qty = Number(body.qty);
  if (!Number.isInteger(qty) || qty < 1) throw httpError(400, 'Quantité invalide.');
  if (!['entrée', 'dotation', 'retour', 'perte'].includes(body.kind)) throw httpError(400, 'Mouvement inconnu.');
  let employee = null;
  if (['dotation', 'retour'].includes(body.kind)) {
    employee = await own(PmeEmployee, req, body.employee, 'Employé');
  }
  const delta = ['entrée', 'retour'].includes(body.kind) ? qty : -qty;
  if (item.quantity + delta < 0) throw httpError(400, `Stock insuffisant : ${item.quantity} disponible(s).`);
  item.quantity += delta;
  item.movements.push({ kind: body.kind, qty, employee: employee?._id, employeeName: employee?.name, note: str(body.note) || undefined, byName: req.user.name });
  await item.save();
  // La dotation apparaît aussi sur la fiche de l'employé
  if (body.kind === 'dotation') {
    employee.equipment.push(...Array.from({ length: Math.min(qty, 20) }, () => ({ item: item.name, givenAt: new Date() })));
    await employee.save();
  }
  await audit(req, { action: `equipment.${body.kind}`, entityType: 'equipment', entityId: item._id, entityLabel: item.name, after: { qty, stock: item.quantity, employee: employee?.name } });
  return item.toObject();
};

/* =====================================================================
 * Incidents et réclamations
 * ===================================================================== */

const INCIDENT_POPULATE = [
  { path: 'vehicle', select: 'code type' },
  { path: 'client', select: 'name phone' },
  { path: 'pmeCollection', select: 'ref status' },
  { path: 'employees', select: 'name' },
  { path: 'assignee', select: 'name phone' },
];

exports.listIncidents = async (req) => {
  const filter = { pme: req.pme.id };
  if (req.query.status) filter.status = { $in: String(req.query.status).split(',') };
  return PmeIncident.find(filter).populate(INCIDENT_POPULATE).sort({ createdAt: -1 }).limit(500).lean();
};

// Déclaré depuis le bureau ou depuis le terrain (collecteur, chef d'équipe)
exports.createIncident = async (req, body = {}) => {
  if (!PmeIncident.TYPES.includes(body.type)) throw httpError(400, 'Type d’incident inconnu.');
  if (str(body.description).length < 5) throw httpError(400, 'Décrivez ce qui s’est passé.');
  const severity = PmeIncident.SEVERITIES.includes(body.severity) ? body.severity : body.type === 'dechets_dangereux' || body.type === 'blessure' ? 'élevée' : 'moyenne';
  const [collection] = body.collection ? await checkOwned(Collection, req, body.collection, 'Collecte') : [];
  const [vehicle] = body.vehicle ? await checkOwned(PmeVehicle, req, body.vehicle, 'Véhicule') : [];
  const [client] = body.client ? await checkOwned(PmeClient, req, body.client, 'Client') : [];
  const employees = await checkOwned(PmeEmployee, req, body.employees, 'Employé');
  const incident = await PmeIncident.create({
    pme: req.pme.id,
    type: body.type,
    severity,
    occurredAt: body.occurredAt ? new Date(body.occurredAt) : new Date(),
    location: { address: str(body.address) || undefined, quartier: str(body.quartier, 80) || undefined },
    description: str(body.description, 2000),
    pmeCollection: collection ?? null,
    vehicle: vehicle ?? null,
    client: client ?? null,
    employees: req.pme.employee && !employees.length ? [req.pme.employee] : employees,
    reportedBy: req.user.name,
    history: [{ action: 'Déclaration', detail: severity, byName: req.user.name }],
  });
  // Une panne déclarée immobilise le véhicule
  if (vehicle && ['panne_vehicule', 'accident'].includes(body.type)) {
    await PmeVehicle.updateOne({ _id: vehicle }, { $set: { status: 'en_panne', statusReason: `${incident.ref} : ${str(body.description, 120)}` } });
  }
  await audit(req, { action: 'incident.create', entityType: 'incident', entityId: incident._id, entityLabel: `${incident.ref} · ${body.type}`, after: { severity } });
  return PmeIncident.findById(incident._id).populate(INCIDENT_POPULATE).lean();
};

exports.updateIncident = async (req, id, body = {}) => {
  const incident = await own(PmeIncident, req, id, 'Incident');
  if (incident.status === 'clos') throw httpError(400, 'Incident clos.');
  const changes = [];
  if (body.assignee !== undefined) {
    const [assignee] = body.assignee ? await checkOwned(PmeEmployee, req, body.assignee, 'Employé') : [null];
    incident.assignee = assignee ?? null;
    const name = assignee ? (await PmeEmployee.findById(assignee).select('name').lean())?.name : 'personne';
    changes.push(`Responsable : ${name}`);
    if (incident.status === 'ouvert' && assignee) incident.status = 'en_cours';
  }
  if (body.severity !== undefined && PmeIncident.SEVERITIES.includes(body.severity) && body.severity !== incident.severity) {
    changes.push(`Gravité : ${incident.severity} → ${body.severity}`);
    incident.severity = body.severity;
  }
  if (body.status !== undefined) {
    if (!PmeIncident.STATUSES.includes(body.status)) throw httpError(400, 'Statut inconnu.');
    if (['résolu', 'clos'].includes(body.status) && str(body.resolution || incident.resolution).length < 3) throw httpError(400, 'Décrivez la résolution.');
    if (body.resolution) incident.resolution = str(body.resolution, 1000);
    changes.push(`Statut : ${incident.status} → ${body.status}`);
    incident.status = body.status;
  }
  if (body.note) changes.push(str(body.note));
  if (!changes.length) throw httpError(400, 'Aucun changement.');
  incident.history.push({ action: 'Suivi', detail: changes.join(' · '), byName: req.user.name });
  await incident.save();
  await audit(req, { action: 'incident.update', entityType: 'incident', entityId: incident._id, entityLabel: incident.ref, after: { status: incident.status }, reason: changes.join(' · ') });
  return PmeIncident.findById(incident._id).populate(INCIDENT_POPULATE).lean();
};

/* =====================================================================
 * Tournées
 * ===================================================================== */

const TOUR_POPULATE = [
  { path: 'teams', select: 'name' },
  { path: 'vehicle', select: 'code type status' },
  { path: 'collections', select: 'ref status location.quartier location.address client.name wasteType estimatedWeight collectedWeight scheduledDate' },
  { path: 'destinationZtt', select: 'name zttInfo.centerName' },
];

const sameDay = (date) => {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  return { $gte: start, $lt: new Date(start.getTime() + DAY) };
};

exports.listTours = async (req) => {
  const from = req.query.from ? new Date(req.query.from) : new Date(Date.now() - 7 * DAY);
  const to = req.query.to ? new Date(`${req.query.to}T23:59:59`) : new Date(Date.now() + 31 * DAY);
  return PmeTour.find({ pme: req.pme.id, date: { $gte: from, $lte: to } }).populate(TOUR_POPULATE).sort({ date: 1, startTime: 1 }).lean();
};

async function checkTourResources(req, { date, vehicle, teams, collections, tourId }) {
  if (vehicle) {
    const v = await own(PmeVehicle, req, vehicle, 'Véhicule');
    if (v.status !== 'disponible') throw httpError(400, `Le véhicule ${v.code} n’est pas disponible (${v.status.replace('_', ' ')}).`);
    const busy = await PmeTour.exists({ pme: req.pme.id, vehicle: v._id, date: sameDay(date), status: { $in: ['planifiée', 'en_cours'] }, ...(tourId ? { _id: { $ne: tourId } } : {}) });
    if (busy) throw httpError(409, `Le véhicule ${v.code} est déjà pris par une autre tournée ce jour-là.`);
  }
  const teamIds = await checkOwned(PmeTeam, req, teams, 'Équipe');
  const collectionIds = await checkOwned(Collection, req, collections, 'Collecte');
  if (collectionIds.length) {
    const closed = await Collection.countDocuments({ _id: { $in: collectionIds }, status: { $in: [...TERMINAL, ...DONE] } });
    if (closed) throw httpError(400, 'Une collecte terminée ou annulée ne peut pas entrer dans une tournée.');
    const elsewhere = await Collection.exists({ _id: { $in: collectionIds }, tour: { $nin: [null, ...(tourId ? [tourId] : [])] } });
    if (elsewhere) throw httpError(409, 'Une des collectes est déjà dans une autre tournée.');
  }
  return { teamIds, collectionIds };
}

// Les collectes de la tournée reçoivent la date, l'équipe et le véhicule
async function applyTourToCollections(req, tour, collectionIds, previous = []) {
  const vehicle = tour.vehicle ? await PmeVehicle.findById(tour.vehicle).select('code').lean() : null;
  const removed = previous.map(String).filter((id) => !collectionIds.includes(id));
  if (removed.length) await Collection.updateMany({ _id: { $in: removed }, pme: req.pme.id }, { $set: { tour: null } });
  if (!collectionIds.length) return;
  await Collection.updateMany(
    { _id: { $in: collectionIds }, pme: req.pme.id },
    { $set: { tour: tour._id, scheduledDate: tour.date, ...(tour.teams[0] ? { team: tour.teams[0] } : {}), ...(vehicle ? { vehicle: vehicle.code } : {}), ...(tour.destinationZtt ? { destinationZtt: tour.destinationZtt } : {}) } }
  );
  if (tour.teams[0]) {
    await Collection.updateMany({ _id: { $in: collectionIds }, status: { $in: ['acceptée', 'planifiée'] } }, { $set: { status: 'équipe_affectée' }, $push: { history: { status: 'équipe_affectée', action: `Tournée ${tour.ref}`, by: req.user._id, byName: req.user.name, byRole: req.user.role, at: new Date() } } });
  }
}

exports.createTour = async (req, body = {}) => {
  const date = new Date(body.date);
  if (Number.isNaN(date.getTime())) throw httpError(400, 'Indiquez la date de la tournée.');
  if (!PmeTour.KINDS.includes(body.kind ?? 'quotidienne')) throw httpError(400, 'Type de tournée inconnu.');
  const { teamIds, collectionIds } = await checkTourResources(req, { date, vehicle: body.vehicle, teams: body.teams, collections: body.collections });
  if (!teamIds.length) throw httpError(400, 'Affectez au moins une équipe.');
  if (body.destinationZtt && !(await User.exists(principal('ztt', { _id: body.destinationZtt })))) throw httpError(400, 'ZTT introuvable.');
  const tour = await PmeTour.create({
    pme: req.pme.id,
    date,
    startTime: str(body.startTime, 5) || undefined,
    kind: body.kind ?? 'quotidienne',
    teams: teamIds,
    vehicle: body.vehicle || null,
    quartiers: [].concat(body.quartiers ?? []).map((q) => str(q, 60)).filter(Boolean),
    collections: collectionIds,
    destinationZtt: body.destinationZtt || null,
    notes: str(body.notes, 500) || undefined,
    history: [{ action: 'Création', detail: `${collectionIds.length} collecte(s)`, byName: req.user.name }],
  });
  await applyTourToCollections(req, tour, collectionIds);
  await audit(req, { action: 'tour.create', entityType: 'tour', entityId: tour._id, entityLabel: tour.ref, after: { date, collections: collectionIds.length } });
  return PmeTour.findById(tour._id).populate(TOUR_POPULATE).lean();
};

// Réorganisation (embouteillage, pluie, panne…) : le motif est obligatoire et conservé
exports.updateTour = async (req, id, body = {}) => {
  const tour = await own(PmeTour, req, id, 'Tournée');
  if (['terminée', 'annulée'].includes(tour.status)) throw httpError(400, 'Cette tournée est terminée.');
  if (!PmeTour.REASONS.includes(body.reason)) throw httpError(400, 'Indiquez le motif de la réorganisation.');
  const date = body.date ? new Date(body.date) : tour.date;
  const { teamIds, collectionIds } = await checkTourResources(req, {
    date,
    vehicle: body.vehicle !== undefined ? body.vehicle : null,
    teams: body.teams ?? tour.teams,
    collections: body.collections ?? tour.collections,
    tourId: tour._id,
  });
  const before = { date: tour.date, startTime: tour.startTime, vehicle: tour.vehicle, teams: tour.teams.length, collections: tour.collections.length };
  const previous = tour.collections.slice();
  tour.date = date;
  if (body.startTime !== undefined) tour.startTime = str(body.startTime, 5) || undefined;
  if (body.vehicle !== undefined) tour.vehicle = body.vehicle || null;
  tour.teams = teamIds.length ? teamIds : tour.teams;
  tour.collections = collectionIds;
  tour.changes.push({ reason: body.reason, detail: str(body.detail, 300) || undefined, byName: req.user.name });
  tour.history.push({ action: 'Réorganisation', detail: `${body.reason.replace('_', ' ')}${body.detail ? ` : ${str(body.detail, 120)}` : ''}`, byName: req.user.name });
  await tour.save();
  await applyTourToCollections(req, tour, collectionIds.map(String), previous);
  await audit(req, { action: 'tour.reorganize', entityType: 'tour', entityId: tour._id, entityLabel: tour.ref, before, after: { date: tour.date, collections: collectionIds.length }, reason: body.reason });
  return PmeTour.findById(tour._id).populate(TOUR_POPULATE).lean();
};

exports.tourAction = async (req, id, body = {}) => {
  const tour = await own(PmeTour, req, id, 'Tournée');
  const flow = { start: ['planifiée'], finish: ['en_cours'], cancel: ['planifiée', 'en_cours'] };
  if (!flow[body.action]) throw httpError(400, 'Action inconnue.');
  if (!flow[body.action].includes(tour.status)) throw httpError(400, 'Action impossible à cette étape.');
  const reason = str(body.reason);
  if (body.action === 'cancel' && reason.length < 3) throw httpError(400, 'Indiquez le motif de l’annulation.');
  tour.status = { start: 'en_cours', finish: 'terminée', cancel: 'annulée' }[body.action];
  let detail = reason || undefined;
  if (body.action === 'finish') {
    const states = await Collection.find({ _id: { $in: tour.collections } }).select('status').lean();
    detail = `${states.filter((c) => DONE.includes(c.status)).length}/${states.length} collecte(s) réalisée(s)`;
  }
  if (body.action === 'cancel') await Collection.updateMany({ tour: tour._id, status: { $nin: [...TERMINAL, ...DONE] } }, { $set: { tour: null } });
  tour.history.push({ action: { start: 'Départ', finish: 'Fin de tournée', cancel: 'Annulation' }[body.action], detail, byName: req.user.name });
  await tour.save();
  await audit(req, { action: `tour.${body.action}`, entityType: 'tour', entityId: tour._id, entityLabel: tour.ref, after: { status: tour.status }, reason: reason || undefined });
  return PmeTour.findById(tour._id).populate(TOUR_POPULATE).lean();
};

/* =====================================================================
 * Statistiques détaillées
 * ===================================================================== */

exports.getStats = async (req) => {
  const from = req.query.from ? new Date(req.query.from) : new Date(Date.now() - 30 * DAY);
  const to = req.query.to ? new Date(`${req.query.to}T23:59:59`) : new Date();
  const pmeId = oid(req.pme.id);
  const range = { $gte: from, $lte: to };
  const match = { pme: pmeId, $or: [{ scheduledDate: range }, { scheduledDate: null, createdAt: range }] };
  if (req.query.quartier) match['location.quartier'] = new RegExp(`^${escapeRegex(req.query.quartier)}$`, 'i');
  if (req.query.team && mongoose.isValidObjectId(req.query.team)) match.team = oid(req.query.team);

  const [collections, reports, teams, vehicles, tours, invoices, subs, clients] = await Promise.all([
    Collection.find(match).select('status collectedWeight wasteType location.quartier location.commune team vehicle delivery origin').lean(),
    CitizenReport.find({ assignedPME: pmeId, createdAt: range }).select('status').lean(),
    PmeTeam.find({ pme: pmeId }).select('name').lean(),
    PmeVehicle.find({ pme: pmeId }).select('code logs').lean(),
    PmeTour.find({ pme: pmeId, date: range }).select('vehicle status collections').lean(),
    PmeInvoice.find({ pme: pmeId }).select('amount paid status payments createdAt').lean(),
    PmeSubscription.find({ pme: pmeId }).select('status history createdAt endDate').lean(),
    PmeClient.countDocuments({ pme: pmeId, isActive: true }),
  ]);

  const kg = (list) => Math.round(list.reduce((s, c) => s + (c.collectedWeight || 0), 0));
  const done = collections.filter((c) => DONE.includes(c.status));
  const group = (list, key) => Object.values(list.reduce((acc, c) => {
    const k = key(c) || 'Non précisé';
    acc[k] ??= { label: k, collections: 0, kg: 0 };
    acc[k].collections += 1;
    acc[k].kg += c.collectedWeight || 0;
    return acc;
  }, {})).map((g) => ({ ...g, kg: Math.round(g.kg) })).sort((a, b) => b.kg - a.kg);

  const teamName = new Map(teams.map((t) => [String(t._id), t.name]));
  const delivered = collections.filter((c) => c.delivery?.declaredWeight);
  const payments = invoices.flatMap((i) => i.payments.filter((p) => !p.cancelled && new Date(p.at) >= from && new Date(p.at) <= to));

  return {
    period: { from, to },
    reports: { received: reports.length, treated: reports.filter((r) => ['collectée', 'livrée_ztt', 'tri_effectué', 'disponible_matière', 'récupéré_usine'].includes(r.status)).length },
    collections: {
      total: collections.length,
      done: done.length,
      postponed: collections.filter((c) => c.status === 'reportée').length,
      notDone: collections.filter((c) => ['impossible', 'annulée', 'refusée'].includes(c.status)).length,
      kg: kg(done),
      byOrigin: group(collections, (c) => c.origin).map((g) => ({ ...g })),
    },
    byQuartier: group(done, (c) => c.location?.quartier),
    byWaste: group(done, (c) => c.wasteType),
    byTeam: group(done, (c) => teamName.get(String(c.team))),
    vehicles: vehicles.map((v) => {
      const own = tours.filter((t) => String(t.vehicle) === String(v._id));
      const ids = new Set(own.flatMap((t) => t.collections.map(String)));
      return {
        label: v.code,
        tours: own.length,
        kg: Math.round(collections.filter((c) => ids.has(String(c._id))).reduce((s, c) => s + (c.collectedWeight || 0), 0)),
        costs: (v.logs ?? []).filter((l) => new Date(l.date) >= from && new Date(l.date) <= to).reduce((s, l) => s + (l.cost || 0), 0),
      };
    }),
    ztt: {
      declaredKg: Math.round(delivered.reduce((s, c) => s + (c.delivery.declaredWeight || 0), 0)),
      confirmedKg: Math.round(delivered.reduce((s, c) => s + (c.delivery.receivedWeight || 0), 0)),
      pending: delivered.filter((c) => c.status === 'livrée_ztt').length,
    },
    clients: {
      active: clients,
      subscriptions: subs.filter((s) => s.status === 'active' && (!s.endDate || new Date(s.endDate) >= new Date())).length,
      renewals: subs.reduce((n, s) => n + (s.history ?? []).filter((h) => h.action === 'Renouvellement' && new Date(h.at) >= from && new Date(h.at) <= to).length, 0),
      newSubscriptions: subs.filter((s) => new Date(s.createdAt) >= from && new Date(s.createdAt) <= to).length,
    },
    finance: {
      collected: payments.reduce((s, p) => s + p.amount, 0),
      unpaid: invoices.filter((i) => ['impayée', 'partielle'].includes(i.status)).reduce((s, i) => s + (i.amount - i.paid), 0),
      expenses: vehicles.reduce((s, v) => s + (v.logs ?? []).filter((l) => new Date(l.date) >= from && new Date(l.date) <= to).reduce((t, l) => t + (l.cost || 0), 0), 0),
    },
  };
};
