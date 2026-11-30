// Tests du commerce (étape 6) : validation des annonces par CoVaDeS, commandes, stock, paiements manuels.
// Données isolées créées puis supprimées. Lancer le serveur, puis : npm run test:commerce (base _demo uniquement)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const Order = require('../models/Order.model');
const AuditLog = require('../models/AuditLog.model');
const Notification = require('../models/Notification.model');

const BASE = process.env.TEST_API_URL || 'http://localhost:5000/api';
const PASSWORD = 'Commerce2026x';
const phone = () => `+22467${String(Math.floor(1000000 + Math.random() * 8999999))}`;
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
  return { status: res.status, data: json.data, message: json.message, code: json.code };
}

function ok(r, label) {
  assert.ok(r.status >= 200 && r.status < 300, `${label} : ${r.status} ${r.message ?? ''}`);
  return r.data;
}

const product = () => FactoryProduct.findById(state.product).lean();
const inCatalogue = async () => (ok(await call(null, 'GET', `/marketplace/products?factory=${users.factory._id}`), 'catalogue')).some((p) => p._id === String(state.product));

before(async () => {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) throw new Error('Ces tests ne tournent que sur la base de démonstration (_demo).');
  await mongoose.connect(uri);
  const base = { password: PASSWORD, isPhoneVerified: true, accountStatus: 'active', location: { type: 'Point', coordinates: [-13.6, 9.6], commune: 'Matoto' } };
  users.factory = await User.create({ ...base, name: 'Usine Commerce Test', phone: phone(), role: 'factory', factoryInfo: { factoryName: 'Usine Commerce Test', orangeMoney: '+224620999999' } });
  users.other = await User.create({ ...base, name: 'Autre Usine Commerce', phone: phone(), role: 'factory', factoryInfo: { factoryName: 'Autre Usine Commerce' } });
  users.buyer = await User.create({ ...base, name: 'Acheteuse Test', phone: phone(), role: 'citizen' });
  users.stranger = await User.create({ ...base, name: 'Autre Acheteur', phone: phone(), role: 'citizen' });
  users.admin = await User.create({ ...base, name: 'Admin Commerce Test', phone: phone(), role: 'admin' });
  const p = await FactoryProduct.create({ factory: users.factory._id, name: 'Pavé test', price: 2500, stock: 10, quantityProduced: 10, unit: 'pièce', category: 'matériau', images: ['https://res.cloudinary.com/demo/image/upload/sample.jpg'] });
  const otherProduct = await FactoryProduct.create({ factory: users.other._id, name: 'Seau test', price: 15000, stock: 5, category: 'accessoire', isPublished: true, listing: { status: 'publiée' } });
  state.product = p._id;
  state.otherProduct = otherProduct._id;
  for (const [key, u] of Object.entries(users)) {
    tokens[key] = (await call(null, 'POST', '/auth/login', { phone: u.phone, password: PASSWORD })).data?.token;
  }
});

after(async () => {
  const ids = Object.values(users).map((u) => u._id);
  await Promise.all([
    Order.deleteMany({ $or: [{ factory: { $in: ids } }, { buyer: { $in: ids } }] }),
    FactoryProduct.deleteMany({ factory: { $in: ids } }),
    AuditLog.deleteMany({ $or: [{ factory: { $in: ids } }, { user: { $in: ids } }] }),
    Notification.deleteMany({ user: { $in: ids } }),
    User.deleteMany({ _id: { $in: ids } }),
  ]);
  await mongoose.disconnect();
});

test('1. une annonce n’est visible qu’après validation par CoVaDeS', async () => {
  ok(await call('factory', 'PUT', `/factory/module/products/${state.product}`, { isPublished: true }), 'demande de publication');
  assert.equal((await product()).listing.status, 'en_attente');
  assert.equal(await inCatalogue(), false, 'pas visible avant validation');
  const order = await call('buyer', 'POST', '/orders', { items: [{ productId: state.product, quantity: 1 }], fulfilment: { mode: 'retrait' } });
  assert.equal(order.status, 400, 'pas de commande sur une annonce non validée');

  assert.equal((await call('factory', 'GET', '/admin/listings')).status, 403, 'seule l’administration valide');
  const pending = ok(await call('admin', 'GET', '/admin/listings'), 'annonces à valider');
  assert.ok(pending.some((l) => l._id === String(state.product)));
  assert.equal((await call('admin', 'POST', `/admin/listings/${state.product}/decision`, { decision: 'refuse' })).status, 400, 'motif obligatoire');
  ok(await call('admin', 'POST', `/admin/listings/${state.product}/decision`, { decision: 'approve' }), 'validation');
  assert.equal(await inCatalogue(), true);

  const detail = ok(await call(null, 'GET', `/marketplace/products/${state.product}`), 'fiche publique');
  assert.equal(detail.pendingQc, undefined, 'pas de données internes');
  assert.equal(detail.sales?.totalRevenue, undefined, 'pas de chiffre d’affaires');
  assert.equal(detail.factory.factoryInfo.factoryName, 'Usine Commerce Test');
  assert.equal(detail.factory.factoryInfo.orangeMoney, undefined);
});

test('2. modifier une annonce publiée la renvoie en validation', async () => {
  ok(await call('factory', 'PUT', `/factory/module/products/${state.product}`, { price: 2600 }), 'prix');
  assert.equal((await product()).listing.status, 'publiée', 'le prix se modifie sans revalidation');
  ok(await call('factory', 'PUT', `/factory/module/products/${state.product}`, { name: 'Pavé recyclé test' }), 'nom');
  assert.equal((await product()).listing.status, 'en_attente');
  assert.equal(await inCatalogue(), false);
  ok(await call('admin', 'POST', `/admin/listings/${state.product}/decision`, { decision: 'approve' }), 'nouvelle validation');
});

test('3. la commande fige les prix du serveur et ne mélange pas les usines', async () => {
  const mixed = await call('buyer', 'POST', '/orders', { items: [{ productId: state.product, quantity: 1 }, { productId: state.otherProduct, quantity: 1 }], fulfilment: { mode: 'retrait' } });
  assert.equal(mixed.status, 400, 'une commande = une usine');
  const tooMany = await call('buyer', 'POST', '/orders', { items: [{ productId: state.product, quantity: 11 }], fulfilment: { mode: 'retrait' } });
  assert.equal(tooMany.status, 409);
  assert.equal((await call('factory', 'POST', '/orders', { items: [{ productId: state.product, quantity: 1 }], fulfilment: { mode: 'retrait' } })).status, 400, 'pas d’achat de ses propres produits');
  const noAddress = await call('buyer', 'POST', '/orders', { items: [{ productId: state.product, quantity: 3 }], fulfilment: { mode: 'livraison' } });
  assert.equal(noAddress.status, 400, 'adresse obligatoire pour une livraison');

  const order = ok(await call('buyer', 'POST', '/orders', { items: [{ productId: state.product, quantity: 3, unitPrice: 1 }], fulfilment: { mode: 'livraison', address: 'Rue KA-020', commune: 'Kaloum' } }), 'commande');
  assert.equal(order.items[0].unitPrice, 2600, 'prix du serveur');
  assert.equal(order.total, 7800);
  assert.equal(order.status, 'en_attente');
  assert.equal(order.factory.factoryInfo.orangeMoney, '+224620999999', 'l’acheteur voit où payer');
  state.order = order._id;
  assert.equal((await product()).stock, 10, 'rien n’est réservé avant la confirmation de l’usine');
});

test('4. l’usine confirme : le stock est réservé et les frais de livraison ajoutés', async () => {
  assert.equal((await call('buyer', 'POST', `/orders/${state.order}/payments`, { method: 'orange_money', amount: 1000, reference: 'OM1234' })).status, 400, 'pas de paiement avant confirmation');
  assert.equal((await call('other', 'POST', `/factory/module/sales/${state.order}/actions`, { action: 'confirm' })).status, 404, 'une autre usine ne voit pas la commande');
  assert.equal((await call('stranger', 'GET', `/orders/${state.order}`)).status, 404, 'un autre acheteur non plus');
  const confirmed = ok(await call('factory', 'POST', `/factory/module/sales/${state.order}/actions`, { action: 'confirm', deliveryFee: 20000 }), 'confirmation');
  assert.equal(confirmed.total, 27800);
  const p = await product();
  assert.equal(p.stock, 7);
  assert.equal(p.reserved, 3);
  assert.equal((await call('buyer', 'POST', `/orders/${state.order}/cancel`)).status, 400, 'après confirmation, l’acheteur passe par l’usine');
});

test('5. paiement mobile déclaré par l’acheteur, confirmé par l’usine ; une référence ne sert qu’une fois', async () => {
  const noRef = await call('buyer', 'POST', `/orders/${state.order}/payments`, { method: 'orange_money', amount: 27800 });
  assert.equal(noRef.status, 400, 'référence obligatoire');
  assert.equal((await call('buyer', 'POST', `/orders/${state.order}/payments`, { method: 'orange_money', amount: 50000, reference: 'OMX1' })).status, 400, 'pas plus que le reste à payer');
  const ref = `OM${Date.now()}`;
  const declared = ok(await call('buyer', 'POST', `/orders/${state.order}/payments`, { method: 'orange_money', amount: 20000, reference: ref }), 'déclaration');
  assert.equal(declared.paymentStatus, 'non_payée', 'une déclaration n’est pas un encaissement');
  assert.equal((await call('buyer', 'POST', `/orders/${state.order}/payments`, { method: 'orange_money', amount: 1000, reference: ref })).status, 409, 'référence déjà utilisée');

  const payment = declared.payments[0];
  const rejected = await call('factory', 'POST', `/factory/module/sales/${state.order}/payments`, { action: 'reject', paymentId: payment._id });
  assert.equal(rejected.status, 400, 'motif de rejet obligatoire');
  const confirmed = ok(await call('factory', 'POST', `/factory/module/sales/${state.order}/payments`, { action: 'confirm', paymentId: payment._id }), 'confirmation');
  assert.equal(confirmed.paid, 20000);
  assert.equal(confirmed.paymentStatus, 'partielle');
  const cash = ok(await call('factory', 'POST', `/factory/module/sales/${state.order}/payments`, { action: 'record', method: 'cash', amount: 7800 }), 'espèces à la livraison');
  assert.equal(cash.paymentStatus, 'payée');
  assert.equal((await call('factory', 'POST', `/factory/module/sales/${state.order}/payments`, { action: 'record', method: 'cash', amount: 1 })).status, 400, 'rien au-delà du total');
});

test('6. préparation, livraison puis remise : la vente est comptabilisée', async () => {
  assert.equal((await call('factory', 'POST', `/factory/module/sales/${state.order}/actions`, { action: 'deliver' })).status, 400, 'pas de remise avant préparation');
  ok(await call('factory', 'POST', `/factory/module/sales/${state.order}/actions`, { action: 'ready' }), 'prête');
  ok(await call('factory', 'POST', `/factory/module/sales/${state.order}/actions`, { action: 'ship' }), 'expédiée');
  const done = ok(await call('factory', 'POST', `/factory/module/sales/${state.order}/actions`, { action: 'deliver' }), 'remise');
  assert.equal(done.status, 'livrée');
  const p = await product();
  assert.equal(p.reserved, 0);
  assert.equal(p.stock, 7);
  assert.equal(p.sales.totalSold, 3);
  const mine = ok(await call('buyer', 'GET', '/orders/mine'), 'mes commandes');
  assert.equal(mine.length, 1);
});

test('7. une commande annulée par l’usine rend le stock ; l’ancienne API de paiement est retirée', async () => {
  const order = ok(await call('buyer', 'POST', '/orders', { items: [{ productId: state.product, quantity: 2 }], fulfilment: { mode: 'retrait' } }), 'commande');
  ok(await call('factory', 'POST', `/factory/module/sales/${order._id}/actions`, { action: 'confirm' }), 'confirmation');
  assert.equal((await product()).stock, 5);
  assert.equal((await call('factory', 'POST', `/factory/module/sales/${order._id}/actions`, { action: 'cancel' })).status, 400, 'motif obligatoire');
  ok(await call('factory', 'POST', `/factory/module/sales/${order._id}/actions`, { action: 'cancel', reason: 'Rupture de matière' }), 'annulation');
  const p = await product();
  assert.equal(p.stock, 7);
  assert.equal(p.reserved, 0);
  assert.equal((await call('buyer', 'POST', '/payments', { amount: 1000, type: 'cash', purpose: 'other' })).status, 404);
});

/* ---------- Achat express sans compte ---------- */

async function guest(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Order-Token': token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, data: json.data, message: json.message, code: json.code };
}

test('8. on commande sans compte, avec un nom et un téléphone ; le suivi passe par un lien privé', async () => {
  state.guestPhone = phone();
  const noName = await guest('POST', '/public/orders', { buyer: { phone: state.guestPhone }, items: [{ productId: state.product, quantity: 1 }], fulfilment: { mode: 'retrait' } });
  assert.equal(noName.status, 400, 'nom obligatoire');
  const key = `cle-${Date.now()}-invite`;
  const body = { clientKey: key, buyer: { name: 'Mariama Invitée', phone: state.guestPhone }, items: [{ productId: state.product, quantity: 2, unitPrice: 1 }], fulfilment: { mode: 'retrait' } };
  const placed = ok(await guest('POST', '/public/orders', body), 'commande sans compte');
  assert.equal(placed.order.guest, true);
  assert.equal(placed.order.items[0].unitPrice, 2600, 'prix du serveur');
  assert.equal(placed.order.accessTokenHash, undefined, 'aucun secret renvoyé');
  assert.ok(placed.token.length >= 30);
  state.guestOrder = placed.order;
  state.guestToken = placed.token;

  const again = ok(await guest('POST', '/public/orders', body), 'envoi répété');
  assert.equal(again.order.ref, placed.order.ref, 'pas de deuxième commande');
  assert.equal((await guest('GET', `/public/orders/${placed.order.ref}`, null, placed.token)).status, 404, 'l’ancien lien est remplacé');
  state.guestToken = again.token;

  const seen = ok(await guest('GET', `/public/orders/${placed.order.ref}`, null, state.guestToken), 'suivi');
  assert.equal(seen.status, 'en_attente');
  assert.equal((await guest('GET', `/public/orders/${placed.order.ref}`)).status, 404, 'sans lien, rien');
  assert.equal((await guest('GET', `/public/orders/${placed.order.ref}`, null, 'faux-lien-de-suivi-123456789')).status, 404);
  const sales = ok(await call('factory', 'GET', '/factory/module/sales'), 'ventes de l’usine');
  assert.ok(sales.some((s) => s.ref === placed.order.ref && s.buyerName === 'Mariama Invitée'));
});

test('9. l’invité paie et annule comme un client ; un numéro ne peut pas inonder une usine', async () => {
  ok(await call('factory', 'POST', `/factory/module/sales/${state.guestOrder._id}/actions`, { action: 'confirm' }), 'confirmation');
  const paid = ok(await guest('POST', `/public/orders/${state.guestOrder.ref}/payments`, { method: 'orange_money', amount: 5200, reference: `OMG${Date.now()}` }, state.guestToken), 'paiement déclaré');
  assert.equal(paid.payments[0].state, 'déclaré');
  assert.equal((await guest('POST', `/public/orders/${state.guestOrder.ref}/cancel`, {}, state.guestToken)).status, 400, 'confirmée : on passe par l’usine');

  const line = { buyer: { name: 'Mariama Invitée', phone: state.guestPhone }, items: [{ productId: state.product, quantity: 1 }], fulfilment: { mode: 'retrait' } };
  const extra = [];
  for (let i = 0; i < 3; i += 1) extra.push(ok(await guest('POST', '/public/orders', line), `commande ${i + 1}`));
  assert.equal((await guest('POST', '/public/orders', line)).status, 429, 'trois commandes en attente au plus par numéro');
  const cancelled = ok(await guest('POST', `/public/orders/${extra[0].order.ref}/cancel`, {}, extra[0].token), 'annulation');
  assert.equal(cancelled.status, 'annulée');
});

test('10. depuis un autre téléphone, on retrouve sa commande avec un code SMS', async () => {
  const unknown = ok(await guest('POST', '/public/orders/recover', { ref: 'CMD-000000', phone: state.guestPhone }), 'référence inconnue');
  assert.equal(unknown.sent, true, 'même réponse : rien n’est révélé');
  ok(await guest('POST', '/public/orders/recover', { ref: state.guestOrder.ref, phone: state.guestPhone }), 'demande de code');
  // Le code part par SMS : le test le remplace par un code connu
  const { hashOTP } = require('../utils/otp');
  await Order.updateOne({ _id: state.guestOrder._id }, { $set: { 'recovery.codeHash': hashOTP('123456') } });
  assert.equal((await guest('POST', '/public/orders/recover/verify', { ref: state.guestOrder.ref, phone: state.guestPhone, code: '000000' })).status, 400);
  const recovered = ok(await guest('POST', '/public/orders/recover/verify', { ref: state.guestOrder.ref, phone: state.guestPhone, code: '123456' }), 'code juste');
  assert.equal((await guest('GET', `/public/orders/${state.guestOrder.ref}`, null, state.guestToken)).status, 404, 'l’ancien lien ne sert plus');
  ok(await guest('GET', `/public/orders/${state.guestOrder.ref}`, null, recovered.token), 'nouveau lien');
});

test('11. créer un compte avec le même numéro rattache les commandes passées sans compte', async () => {
  users.later = await User.create({ password: PASSWORD, isPhoneVerified: true, accountStatus: 'active', name: 'Mariama Invitée', phone: state.guestPhone, role: 'citizen', location: { type: 'Point', coordinates: [-13.6, 9.6] } });
  tokens.later = (await call(null, 'POST', '/auth/login', { phone: state.guestPhone, password: PASSWORD })).data?.token;
  const mine = ok(await call('later', 'GET', '/orders/mine'), 'mes commandes');
  assert.ok(mine.some((o) => o.ref === state.guestOrder.ref));
});
