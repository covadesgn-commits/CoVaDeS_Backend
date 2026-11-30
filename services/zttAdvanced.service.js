// Module ZTT, priorité 2 : contrôle qualité détaillé, emplacements et inventaires, résidus,
// équipements, personnel, hygiène-sécurité, rapports détaillés.
// Règles : un lot rejeté ou insuffisant passe en quarantaine ; un écart d'inventaire exige un motif et la validation
// d'un responsable (ancienne et nouvelle valeur conservées) ; les résidus ne se mélangent jamais aux matières valorisables.
const mongoose = require('mongoose');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const StockMovement = require('../models/StockMovement.model');
const ZttInventory = require('../models/ZttInventory.model');
const ZttResidue = require('../models/ZttResidue.model');
const ZttEquipment = require('../models/ZttEquipment.model');
const ZttWorker = require('../models/ZttWorker.model');
const ZttIncident = require('../models/ZttIncident.model');
const User = require('../models/User.model');
const AuditLog = require('../models/AuditLog.model');
const { httpError } = require('../utils/httpError');

const DAY = 24 * 3600 * 1000;
const ACTIVE_LOT = ['disponible', 'demandé', 'réservé', 'prêt', 'bloqué'];
const GRADES = ['standard', 'bonne', 'insuffisante', 'rejetée'];
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const kg = (lot) => (lot.unit === 'tonnes' ? lot.quantity * 1000 : lot.quantity);
const round = (n) => Math.round(n * 10) / 10;
const lotRef = (lot) => lot.lotRef || `L-${String(lot._id).slice(-6).toUpperCase()}`;

function assertId(id, label) {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, `${label} introuvable.`);
}

async function audit(req, data) {
  await AuditLog.create({ ztt: req.ztt.id, user: req.user._id, userName: req.user.name, ...data });
}

async function movement(req, data) {
  await StockMovement.create({ ztt: req.ztt.id, by: req.user._id, byName: req.user.name, ...data });
}

async function own(Model, req, id, label) {
  assertId(id, label);
  const doc = await Model.findOne({ _id: id, ztt: req.ztt.id });
  if (!doc) throw httpError(404, `${label} introuvable sur ce site.`);
  return doc;
}

async function siteAreas(req) {
  const site = await User.findById(req.ztt.id).select('zttInfo.storageAreas zttInfo.lowStockKg').lean();
  return site?.zttInfo?.storageAreas ?? [];
}

/* =====================================================================
 * Contrôle qualité détaillé
 * ===================================================================== */

exports.qualityCheck = async (req, lotId, body = {}) => {
  const lot = await own(MaterialAvailable, req, lotId, 'Lot');
  if (!['disponible', 'bloqué'].includes(lot.status)) throw httpError(400, 'Seul un lot en stock (disponible ou en quarantaine) peut être contrôlé.');
  if (!GRADES.includes(body.grade)) throw httpError(400, 'Choisissez le résultat du contrôle.');
  const note = str(body.note);
  const failed = ['insuffisante', 'rejetée'].includes(body.grade);
  if (failed && note.length < 3) throw httpError(400, 'Décrivez le défaut constaté.');
  const checks = Object.fromEntries(['cleanliness', 'humidity', 'contamination', 'visual'].map((k) => [k, body[k] === undefined ? undefined : Boolean(body[k])]));
  lot.qcChecks.push({ ...checks, grade: body.grade, note: note || undefined, byName: req.user.name });
  const before = { grade: lot.grade, status: lot.status };
  lot.grade = body.grade;
  // Insuffisant ou rejeté : quarantaine, le lot n'est plus proposé aux usines
  if (failed && lot.status === 'disponible') {
    lot.status = 'bloqué';
    lot.blockedReason = `Contrôle qualité : ${note}`;
    await movement(req, { type: 'blocage', lot: lot._id, ref: lotRef(lot), material: lot.material, quantity: lot.quantity, reason: lot.blockedReason });
  }
  // Nouvelle vérification conforme après nettoyage, séchage ou tri complémentaire : le lot revient en stock
  if (!failed && lot.status === 'bloqué') {
    lot.status = 'disponible';
    lot.blockedReason = undefined;
    await movement(req, { type: 'déblocage', lot: lot._id, ref: lotRef(lot), material: lot.material, quantity: lot.quantity, reason: `Contre-vérification : ${body.grade}` });
  }
  await lot.save();
  await audit(req, { action: 'lot.quality', entityType: 'lot', entityId: lot._id, entityLabel: lotRef(lot), before, after: { grade: lot.grade, status: lot.status }, reason: note || undefined });
  return MaterialAvailable.findById(lot._id).lean();
};

/* =====================================================================
 * Emplacements
 * ===================================================================== */

exports.getLocations = async (req) => {
  const [areas, lots, residues] = await Promise.all([
    siteAreas(req),
    MaterialAvailable.find({ ztt: req.ztt.id, status: { $in: ACTIVE_LOT } }).select('lotRef material quantity unit status storageArea grade createdAt').lean(),
    ZttResidue.find({ ztt: req.ztt.id, status: 'stocké' }).select('ref nature quantityKg storageArea hazardous createdAt').lean(),
  ]);
  const names = [...areas.map((a) => a.name), ...new Set([...lots, ...residues].map((x) => x.storageArea).filter((n) => n && !areas.some((a) => a.name === n)))];
  const rows = [...names, null].map((name) => {
    const area = areas.find((a) => a.name === name);
    const ownLots = lots.filter((l) => (l.storageArea || null) === name);
    const ownResidues = residues.filter((r) => (r.storageArea || null) === name);
    const used = round(ownLots.reduce((s, l) => s + kg(l), 0) + ownResidues.reduce((s, r) => s + r.quantityKg, 0));
    const capacity = area?.capacityKg || null;
    return {
      name: name ?? 'Sans emplacement',
      type: area?.type ?? null,
      declared: Boolean(area),
      capacityKg: capacity,
      usedKg: used,
      usage: capacity ? Math.round((used / capacity) * 100) : null,
      // Rotation : les plus anciens en premier
      lots: ownLots.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)).map((l) => ({ ...l, lotRef: lotRef(l), ageDays: Math.floor((Date.now() - new Date(l.createdAt)) / DAY) })),
      residues: ownResidues,
    };
  }).filter((r) => r.declared || r.lots.length || r.residues.length);
  return rows;
};

// Déplacement d'un lot : l'emplacement doit exister et ne pas déborder de sa capacité
exports.moveLot = async (req, lotId, body = {}) => {
  const lot = await own(MaterialAvailable, req, lotId, 'Lot');
  if (!ACTIVE_LOT.includes(lot.status)) throw httpError(400, 'Ce lot n’est plus en stock.');
  const target = str(body.storageArea, 80);
  const areas = await siteAreas(req);
  const area = areas.find((a) => a.name === target);
  if (!area) throw httpError(400, 'Emplacement inconnu : déclarez-le dans les paramètres du site.');
  if (area.type === 'résidus' || /résidu/i.test(area.name)) throw httpError(400, 'Les matières valorisables ne vont pas dans la zone des résidus.');
  if (area.capacityKg) {
    const current = await exports.getLocations(req);
    const used = current.find((r) => r.name === area.name)?.usedKg ?? 0;
    if (used + kg(lot) > area.capacityKg) throw httpError(409, `Capacité dépassée : ${area.name} contient déjà ${used} kg sur ${area.capacityKg} kg.`);
  }
  const from = lot.storageArea;
  lot.storageArea = area.name;
  await lot.save();
  await movement(req, { type: 'déplacement', lot: lot._id, ref: lotRef(lot), material: lot.material, quantity: lot.quantity, reason: `${from || 'sans emplacement'} → ${area.name}` });
  await audit(req, { action: 'lot.move', entityType: 'lot', entityId: lot._id, entityLabel: lotRef(lot), before: { storageArea: from }, after: { storageArea: area.name } });
  return MaterialAvailable.findById(lot._id).lean();
};

/* =====================================================================
 * Inventaires
 * ===================================================================== */

exports.listInventories = async (req) => ZttInventory.find({ ztt: req.ztt.id }).sort({ createdAt: -1 }).limit(100).lean();

exports.startInventory = async (req, body = {}) => {
  const area = str(body.area, 80) || null;
  if (await ZttInventory.exists({ ztt: req.ztt.id, status: 'en_cours', area })) throw httpError(409, 'Un inventaire est déjà en cours pour cet emplacement.');
  const lots = await MaterialAvailable.find({ ztt: req.ztt.id, status: { $in: ACTIVE_LOT }, ...(area ? { storageArea: area } : {}) }).lean();
  if (!lots.length) throw httpError(400, 'Aucun lot à inventorier.');
  const inv = await ZttInventory.create({
    ztt: req.ztt.id,
    area,
    startedBy: req.user.name,
    lines: lots.map((l) => ({ lot: l._id, lotRef: lotRef(l), material: l.material, theoretical: kg(l) })),
  });
  await audit(req, { action: 'inventory.start', entityType: 'inventory', entityId: inv._id, entityLabel: inv.ref, after: { lots: lots.length, area } });
  return inv.toObject();
};

exports.countInventory = async (req, id, body = {}) => {
  const inv = await own(ZttInventory, req, id, 'Inventaire');
  if (inv.status !== 'en_cours') throw httpError(400, 'Inventaire terminé.');
  for (const line of [].concat(body.lines ?? [])) {
    const target = inv.lines.find((l) => String(l.lot) === String(line.lot));
    if (!target) continue;
    if (line.counted !== undefined && line.counted !== '') {
      const counted = Number(line.counted);
      if (!(counted >= 0)) throw httpError(400, `Quantité comptée invalide pour ${target.lotRef}.`);
      target.counted = round(counted);
    }
    if (line.reason !== undefined) target.reason = str(line.reason, 200) || undefined;
  }
  await inv.save();
  return inv.toObject();
};

exports.inventoryAction = async (req, id, body = {}) => {
  const inv = await own(ZttInventory, req, id, 'Inventaire');
  if (inv.status !== 'en_cours') throw httpError(400, 'Inventaire terminé.');
  if (body.action === 'cancel') {
    inv.status = 'annulé';
    await inv.save();
    await audit(req, { action: 'inventory.cancel', entityType: 'inventory', entityId: inv._id, entityLabel: inv.ref });
    return inv.toObject();
  }
  if (body.action !== 'validate') throw httpError(400, 'Action inconnue.');
  if (!req.ztt.permissions.includes('inventory.validate')) throw httpError(403, 'La validation d’un inventaire revient à un responsable.');
  const missing = inv.lines.filter((l) => l.counted == null);
  if (missing.length) throw httpError(400, `${missing.length} lot(s) ne sont pas encore comptés.`);
  const gaps = inv.lines.filter((l) => Math.abs(l.counted - l.theoretical) >= 0.1);
  const unexplained = gaps.filter((l) => str(l.reason).length < 3);
  if (unexplained.length) throw httpError(400, `Motif obligatoire pour chaque écart (${unexplained.map((l) => l.lotRef).join(', ')}).`);
  // Écarts appliqués : seuls les lots libres (disponibles ou en quarantaine) peuvent être corrigés
  const lots = await MaterialAvailable.find({ _id: { $in: gaps.map((l) => l.lot) }, ztt: req.ztt.id });
  const locked = lots.filter((l) => !['disponible', 'bloqué'].includes(l.status));
  if (locked.length) throw httpError(400, `Écart sur un lot demandé ou réservé (${locked.map(lotRef).join(', ')}) : traitez la demande avant de valider.`);
  for (const line of gaps) {
    const lot = lots.find((l) => String(l._id) === String(line.lot));
    if (!lot) continue;
    const before = lot.quantity;
    lot.quantity = lot.unit === 'tonnes' ? round(line.counted / 1000) : line.counted;
    if (lot.quantity === 0) lot.status = 'sorti';
    await lot.save();
    await movement(req, { type: 'inventaire', lot: lot._id, ref: lotRef(lot), material: lot.material, quantity: lot.quantity - before, before, after: lot.quantity, reason: `${inv.ref} : ${line.reason}` });
  }
  Object.assign(inv, { status: 'validé', validatedBy: req.user.name, validatedAt: new Date() });
  await inv.save();
  await audit(req, { action: 'inventory.validate', entityType: 'inventory', entityId: inv._id, entityLabel: inv.ref, after: { gaps: gaps.length, gapKg: round(gaps.reduce((s, l) => s + (l.counted - l.theoretical), 0)) } });
  return inv.toObject();
};

/* =====================================================================
 * Résidus et déchets non valorisables
 * ===================================================================== */

exports.listResidues = async (req) => ZttResidue.find({ ztt: req.ztt.id }).populate('entry', 'ref').sort({ status: -1, createdAt: -1 }).limit(300).lean();

exports.createResidue = async (req, body = {}) => {
  const quantityKg = Number(body.quantityKg);
  if (str(body.nature).length < 2 || !(quantityKg > 0)) throw httpError(400, 'Indiquez la nature et la quantité.');
  const residue = await ZttResidue.create({ ztt: req.ztt.id, nature: str(body.nature, 120), hazardous: Boolean(body.hazardous), quantityKg: round(quantityKg), storageArea: str(body.storageArea, 80) || undefined, destination: str(body.destination, 160) || undefined, createdBy: req.user.name });
  await audit(req, { action: 'residue.create', entityType: 'residue', entityId: residue._id, entityLabel: residue.ref, after: { quantityKg: residue.quantityKg } });
  return residue.toObject();
};

// Créés automatiquement à la fin du tri, liés à l'arrivage d'origine
exports.recordSortingResidue = async (zttId, entry, quantityKg, byName) => {
  if (!(quantityKg > 0)) return null;
  return ZttResidue.create({ ztt: zttId, nature: 'Résidus de tri', quantityKg: round(quantityKg), entry: entry._id, createdBy: byName });
};

exports.updateResidue = async (req, id, body = {}) => {
  const residue = await own(ZttResidue, req, id, 'Résidu');
  if (residue.status === 'enlevé') throw httpError(400, 'Ce résidu a déjà été enlevé.');
  if (body.action === 'remove') {
    const destination = str(body.destination || residue.destination, 160);
    const provider = str(body.provider, 120);
    if (destination.length < 3 || provider.length < 2) throw httpError(400, 'Indiquez la filière de traitement et le prestataire.');
    if (residue.hazardous && str(body.proofRef).length < 3) throw httpError(400, 'Déchet dangereux : la preuve de prise en charge est obligatoire.');
    residue.destination = destination;
    residue.status = 'enlevé';
    residue.removal = { date: body.date ? new Date(body.date) : new Date(), provider, vehicle: str(body.vehicle, 40) || undefined, proofRef: str(body.proofRef, 80) || undefined, byName: req.user.name };
  } else {
    if (body.storageArea !== undefined) residue.storageArea = str(body.storageArea, 80) || undefined;
    if (body.destination !== undefined) residue.destination = str(body.destination, 160) || undefined;
    if (body.hazardous !== undefined) residue.hazardous = Boolean(body.hazardous);
  }
  await residue.save();
  await audit(req, { action: body.action === 'remove' ? 'residue.remove' : 'residue.update', entityType: 'residue', entityId: residue._id, entityLabel: residue.ref, after: { status: residue.status, destination: residue.destination } });
  return residue.toObject();
};

/* =====================================================================
 * Équipements et installations
 * ===================================================================== */

exports.listEquipment = async (req) => {
  const list = await ZttEquipment.find({ ztt: req.ztt.id }).sort({ name: 1 }).lean();
  return list.map((e) => ({ ...e, maintenanceDue: Boolean(e.nextMaintenance && new Date(e.nextMaintenance) <= new Date(Date.now() + 3 * DAY)) }));
};

exports.saveEquipment = async (req, id, body = {}) => {
  const eq = id ? await own(ZttEquipment, req, id, 'Équipement') : new ZttEquipment({ ztt: req.ztt.id });
  if (body.name !== undefined) eq.name = str(body.name, 80);
  if (body.kind !== undefined) {
    if (!ZttEquipment.KINDS.includes(body.kind)) throw httpError(400, 'Type d’équipement inconnu.');
    eq.kind = body.kind;
  }
  if (body.nextMaintenance !== undefined) eq.nextMaintenance = body.nextMaintenance ? new Date(body.nextMaintenance) : undefined;
  if (body.status !== undefined) {
    if (!ZttEquipment.STATUSES.includes(body.status)) throw httpError(400, 'État inconnu.');
    if (body.status !== 'opérationnel' && str(body.reason).length < 3) throw httpError(400, 'Indiquez pourquoi l’équipement est indisponible.');
    eq.status = body.status;
    eq.statusReason = body.status === 'opérationnel' ? undefined : str(body.reason);
  }
  if (!eq.name || !eq.kind) throw httpError(400, 'Nom et type sont obligatoires.');
  await eq.save();
  await audit(req, { action: id ? 'equipment.update' : 'equipment.create', entityType: 'equipment', entityId: eq._id, entityLabel: eq.name, after: { status: eq.status } });
  return eq.toObject();
};

exports.addEquipmentLog = async (req, id, body = {}) => {
  const eq = await own(ZttEquipment, req, id, 'Équipement');
  if (!['entretien', 'réparation', 'panne', 'étalonnage'].includes(body.kind)) throw httpError(400, 'Opération inconnue.');
  if (body.kind === 'panne' && str(body.note).length < 3) throw httpError(400, 'Décrivez la panne.');
  const cost = body.cost === undefined || body.cost === '' ? undefined : Number(body.cost);
  if (cost !== undefined && !(cost >= 0)) throw httpError(400, 'Coût invalide.');
  eq.logs.push({ kind: body.kind, date: body.date ? new Date(body.date) : new Date(), cost, note: str(body.note) || undefined, byName: req.user.name });
  if (body.kind === 'panne') Object.assign(eq, { status: 'en_panne', statusReason: str(body.note) });
  if (['entretien', 'réparation', 'étalonnage'].includes(body.kind) && body.backInService) Object.assign(eq, { status: 'opérationnel', statusReason: undefined });
  if (body.nextMaintenance) eq.nextMaintenance = new Date(body.nextMaintenance);
  await eq.save();
  await audit(req, { action: `equipment.${body.kind}`, entityType: 'equipment', entityId: eq._id, entityLabel: eq.name, after: { status: eq.status } });
  return eq.toObject();
};

/* =====================================================================
 * Personnel
 * ===================================================================== */

exports.listWorkers = async (req) => ZttWorker.find({ ztt: req.ztt.id }).sort({ isActive: -1, name: 1 }).lean();

exports.saveWorker = async (req, id, body = {}) => {
  const worker = id ? await own(ZttWorker, req, id, 'Agent') : new ZttWorker({ ztt: req.ztt.id });
  ['name', 'phone', 'team', 'shift'].forEach((f) => body[f] !== undefined && (worker[f] = str(body[f], 80) || undefined));
  if (body.role !== undefined) {
    if (!ZttWorker.ROLES.includes(body.role)) throw httpError(400, 'Poste inconnu.');
    worker.role = body.role;
  }
  if (body.isActive !== undefined) worker.isActive = Boolean(body.isActive);
  if (body.training) worker.trainings.push({ title: str(body.training, 120) });
  if (body.ppe) worker.ppe.push({ item: str(body.ppe, 60) });
  if (!worker.name || worker.name.length < 2) throw httpError(400, 'Le nom est obligatoire.');
  await worker.save();
  await audit(req, { action: id ? 'worker.update' : 'worker.create', entityType: 'worker', entityId: worker._id, entityLabel: worker.name, after: { training: body.training, ppe: body.ppe } });
  return worker.toObject();
};

// Pointage du jour : un statut par agent, modifiable dans la journée
exports.recordAttendance = async (req, body = {}) => {
  const date = body.date ? new Date(body.date) : new Date();
  date.setHours(0, 0, 0, 0);
  const entries = [].concat(body.entries ?? []);
  if (!entries.length) throw httpError(400, 'Aucun pointage.');
  for (const e of entries) {
    if (!['présent', 'absent', 'retard', 'congé'].includes(e.status)) throw httpError(400, 'Statut de présence inconnu.');
    const worker = await own(ZttWorker, req, e.worker, 'Agent');
    worker.attendance = worker.attendance.filter((a) => new Date(a.date).getTime() !== date.getTime());
    worker.attendance.push({ date, status: e.status, byName: req.user.name });
    await worker.save();
  }
  return exports.listWorkers(req);
};

/* =====================================================================
 * Hygiène, sécurité, environnement
 * ===================================================================== */

exports.listIncidents = async (req) => ZttIncident.find({ ztt: req.ztt.id }).populate('equipment', 'name').populate('workers', 'name').sort({ createdAt: -1 }).limit(300).lean();

exports.createIncident = async (req, body = {}) => {
  if (!ZttIncident.TYPES.includes(body.type)) throw httpError(400, 'Type d’incident inconnu.');
  if (str(body.description).length < 5) throw httpError(400, 'Décrivez ce qui s’est passé.');
  const critical = ['incendie', 'deversement', 'blessure', 'dechets_dangereux'].includes(body.type);
  const severity = ZttIncident.SEVERITIES.includes(body.severity) ? body.severity : critical ? 'élevée' : 'moyenne';
  let equipment = null;
  if (body.equipment) equipment = await own(ZttEquipment, req, body.equipment, 'Équipement');
  const incident = await ZttIncident.create({
    ztt: req.ztt.id,
    type: body.type,
    severity,
    occurredAt: body.occurredAt ? new Date(body.occurredAt) : new Date(),
    place: str(body.place, 120) || undefined,
    description: str(body.description, 2000),
    equipment: equipment?._id ?? null,
    actions: str(body.actions, 1000) || undefined,
    reportedBy: req.user.name,
    history: [{ action: 'Déclaration', detail: severity, byName: req.user.name }],
  });
  if (equipment && ['panne_equipement', 'incendie', 'degradation'].includes(body.type)) {
    Object.assign(equipment, { status: 'en_panne', statusReason: `${incident.ref} : ${str(body.description, 120)}` });
    await equipment.save();
  }
  // Les responsables du site sont prévenus des incidents graves
  if (['élevée', 'critique'].includes(severity)) {
    const { createNotification } = require('../utils/notifications');
    await createNotification(req.ztt.id, 'system_alert', 'Incident sur le site', `${incident.ref} : ${str(body.description, 120)}`, { type: 'other', id: incident._id }, 'urgent', '/ztt/securite');
  }
  await audit(req, { action: 'incident.create', entityType: 'incident', entityId: incident._id, entityLabel: `${incident.ref} · ${body.type}`, after: { severity } });
  return incident.toObject();
};

exports.updateIncident = async (req, id, body = {}) => {
  const incident = await own(ZttIncident, req, id, 'Incident');
  if (incident.status === 'clos') throw httpError(400, 'Incident clos.');
  const changes = [];
  if (body.actions !== undefined) {
    incident.actions = str(body.actions, 1000);
    changes.push('Mesures prises');
  }
  if (body.status !== undefined) {
    if (!['ouvert', 'en_cours', 'clos'].includes(body.status)) throw httpError(400, 'Statut inconnu.');
    if (body.status === 'clos' && str(body.resolution || incident.resolution).length < 3) throw httpError(400, 'Décrivez la résolution.');
    if (body.resolution) incident.resolution = str(body.resolution, 1000);
    changes.push(`Statut : ${incident.status} → ${body.status}`);
    incident.status = body.status;
  }
  if (!changes.length) throw httpError(400, 'Aucun changement.');
  incident.history.push({ action: 'Suivi', detail: changes.join(' · '), byName: req.user.name });
  await incident.save();
  await audit(req, { action: 'incident.update', entityType: 'incident', entityId: incident._id, entityLabel: incident.ref, after: { status: incident.status } });
  return incident.toObject();
};

/* =====================================================================
 * Rapports détaillés
 * ===================================================================== */

exports.getReport = async (req) => {
  const from = req.query.from ? new Date(req.query.from) : new Date(Date.now() - 30 * DAY);
  const to = req.query.to ? new Date(`${req.query.to}T23:59:59`) : new Date();
  const range = { $gte: from, $lte: to };
  const zttId = req.ztt.id;
  const pmeFilter = req.query.pme && mongoose.isValidObjectId(req.query.pme) ? { pme: req.query.pme } : {};
  const materialFilter = req.query.material ? { material: String(req.query.material) } : {};

  const [entries, sortedLots, activeLots, shipped, residues, actions, equipment, areas] = await Promise.all([
    ZTTEntry.find({ ztt: zttId, receivedDate: range, ...pmeFilter }).populate('pme', 'name pmeInfo.businessName').select('pme receivedWeight declaredWeight status decision residuesWeight lossWeight sortingCompleted sortingCompletedDate receivedDate').lean(),
    MaterialAvailable.find({ ztt: zttId, createdAt: range, ...materialFilter }).select('material quantity unit grade quality').lean(),
    MaterialAvailable.find({ ztt: zttId, status: { $in: ACTIVE_LOT }, ...materialFilter }).select('material quantity unit status storageArea').lean(),
    MaterialAvailable.find({ ztt: zttId, status: { $in: ['sorti', 'récupéré'] }, 'exit.validatedAt': range, ...materialFilter }).populate('reservedBy.factory', 'name factoryInfo.factoryName').select('material quantity unit exit reservedBy').lean(),
    ZttResidue.find({ ztt: zttId, createdAt: range }).select('quantityKg status hazardous').lean(),
    AuditLog.aggregate([{ $match: { ztt: new mongoose.Types.ObjectId(String(zttId)), createdAt: range } }, { $group: { _id: { user: '$userName', domain: { $arrayElemAt: [{ $split: ['$action', '.'] }, 0] } }, count: { $sum: 1 } } }]),
    ZttEquipment.find({ ztt: zttId }).select('name status logs').lean(),
    siteAreas(req),
  ]);

  const receivedKg = round(entries.reduce((s, e) => s + (e.receivedWeight || 0), 0));
  const declared = entries.filter((e) => e.declaredWeight > 0 && e.receivedWeight > 0);
  const valorisableKg = round(sortedLots.reduce((s, l) => s + kg(l), 0));
  const residuesKg = round(entries.reduce((s, e) => s + (e.residuesWeight || 0), 0));
  const refusedKg = round(entries.reduce((s, e) => s + (e.decision?.refusedWeight || 0), 0));
  const sortedEntries = entries.filter((e) => e.sortingCompleted && e.sortingCompletedDate);
  const groupBy = (list, key, value) => Object.values(list.reduce((acc, x) => {
    const k = key(x) || 'Non précisé';
    acc[k] ??= { label: k, count: 0, kg: 0 };
    acc[k].count += 1;
    acc[k].kg += value(x);
    return acc;
  }, {})).map((g) => ({ ...g, kg: round(g.kg) })).sort((a, b) => b.kg - a.kg);

  const people = Object.values(actions.reduce((acc, a) => {
    const name = a._id.user || 'Inconnu';
    acc[name] ??= { label: name, total: 0 };
    acc[name][a._id.domain] = (acc[name][a._id.domain] || 0) + a.count;
    acc[name].total += a.count;
    return acc;
  }, {})).sort((a, b) => b.total - a.total);

  return {
    period: { from, to },
    reception: {
      entries: entries.length,
      receivedKg,
      declaredKg: round(declared.reduce((s, e) => s + e.declaredWeight, 0)),
      measuredKg: round(declared.reduce((s, e) => s + e.receivedWeight, 0)),
      refused: entries.filter((e) => ['refusée', 'refusée_partielle'].includes(e.status) || ['refus_partiel', 'refus_total'].includes(e.decision?.type)).length,
      refusedKg,
      byPme: groupBy(entries, (e) => e.pme?.pmeInfo?.businessName || e.pme?.name || 'PME non identifiée', (e) => e.receivedWeight || 0),
      gapsByPme: Object.values(declared.reduce((acc, e) => {
        const k = e.pme?.pmeInfo?.businessName || e.pme?.name || 'Non précisé';
        acc[k] ??= { label: k, declaredKg: 0, measuredKg: 0 };
        acc[k].declaredKg += e.declaredWeight;
        acc[k].measuredKg += e.receivedWeight;
        return acc;
      }, {})).map((g) => ({ ...g, gapKg: round(g.measuredKg - g.declaredKg), gapPercent: g.declaredKg ? round(((g.measuredKg - g.declaredKg) / g.declaredKg) * 100) : 0 })),
    },
    sorting: {
      valorisableKg,
      residuesKg,
      lossKg: round(entries.reduce((s, e) => s + (e.lossWeight || 0), 0)),
      valorisationRate: receivedKg ? round((valorisableKg / receivedKg) * 100) : null,
      refusalRate: receivedKg + refusedKg ? round((refusedKg / (receivedKg + refusedKg)) * 100) : null,
      avgSortingHours: sortedEntries.length ? Math.round(sortedEntries.reduce((s, e) => s + (new Date(e.sortingCompletedDate) - new Date(e.receivedDate)) / 3600000, 0) / sortedEntries.length) : null,
      byMaterial: groupBy(sortedLots, (l) => l.material, kg),
      byGrade: groupBy(sortedLots, (l) => l.grade || 'à_vérifier', kg),
    },
    stock: {
      byMaterial: groupBy(activeLots, (l) => l.material, kg),
      byArea: groupBy(activeLots, (l) => l.storageArea || 'Sans emplacement', kg).map((g) => ({ ...g, capacityKg: areas.find((a) => a.name === g.label)?.capacityKg ?? null })),
      reservedKg: round(activeLots.filter((l) => ['réservé', 'prêt'].includes(l.status)).reduce((s, l) => s + kg(l), 0)),
      blockedKg: round(activeLots.filter((l) => l.status === 'bloqué').reduce((s, l) => s + kg(l), 0)),
    },
    factories: groupBy(shipped, (l) => l.reservedBy?.factory?.factoryInfo?.factoryName || l.reservedBy?.factory?.name, (l) => l.exit?.weight || kg(l)),
    residues: { createdKg: round(residues.reduce((s, r) => s + r.quantityKg, 0)), removedKg: round(residues.filter((r) => r.status === 'enlevé').reduce((s, r) => s + r.quantityKg, 0)), hazardous: residues.filter((r) => r.hazardous).length },
    people,
    equipment: equipment.map((e) => ({ label: e.name, status: e.status, breakdowns: (e.logs ?? []).filter((l) => l.kind === 'panne' && new Date(l.date) >= from && new Date(l.date) <= to).length, costs: (e.logs ?? []).filter((l) => new Date(l.date) >= from && new Date(l.date) <= to).reduce((s, l) => s + (l.cost || 0), 0) })),
  };
};
