// Tests du module ZTT, priorité 2 : contrôle qualité, emplacements, inventaires, résidus, équipements,
// personnel, sécurité, rapports. Données isolées. Lancer le serveur, puis : npm run test:ztt2 (base _demo uniquement)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const StockMovement = require('../models/StockMovement.model');
const ZttInventory = require('../models/ZttInventory.model');
const ZttResidue = require('../models/ZttResidue.model');
const ZttEquipment = require('../models/ZttEquipment.model');
const ZttWorker = require('../models/ZttWorker.model');
const ZttIncident = require('../models/ZttIncident.model');
const AuditLog = require('../models/AuditLog.model');
const Notification = require('../models/Notification.model');

const BASE = process.env.TEST_API_URL || 'http://localhost:5000/api';
const PASSWORD = 'ZttAvance2026';
const phone = () => `+22462${String(Math.floor(1000000 + Math.random() * 8999999))}`;
const users = {};
const tokens = {};
const state = {};

async function call(who, method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(tokens[who] ? { Authorization: `Bearer ${tokens[who]}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, data: json.data, message: json.message };
}

function ok(r, label) {
  assert.ok(r.status >= 200 && r.status < 300, `${label} : ${r.status} ${r.message ?? ''}`);
  return r.data;
}

before(async () => {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) throw new Error('Ces tests ne tournent que sur la base de démonstration (_demo).');
  await mongoose.connect(uri);
  const base = { password: PASSWORD, isPhoneVerified: true, accountStatus: 'active', location: { type: 'Point', coordinates: [-13.6, 9.6], commune: 'Ratoma' } };
  users.ztt = await User.create({ ...base, name: 'ZTT Avancée Test', phone: phone(), role: 'ztt', zttInfo: { centerName: 'ZTT Avancée Test', storageAreas: [{ name: 'Hangar A', type: 'conformes', capacityKg: 500 }, { name: 'Zone résidus', type: 'résidus', capacityKg: 200 }] } });
  users.storekeeper = await User.create({ ...base, name: 'Magasinier Test', phone: phone(), role: 'ztt', zttInfo: { site: users.ztt._id, profile: 'magasinier' } });
  users.weigher = await User.create({ ...base, name: 'Peseur Test', phone: phone(), role: 'ztt', zttInfo: { site: users.ztt._id, profile: 'peseur' } });
  for (const key of Object.keys(users)) tokens[key] = (await call(null, 'POST', '/auth/login', { phone: users[key].phone, password: PASSWORD })).data?.token;
  // Lots issus d'un arrivage ancien (hors de la période du rapport testé)
  const old = new Date(Date.now() - 60 * 24 * 3600 * 1000);
  const origin = await ZTTEntry.create({ ztt: users.ztt._id, receivedWeight: 550, status: 'acceptée', sortingStatus: 'terminé', sortingCompleted: true, receivedDate: old });
  [state.plastic, state.paper] = await MaterialAvailable.create([
    { ztt: users.ztt._id, zttEntry: origin._id, material: 'plastique', subCategory: 'PET', quantity: 300, unit: 'kg', quality: 'bonne', status: 'disponible', lotRef: 'L-ZTTAV1' },
    { ztt: users.ztt._id, zttEntry: origin._id, material: 'papier', quantity: 250, unit: 'kg', quality: 'moyenne', status: 'disponible', lotRef: 'L-ZTTAV2' },
  ]);
  await MaterialAvailable.collection.updateMany({ _id: { $in: [state.plastic._id, state.paper._id] } }, { $set: { createdAt: old } });
});

after(async () => {
  const ids = Object.values(users).map((u) => u?._id).filter(Boolean);
  const ztt = users.ztt?._id;
  await Promise.all([
    ...[MaterialAvailable, ZTTEntry, StockMovement, ZttInventory, ZttResidue, ZttEquipment, ZttWorker, ZttIncident].map((M) => M.deleteMany({ ztt })),
    AuditLog.deleteMany({ ztt }),
    Notification.deleteMany({ user: { $in: ids } }),
    User.deleteMany({ _id: { $in: ids } }),
  ]);
  await mongoose.disconnect();
});

test('1. contrôle qualité : un lot rejeté passe en quarantaine, une contre-vérification le libère', async () => {
  assert.equal((await call('weigher', 'POST', `/ztt/module/lots/${state.plastic._id}/quality`, { grade: 'bonne' })).status, 403, 'un peseur ne contrôle pas la qualité');
  assert.equal((await call('ztt', 'POST', `/ztt/module/lots/${state.plastic._id}/quality`, { grade: 'rejetée' })).status, 400, 'défaut à décrire');
  const blocked = ok(await call('ztt', 'POST', `/ztt/module/lots/${state.plastic._id}/quality`, { grade: 'insuffisante', humidity: false, cleanliness: true, note: 'Trop humide' }), 'contrôle');
  assert.equal(blocked.status, 'bloqué');
  assert.equal(blocked.grade, 'insuffisante');
  const freed = ok(await call('ztt', 'POST', `/ztt/module/lots/${state.plastic._id}/quality`, { grade: 'bonne', humidity: true, note: 'Séché au soleil' }), 'contre-vérification');
  assert.equal(freed.status, 'disponible');
  assert.equal(freed.qcChecks.length, 2);
});

test('2. emplacements : zone déclarée, capacité respectée, jamais dans la zone des résidus', async () => {
  assert.equal((await call('storekeeper', 'POST', `/ztt/module/lots/${state.plastic._id}/move`, { storageArea: 'Zone résidus' })).status, 400);
  assert.equal((await call('storekeeper', 'POST', `/ztt/module/lots/${state.plastic._id}/move`, { storageArea: 'Hangar Z' })).status, 400, 'emplacement inconnu');
  ok(await call('storekeeper', 'POST', `/ztt/module/lots/${state.plastic._id}/move`, { storageArea: 'Hangar A' }), 'déplacement');
  assert.equal((await call('storekeeper', 'POST', `/ztt/module/lots/${state.paper._id}/move`, { storageArea: 'Hangar A' })).status, 409, '300 + 250 > 500 kg');
  const locations = ok(await call('storekeeper', 'GET', '/ztt/module/locations'), 'emplacements');
  const hangar = locations.find((l) => l.name === 'Hangar A');
  assert.equal(hangar.usedKg, 300);
  assert.equal(hangar.usage, 60);
  assert.ok(await StockMovement.exists({ ztt: users.ztt._id, type: 'déplacement', lot: state.plastic._id }));
});

test('3. inventaire : écart motivé, validé par un responsable, ancienne et nouvelle valeur conservées', async () => {
  const inv = ok(await call('storekeeper', 'POST', '/ztt/module/inventories', { area: 'Hangar A' }), 'inventaire');
  assert.equal(inv.lines.length, 1);
  assert.equal((await call('storekeeper', 'POST', '/ztt/module/inventories', { area: 'Hangar A' })).status, 409, 'un seul inventaire en cours');
  ok(await call('storekeeper', 'PUT', `/ztt/module/inventories/${inv._id}`, { lines: [{ lot: state.plastic._id, counted: 280 }] }), 'comptage');
  assert.equal((await call('storekeeper', 'POST', `/ztt/module/inventories/${inv._id}/actions`, { action: 'validate' })).status, 403, 'le magasinier ne valide pas');
  assert.equal((await call('ztt', 'POST', `/ztt/module/inventories/${inv._id}/actions`, { action: 'validate' })).status, 400, 'motif obligatoire');
  ok(await call('storekeeper', 'PUT', `/ztt/module/inventories/${inv._id}`, { lines: [{ lot: state.plastic._id, reason: 'Sacs abîmés par la pluie' }] }), 'motif');
  const done = ok(await call('ztt', 'POST', `/ztt/module/inventories/${inv._id}/actions`, { action: 'validate' }), 'validation');
  assert.equal(done.status, 'validé');
  assert.equal((await MaterialAvailable.findById(state.plastic._id).lean()).quantity, 280);
  const mv = await StockMovement.findOne({ ztt: users.ztt._id, type: 'inventaire' }).lean();
  assert.equal(mv.before, 300);
  assert.equal(mv.after, 280);
});

test('4. résidus : créés au tri, enlevés vers une filière, preuve obligatoire s’ils sont dangereux', async () => {
  const entry = await ZTTEntry.create({ ztt: users.ztt._id, receivedWeight: 100, status: 'acceptée', sortingStatus: 'en_cours', receivedDate: new Date() });
  ok(await call('ztt', 'POST', `/ztt/module/receptions/${entry._id}/sorting/complete`, { materials: [{ material: 'plastique', quantity: 85 }], residuesWeight: 15 }), 'tri');
  const fromSorting = await ZttResidue.findOne({ ztt: users.ztt._id, entry: entry._id }).lean();
  assert.equal(fromSorting?.quantityKg, 15, 'résidus suivis automatiquement');
  const piles = ok(await call('storekeeper', 'POST', '/ztt/module/residues', { nature: 'Piles usagées', quantityKg: 4, hazardous: true, storageArea: 'Zone résidus' }), 'résidu dangereux');
  assert.equal((await call('storekeeper', 'PUT', `/ztt/module/residues/${piles._id}`, { action: 'remove', destination: 'Filière agréée piles', provider: 'EcoGuinée' })).status, 400, 'preuve obligatoire');
  const removed = ok(await call('storekeeper', 'PUT', `/ztt/module/residues/${piles._id}`, { action: 'remove', destination: 'Filière agréée piles', provider: 'EcoGuinée', proofRef: 'BE-2026-114' }), 'enlèvement');
  assert.equal(removed.status, 'enlevé');
  assert.equal(removed.removal.byName, 'Magasinier Test');
});

test('5. équipements et sécurité : une panne immobilise, un incident grave alerte le site, la clôture exige une résolution', async () => {
  const scale = ok(await call('ztt', 'POST', '/ztt/module/equipment', { name: 'Balance 3 t', kind: 'balance' }), 'équipement');
  assert.equal((await call('weigher', 'POST', '/ztt/module/equipment', { name: 'X', kind: 'bac' })).status, 403);
  const incident = ok(await call('weigher', 'POST', '/ztt/module/incidents', { type: 'panne_equipement', equipment: scale._id, description: 'La balance affiche des valeurs fausses' }), 'déclaration par un peseur');
  assert.equal((await ZttEquipment.findById(scale._id).lean()).status, 'en_panne');
  const fire = ok(await call('weigher', 'POST', '/ztt/module/incidents', { type: 'incendie', description: 'Départ de feu dans la zone des résidus', place: 'Zone résidus' }), 'incendie');
  assert.equal(fire.severity, 'élevée');
  assert.ok(await Notification.exists({ user: users.ztt._id, type: 'system_alert' }), 'le site est alerté');
  assert.equal((await call('ztt', 'PUT', `/ztt/module/incidents/${incident._id}`, { status: 'clos' })).status, 400);
  ok(await call('ztt', 'PUT', `/ztt/module/incidents/${incident._id}`, { status: 'clos', resolution: 'Balance étalonnée' }), 'clôture');
  const fixed = ok(await call('ztt', 'POST', `/ztt/module/equipment/${scale._id}/logs`, { kind: 'étalonnage', cost: 250000, backInService: true }), 'étalonnage');
  assert.equal(fixed.status, 'opérationnel');
});

test('6. personnel : fiches, formations, protections et pointage ; rapport détaillé', async () => {
  const worker = ok(await call('ztt', 'POST', '/ztt/module/workers', { name: 'Fanta Trieuse', role: 'trieur', shift: '06:00-14:00' }), 'agent');
  ok(await call('ztt', 'PUT', `/ztt/module/workers/${worker._id}`, { training: 'Gestes et postures', ppe: 'Gants' }), 'formation et EPI');
  const list = ok(await call('ztt', 'POST', '/ztt/module/workers/attendance', { entries: [{ worker: worker._id, status: 'présent' }] }), 'pointage');
  const saved = list.find((w) => w._id === worker._id);
  assert.equal(saved.attendance.length, 1);
  assert.equal(saved.trainings[0].title, 'Gestes et postures');
  ok(await call('ztt', 'POST', '/ztt/module/workers/attendance', { entries: [{ worker: worker._id, status: 'retard' }] }), 'correction du pointage');
  assert.equal((await ZttWorker.findById(worker._id).lean()).attendance.length, 1, 'un seul pointage par jour');

  const report = ok(await call('ztt', 'GET', '/ztt/module/report'), 'rapport');
  assert.equal(report.reception.receivedKg, 100);
  assert.equal(report.sorting.residuesKg, 15);
  assert.equal(report.sorting.valorisationRate, 85);
  assert.ok(report.people.some((p) => p.label === 'Magasinier Test'));
});
