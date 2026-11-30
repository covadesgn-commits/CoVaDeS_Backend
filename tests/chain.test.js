// Test de bout en bout de la chaîne CoVaDeS, avec des données isolées créées puis supprimées :
// signalement → PME (acceptation, équipe, collecte) → ZTT (arrivée, pesée, décision, tri) → usine (demande, sortie, réception).
// Lancer le serveur, puis : npm run test:chain  (base de démonstration uniquement)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User.model');
const Zone = require('../models/Zone.model');
const CitizenReport = require('../models/CitizenReport.model');
const Collection = require('../models/Collection.model');
const PmeTeam = require('../models/PmeTeam.model');
const PmeEmployee = require('../models/PmeEmployee.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const StockMovement = require('../models/StockMovement.model');
const AuditLog = require('../models/AuditLog.model');
const Notification = require('../models/Notification.model');

const BASE = process.env.TEST_API_URL || 'http://localhost:5000/api';
const PASSWORD = 'Chaine2026x';
const CENTER = [-13.6, 9.6];
const phone = () => `+22466${String(Math.floor(1000000 + Math.random() * 8999999))}`;
const users = {};
const tokens = {};
let zone;
let report;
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

  const base = { password: PASSWORD, isPhoneVerified: true, accountStatus: 'active', location: { type: 'Point', coordinates: CENTER, commune: 'Kaloum' } };
  users.citizen = await User.create({ ...base, name: 'Citoyen Chaîne', phone: phone(), role: 'citizen' });
  users.pme = await User.create({ ...base, name: 'PME Chaîne', phone: phone(), role: 'pme', pmeInfo: { businessName: 'PME Chaîne' } });
  users.ztt = await User.create({ ...base, name: 'ZTT Chaîne', phone: phone(), role: 'ztt', zttInfo: { centerName: 'ZTT Chaîne', capacity: 10000 } });
  users.factory = await User.create({ ...base, name: 'Usine Chaîne', phone: phone(), role: 'factory', factoryInfo: { factoryName: 'Usine Chaîne' } });
  zone = await Zone.create({
    name: 'Zone Chaîne',
    commune: 'Kaloum',
    quartier: 'Quartier Chaîne',
    assignedPME: users.pme._id,
    center: { type: 'Point', coordinates: CENTER },
    boundaries: { type: 'Polygon', coordinates: [[[CENTER[0] - 0.01, CENTER[1] - 0.01], [CENTER[0] + 0.01, CENTER[1] - 0.01], [CENTER[0] + 0.01, CENTER[1] + 0.01], [CENTER[0] - 0.01, CENTER[1] + 0.01], [CENTER[0] - 0.01, CENTER[1] - 0.01]]] },
  });
  report = await CitizenReport.create({
    citizen: users.citizen._id,
    category: 'plastique',
    description: 'Sacs plastiques test',
    photos: ['/assets/covades-mark.png'],
    location: { type: 'Point', coordinates: CENTER, commune: 'Kaloum', quartier: 'Quartier Chaîne' },
    assignedPME: users.pme._id,
    assignedZone: zone._id,
    priority: 'haute',
  });

  for (const key of ['pme', 'ztt', 'factory']) {
    const r = await call(null, 'POST', '/auth/login', { phone: users[key].phone, password: PASSWORD });
    tokens[key] = r.data.token;
  }
});

after(async () => {
  const ids = Object.values(users).map((u) => u._id);
  const collections = await Collection.find({ pme: users.pme._id }).select('_id').lean();
  const lots = await MaterialAvailable.find({ ztt: users.ztt._id }).select('_id').lean();
  await Promise.all([
    Collection.deleteMany({ pme: users.pme._id }),
    PmeTeam.deleteMany({ pme: users.pme._id }),
    PmeEmployee.deleteMany({ pme: users.pme._id }),
    ZTTEntry.deleteMany({ ztt: users.ztt._id }),
    MaterialAvailable.deleteMany({ ztt: users.ztt._id }),
    StockMovement.deleteMany({ ztt: users.ztt._id }),
    AuditLog.deleteMany({ $or: [{ pme: users.pme._id }, { ztt: users.ztt._id }, { user: { $in: ids } }] }),
    Notification.deleteMany({ $or: [{ user: { $in: ids } }, { 'relatedEntity.id': { $in: [report._id, ...collections.map((c) => c._id), ...lots.map((l) => l._id)] } }] }),
    CitizenReport.deleteOne({ _id: report._id }),
    Zone.deleteOne({ _id: zone._id }),
    User.deleteMany({ _id: { $in: ids } }),
  ]);
  await mongoose.disconnect();
});

test('1. la PME crée son équipe, accepte le signalement et affecte l’équipe', async () => {
  const employee = ok(await call('pme', 'POST', '/pme/employees', { name: 'Collecteur Chaîne', role: 'chef_equipe' }), 'employé');
  const team = ok(await call('pme', 'POST', '/pme/teams', { name: 'Équipe Chaîne', leader: employee._id, members: [employee._id], vehicle: 'Tricycle' }), 'équipe');
  ok(await call('pme', 'POST', `/pme/module/reports/${report._id}/actions`, { action: 'accept' }), 'acceptation');
  const assigned = ok(await call('pme', 'POST', `/pme/module/reports/${report._id}/actions`, { action: 'assign', teamId: team._id, scheduledDate: new Date().toISOString() }), 'affectation');
  state.collection = assigned.pmeCollection._id;
  assert.equal(assigned.pmeCollection.status, 'équipe_affectée');
});

test('2. la collecte avance jusqu’à la livraison déclarée à la ZTT', async () => {
  ok(await call('pme', 'POST', `/pme/collections/${state.collection}/status`, { status: 'en_route' }), 'en route');
  ok(await call('pme', 'POST', `/pme/collections/${state.collection}/status`, { status: 'collectée', collectedWeight: 200 }), 'collectée');
  const delivered = ok(await call('pme', 'POST', `/pme/collections/${state.collection}/status`, { status: 'livrée_ztt', ztt: String(users.ztt._id), declaredWeight: 200 }), 'livraison');
  assert.equal(delivered.delivery.declaredWeight, 200);
  assert.equal((await CitizenReport.findById(report._id)).status, 'livrée_ztt');
});

test('3. la ZTT enregistre l’arrivée, pèse et accepte avec un écart motivé', async () => {
  const { announced } = ok(await call('ztt', 'GET', '/ztt/module/deliveries'), 'livraisons');
  assert.ok(announced.some((c) => c._id === state.collection));
  const entry = ok(await call('ztt', 'POST', `/ztt/module/deliveries/${state.collection}/arrival`, { vehicle: 'Tricycle' }), 'arrivée');
  state.entry = entry._id;
  ok(await call('ztt', 'POST', `/ztt/module/receptions/${state.entry}/weigh`, { grossWeight: 500, tareWeight: 320 }), 'pesée');
  const refused = await call('ztt', 'POST', `/ztt/module/receptions/${state.entry}/decision`, { decision: 'acceptée' });
  assert.equal(refused.status, 400, 'un écart de 10 % sans motif est refusé');
  const accepted = ok(await call('ztt', 'POST', `/ztt/module/receptions/${state.entry}/decision`, { decision: 'acceptée', gapReason: 'Sacs humides' }), 'décision');
  assert.equal(accepted.receivedWeight, 180);
  assert.equal(accepted.declaredWeight, 200, 'la quantité déclarée par la PME est conservée');
  const collection = await Collection.findById(state.collection).lean();
  assert.equal(collection.status, 'réception_confirmée');
  assert.equal(collection.delivery.receivedWeight, 180);
});

test('4. la PME clôture la collecte confirmée', async () => {
  const closed = ok(await call('pme', 'POST', `/pme/collections/${state.collection}/status`, { status: 'clôturée' }), 'clôture');
  assert.equal(closed.status, 'clôturée');
});

test('5. la ZTT trie le lot reçu et crée des lots de matières', async () => {
  ok(await call('ztt', 'POST', `/ztt/module/receptions/${state.entry}/sorting/start`, { station: 'Poste 1' }), 'démarrage du tri');
  const sorted = ok(await call('ztt', 'POST', `/ztt/module/receptions/${state.entry}/sorting/complete`, { materials: [{ material: 'plastique', subCategory: 'PET', quantity: 150, quality: 'bonne' }], residuesWeight: 25, lossWeight: 5 }), 'tri');
  assert.equal(sorted.sortingStatus, 'terminé');
  const lot = await MaterialAvailable.findOne({ ztt: users.ztt._id, status: 'disponible' }).lean();
  assert.equal(lot.quantity, 150);
  state.lot = String(lot._id);
});

test('6. l’usine demande le lot, la ZTT le réserve, le prépare et valide la sortie', async () => {
  const requested = ok(await call('factory', 'POST', `/factory/materials/${state.lot}/request-pickup`, { quantity: 150 }), 'demande');
  assert.equal(requested.status, 'demandé');
  ok(await call('ztt', 'POST', `/ztt/module/requests/${state.lot}/actions`, { action: 'accept' }), 'réservation');
  ok(await call('ztt', 'POST', `/ztt/module/requests/${state.lot}/actions`, { action: 'ready' }), 'préparation');
  const early = await call('factory', 'PUT', `/factory/materials/${state.lot}/recover`);
  assert.equal(early.status, 400, 'l’usine ne peut pas confirmer avant la sortie validée');
  const exit = ok(await call('ztt', 'POST', `/ztt/module/requests/${state.lot}/actions`, { action: 'exit', weight: 149, pickedBy: 'Chauffeur Chaîne' }), 'sortie');
  assert.ok(exit.exit.ref.startsWith('BS-'));
});

test('7. l’usine confirme la réception et le signalement est tracé jusqu’au bout', async () => {
  const recovered = ok(await call('factory', 'PUT', `/factory/materials/${state.lot}/recover`), 'réception usine');
  assert.equal(recovered.status, 'récupéré');
  const finalReport = await CitizenReport.findById(report._id).lean();
  assert.equal(finalReport.status, 'récupéré_usine');
  const movements = await StockMovement.find({ ztt: users.ztt._id }).lean();
  assert.deepEqual([...new Set(movements.map((m) => m.type))].sort(), ['perte', 'préparation', 'réception', 'réservation', 'sortie', 'tri'].sort());
});

test('8. les données restent cloisonnées entre organisations', async () => {
  const otherPme = await call('pme', 'GET', '/ztt/module/stock');
  assert.equal(otherPme.status, 403, 'une PME n’accède pas au stock d’une ZTT');
  const demoCollections = ok(await call('pme', 'GET', '/pme/collections'), 'collectes');
  assert.ok(demoCollections.every((c) => String(c.pme) === String(users.pme._id)), 'la PME ne voit que ses collectes');
});
