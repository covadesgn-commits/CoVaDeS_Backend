// Tests de non-régression de la sécurité de l'authentification.
// Lancer le serveur, puis : npm run test:security  (base de démonstration uniquement)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User.model');
const Notification = require('../models/Notification.model');
const AuditLog = require('../models/AuditLog.model');
const { hashOTP, getOTPExpiry } = require('../utils/otp');

const BASE = process.env.TEST_API_URL || 'http://localhost:5000/api';
const PASSWORD = 'Partenaire2026';
const created = [];
const randomPhone = () => `+22462${String(Math.floor(1000000 + Math.random() * 8999999))}`;

async function call(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function login(phone, password = 'Demo2026!') {
  const r = await call('POST', '/auth/login', { phone, password });
  return r.body.data?.token;
}

// Le code est envoyé par SMS : le test en pose un connu directement en base
async function setOtp(phone, code = '123456') {
  await User.updateOne({ phone }, { otp: { code: hashOTP(code), expiresAt: getOTPExpiry(), attempts: 0 } });
}

async function registerPartner(commune = 'Ratoma') {
  const phone = randomPhone();
  created.push(phone);
  const r = await call('POST', '/auth/register', { name: 'Test Partenaire', phone, password: PASSWORD, role: 'pme', location: { commune }, pmeInfo: { businessName: 'PME Test Sécurité' } });
  return { phone, r };
}

before(async () => {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) throw new Error('Ces tests ne tournent que sur la base de démonstration (_demo).');
  await mongoose.connect(uri);
});

after(async () => {
  // Nettoyage : comptes de test et traces qu'ils ont laissées (notifications aux validateurs, journal)
  const ids = (await User.find({ phone: { $in: created } }).select('_id').lean()).map((u) => u._id);
  await Notification.deleteMany({ 'relatedEntity.id': { $in: ids } });
  await AuditLog.deleteMany({ entityId: { $in: ids } });
  await User.deleteMany({ phone: { $in: created } });
  await mongoose.disconnect();
});

test('l’inscription publique refuse les rôles administrateur et mairie', async () => {
  for (const role of ['admin', 'mairie', 'marketplace']) {
    const phone = randomPhone();
    created.push(phone);
    const r = await call('POST', '/auth/register', { name: 'Intrus', phone, password: PASSWORD, role });
    assert.ok([400, 403].includes(r.status), `${role} : ${r.status}`);
    assert.equal(await User.exists({ phone }), null);
  }
});

test('l’inscription exige un numéro +224 et un mot de passe solide', async () => {
  assert.equal((await call('POST', '/auth/register', { name: 'X', phone: '620000000', password: PASSWORD, role: 'citizen' })).status, 400);
  assert.equal((await call('POST', '/auth/register', { name: 'X', phone: randomPhone(), password: 'abc', role: 'citizen' })).status, 400);
});

test('un partenaire inscrit attend la validation et garde le nom de sa structure', async () => {
  const { phone, r } = await registerPartner();
  assert.equal(r.status, 201);
  assert.equal(r.body.data.user.accountStatus, 'pending');
  const user = await User.findOne({ phone }).select('+otp.code').lean();
  assert.equal(user.pmeInfo.businessName, 'PME Test Sécurité');
  assert.notEqual(user.otp.code, undefined);
  assert.equal(user.otp.code.length, 64, 'le code est stocké sous forme d’empreinte');
});

test('la connexion exige un téléphone vérifié', async () => {
  const { phone } = await registerPartner();
  const r = await call('POST', '/auth/login', { phone, password: PASSWORD });
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'PHONE_NOT_VERIFIED');
});

test('le code OTP est bloqué après 5 essais faux', async () => {
  const { phone } = await registerPartner();
  await setOtp(phone, '111111');
  for (let i = 0; i < 5; i += 1) assert.equal((await call('POST', '/auth/verify-otp', { phone, otp: '000000' })).status, 400);
  const blocked = await call('POST', '/auth/verify-otp', { phone, otp: '111111' });
  assert.equal(blocked.status, 429, 'même le bon code est refusé après 5 erreurs');
});

test('un partenaire vérifié n’a pas de session avant validation, puis la mairie de sa commune le valide', async () => {
  const { phone } = await registerPartner('Ratoma');
  await setOtp(phone);
  const verified = await call('POST', '/auth/verify-otp', { phone, otp: '123456' });
  assert.equal(verified.status, 200);
  assert.equal(verified.body.data.token, null);
  assert.equal((await call('POST', '/auth/login', { phone, password: PASSWORD })).body.code, 'ACCOUNT_PENDING');

  const id = String((await User.findOne({ phone }))._id);
  const dixinn = await login('+224620000007');
  const wrongCommune = await call('POST', `/mairie/partner-requests/${id}/decision`, { decision: 'approve' }, dixinn);
  assert.equal(wrongCommune.status, 404, 'la mairie de Dixinn ne valide pas un compte de Ratoma');

  const ratoma = await login('+224620000002');
  const list = await call('GET', '/mairie/partner-requests', null, ratoma);
  assert.ok(list.body.data.some((u) => u._id === id));
  const rejectNoReason = await call('POST', `/mairie/partner-requests/${id}/decision`, { decision: 'reject' }, ratoma);
  assert.equal(rejectNoReason.status, 400);
  const approved = await call('POST', `/mairie/partner-requests/${id}/decision`, { decision: 'approve' }, ratoma);
  assert.equal(approved.status, 200);
  assert.ok(await login(phone, PASSWORD), 'le partenaire validé peut se connecter');
});

test('l’administration peut refuser un partenaire avec un motif', async () => {
  const { phone } = await registerPartner('Matoto');
  await setOtp(phone);
  await call('POST', '/auth/verify-otp', { phone, otp: '123456' });
  const admin = await login('+224620000001');
  const id = String((await User.findOne({ phone }))._id);
  const rejected = await call('POST', `/admin/partner-requests/${id}/decision`, { decision: 'reject', reason: 'Documents manquants' }, admin);
  assert.equal(rejected.status, 200);
  const r = await call('POST', '/auth/login', { phone, password: PASSWORD });
  assert.equal(r.body.code, 'ACCOUNT_REJECTED');
});

test('un citoyen vérifié reçoit directement une session', async () => {
  const phone = randomPhone();
  created.push(phone);
  await call('POST', '/auth/register', { name: 'Citoyen Test', phone, password: PASSWORD, role: 'citizen', location: { commune: 'Kaloum' } });
  await setOtp(phone);
  const r = await call('POST', '/auth/verify-otp', { phone, otp: '123456' });
  assert.ok(r.body.data.token);
});

test('les opérateurs MongoDB injectés sont neutralisés', async () => {
  const r = await call('POST', '/auth/login', { phone: { $ne: null }, password: { $ne: null } });
  assert.notEqual(r.status, 200);
  assert.equal(r.body.data?.token, undefined);
});

test('« déconnecter partout » et le changement de mot de passe ferment les anciennes sessions', async () => {
  const phone = randomPhone();
  created.push(phone);
  await call('POST', '/auth/register', { name: 'Session Test', phone, password: PASSWORD, role: 'citizen', location: { commune: 'Kaloum' } });
  await setOtp(phone);
  const first = (await call('POST', '/auth/verify-otp', { phone, otp: '123456' })).body.data.token;
  assert.equal((await call('GET', '/auth/me', null, first)).status, 200);
  await call('POST', '/auth/logout-all', null, first);
  assert.equal((await call('GET', '/auth/me', null, first)).status, 401);

  const second = await login(phone, PASSWORD);
  const changed = await call('PUT', '/auth/change-password', { currentPassword: PASSWORD, newPassword: 'NouveauMot2026' }, second);
  assert.equal(changed.status, 200);
  assert.equal((await call('GET', '/auth/me', null, second)).status, 401, 'l’ancienne session est fermée');
  assert.ok(await login(phone, 'NouveauMot2026'));
});

test('la réponse ne contient jamais de secret', async () => {
  const token = await login('+224620000003');
  const me = await call('GET', '/auth/me', null, token);
  const user = me.body.data;
  assert.equal(user.password, undefined);
  assert.equal(user.otp, undefined);
  assert.equal(user.tokenVersion, undefined);
});

test('l’administration ne peut pas écrire de champ de sécurité', async () => {
  const phone = randomPhone();
  created.push(phone);
  const admin = await login('+224620000001');
  const createdUser = await call('POST', '/admin/users', { name: 'Agent Test', phone, password: 'Agent20260', role: 'citizen' }, admin);
  assert.equal(createdUser.status, 201);
  await call('PUT', `/admin/users/${createdUser.body.data._id}`, { password: 'pirate', tokenVersion: 99, role: 'admin' }, admin);
  const user = await User.findOne({ phone }).select('+password').lean();
  assert.equal(user.role, 'citizen');
  assert.equal(user.tokenVersion, 0);
  assert.ok(user.password.startsWith('$2'), 'le mot de passe reste haché');
});

test('le dossier uploads n’est plus exposé', async () => {
  const res = await fetch(BASE.replace('/api', '') + '/uploads/');
  assert.equal(res.status, 404);
});

test('les tentatives de connexion répétées sont limitées', async () => {
  const phone = randomPhone();
  let last;
  for (let i = 0; i < 12; i += 1) last = await call('POST', '/auth/login', { phone, password: 'mauvais1' });
  assert.equal(last.status, 429);
});
