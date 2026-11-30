// Tests de l'administration (étape 7) : supervision, journal global, communes, gestion des comptes.
// Données isolées créées puis supprimées. Lancer le serveur, puis : npm run test:admin (base _demo uniquement)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User.model');
const Commune = require('../models/Commune.model');
const AuditLog = require('../models/AuditLog.model');

const BASE = process.env.TEST_API_URL || 'http://localhost:5000/api';
const PASSWORD = 'Admin2026xx';
const phone = () => `+22468${String(Math.floor(1000000 + Math.random() * 8999999))}`;
const communeName = `Commune Test ${Date.now()}`;
const users = {};
const tokens = {};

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

async function login(key, phoneNumber, password = PASSWORD) {
  const r = await call(null, 'POST', '/auth/login', { phone: phoneNumber, password });
  tokens[key] = r.data?.token;
  return r;
}

before(async () => {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) throw new Error('Ces tests ne tournent que sur la base de démonstration (_demo).');
  await mongoose.connect(uri);
  const base = { password: PASSWORD, isPhoneVerified: true, accountStatus: 'active', location: { type: 'Point', coordinates: [-13.6, 9.6], commune: 'Kaloum' } };
  users.admin = await User.create({ ...base, name: 'Admin Test', phone: phone(), role: 'admin' });
  users.otherAdmin = await User.create({ ...base, name: 'Autre Admin Test', phone: phone(), role: 'admin' });
  users.factory = await User.create({ ...base, name: 'Usine Admin Test', phone: phone(), role: 'factory', factoryInfo: { factoryName: 'Usine Admin Test' } });
  users.agent = await User.create({ ...base, name: 'Agent Usine Test', phone: phone(), role: 'factory', factoryInfo: { site: users.factory._id, profile: 'operateur' } });
  users.citizen = await User.create({ ...base, name: 'Citoyen Admin Test', phone: phone(), role: 'citizen' });
  for (const key of ['admin', 'factory', 'agent', 'citizen']) await login(key, users[key].phone);
});

after(async () => {
  const ids = Object.values(users).map((u) => u._id);
  await Promise.all([
    AuditLog.deleteMany({ $or: [{ user: { $in: ids } }, { entityId: { $in: ids } }, { factory: { $in: ids } }] }),
    Commune.deleteMany({ name: communeName }),
    User.deleteMany({ _id: { $in: ids } }),
  ]);
  await mongoose.disconnect();
});

test('1. seule l’administration accède à la supervision', async () => {
  for (const who of ['factory', 'citizen']) assert.equal((await call(who, 'GET', '/admin/overview')).status, 403);
  const overview = ok(await call('admin', 'GET', '/admin/overview?period=mois'), 'vue d’ensemble');
  for (const stage of ['reports', 'collections', 'ztt', 'factory', 'sales']) assert.ok(overview.chain[stage], `étape ${stage}`);
  assert.ok(Array.isArray(overview.byCommune));
  assert.ok(Array.isArray(overview.blockers));
});

test('2. la liste des comptes montre le rattachement des agents', async () => {
  const list = ok(await call('admin', 'GET', `/admin/users?search=${encodeURIComponent('Agent Usine Test')}`), 'recherche');
  const agent = list.find((u) => u._id === String(users.agent._id));
  assert.equal(agent.isAgent, true);
  assert.equal(agent.organisation, 'Usine Admin Test');
  assert.equal(agent.profile, 'operateur');
});

test('3. suspendre une usine suspend aussi ses agents, avec un motif conservé', async () => {
  ok(await call('admin', 'POST', `/admin/users/${users.factory._id}/active`, { isActive: false, reason: 'Contrôle de conformité' }), 'suspension');
  assert.equal((await call('factory', 'GET', '/factory/module/context')).status, 401, 'session de l’usine fermée');
  assert.equal((await call('agent', 'GET', '/factory/module/context')).status, 401, 'session de l’agent fermée');
  assert.equal((await User.findById(users.agent._id).lean()).isActive, false);
  const journal = ok(await call('admin', 'GET', '/admin/audit?scope=admin&search=Usine%20Admin%20Test'), 'journal');
  const entry = journal.items.find((e) => e.action === 'account.suspend');
  assert.equal(entry?.reason, 'Contrôle de conformité');
  assert.equal(entry?.after?.agentsSuspended, 1);
  assert.equal((await call('admin', 'POST', `/admin/users/${users.admin._id}/active`, { isActive: false })).status, 400, 'pas d’auto-suspension');
  ok(await call('admin', 'POST', `/admin/users/${users.factory._id}/active`, { isActive: true }), 'réactivation');
});

test('4. réinitialiser un mot de passe ferme les sessions ; pas celui d’un autre administrateur', async () => {
  await login('citizen', users.citizen.phone);
  assert.equal((await call('admin', 'POST', `/admin/users/${users.citizen._id}/password`, { password: 'court' })).status, 400);
  ok(await call('admin', 'POST', `/admin/users/${users.citizen._id}/password`, { password: 'Nouveau2026' }), 'réinitialisation');
  assert.equal((await call('citizen', 'GET', '/orders/mine')).status, 401, 'ancienne session fermée');
  assert.equal((await login('citizen', users.citizen.phone, 'Nouveau2026')).status, 200);
  assert.equal((await call('admin', 'POST', `/admin/users/${users.otherAdmin._id}/password`, { password: 'Pirate2026x' })).status, 403);
});

test('5. l’administration ne modifie pas le rattachement d’un agent', async () => {
  ok(await call('admin', 'PUT', `/admin/users/${users.agent._id}`, { name: 'Agent renommé', factoryInfo: { site: null, profile: 'admin_usine' } }), 'modification');
  const agent = await User.findById(users.agent._id).lean();
  assert.equal(agent.name, 'Agent renommé');
  assert.equal(String(agent.factoryInfo.site), String(users.factory._id));
  assert.equal(agent.factoryInfo.profile, 'operateur');
});

test('6. communes : création, doublon refusé, délais contrôlés et journalisés', async () => {
  const created = ok(await call('admin', 'POST', '/admin/communes', { name: communeName, prefecture: 'Conakry', settings: { normalDelayHours: 48 } }), 'création');
  assert.equal(created.settings.normalDelayHours, 48);
  assert.equal((await call('admin', 'POST', '/admin/communes', { name: communeName.toUpperCase() })).status, 409);
  assert.equal((await call('admin', 'PUT', `/admin/communes/${created._id}`, { settings: { urgentDelayHours: -2 } })).status, 400);
  ok(await call('admin', 'PUT', `/admin/communes/${created._id}`, { settings: { urgentDelayHours: 24 } }), 'mise à jour');
  const listed = ok(await call('admin', 'GET', '/admin/communes'), 'liste').find((c) => c.name === communeName);
  assert.equal(listed.settings.urgentDelayHours, 24);
  assert.deepEqual(listed.mairieAccounts, []);
  const journal = ok(await call('admin', 'GET', `/admin/audit?scope=admin&search=${encodeURIComponent(communeName)}`), 'journal');
  assert.deepEqual(journal.items.map((e) => e.action).sort(), ['commune.create', 'commune.update']);
});
