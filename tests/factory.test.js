// Tests du module Usine (priorité 1), avec des données isolées créées puis supprimées :
// matières recherchées → demande → réponse de la ZTT → enlèvement → réception contrôlée → stock → production → qualité.
// Lancer le serveur, puis : npm run test:factory  (base de démonstration uniquement)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const SupplyRequest = require('../models/SupplyRequest.model');
const RawMaterialLot = require('../models/RawMaterialLot.model');
const ProductionOrder = require('../models/ProductionOrder.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const StockMovement = require('../models/StockMovement.model');
const AuditLog = require('../models/AuditLog.model');
const Notification = require('../models/Notification.model');

const BASE = process.env.TEST_API_URL || 'http://localhost:5000/api';
const PASSWORD = 'Usine2026x';
const phone = () => `+22465${String(Math.floor(1000000 + Math.random() * 8999999))}`;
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

async function login(key) {
  tokens[key] = (await call(null, 'POST', '/auth/login', { phone: users[key].phone, password: PASSWORD })).data.token;
}

before(async () => {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) throw new Error('Ces tests ne tournent que sur la base de démonstration (_demo).');
  await mongoose.connect(uri);
  const base = { password: PASSWORD, isPhoneVerified: true, accountStatus: 'active', location: { type: 'Point', coordinates: [-13.6, 9.6], commune: 'Matoto' } };
  users.ztt = await User.create({ ...base, name: 'ZTT Usine Test', phone: phone(), role: 'ztt', zttInfo: { centerName: 'ZTT Usine Test' } });
  users.factory = await User.create({ ...base, name: 'Usine Test', phone: phone(), role: 'factory', factoryInfo: { factoryName: 'Usine Test' } });
  users.other = await User.create({ ...base, name: 'Autre Usine', phone: phone(), role: 'factory', factoryInfo: { factoryName: 'Autre Usine' } });
  const entry = await ZTTEntry.create({ ztt: users.ztt._id, receivedWeight: 500, status: 'acceptée', sortingStatus: 'terminé', sortingCompleted: true });
  state.lot = await MaterialAvailable.create({ ztt: users.ztt._id, zttEntry: entry._id, material: 'plastique', subCategory: 'PET', quantity: 400, quality: 'bonne', status: 'disponible', lotRef: 'L-TESTU1' });
  for (const key of ['ztt', 'factory', 'other']) await login(key);
});

after(async () => {
  const ids = Object.values(users).map((u) => u._id);
  await Promise.all([
    SupplyRequest.deleteMany({ factory: { $in: ids } }),
    RawMaterialLot.deleteMany({ factory: { $in: ids } }),
    ProductionOrder.deleteMany({ factory: { $in: ids } }),
    FactoryProduct.deleteMany({ factory: { $in: ids } }),
    MaterialAvailable.deleteMany({ ztt: users.ztt._id }),
    ZTTEntry.deleteMany({ ztt: users.ztt._id }),
    StockMovement.deleteMany({ $or: [{ ztt: users.ztt._id }, { factory: { $in: ids } }] }),
    AuditLog.deleteMany({ $or: [{ ztt: users.ztt._id }, { factory: { $in: ids } }, { user: { $in: ids } }] }),
    Notification.deleteMany({ user: { $in: ids } }),
    User.deleteMany({ $or: [{ _id: { $in: ids } }, { 'factoryInfo.site': users.factory._id }] }),
  ]);
  await mongoose.disconnect();
});

test('1. l’usine déclare ses matières recherchées et repère les lots correspondants', async () => {
  const bad = await call('factory', 'PUT', '/factory/module/wanted', { wanted: [{ name: 'PET', category: 'plastique', minQty: 500, maxQty: 100 }] });
  assert.equal(bad.status, 400, 'minimum supérieur au maximum refusé');
  ok(await call('factory', 'PUT', '/factory/module/wanted', { wanted: [{ name: 'PET clair', category: 'plastique', subCategory: 'PET', minQty: 100, maxQty: 2000, frequency: 'Hebdomadaire', priceProposed: 1400 }] }), 'matières recherchées');
  const lots = ok(await call('factory', 'GET', '/factory/module/ztt-materials?material=plastique'), 'consultation');
  const lot = lots.find((l) => l._id === String(state.lot._id));
  assert.ok(lot?.matchesWanted, 'le lot PET de 400 kg correspond au besoin');
});

test('2. la demande est liée à la matière et à la ZTT ; la ZTT propose une autre quantité', async () => {
  const request = ok(await call('factory', 'POST', `/factory/module/lots/${state.lot._id}/request`, { quantity: 400, priceProposed: 1400, note: 'Pour granulés' }), 'demande');
  assert.equal(request.status, 'envoyée');
  assert.equal(String(request.ztt._id ?? request.ztt), String(users.ztt._id));
  state.request = request._id;
  const pickupTooEarly = await call('factory', 'POST', `/factory/module/requests/${state.request}/actions`, { action: 'pickup', plannedAt: new Date().toISOString(), transport: 'camion', driver: 'X' });
  assert.equal(pickupTooEarly.status, 400, 'pas d’enlèvement avant l’acceptation');
  ok(await call('ztt', 'POST', `/ztt/module/requests/${state.lot._id}/actions`, { action: 'propose', quantity: 300, reason: 'Le reste est promis' }), 'proposition ZTT');
  const synced = await SupplyRequest.findById(state.request).lean();
  assert.equal(synced.status, 'partiellement_acceptée');
  assert.equal(synced.quantityAccepted, 300);
  assert.equal(synced.quantityRequested, 400, 'la quantité demandée reste distincte');
});

test('3. une réservation n’est pas un stock : rien n’entre en stock avant la réception', async () => {
  const stock = ok(await call('factory', 'GET', '/factory/module/stock'), 'stock');
  assert.equal(stock.lots.length, 0);
});

test('4. l’usine planifie l’enlèvement et obtient un bon de récupération', async () => {
  const planned = ok(await call('factory', 'POST', `/factory/module/requests/${state.request}/actions`, { action: 'pickup', plannedAt: new Date(Date.now() + 86400000).toISOString(), transport: 'tricycle', driver: 'Mamadou', vehicle: 'TR-22' }), 'enlèvement');
  assert.ok(planned.pickup.slipRef.startsWith('BR-'));
  ok(await call('ztt', 'POST', `/ztt/module/requests/${state.lot._id}/actions`, { action: 'ready' }), 'lot prêt');
  ok(await call('ztt', 'POST', `/ztt/module/requests/${state.lot._id}/actions`, { action: 'exit', weight: 298, pickedBy: 'Mamadou' }), 'sortie');
  const synced = await SupplyRequest.findById(state.request).lean();
  assert.equal(synced.status, 'récupérée');
  assert.equal(synced.reception.shippedQty, 298);
});

test('5. la réception contrôlée garde les quantités annoncée, expédiée et reçue séparément', async () => {
  const noNote = await call('factory', 'POST', `/factory/module/requests/${state.request}/reception`, { receivedQty: 290, decision: 'acceptée_réserve' });
  assert.equal(noNote.status, 400, 'une réserve exige une description');
  const received = ok(await call('factory', 'POST', `/factory/module/requests/${state.request}/reception`, { receivedQty: 290, decision: 'acceptée_réserve', checks: { humidity: false }, note: 'Matière humide', location: 'Hangar 1' }), 'réception');
  assert.equal(received.status, 'clôturée');
  assert.equal(received.quantityAccepted, 300);
  assert.equal(received.reception.shippedQty, 298);
  assert.equal(received.reception.receivedQty, 290);
  const lot = await RawMaterialLot.findOne({ factory: users.factory._id }).lean();
  assert.equal(lot.available, 290);
  assert.equal(String(lot.sourceZtt), String(users.ztt._id), 'la ZTT d’origine est tracée');
  state.rawLot = String(lot._id);
  const zttLot = await MaterialAvailable.findById(state.lot._id).lean();
  assert.equal(zttLot.status, 'récupéré');
});

test('6. une correction de stock exige un motif', async () => {
  assert.equal((await call('factory', 'POST', `/factory/module/raw-lots/${state.rawLot}/actions`, { action: 'correct', quantity: 280 })).status, 400);
  const corrected = ok(await call('factory', 'POST', `/factory/module/raw-lots/${state.rawLot}/actions`, { action: 'correct', quantity: 280, reason: 'Pesée de contrôle' }), 'correction');
  assert.equal(corrected.available, 280);
});

test('7. un ordre de production réserve les matières, puis enregistre consommation, rebuts et rendement', async () => {
  const product = ok(await call('factory', 'POST', '/factory/module/products', { name: 'Seau test', category: 'accessoire', unit: 'pièce', weightKg: 0.8, price: 35000 }), 'produit');
  state.product = product._id;
  const tooBig = ok(await call('factory', 'POST', '/factory/module/orders', { productId: product._id, quantityPlanned: 300, materials: [{ lot: state.rawLot, plannedQty: 500 }] }), 'ordre trop gros');
  assert.equal((await call('factory', 'POST', `/factory/module/orders/${tooBig._id}/actions`, { action: 'plan' })).status, 400, 'stock insuffisant refusé');
  ok(await call('factory', 'POST', `/factory/module/orders/${tooBig._id}/actions`, { action: 'cancel', reason: 'Erreur de saisie' }), 'annulation');

  const order = ok(await call('factory', 'POST', '/factory/module/orders', { productId: product._id, quantityPlanned: 250, materials: [{ lot: state.rawLot, plannedQty: 250 }], machine: 'Extrudeuse 1' }), 'ordre');
  state.order = order._id;
  ok(await call('factory', 'POST', `/factory/module/orders/${order._id}/actions`, { action: 'plan' }), 'planification');
  const lot = await RawMaterialLot.findById(state.rawLot).lean();
  assert.equal(lot.available, 30);
  assert.equal(lot.reserved, 250);
  ok(await call('factory', 'POST', `/factory/module/orders/${order._id}/actions`, { action: 'start' }), 'démarrage');
  assert.equal((await call('factory', 'POST', `/factory/module/orders/${order._id}/actions`, { action: 'suspend' })).status, 400, 'motif de suspension obligatoire');
  ok(await call('factory', 'POST', `/factory/module/orders/${order._id}/actions`, { action: 'suspend', reason: 'Coupure d’électricité' }), 'suspension');
  ok(await call('factory', 'POST', `/factory/module/orders/${order._id}/actions`, { action: 'resume' }), 'reprise');
  const finished = ok(await call('factory', 'POST', `/factory/module/orders/${order._id}/actions`, { action: 'finish', consumptions: [{ lot: state.rawLot, qty: 240 }], produced: 270, rejected: 10, lost: 5 }), 'fin');
  assert.equal(finished.status, 'terminée');
  assert.equal(finished.yieldPercent, 90, '270 × 0,8 kg pour 240 kg consommés');
  const after = await RawMaterialLot.findById(state.rawLot).lean();
  assert.equal(after.reserved, 0);
  assert.equal(after.consumed, 240);
  assert.equal(after.available, 40, 'la réservation non consommée revient au stock');
});

test('8. seuls les produits validés par la qualité sont vendables et publiables', async () => {
  let product = (await call('factory', 'GET', '/factory/module/products')).data.find((p) => p._id === state.product);
  assert.equal(product.stock, 0);
  assert.equal(product.pendingQc, 270);
  assert.equal((await call('factory', 'PUT', `/factory/module/products/${state.product}`, { isPublished: true })).status, 400, 'pas de publication sans stock validé');
  assert.equal((await call('factory', 'POST', `/factory/module/orders/${state.order}/actions`, { action: 'qc', validatedQty: 200, defectiveQty: 10 })).status, 400, 'le total doit égaler la production');
  ok(await call('factory', 'POST', `/factory/module/orders/${state.order}/actions`, { action: 'qc', validatedQty: 260, defectiveQty: 10, note: 'Bords irréguliers' }), 'contrôle qualité');
  product = (await call('factory', 'GET', '/factory/module/products')).data.find((p) => p._id === state.product);
  assert.equal(product.stock, 260);
  assert.equal(product.status, 'disponible');
  assert.equal((await call('factory', 'PUT', `/factory/module/products/${state.product}`, { isPublished: true })).status, 400, 'une photo est exigée pour l’annonce');
  await FactoryProduct.updateOne({ _id: state.product }, { $set: { images: ['https://res.cloudinary.com/demo/image/upload/sample.jpg'] } });
  ok(await call('factory', 'PUT', `/factory/module/products/${state.product}`, { isPublished: true, stock: 99999 }), 'demande de publication');
  const saved = await FactoryProduct.findById(state.product).lean();
  assert.equal(saved.stock, 260, 'le stock ne se modifie pas à la main');
  assert.equal(saved.listing.status, 'en_attente', 'l’annonce attend la validation de CoVaDeS');
  assert.equal(saved.isPublished, false);
});

test('9. les permissions suivent les profils et les données restent isolées', async () => {
  const operatorPhone = phone();
  ok(await call('factory', 'POST', '/factory/module/users', { name: 'Opérateur Test', phone: operatorPhone, password: PASSWORD, profile: 'operateur' }), 'agent');
  tokens.operator = (await call(null, 'POST', '/auth/login', { phone: operatorPhone, password: PASSWORD })).data.token;
  assert.equal((await call('operator', 'POST', `/factory/module/raw-lots/${state.rawLot}/actions`, { action: 'correct', quantity: 1, reason: 'test' })).status, 403, 'un opérateur ne corrige pas le stock');
  assert.equal((await call('operator', 'POST', `/factory/module/orders/${state.order}/actions`, { action: 'qc', validatedQty: 1, defectiveQty: 0 })).status, 403, 'un opérateur ne valide pas la qualité');
  assert.equal((await call('operator', 'GET', '/factory/module/stock')).status, 200, 'l’opérateur consulte le stock de son usine');
  assert.equal((await call('other', 'GET', '/factory/module/stock')).data.lots.length, 0, 'une autre usine ne voit pas ce stock');
  assert.equal((await call('other', 'POST', `/factory/module/orders/${state.order}/actions`, { action: 'start' })).status, 404);
});

test('10. le tableau de bord reflète l’activité', async () => {
  const overview = ok(await call('factory', 'GET', '/factory/module/overview'), 'tableau de bord');
  assert.equal(overview.supply.receivedMonthKg, 290);
  assert.equal(overview.production.producedMonth, 270);
  assert.equal(overview.products.published, 0, 'pas encore validée par CoVaDeS');
  assert.equal(overview.products.pendingReview, 1);
});
