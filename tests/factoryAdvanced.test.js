// Tests du module Usine, priorité 2 : clients et fournisseurs, devis et factures, paiements, machines,
// personnel, hygiène-sécurité. Usine isolée. Lancer le serveur, puis : npm run test:factory2 (base _demo uniquement)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const FactoryClient = require('../models/FactoryClient.model');
const FactorySupplier = require('../models/FactorySupplier.model');
const FactoryQuote = require('../models/FactoryQuote.model');
const FactoryInvoice = require('../models/FactoryInvoice.model');
const FactoryCounter = require('../models/FactoryCounter.model');
const FactoryMachine = require('../models/FactoryMachine.model');
const FactoryWorker = require('../models/FactoryWorker.model');
const FactoryIncident = require('../models/FactoryIncident.model');
const ProductionOrder = require('../models/ProductionOrder.model');
const SupplyRequest = require('../models/SupplyRequest.model');
const Order = require('../models/Order.model');
const AuditLog = require('../models/AuditLog.model');
const Notification = require('../models/Notification.model');

const BASE = process.env.TEST_API_URL || 'http://localhost:5000/api';
const PASSWORD = 'UsineAvance2026';
const phone = () => `+22464${String(Math.floor(1000000 + Math.random() * 8999999))}`;
const users = {};
const tokens = {};
const state = {};
const year = new Date().getFullYear();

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

const stockOf = async () => FactoryProduct.findById(state.product._id).lean();

before(async () => {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) throw new Error('Ces tests ne tournent que sur la base de démonstration (_demo).');
  await mongoose.connect(uri);
  const base = { password: PASSWORD, isPhoneVerified: true, accountStatus: 'active', location: { type: 'Point', coordinates: [-13.6, 9.6], commune: 'Matoto' } };
  users.factory = await User.create({ ...base, name: 'Usine Avancée Test', phone: phone(), role: 'factory', factoryInfo: { factoryName: 'Usine Avancée Test' } });
  const agent = (name, profile) => User.create({ ...base, name, phone: phone(), role: 'factory', factoryInfo: { site: users.factory._id, profile, factoryName: 'Usine Avancée Test' } });
  users.commercial = await agent('Commercial Test', 'resp_commercial');
  users.accountant = await agent('Comptable Test', 'comptable');
  users.operator = await agent('Opérateur Test', 'operateur');
  users.technician = await agent('Technicien Test', 'technicien');
  users.production = await agent('Resp Production Test', 'resp_production');
  users.ztt = await User.create({ ...base, name: 'ZTT Fournisseur Test', phone: phone(), role: 'ztt', zttInfo: { centerName: 'ZTT Fournisseur Test' } });
  state.product = await FactoryProduct.create({ factory: users.factory._id, name: 'Seau recyclé 10 L', price: 25000, stock: 50, category: 'emballage', unit: 'pièce' });
  for (const key of Object.keys(users)) tokens[key] = (await call(null, 'POST', '/auth/login', { phone: users[key].phone, password: PASSWORD })).data?.token;
});

after(async () => {
  const factory = users.factory?._id;
  const ids = Object.values(users).map((u) => u?._id).filter(Boolean);
  await Promise.all([
    ...[FactoryProduct, FactoryClient, FactorySupplier, FactoryQuote, FactoryInvoice, FactoryCounter, FactoryMachine, FactoryWorker, FactoryIncident, ProductionOrder, SupplyRequest, Order].map((M) => M.deleteMany({ factory })),
    AuditLog.deleteMany({ factory }),
    Notification.deleteMany({ user: { $in: ids } }),
    User.deleteMany({ _id: { $in: ids } }),
  ]);
  await mongoose.disconnect();
});

test('1. clients : droits, coordonnées obligatoires, pas de doublon', async () => {
  assert.equal((await call('operator', 'GET', '/factory/module/clients')).status, 403, 'un opérateur ne voit pas les clients');
  assert.equal((await call('accountant', 'POST', '/factory/module/clients', { name: 'X' })).status, 403, 'le comptable ne crée pas de client');
  assert.equal((await call('commercial', 'POST', '/factory/module/clients', { name: 'BTP Kaloum' })).status, 400, 'téléphone ou e-mail obligatoire');
  state.client = ok(await call('commercial', 'POST', '/factory/module/clients', { name: 'BTP Kaloum', kind: 'entreprise', phone: '+224621000111', commune: 'Kaloum' }), 'client');
  assert.equal((await call('commercial', 'POST', '/factory/module/clients', { name: 'btp kaloum', phone: '+224621000999' })).status, 409, 'doublon de nom');
  state.client2 = ok(await call('commercial', 'POST', '/factory/module/clients', { name: 'Quincaillerie Madina', kind: 'commerçant', phone: '+224621000222' }), 'second client');
});

test('2. devis : prix figés, envoi, acceptation, facturation qui réserve le stock', async () => {
  const draft = ok(await call('commercial', 'POST', '/factory/module/quotes', { client: state.client._id, items: [{ product: String(state.product._id), quantity: 10 }, { product: String(state.product._id), quantity: 2, unitPrice: 20000 }], discount: 10000, deliveryFee: 15000 }), 'devis');
  assert.equal(draft.number, `DEV-${year}-0001`, 'numérotation continue');
  assert.deepEqual([draft.subtotal, draft.total], [290000, 295000]);
  assert.equal((await call('commercial', 'POST', '/factory/module/quotes', { client: state.client._id, items: [{ product: String(state.product._id), quantity: 1 }], discount: 999999 })).status, 400, 'remise supérieure au montant');
  await FactoryProduct.updateOne({ _id: state.product._id }, { price: 30000 });
  assert.equal((await call('commercial', 'POST', `/factory/module/quotes/${draft._id}/actions`, { action: 'accept' })).status, 400, 'accepter un brouillon est impossible');
  ok(await call('commercial', 'POST', `/factory/module/quotes/${draft._id}/actions`, { action: 'send' }), 'envoi');
  assert.equal((await call('commercial', 'PUT', `/factory/module/quotes/${draft._id}`, { discount: 0 })).status, 400, 'un devis envoyé ne se modifie plus');
  ok(await call('commercial', 'POST', `/factory/module/quotes/${draft._id}/actions`, { action: 'accept' }), 'acceptation');
  const invoiced = ok(await call('commercial', 'POST', `/factory/module/quotes/${draft._id}/actions`, { action: 'invoice', dueDays: 15 }), 'facturation');
  assert.equal(invoiced.status, 'facturé');
  assert.equal(invoiced.invoice.number, `FAC-${year}-0001`);
  const product = await stockOf();
  assert.deepEqual([product.stock, product.reserved], [38, 12], 'stock vendable réservé');
  const invoice = await FactoryInvoice.findById(invoiced.invoice._id).lean();
  assert.equal(invoice.total, 295000, 'prix du devis conservés malgré la hausse du tarif');
  state.invoice = invoice;

  assert.equal((await call('commercial', 'POST', '/factory/module/invoices', { client: state.client2._id, items: [{ product: String(state.product._id), quantity: 100 }] })).status, 409, 'stock insuffisant');
  assert.equal((await stockOf()).stock, 38, 'aucune réservation partielle');
});

test('3. paiements : référence obligatoire et unique, droits du comptable, annulation motivée, remise', async () => {
  const path = `/factory/module/invoices/${state.invoice._id}/actions`;
  assert.equal((await call('commercial', 'POST', path, { action: 'pay', method: 'cash', amount: 1000 })).status, 403, 'le commercial n’encaisse pas');
  assert.equal((await call('accountant', 'POST', path, { action: 'pay', method: 'orange_money', amount: 100000 })).status, 400, 'référence Orange Money obligatoire');
  assert.equal((await call('accountant', 'POST', path, { action: 'pay', method: 'cash', amount: 999999 })).status, 400, 'pas plus que le reste à payer');
  const partial = ok(await call('accountant', 'POST', path, { action: 'pay', method: 'orange_money', amount: 100000, reference: 'OM-TEST-7781' }), 'acompte');
  assert.deepEqual([partial.status, partial.paid, partial.remaining], ['partielle', 100000, 195000]);

  const second = ok(await call('commercial', 'POST', '/factory/module/invoices', { client: state.client2._id, items: [{ product: String(state.product._id), quantity: 3 }], dueDays: 0 }), 'facture directe');
  assert.equal(second.number, `FAC-${year}-0002`);
  assert.equal((await call('accountant', 'POST', `/factory/module/invoices/${second._id}/actions`, { action: 'pay', method: 'orange_money', amount: 1000, reference: 'OM-TEST-7781' })).status, 409, 'référence déjà utilisée');

  assert.equal((await call('commercial', 'POST', path, { action: 'cancel', reason: 'Erreur de client' })).status, 400, 'facture payée en partie non annulable');
  const paymentId = partial.payments[0]._id;
  assert.equal((await call('accountant', 'POST', path, { action: 'cancelPayment', paymentId })).status, 400, 'motif obligatoire');
  const reverted = ok(await call('accountant', 'POST', path, { action: 'cancelPayment', paymentId, reason: 'Transaction annulée par l’opérateur' }), 'annulation du paiement');
  assert.deepEqual([reverted.status, reverted.paid, reverted.payments[0].state], ['émise', 0, 'annulé'], 'paiement conservé mais annulé');

  const paid = ok(await call('accountant', 'POST', path, { action: 'pay', method: 'virement', amount: 295000, reference: 'VIR-001' }), 'solde');
  assert.equal(paid.status, 'payée');
  ok(await call('commercial', 'POST', path, { action: 'deliver' }), 'remise');
  const product = await stockOf();
  assert.deepEqual([product.stock, product.reserved, product.sales.totalSold], [35, 3, 12], 'stock sorti à la remise');
  assert.equal((await call('commercial', 'POST', path, { action: 'deliver' })).status, 400, 'pas de double remise');

  ok(await call('commercial', 'POST', `/factory/module/invoices/${second._id}/actions`, { action: 'cancel', reason: 'Commande abandonnée par le client' }), 'annulation');
  assert.deepEqual([(await stockOf()).stock, (await stockOf()).reserved], [38, 0], 'stock libéré');

  const list = ok(await call('accountant', 'GET', '/factory/module/invoices'), 'liste');
  assert.equal(list.summary.invoiced, 295000, 'facture annulée exclue');
  assert.equal(list.summary.collected, 295000);
});

test('4. facture d’une commande de la marketplace : une seule, paiements suivis sur la commande', async () => {
  const order = await Order.create({ factory: users.factory._id, buyerName: 'Mariam Bah', buyerPhone: '+224628000000', items: [{ product: state.product._id, name: 'Seau recyclé 10 L', unitPrice: 25000, quantity: 2, total: 50000 }], subtotal: 50000, total: 50000, fulfilment: { mode: 'retrait' }, status: 'confirmée', paid: 20000, paymentStatus: 'partielle' });
  const list = ok(await call('commercial', 'GET', '/factory/module/invoices'), 'liste');
  assert.ok(list.billableOrders.some((o) => o._id === String(order._id)), 'commande proposée à la facturation');
  const inv = ok(await call('commercial', 'POST', '/factory/module/invoices', { order: String(order._id) }), 'facture de commande');
  assert.deepEqual([inv.clientName, inv.total, inv.paid, inv.status], ['Mariam Bah', 50000, 20000, 'partielle']);
  assert.equal((await call('commercial', 'POST', '/factory/module/invoices', { order: String(order._id) })).status, 409, 'une seule facture par commande');
  assert.equal((await call('accountant', 'POST', `/factory/module/invoices/${inv._id}/actions`, { action: 'pay', method: 'cash', amount: 1000 })).status, 400, 'paiement géré sur la commande');
  assert.equal((await stockOf()).stock, 38, 'aucun effet sur le stock');
});

test('5. machines : panne motivée, production bloquée, remise en service', async () => {
  assert.equal((await call('operator', 'POST', '/factory/module/machines', { name: 'Broyeur 1', kind: 'broyeur' })).status, 403, 'un opérateur ne déclare pas de machine');
  const machine = ok(await call('technician', 'POST', '/factory/module/machines', { name: 'Broyeur 1', kind: 'broyeur', capacity: '300 kg/h' }), 'machine');
  assert.equal((await call('technician', 'POST', '/factory/module/machines', { name: 'broyeur 1', kind: 'broyeur' })).status, 409, 'nom unique');
  assert.equal((await call('technician', 'PUT', `/factory/module/machines/${machine._id}`, { status: 'en_panne' })).status, 400, 'motif obligatoire');
  const order = await ProductionOrder.create({ factory: users.factory._id, product: state.product._id, quantityPlanned: 20, materials: [], machine: 'Broyeur 1', status: 'planifiée' });
  const broken = ok(await call('technician', 'POST', `/factory/module/machines/${machine._id}/logs`, { kind: 'panne', note: 'Couteaux cassés', downtimeHours: 6 }), 'panne');
  assert.equal(broken.status, 'en_panne');
  assert.ok(await Notification.exists({ user: users.production._id, title: /^Panne : Broyeur 1/ }), 'le responsable de production est prévenu');
  const blocked = await call('production', 'POST', `/factory/module/orders/${order._id}/actions`, { action: 'start' });
  assert.equal(blocked.status, 409, 'production bloquée sur une machine en panne');
  assert.match(blocked.message, /en panne/);
  ok(await call('technician', 'POST', `/factory/module/machines/${machine._id}/logs`, { kind: 'réparation', note: 'Couteaux remplacés', cost: 1200000, backInService: true }), 'réparation');
  ok(await call('production', 'POST', `/factory/module/orders/${order._id}/actions`, { action: 'start' }), 'démarrage');
  const [listed] = ok(await call('operator', 'GET', '/factory/module/machines'), 'liste');
  assert.deepEqual([listed.status, listed.stats.downtimeHours, listed.stats.cost, listed.stats.running], ['en_service', 6, 1200000, 1]);
  state.machine = listed;
});

test('6. personnel et hygiène-sécurité : pointage, déclaration par un opérateur, clôture motivée', async () => {
  const worker = ok(await call('production', 'POST', '/factory/module/workers', { name: 'Kadiatou Sow', role: 'conducteur_machine', team: 'Matin', machines: [state.machine._id], training: 'Conduite du broyeur', ppe: 'Gants' }), 'agent');
  assert.equal(worker.machines[0].name, 'Broyeur 1');
  assert.equal((await call('operator', 'POST', '/factory/module/workers', { name: 'X Y' })).status, 403, 'un opérateur ne gère pas le personnel');
  const tomorrow = new Date(Date.now() + 2 * 24 * 3600 * 1000).toISOString();
  assert.equal((await call('production', 'POST', '/factory/module/workers/attendance', { date: tomorrow, entries: [{ worker: worker._id, status: 'présent' }] })).status, 400, 'pas de pointage à l’avance');
  ok(await call('production', 'POST', '/factory/module/workers/attendance', { entries: [{ worker: worker._id, status: 'retard' }] }), 'pointage');
  const [again] = ok(await call('production', 'POST', '/factory/module/workers/attendance', { entries: [{ worker: worker._id, status: 'présent' }] }), 'correction du pointage');
  assert.equal(again.attendance.length, 1, 'un seul pointage par jour');

  const incident = ok(await call('operator', 'POST', '/factory/module/incidents', { type: 'blessure', description: 'Coupure à la main en dégageant le broyeur.', machine: state.machine._id, workers: [worker._id] }), 'déclaration');
  assert.equal(incident.severity, 'élevée', 'blessure grave par défaut');
  assert.match(incident.ref, /^HSU-/);
  assert.ok(await Notification.exists({ user: users.production._id, title: /^Incident grave/ }), 'les responsables sont alertés');
  const danger = ok(await call('operator', 'POST', '/factory/module/incidents', { type: 'machine_dangereuse', description: 'Carter de protection absent.', machine: state.machine._id }), 'machine dangereuse');
  assert.equal((await FactoryMachine.findById(state.machine._id)).status, 'en_panne', 'machine dangereuse arrêtée d’office');
  assert.equal((await call('operator', 'PUT', `/factory/module/incidents/${danger._id}`, { status: 'clos' })).status, 403, 'un opérateur ne clôt pas');
  assert.equal((await call('production', 'PUT', `/factory/module/incidents/${danger._id}`, { status: 'clos' })).status, 400, 'résolution obligatoire');
  const closed = ok(await call('production', 'PUT', `/factory/module/incidents/${danger._id}`, { status: 'clos', resolution: 'Carter remis et consigne affichée.' }), 'clôture');
  assert.equal(closed.status, 'clos');
});

test('7. fournisseurs : ZTT suivies depuis les réceptions, fournisseurs déclarés', async () => {
  await SupplyRequest.create([
    { factory: users.factory._id, ztt: users.ztt._id, lot: new mongoose.Types.ObjectId(), material: 'plastique', quantityRequested: 500, status: 'clôturée', reception: { shippedQty: 500, receivedQty: 480, decision: 'acceptée', at: new Date() } },
    { factory: users.factory._id, ztt: users.ztt._id, lot: new mongoose.Types.ObjectId(), material: 'plastique', quantityRequested: 200, status: 'clôturée', reception: { shippedQty: 200, receivedQty: 200, decision: 'refusée', at: new Date() } },
  ]);
  assert.equal((await call('commercial', 'POST', '/factory/module/suppliers', { name: 'SOGEL Pièces' })).status, 403, 'le commercial ne gère pas les fournisseurs');
  assert.equal((await call('factory', 'POST', '/factory/module/suppliers', { name: 'SOGEL Pièces', rating: 6 })).status, 400, 'note de 1 à 5');
  ok(await call('factory', 'POST', '/factory/module/suppliers', { name: 'SOGEL Pièces', kind: 'pièces_détachées', supplies: 'Couteaux de broyeur', rating: 4 }), 'fournisseur');
  const { ztts, suppliers } = ok(await call('commercial', 'GET', '/factory/module/suppliers'), 'liste');
  assert.equal(suppliers.length, 1);
  assert.deepEqual([ztts[0].name, ztts[0].receivedKg, ztts[0].gapKg, ztts[0].conformity], ['ZTT Fournisseur Test', 680, 20, 50]);
});
