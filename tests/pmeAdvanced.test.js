// Tests du module PME, priorité 2 : clients et abonnements, factures, flotte, incidents, tournées, statistiques.
// Données isolées créées puis supprimées. Lancer le serveur, puis : npm run test:pme2 (base _demo uniquement)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User.model');
const Zone = require('../models/Zone.model');
const Collection = require('../models/Collection.model');
const PmeEmployee = require('../models/PmeEmployee.model');
const PmeTeam = require('../models/PmeTeam.model');
const PmeClient = require('../models/PmeClient.model');
const PmePlan = require('../models/PmePlan.model');
const PmeSubscription = require('../models/PmeSubscription.model');
const PmeInvoice = require('../models/PmeInvoice.model');
const PmeVehicle = require('../models/PmeVehicle.model');
const PmeEquipment = require('../models/PmeEquipment.model');
const PmeIncident = require('../models/PmeIncident.model');
const PmeTour = require('../models/PmeTour.model');
const AuditLog = require('../models/AuditLog.model');

const BASE = process.env.TEST_API_URL || 'http://localhost:5000/api';
const PASSWORD = 'PmeAvance2026';
const phone = () => `+22461${String(Math.floor(1000000 + Math.random() * 8999999))}`;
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

const tomorrow = () => new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10);

before(async () => {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) throw new Error('Ces tests ne tournent que sur la base de démonstration (_demo).');
  await mongoose.connect(uri);
  const base = { password: PASSWORD, isPhoneVerified: true, accountStatus: 'active', location: { type: 'Point', coordinates: [-13.6, 9.6], commune: 'Ratoma' } };
  users.pme = await User.create({ ...base, name: 'PME Avancée Test', phone: phone(), role: 'pme', pmeInfo: { businessName: 'PME Avancée Test' } });
  users.other = await User.create({ ...base, name: 'Autre PME Test', phone: phone(), role: 'pme', pmeInfo: { businessName: 'Autre PME Test' } });
  state.zone = await Zone.create({ name: 'Zone Test Avancée', commune: 'Ratoma', quartier: 'Quartier Test Avancé', assignedPME: users.pme._id, isActive: true, center: { type: 'Point', coordinates: [-13.6, 9.6] }, boundaries: { type: 'Polygon', coordinates: [[[-13.61, 9.59], [-13.59, 9.59], [-13.59, 9.61], [-13.61, 9.61], [-13.61, 9.59]]] } });
  state.employee = await PmeEmployee.create({ pme: users.pme._id, name: 'Kadi Collectrice', phone: phone(), role: 'collecteur' });
  state.team = await PmeTeam.create({ pme: users.pme._id, name: 'Équipe Avancée', members: [state.employee._id] });
  for (const key of ['pme', 'other']) tokens[key] = (await call(null, 'POST', '/auth/login', { phone: users[key].phone, password: PASSWORD })).data?.token;
  ok(await call('pme', 'POST', `/pme/employees/${state.employee._id}/account`, { password: PASSWORD }), 'compte du collecteur');
  tokens.collector = (await call(null, 'POST', '/auth/login', { phone: state.employee.phone, password: PASSWORD })).data?.token;
});

after(async () => {
  const pmes = [users.pme?._id, users.other?._id].filter(Boolean);
  const accounts = await User.find({ 'pmeInfo.site': { $in: pmes } }).select('_id').lean();
  await Promise.all([
    ...[Collection, PmeEmployee, PmeTeam, PmeClient, PmePlan, PmeSubscription, PmeInvoice, PmeVehicle, PmeEquipment, PmeIncident, PmeTour].map((M) => M.deleteMany({ pme: { $in: pmes } })),
    Zone.deleteMany({ name: 'Zone Test Avancée' }),
    AuditLog.deleteMany({ pme: { $in: pmes } }),
    User.deleteMany({ _id: { $in: [...pmes, ...accounts.map((a) => a._id)] } }),
  ]);
  await mongoose.disconnect();
});

test('1. client, formule et abonnement : le prix souscrit ne bouge pas si la formule change', async () => {
  const client = ok(await call('pme', 'POST', '/pme/clients', { name: 'Restaurant Le Damier', kind: 'restaurant', phone: '+224621000000', quartier: 'Quartier Test Avancé', wasteTypes: ['organique'] }), 'client');
  const plan = ok(await call('pme', 'POST', '/pme/plans', { name: 'Commerce 3 passages', frequency: 'plusieurs_par_semaine', visitsPerWeek: 3, price: 150000 }), 'formule');
  assert.equal((await call('pme', 'POST', '/pme/subscriptions', { client: client._id, plan: plan._id })).status, 400, 'jours de passage obligatoires');
  const sub = ok(await call('pme', 'POST', '/pme/subscriptions', { client: client._id, plan: plan._id, days: ['lundi', 'mercredi', 'vendredi', 'samedi', 'mardi', 'jeudi', 'dimanche'], team: state.team._id }), 'abonnement');
  assert.match(sub.ref, /^AB-/);
  ok(await call('pme', 'PUT', `/pme/plans/${plan._id}`, { price: 200000 }), 'nouveau tarif');
  assert.equal((await PmeSubscription.findById(sub._id).lean()).price, 150000);
  Object.assign(state, { client, plan, sub });
});

test('2. les visites de l’abonnement deviennent des collectes, sans doublon', async () => {
  const first = ok(await call('pme', 'POST', `/pme/subscriptions/${state.sub._id}/schedule`, { days: 7 }), 'planification');
  assert.equal(first.created, 7);
  const again = ok(await call('pme', 'POST', `/pme/subscriptions/${state.sub._id}/schedule`, { days: 7 }), 'deuxième planification');
  assert.equal(again.created, 0, 'rien en double');
  const visits = await Collection.find({ subscription: state.sub._id }).lean();
  assert.ok(visits.every((v) => v.origin === 'abonnement' && v.status === 'équipe_affectée' && String(v.pmeClient) === String(state.client._id)));
  state.visits = visits.map((v) => String(v._id));
});

test('3. factures en GNF : reçus, reste dû, annulation motivée, jamais d’effacement', async () => {
  const inv = ok(await call('pme', 'POST', '/pme/invoices', { subscription: state.sub._id, period: 'décembre 2026' }), 'facture');
  assert.equal(inv.amount, 150000);
  assert.equal((await call('pme', 'POST', `/pme/invoices/${inv._id}/actions`, { action: 'pay', method: 'orange_money', amount: 50000 })).status, 400, 'référence obligatoire');
  assert.equal((await call('pme', 'POST', `/pme/invoices/${inv._id}/actions`, { action: 'pay', method: 'cash', amount: 200000 })).status, 400, 'pas plus que le dû');
  const paid = ok(await call('pme', 'POST', `/pme/invoices/${inv._id}/actions`, { action: 'pay', method: 'cash', amount: 100000 }), 'espèces');
  assert.equal(paid.status, 'partielle');
  assert.match(paid.payments[0].receiptRef, /^REC-/);
  assert.equal(paid.payments[0].byName, 'PME Avancée Test', 'agent qui encaisse');
  assert.equal((await call('pme', 'POST', `/pme/invoices/${inv._id}/actions`, { action: 'cancel' , reason: 'Erreur' })).status, 400, 'annuler les paiements d’abord');
  const cancelled = ok(await call('pme', 'POST', `/pme/invoices/${inv._id}/actions`, { action: 'cancel_payment', paymentId: paid.payments[0]._id, reason: 'Billet refusé' }), 'annulation du paiement');
  assert.equal(cancelled.status, 'impayée');
  assert.equal(cancelled.payments.length, 1, 'le paiement annulé reste visible');
  const sheet = ok(await call('pme', 'GET', `/pme/clients/${state.client._id}`), 'fiche client');
  assert.equal(sheet.invoices.length, 1);
  assert.equal(sheet.visits.length, 7);
});

test('4. une panne immobilise le véhicule ; une tournée ne peut pas l’utiliser', async () => {
  const vehicle = ok(await call('pme', 'POST', '/pme/vehicles', { code: 'TR-AV1', type: 'tricycle', capacityKg: 500 }), 'véhicule');
  assert.equal((await call('pme', 'POST', '/pme/vehicles', { code: 'TR-AV1', type: 'tricycle' })).status, 409, 'identifiant unique');
  ok(await call('pme', 'POST', `/pme/vehicles/${vehicle._id}/logs`, { kind: 'carburant', cost: 120000, liters: 10 }), 'carburant');
  const broken = ok(await call('pme', 'POST', `/pme/vehicles/${vehicle._id}/logs`, { kind: 'panne', note: 'Chaîne cassée' }), 'panne');
  assert.equal(broken.status, 'en_panne');
  const refused = await call('pme', 'POST', '/pme/tours', { date: tomorrow(), teams: [state.team._id], vehicle: vehicle._id, collections: state.visits.slice(0, 2) });
  assert.equal(refused.status, 400, 'véhicule en panne');
  const repaired = ok(await call('pme', 'POST', `/pme/vehicles/${vehicle._id}/logs`, { kind: 'réparation', cost: 80000, note: 'Chaîne neuve', backInService: true }), 'réparation');
  assert.equal(repaired.status, 'disponible');
  state.vehicle = vehicle;
});

test('5. tournée : équipe et véhicule appliqués aux collectes, réorganisation motivée', async () => {
  const day = (await Collection.findById(state.visits[0]).lean()).scheduledDate.toISOString().slice(0, 10);
  const tour = ok(await call('pme', 'POST', '/pme/tours', { date: day, startTime: '07:00', kind: 'quotidienne', teams: [state.team._id], vehicle: state.vehicle._id, collections: [state.visits[0]] }), 'tournée');
  assert.match(tour.ref, /^TRN-/);
  const c = await Collection.findById(state.visits[0]).lean();
  assert.equal(String(c.tour), String(tour._id));
  assert.equal(c.vehicle, 'TR-AV1');
  assert.equal((await call('pme', 'POST', '/pme/tours', { date: day, teams: [state.team._id], vehicle: state.vehicle._id })).status, 409, 'véhicule déjà pris ce jour-là');
  assert.equal((await call('pme', 'POST', '/pme/tours', { date: day, teams: [state.team._id], collections: [state.visits[0]] })).status, 409, 'collecte déjà dans une tournée');
  assert.equal((await call('pme', 'PUT', `/pme/tours/${tour._id}`, { startTime: '09:00' })).status, 400, 'motif obligatoire');
  const moved = ok(await call('pme', 'PUT', `/pme/tours/${tour._id}`, { startTime: '09:00', reason: 'pluie', detail: 'Route de Kipé inondée', vehicle: state.vehicle._id }), 'réorganisation');
  assert.equal(moved.changes[0].reason, 'pluie');
  ok(await call('pme', 'POST', `/pme/tours/${tour._id}/actions`, { action: 'start' }), 'départ');
  const done = ok(await call('pme', 'POST', `/pme/tours/${tour._id}/actions`, { action: 'finish' }), 'fin');
  assert.equal(done.status, 'terminée');
  assert.match(done.history.at(-1).detail, /0\/1/);
});

test('6. incidents : déclarés du terrain, suivis au bureau ; une panne déclarée immobilise le véhicule', async () => {
  assert.equal((await call('collector', 'GET', '/pme/clients')).status, 403, 'un collecteur ne voit pas les clients');
  const incident = ok(await call('collector', 'POST', '/field/incidents', { type: 'panne_vehicule', vehicle: state.vehicle._id, description: 'Pneu crevé à Kipé', quartier: 'Kipé' }), 'déclaration terrain');
  assert.match(incident.ref, /^INC-/);
  assert.equal(incident.employees[0].name, 'Kadi Collectrice', 'l’agent est rattaché à l’incident');
  assert.equal((await PmeVehicle.findById(state.vehicle._id).lean()).status, 'en_panne');
  assert.equal((await call('pme', 'PUT', `/pme/incidents/${incident._id}`, { status: 'résolu' })).status, 400, 'résolution à décrire');
  const assigned = ok(await call('pme', 'PUT', `/pme/incidents/${incident._id}`, { assignee: state.employee._id }), 'affectation');
  assert.equal(assigned.status, 'en_cours');
  const closed = ok(await call('pme', 'PUT', `/pme/incidents/${incident._id}`, { status: 'clos', resolution: 'Pneu remplacé' }), 'clôture');
  assert.equal(closed.history.length, 3);
});

test('7. stocks d’équipements et dotations ; suspension d’abonnement ; isolation entre PME ; statistiques', async () => {
  const gloves = ok(await call('pme', 'POST', '/pme/equipment', { name: 'Gants', minQty: 5 }), 'équipement');
  ok(await call('pme', 'POST', `/pme/equipment/${gloves._id}/movements`, { kind: 'entrée', qty: 10 }), 'entrée');
  assert.equal((await call('pme', 'POST', `/pme/equipment/${gloves._id}/movements`, { kind: 'dotation', qty: 20, employee: state.employee._id })).status, 400, 'stock insuffisant');
  const given = ok(await call('pme', 'POST', `/pme/equipment/${gloves._id}/movements`, { kind: 'dotation', qty: 2, employee: state.employee._id }), 'dotation');
  assert.equal(given.quantity, 8);
  assert.ok((await PmeEmployee.findById(state.employee._id).lean()).equipment.some((e) => e.item === 'Gants'));

  ok(await call('pme', 'POST', `/pme/subscriptions/${state.sub._id}/actions`, { action: 'suspend', reason: 'Client en voyage' }), 'suspension');
  const remaining = await Collection.countDocuments({ subscription: state.sub._id, status: 'équipe_affectée' });
  assert.equal(remaining, 0, 'les visites à venir sont annulées');

  assert.equal((await call('other', 'GET', `/pme/clients/${state.client._id}`)).status, 404, 'une autre PME ne voit pas ce client');
  const until = new Date(Date.now() + 10 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const stats = ok(await call('pme', 'GET', `/pme/stats?to=${until}`), 'statistiques');
  assert.equal(stats.clients.active, 1);
  assert.ok(stats.vehicles.some((v) => v.label === 'TR-AV1' && v.tours === 1 && v.costs === 200000));
  assert.equal(stats.finance.unpaid, 150000);
});
