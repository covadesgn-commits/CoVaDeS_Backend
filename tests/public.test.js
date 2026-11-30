// Tests du site public (étape 8) : chiffres et partenaires réels, actualités publiées par l'administration,
// formulaire de contact enregistré et protégé. Lancer le serveur, puis : npm run test:public (base _demo uniquement)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User.model');
const Article = require('../models/Article.model');
const ContactMessage = require('../models/ContactMessage.model');
const AuditLog = require('../models/AuditLog.model');
const Notification = require('../models/Notification.model');

const BASE = process.env.TEST_API_URL || 'http://localhost:5000/api';
const PASSWORD = 'Public2026xx';
const phone = () => `+22469${String(Math.floor(1000000 + Math.random() * 8999999))}`;
const tag = `test-${Date.now()}`;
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
  const base = { password: PASSWORD, isPhoneVerified: true, accountStatus: 'active', location: { type: 'Point', coordinates: [-13.6, 9.6], commune: 'Kaloum' } };
  users.admin = await User.create({ ...base, name: 'Admin Public Test', phone: phone(), role: 'admin' });
  users.pending = await User.create({ ...base, name: 'PME en attente', phone: phone(), role: 'pme', accountStatus: 'pending', pmeInfo: { businessName: `PME en attente ${tag}` } });
  users.citizen = await User.create({ ...base, name: 'Citoyen Public Test', phone: phone(), role: 'citizen' });
  for (const key of ['admin', 'citizen']) tokens[key] = (await call(null, 'POST', '/auth/login', { phone: users[key].phone, password: PASSWORD })).data?.token;
});

after(async () => {
  const ids = Object.values(users).map((u) => u._id);
  await Promise.all([
    Article.deleteMany({ title: new RegExp(tag) }),
    ContactMessage.deleteMany({ message: new RegExp(tag) }),
    AuditLog.deleteMany({ user: { $in: ids } }),
    Notification.deleteMany({ user: { $in: ids } }),
    User.deleteMany({ _id: { $in: ids } }),
  ]);
  await mongoose.disconnect();
});

test('1. chiffres et partenaires publics, sans compte en attente ni donnée personnelle', async () => {
  const stats = ok(await call(null, 'GET', '/public/stats'), 'chiffres');
  for (const key of ['reportsTreated', 'weighedKg', 'sortedKg', 'productsSold', 'quartiers']) assert.equal(typeof stats[key], 'number', key);
  const partners = ok(await call(null, 'GET', '/public/partners'), 'partenaires');
  assert.ok(!partners.pmes.some((p) => p.name.includes(tag)), 'une PME non validée n’apparaît pas');
  assert.ok(!JSON.stringify(partners).includes('+224'), 'aucun numéro de téléphone');
});

test('2. une actualité n’est visible qu’une fois publiée, et son adresse ne change plus', async () => {
  assert.equal((await call('citizen', 'POST', '/admin/articles', { title: `Interdit ${tag}` })).status, 403);
  assert.equal((await call('admin', 'POST', '/admin/articles', { title: 'Abc' })).status, 400, 'titre trop court');
  const draft = ok(await call('admin', 'POST', '/admin/articles', { title: `Lancement à Ratoma ${tag}`, summary: 'Premières collectes.' }), 'brouillon');
  state.article = draft;
  assert.match(draft.slug, /^lancement-a-ratoma-test-/);
  assert.equal((await call(null, 'GET', `/public/articles/${draft.slug}`)).status, 404, 'brouillon invisible');
  assert.equal((await call('admin', 'PUT', `/admin/articles/${draft._id}`, { status: 'publié' })).status, 400, 'pas de publication sans texte');
  ok(await call('admin', 'PUT', `/admin/articles/${draft._id}`, { body: 'Premier paragraphe.\n\nDeuxième <script>alert(1)</script> paragraphe.', status: 'publié' }), 'publication');
  const published = ok(await call(null, 'GET', `/public/articles/${draft.slug}`), 'lecture publique');
  assert.ok(published.body.includes('<script>'), 'le texte est stocké tel quel : c’est l’affichage qui le traite comme du texte');
  assert.ok(ok(await call(null, 'GET', '/public/articles'), 'liste').some((a) => a.slug === draft.slug));
  ok(await call('admin', 'PUT', `/admin/articles/${draft._id}`, { title: `Titre corrigé ${tag}` }), 'correction');
  assert.equal((await Article.findById(draft._id).lean()).slug, draft.slug, 'adresse inchangée après publication');
  assert.equal((await call('admin', 'DELETE', `/admin/articles/${draft._id}`)).status, 400, 'retirer avant de supprimer');
});

test('3. le formulaire de contact est enregistré, contrôlé et transmis à l’administration', async () => {
  const contact = phone();
  assert.equal((await call(null, 'POST', '/public/contact', { name: 'Awa', message: `Bonjour ${tag}` })).status, 400, 'il faut un moyen de répondre');
  ok(await call(null, 'POST', '/public/contact', { name: 'Robot', phone: contact, message: `Message de robot ${tag}`, website: 'http://spam' }), 'champ piège');
  assert.equal(await ContactMessage.countDocuments({ message: new RegExp(`robot ${tag}`) }), 0, 'le robot n’est pas enregistré');
  ok(await call(null, 'POST', '/public/contact', { name: 'Mairie de Kaloum', profile: 'Mairie', commune: 'Kaloum', phone: contact, message: `Nous voulons rejoindre CoVaDeS ${tag}` }), 'envoi');
  const saved = await ContactMessage.findOne({ message: new RegExp(tag) }).lean();
  assert.equal(saved.status, 'nouveau');
  assert.ok(await Notification.exists({ user: users.admin._id, type: 'contact_message' }), 'administration prévenue');
  const listed = ok(await call('admin', 'GET', '/admin/messages?status=nouveau'), 'boîte de réception');
  assert.ok(listed.some((m) => m._id === String(saved._id)));
  const done = ok(await call('admin', 'PUT', `/admin/messages/${saved._id}`, { status: 'traité', notes: 'Rappelée le jour même' }), 'traitement');
  assert.equal(done.handledBy, 'Admin Public Test');
  ok(await call(null, 'POST', '/public/contact', { name: 'Mairie de Kaloum', phone: contact, message: `Relance numéro deux ${tag}` }), '2e message');
  assert.equal((await call(null, 'POST', '/public/contact', { name: 'Mairie de Kaloum', phone: contact, message: `Relance numéro trois ${tag}` })).status, 429, 'limite par expéditeur');
});
