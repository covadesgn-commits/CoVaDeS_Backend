// Tests de l'API terrain (un compte par collecteur, synchronisation hors ligne sans doublon),
// avec des données isolées créées puis supprimées.
// Lancer le serveur, puis : npm run test:field  (base de démonstration uniquement)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User.model');
const Collection = require('../models/Collection.model');
const PmeEmployee = require('../models/PmeEmployee.model');
const PmeTeam = require('../models/PmeTeam.model');
const AuditLog = require('../models/AuditLog.model');
const Notification = require('../models/Notification.model');
const IdempotencyRecord = require('../models/IdempotencyRecord.model');

const BASE = process.env.TEST_API_URL || 'http://localhost:5000/api';
const PASSWORD = 'Terrain2026x';
const phone = () => `+22466${String(Math.floor(1000000 + Math.random() * 8999999))}`;
const uid = (label) => `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const users = {};
const tokens = {};
const state = {};

async function call(who, method, path, body, headers = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(tokens[who] ? { Authorization: `Bearer ${tokens[who]}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, data: json.data, message: json.message, code: json.code, replayed: res.headers.get('idempotent-replayed') === 'true' };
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

const statusesOf = async (id) => (await Collection.findById(id).lean()).history.map((h) => h.status);

before(async () => {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) throw new Error('Ces tests ne tournent que sur la base de démonstration (_demo).');
  await mongoose.connect(uri);
  const base = { password: PASSWORD, isPhoneVerified: true, accountStatus: 'active', location: { type: 'Point', coordinates: [-13.6, 9.6], commune: 'Ratoma' } };
  users.pme = await User.create({ ...base, name: 'PME Terrain Test', phone: phone(), role: 'pme', pmeInfo: { businessName: 'PME Terrain Test' } });
  users.ztt = await User.create({ ...base, name: 'ZTT Terrain Test', phone: phone(), role: 'ztt', zttInfo: { centerName: 'ZTT Terrain Test' } });
  users.zttAgent = await User.create({ ...base, name: 'Agent ZTT Test', phone: phone(), role: 'ztt', zttInfo: { site: users.ztt._id, profile: 'peseur' } });

  const pme = users.pme._id;
  state.awa = await PmeEmployee.create({ pme, name: 'Awa Collectrice', phone: phone(), role: 'collecteur' });
  state.ibrahima = await PmeEmployee.create({ pme, name: 'Ibrahima Collecteur', phone: phone(), role: 'collecteur' });
  state.team = await PmeTeam.create({ pme, name: 'Équipe Test', members: [state.awa._id] });
  const mission = (extra) => Collection.create({ pme, origin: 'client', client: { name: 'Client test' }, location: { type: 'Point', coordinates: [-13.6, 9.6], quartier: 'Kipé' }, wasteType: 'plastique', status: 'équipe_affectée', destinationZtt: users.ztt._id, ...extra });
  state.own = await mission({ collector: state.awa._id });
  state.team1 = await mission({ team: state.team._id });
  state.other = await mission({ collector: state.ibrahima._id });

  await login('pme', users.pme.phone);
});

after(async () => {
  const pmeId = users.pme._id;
  const accounts = await User.find({ 'pmeInfo.site': pmeId }).select('_id').lean();
  const ids = [...Object.values(users).map((u) => u._id), ...accounts.map((a) => a._id)];
  await Promise.all([
    Collection.deleteMany({ pme: pmeId }),
    PmeEmployee.deleteMany({ pme: pmeId }),
    PmeTeam.deleteMany({ pme: pmeId }),
    AuditLog.deleteMany({ $or: [{ pme: pmeId }, { user: { $in: ids } }] }),
    Notification.deleteMany({ user: { $in: ids } }),
    IdempotencyRecord.deleteMany({ user: { $in: ids } }),
    User.deleteMany({ _id: { $in: ids } }),
  ]);
  await mongoose.disconnect();
});

test('1. la PME crée le compte personnel d’un collecteur depuis sa fiche employé', async () => {
  const weak = await call('pme', 'POST', `/pme/employees/${state.awa._id}/account`, { password: 'court' });
  assert.equal(weak.status, 400, 'mot de passe trop faible refusé');
  const employee = ok(await call('pme', 'POST', `/pme/employees/${state.awa._id}/account`, { password: PASSWORD }), 'création du compte');
  assert.equal(employee.account.phone, state.awa.phone, 'le numéro de la fiche est repris');
  assert.equal(employee.account.pmeInfo.profile, 'collecteur');
  const again = await call('pme', 'POST', `/pme/employees/${state.awa._id}/account`, { password: PASSWORD });
  assert.equal(again.status, 409, 'un seul compte par employé');
  const samePhone = await call('pme', 'POST', `/pme/employees/${state.ibrahima._id}/account`, { phone: state.awa.phone, password: PASSWORD });
  assert.equal(samePhone.status, 409, 'un numéro = un compte');
  const logged = await login('awa', state.awa.phone);
  assert.equal(logged.status, 200, 'le collecteur se connecte avec son numéro');
});

test('2. un collecteur n’accède pas à la gestion de la PME', async () => {
  for (const path of ['/pme/collections', '/pme/employees', '/pme/overview', '/pme/audit', '/pme/dashboard', '/reports/pme']) {
    assert.equal((await call('awa', 'GET', path)).status, 403, `${path} refusé`);
  }
  const context = ok(await call('awa', 'GET', '/pme/context'), 'contexte');
  assert.equal(context.field, true);
  assert.equal(context.profile, 'collecteur');
  assert.equal(context.pme.pmeInfo.rccm, undefined, 'pas de données internes de la PME');
  assert.ok(ok(await call('pme', 'GET', '/pme/dashboard'), 'ancienne route du compte principal'));
});

test('3. le collecteur ne voit que ses missions et celles de son équipe sans collecteur désigné', async () => {
  const me = ok(await call('awa', 'GET', '/field/me'), 'profil terrain');
  assert.equal(me.pme.name, 'PME Terrain Test');
  assert.equal(me.teams.length, 1);
  assert.ok(!me.ztts.some((z) => z._id === String(users.zttAgent._id)), 'les agents ZTT ne sont pas listés comme des ZTT');
  const { missions, activeIds } = ok(await call('awa', 'GET', '/field/missions'), 'missions');
  const ids = missions.map((m) => m._id);
  assert.ok(ids.includes(String(state.own._id)));
  assert.ok(ids.includes(String(state.team1._id)));
  assert.ok(!ids.includes(String(state.other._id)), 'pas la mission d’un autre collecteur');
  assert.equal(activeIds.length, 2);
  assert.equal((await call('awa', 'GET', `/field/missions/${state.other._id}`)).status, 404);
});

test('4. le terrain déclare l’avancement, pas la planification ni la clôture', async () => {
  const closed = await call('awa', 'POST', `/field/missions/${state.own._id}/status`, { status: 'clôturée' });
  assert.equal(closed.status, 400);
  assert.equal(closed.code, 'STATUS_NOT_ALLOWED');
  ok(await call('awa', 'POST', `/field/missions/${state.own._id}/status`, { status: 'en_route' }), 'en route');
  const noWeight = await call('awa', 'POST', `/field/missions/${state.own._id}/status`, { status: 'collectée' });
  assert.equal(noWeight.status, 400, 'la quantité collectée est obligatoire');
  const before = ok(await call('awa', 'GET', '/field/missions'), 'liste').serverTime;
  ok(await call('awa', 'POST', `/field/missions/${state.own._id}/status`, { status: 'sur_site' }), 'sur site');
  const changed = ok(await call('awa', 'GET', `/field/missions?since=${encodeURIComponent(before)}`), 'synchronisation incrémentale');
  assert.deepEqual(changed.missions.map((m) => m._id), [String(state.own._id)], 'seule la mission modifiée revient');
});

test('5. la file hors ligne est rejouée sans doublon, à l’heure réelle des actions', async () => {
  const doneAt = new Date(Date.now() - 3600 * 1000).toISOString();
  const operations = [
    { id: uid('op'), type: 'mission.status', missionId: String(state.own._id), clientAt: doneAt, payload: { status: 'collectée', collectedWeight: 42, observations: 'Sacs PET' } },
    { id: uid('op'), type: 'mission.status', missionId: String(state.other._id), payload: { status: 'en_route' } },
    { id: uid('op'), type: 'mission.status', missionId: String(state.own._id), payload: { status: 'en_transport' } },
  ];
  const first = ok(await call('awa', 'POST', '/field/sync', { operations }), 'premier envoi');
  assert.deepEqual(first.results.map((r) => r.ok), [true, false, true], 'une opération refusée n’arrête pas les suivantes');
  assert.equal(first.results[1].status, 404);
  const history = await statusesOf(state.own._id);

  const replay = ok(await call('awa', 'POST', '/field/sync', { operations }), 'renvoi');
  assert.ok(replay.results.every((r) => r.duplicate), 'tout est reconnu comme déjà traité');
  assert.deepEqual(replay.results.map((r) => r.ok), [true, false, true], 'même résultat qu’au premier envoi');
  assert.deepEqual(await statusesOf(state.own._id), history, 'aucune étape en double');

  const saved = await Collection.findById(state.own._id).lean();
  assert.equal(saved.collectedWeight, 42);
  assert.equal(new Date(saved.collectedAt).toISOString(), doneAt, 'heure réelle de la collecte conservée');
  assert.ok(saved.history.some((h) => h.status === 'collectée' && h.clientAt && h.via === 'app'));

  const bad = ok(await call('awa', 'POST', '/field/sync', { operations: [{ id: 'x', type: 'mission.status', missionId: String(state.own._id), payload: { status: 'livrée_ztt' } }] }), 'identifiant trop court');
  assert.equal(bad.results[0].code, 'IDEMPOTENCY_KEY_INVALID');
});

test('6. l’en-tête Idempotency-Key protège aussi les appels directs (web et application)', async () => {
  const key = uid('key');
  const headers = { 'Idempotency-Key': key };
  const first = await call('awa', 'POST', `/field/missions/${state.team1._id}/status`, { status: 'en_route' }, headers);
  assert.equal(first.status, 200);
  const second = await call('awa', 'POST', `/field/missions/${state.team1._id}/status`, { status: 'en_route' }, headers);
  assert.equal(second.status, 200, 'la réponse est rejouée au lieu d’une erreur « étape précédente »');
  assert.equal(second.replayed, true);
  assert.equal((await statusesOf(state.team1._id)).filter((s) => s === 'en_route').length, 1);
  const reused = await call('awa', 'POST', `/field/missions/${state.own._id}/status`, { status: 'livrée_ztt' }, headers);
  assert.equal(reused.status, 422, 'une clé ne sert qu’à une seule opération');
});

test('7. désactiver l’employé ferme immédiatement son accès', async () => {
  ok(await call('pme', 'PUT', `/pme/employees/${state.awa._id}`, { isActive: false }), 'désactivation');
  assert.equal((await call('awa', 'GET', '/field/me')).status, 401, 'session fermée');
  const relog = await login('awa', state.awa.phone);
  assert.equal(relog.status, 403, 'connexion refusée');
  assert.equal(relog.code, 'ACCOUNT_SUSPENDED');
});
