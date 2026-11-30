// Commerce : commandes de la marketplace, paiements saisis à la main, validation des annonces par CoVaDeS.
// Règles :
//  - une commande concerne une seule usine ; les prix sont figés à la commande, recalculés côté serveur ;
//  - le stock vendable n'est retiré qu'à la confirmation par l'usine (réservation), compté comme vendu à la remise ;
//  - un paiement Orange Money / MTN est déclaré avec sa référence, puis confirmé par l'usine qui a reçu les fonds ;
//  - une même référence de transaction ne peut servir qu'une fois.
const mongoose = require('mongoose');
const Order = require('../models/Order.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const User = require('../models/User.model');
const AuditLog = require('../models/AuditLog.model');
const { createNotification } = require('../utils/notifications');
const { httpError } = require('../utils/httpError');
const { orgIdOf } = require('../utils/orgAccounts');
const crypto = require('crypto');
const { sendNotification, sendOTP } = require('../utils/sms');
const { generateOTP, hashOTP, getOTPExpiry, verifyOTP, MAX_ATTEMPTS: OTP_MAX_ATTEMPTS } = require('../utils/otp');

const { PAYMENT_METHODS } = Order;
const MAX_ITEMS = 20;
const MAX_OPEN_ORDERS = 5;
const MAX_QUANTITY = 100000;
const OPEN = ['en_attente', 'confirmée', 'prête', 'expédiée'];
const RESERVED = ['confirmée', 'prête', 'expédiée'];
const METHOD_LABELS = { cash: 'espèces', orange_money: 'Orange Money', mtn_momo: 'MTN Mobile Money', virement: 'virement' };

const ORDER_POPULATE = [
  { path: 'factory', select: 'name phone factoryInfo.factoryName factoryInfo.address factoryInfo.pickupAddress factoryInfo.phone factoryInfo.orangeMoney factoryInfo.mtnMomo location.commune' },
  { path: 'items.product', select: 'images unit' }
];

function assertId(id, label) {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, `${label} introuvable.`);
}

function historyEntry(req, side, data) {
  return { by: req.user._id, byName: req.user.name, side, at: new Date(), ...data };
}

function remaining(order) {
  return Math.max(0, order.total - (order.paid || 0));
}

function refreshPayment(order) {
  order.paid = order.payments.filter((p) => p.state === 'confirmé').reduce((s, p) => s + p.amount, 0);
  order.paymentStatus = order.paid <= 0 ? 'non_payée' : order.paid >= order.total ? 'payée' : 'partielle';
}

async function notifyFactory(order, title, message) {
  await createNotification(order.factory._id ?? order.factory, 'order_update', title, message, { type: 'order', id: order._id }, 'high', '/usine/commandes');
}

async function notifyBuyer(order, title, message) {
  if (order.buyer) await createNotification(order.buyer, 'order_update', title, message, { type: 'order', id: order._id }, 'medium', '/mon-compte/commandes');
  else if (order.buyerPhone) await sendNotification(order.buyerPhone, `CoVaDeS · ${title} : ${message}`).catch(() => {});
}

async function factoryAudit(req, order, action, data = {}) {
  await AuditLog.create({ factory: req.factory.id, user: req.user._id, userName: req.user.name, action, entityType: 'order', entityId: order._id, entityLabel: order.ref, ...data });
}

/* ---------- Stock : réservation, libération, vente ---------- */

async function reserveStock(order) {
  const done = [];
  for (const item of order.items) {
    const res = await FactoryProduct.updateOne({ _id: item.product, stock: { $gte: item.quantity } }, { $inc: { stock: -item.quantity, reserved: item.quantity } });
    if (!res.modifiedCount) {
      await Promise.all(done.map((d) => FactoryProduct.updateOne({ _id: d.product }, { $inc: { stock: d.quantity, reserved: -d.quantity } })));
      throw httpError(409, `Stock insuffisant pour « ${item.name} » : confirmez une quantité disponible ou refusez la commande.`, 'STOCK_INSUFFICIENT');
    }
    done.push(item);
  }
  order.stockReserved = true;
}

async function releaseStock(order) {
  if (!order.stockReserved) return;
  await Promise.all(order.items.map((i) => FactoryProduct.updateOne({ _id: i.product }, { $inc: { stock: i.quantity, reserved: -i.quantity } })));
  order.stockReserved = false;
}

async function recordSale(order) {
  await Promise.all(order.items.map((i) => FactoryProduct.updateOne({ _id: i.product }, { $inc: { reserved: -i.quantity, 'sales.totalSold': i.quantity, 'sales.totalRevenue': i.total } })));
  order.stockReserved = false;
}

/* ---------- Acheteur ---------- */

// L'acheteur est un compte (actor._id) ou un invité (achat express sans compte)
function actorEntry(actor, side, data) {
  return { by: actor._id ?? undefined, byName: actor.name, side, at: new Date(), ...data };
}

// Vérifie le panier et prépare la commande : prix et stock du serveur, une seule usine
async function prepareOrder(body, { phone, ownOrgId }) {
  const lines = Array.isArray(body.items) ? body.items : [];
  if (!lines.length) throw httpError(400, 'Votre panier est vide.');
  if (lines.length > MAX_ITEMS) throw httpError(400, `${MAX_ITEMS} produits au plus par commande.`);
  const quantities = new Map();
  for (const line of lines) {
    assertId(line.productId, 'Produit');
    const qty = Number(line.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QUANTITY) throw httpError(400, 'Quantité invalide.');
    quantities.set(String(line.productId), (quantities.get(String(line.productId)) || 0) + qty);
  }

  const products = await FactoryProduct.find({ _id: { $in: [...quantities.keys()] } }).lean();
  if (products.length !== quantities.size) throw httpError(400, 'Un produit de votre panier n’existe plus.');
  const factories = new Set(products.map((p) => String(p.factory)));
  if (factories.size > 1) throw httpError(400, 'Une commande ne concerne qu’une seule usine.');
  const factoryId = [...factories][0];
  if (ownOrgId && String(ownOrgId) === factoryId) throw httpError(400, 'Vous ne pouvez pas commander vos propres produits.');

  const items = products.map((p) => {
    const quantity = quantities.get(String(p._id));
    if (!p.isPublished || p.listing?.status !== 'publiée' || p.isAvailable === false) throw httpError(400, `« ${p.name} » n’est plus en vente.`, 'PRODUCT_UNAVAILABLE');
    if (!(p.stock >= quantity)) throw httpError(409, `Il ne reste que ${p.stock} ${p.unit || 'pièce'}(s) de « ${p.name} ».`, 'STOCK_INSUFFICIENT');
    return { product: p._id, name: p.name, ref: p.ref, unit: p.unit || 'pièce', unitPrice: p.price, quantity, total: p.price * quantity };
  });

  const paymentChoice = body.paymentChoice ?? 'cash';
  if (!['orange_money', 'mtn_momo', 'cash'].includes(paymentChoice)) throw httpError(400, 'Choisissez Orange Money, MTN Mobile Money ou espèces.');

  const f = body.fulfilment ?? {};
  const mode = f.mode === 'livraison' ? 'livraison' : f.mode === 'retrait' ? 'retrait' : null;
  if (!mode) throw httpError(400, 'Choisissez le retrait à l’usine ou la livraison.');
  if (mode === 'livraison' && (!String(f.address ?? '').trim() || !String(f.commune ?? '').trim())) throw httpError(400, 'Indiquez l’adresse et la commune de livraison.');
  if (!/^\+224\d{9}$/.test(phone)) throw httpError(400, 'Indiquez un numéro de téléphone au format +224.');

  const factory = await User.findOne({ _id: factoryId, role: 'factory', isActive: true }).select('_id').lean();
  if (!factory) throw httpError(400, 'Cette usine ne vend plus sur la marketplace.');

  const subtotal = items.reduce((s, i) => s + i.total, 0);
  return {
    factory: factory._id,
    paymentChoice,
    items,
    subtotal,
    total: subtotal,
    fulfilment: {
      mode,
      phone,
      notes: String(f.notes ?? '').trim().slice(0, 500) || undefined,
      ...(mode === 'livraison' ? { address: f.address.trim(), commune: f.commune.trim(), quartier: f.quartier?.trim(), landmark: f.landmark?.trim() } : {})
    }
  };
}

exports.placeOrder = async (req, body = {}) => {
  const phone = String(body.fulfilment?.phone || req.user.phone || '').trim();
  const data = await prepareOrder(body, { phone, ownOrgId: orgIdOf(req.user) });
  const open = await Order.countDocuments({ buyer: req.user._id, status: 'en_attente' });
  if (open >= MAX_OPEN_ORDERS) throw httpError(429, `Vous avez déjà ${open} commandes en attente de confirmation.`, 'TOO_MANY_OPEN_ORDERS');
  const order = await Order.create({
    ...data,
    buyer: req.user._id,
    buyerName: req.user.name,
    buyerPhone: phone,
    history: [actorEntry(req.user, 'acheteur', { status: 'en_attente', action: 'Commande passée' })]
  });
  await notifyFactory(order, 'Nouvelle commande', `${order.ref} : ${data.items.length} produit(s), ${data.subtotal.toLocaleString('fr-FR')} GNF. Confirmez la disponibilité.`);
  return exports.getOrder(req, order._id);
};

// Un compte retrouve aussi les commandes passées sans compte avec son numéro (vérifié à l'inscription)
exports.listMyOrders = async (req) => {
  if (req.user.isPhoneVerified && req.user.phone) {
    await Order.updateMany({ guest: true, buyer: null, buyerPhone: req.user.phone }, { $set: { buyer: req.user._id } });
  }
  return Order.find({ buyer: req.user._id }).populate(ORDER_POPULATE).sort({ createdAt: -1 }).limit(200).lean();
};

// Lisible par l'acheteur, par l'usine vendeuse (tous ses agents) et par l'administration
exports.getOrder = async (req, id) => {
  assertId(id, 'Commande');
  const order = await Order.findById(id).populate(ORDER_POPULATE).lean();
  const isBuyer = order && order.buyer && String(order.buyer) === String(req.user._id);
  const isSeller = order && req.user.role === 'factory' && String(orgIdOf(req.user)) === String(order.factory._id);
  if (!order || !(isBuyer || isSeller || req.user.role === 'admin')) throw httpError(404, 'Commande introuvable.');
  return order;
};

async function ownOrder(req, id) {
  assertId(id, 'Commande');
  const order = await Order.findOne({ _id: id, buyer: req.user._id });
  if (!order) throw httpError(404, 'Commande introuvable.');
  return order;
}

async function cancelByBuyer(order, actor, reason) {
  if (order.status !== 'en_attente') throw httpError(400, 'La commande est déjà confirmée : contactez l’usine pour l’annuler.');
  order.status = 'annulée';
  order.statusReason = String(reason ?? '').trim() || 'Annulée par l’acheteur';
  order.history.push(actorEntry(actor, 'acheteur', { status: 'annulée', action: 'Commande annulée', detail: order.statusReason }));
  await order.save();
  await notifyFactory(order, 'Commande annulée', `${order.ref} a été annulée par l’acheteur.`);
}

exports.buyerCancel = async (req, id, body = {}) => {
  const order = await ownOrder(req, id);
  await cancelByBuyer(order, req.user, body.reason);
  return exports.getOrder(req, order._id);
};

exports.assertReferenceUnused = assertReferenceUnused;
async function assertReferenceUnused(method, reference) {
  if (method === 'cash') return;
  const FactoryInvoice = require('../models/FactoryInvoice.model');
  // Une référence de transaction ne sert qu'une fois, qu'elle soit saisie sur une commande ou sur une facture
  const used = (await Order.exists({ payments: { $elemMatch: { method, reference, state: { $ne: 'rejeté' } } } }))
    || (await FactoryInvoice.exists({ payments: { $elemMatch: { method, reference, state: 'encaissé' } } }));
  if (used) throw httpError(409, 'Cette référence de transaction a déjà été utilisée.', 'PAYMENT_REFERENCE_USED');
}

function checkPaymentInput(order, { method, amount, reference }, { requireReference }) {
  if (!PAYMENT_METHODS.includes(method)) throw httpError(400, 'Moyen de paiement inconnu.');
  const value = Number(amount);
  if (!Number.isInteger(value) || value < 1) throw httpError(400, 'Montant invalide.');
  const pending = order.payments.filter((p) => p.state === 'déclaré').reduce((s, p) => s + p.amount, 0);
  if (value > remaining(order) - (requireReference ? pending : 0)) throw httpError(400, `Le montant dépasse le reste à payer (${remaining(order).toLocaleString('fr-FR')} GNF).`);
  const ref = String(reference ?? '').trim();
  if (requireReference && method !== 'cash' && ref.length < 4) throw httpError(400, 'Indiquez la référence de la transaction reçue par SMS.');
  return { value, ref };
}

async function declareByBuyer(order, actor, body) {
  if (![...RESERVED, 'livrée'].includes(order.status)) throw httpError(400, 'Payez une fois la commande confirmée par l’usine.');
  if (body.method === 'cash') throw httpError(400, 'Un paiement en espèces est enregistré par l’usine à la remise.');
  if (order.payments.filter((p) => p.state === 'déclaré').length >= 3) throw httpError(429, 'Trois paiements attendent déjà la vérification de l’usine.');
  const { value, ref } = checkPaymentInput(order, body, { requireReference: true });
  await assertReferenceUnused(body.method, ref);
  order.payments.push({ method: body.method, amount: value, reference: ref, source: 'acheteur', state: 'déclaré', by: actor._id ?? undefined, byName: actor.name });
  order.history.push(actorEntry(actor, 'acheteur', { status: order.status, action: 'Paiement déclaré', detail: `${value.toLocaleString('fr-FR')} GNF · ${METHOD_LABELS[body.method]} · réf. ${ref}` }));
  await order.save();
  await notifyFactory(order, 'Paiement à vérifier', `${order.ref} : ${value.toLocaleString('fr-FR')} GNF par ${METHOD_LABELS[body.method]} (réf. ${ref}). Vérifiez la réception des fonds.`);
}

exports.buyerDeclarePayment = async (req, id, body = {}) => {
  const order = await ownOrder(req, id);
  await declareByBuyer(order, req.user, body);
  return exports.getOrder(req, order._id);
};

/* ---------- Achat express, sans compte ---------- */

const MAX_GUEST_OPEN_ORDERS = 3;
const hashToken = (token) => crypto.createHash('sha256').update(`${token}:${process.env.JWT_SECRET}`).digest('hex');
const newToken = () => crypto.randomBytes(24).toString('base64url');

function guestView(order) {
  const { accessTokenHash, clientKey, recovery, ...rest } = order;
  return rest;
}

async function guestOrderDoc(ref, token, select = '') {
  if (!ref || !token) throw httpError(404, 'Commande introuvable.');
  const order = await Order.findOne({ ref: String(ref).toUpperCase(), guest: true, accessTokenHash: hashToken(String(token)) }).select(select);
  if (!order) throw httpError(404, 'Commande introuvable ou lien de suivi expiré.');
  return order;
}

async function guestOrderView(id) {
  return guestView(await Order.findById(id).populate(ORDER_POPULATE).lean());
}

exports.placeGuestOrder = async (body = {}) => {
  const name = String(body.buyer?.name ?? '').trim();
  const phone = String(body.buyer?.phone ?? '').replace(/[\s.-]/g, '');
  if (name.length < 2 || name.length > 80) throw httpError(400, 'Indiquez votre nom.');
  const clientKey = /^[A-Za-z0-9_\-:.]{8,100}$/.test(String(body.clientKey ?? '')) ? String(body.clientKey) : null;

  // Envoi répété (réseau coupé) : on renvoie la même commande avec un nouveau lien de suivi
  if (clientKey) {
    const existing = await Order.findOne({ clientKey, guest: true }).select('+clientKey');
    if (existing) {
      if (existing.buyerPhone !== phone) throw httpError(409, 'Envoi déjà utilisé pour une autre commande.');
      const token = newToken();
      existing.accessTokenHash = hashToken(token);
      await existing.save();
      return { order: await guestOrderView(existing._id), token, replayed: true };
    }
  }

  const data = await prepareOrder(body, { phone });
  const open = await Order.countDocuments({ guest: true, buyerPhone: phone, status: 'en_attente' });
  if (open >= MAX_GUEST_OPEN_ORDERS) throw httpError(429, `Ce numéro a déjà ${open} commandes en attente : attendez la confirmation de l’usine.`, 'TOO_MANY_OPEN_ORDERS');

  const token = newToken();
  const guest = { name };
  const order = await Order.create({
    ...data,
    guest: true,
    buyerName: name,
    buyerPhone: phone,
    accessTokenHash: hashToken(token),
    ...(clientKey ? { clientKey } : {}),
    history: [actorEntry(guest, 'acheteur', { status: 'en_attente', action: 'Commande passée sans compte' })]
  });
  await notifyFactory(order, 'Nouvelle commande', `${order.ref} : ${data.items.length} produit(s), ${data.subtotal.toLocaleString('fr-FR')} GNF, paiement ${METHOD_LABELS[data.paymentChoice]} (client sans compte, ${phone}). Confirmez la disponibilité.`);
  await sendNotification(phone, `CoVaDeS : commande ${order.ref} reçue (${data.subtotal.toLocaleString('fr-FR')} GNF). L’usine va confirmer la disponibilité.`).catch(() => {});
  return { order: await guestOrderView(order._id), token };
};

exports.getGuestOrder = async (ref, token) => guestOrderView((await guestOrderDoc(ref, token))._id);

exports.guestCancel = async (ref, token, body = {}) => {
  const order = await guestOrderDoc(ref, token);
  await cancelByBuyer(order, { name: order.buyerName }, body.reason);
  return guestOrderView(order._id);
};

exports.guestDeclarePayment = async (ref, token, body = {}) => {
  const order = await guestOrderDoc(ref, token);
  await declareByBuyer(order, { name: order.buyerName }, body);
  return guestOrderView(order._id);
};

// Retrouver une commande depuis un autre appareil : un code est envoyé par SMS au numéro de la commande.
// La réponse est la même que la commande existe ou non, pour ne rien révéler.
exports.requestRecovery = async ({ ref, phone } = {}) => {
  const cleanPhone = String(phone ?? '').replace(/[\s.-]/g, '');
  const order = await Order.findOne({ ref: String(ref ?? '').trim().toUpperCase(), guest: true, buyerPhone: cleanPhone });
  if (order) {
    const code = generateOTP();
    order.set({ 'recovery.codeHash': hashOTP(code), 'recovery.expiresAt': getOTPExpiry(10), 'recovery.attempts': 0 });
    await order.save();
    await sendOTP(cleanPhone, code);
  }
  return { sent: true };
};

exports.verifyRecovery = async ({ ref, phone, code } = {}) => {
  const cleanPhone = String(phone ?? '').replace(/[\s.-]/g, '');
  const order = await Order.findOne({ ref: String(ref ?? '').trim().toUpperCase(), guest: true, buyerPhone: cleanPhone }).select('+recovery.codeHash +recovery.expiresAt +recovery.attempts');
  if (!order?.recovery?.codeHash) throw httpError(400, 'Code incorrect ou expiré.');
  if ((order.recovery.attempts ?? 0) >= OTP_MAX_ATTEMPTS) throw httpError(429, 'Trop d’essais : demandez un nouveau code.');
  if (!verifyOTP(code, order.recovery.codeHash, order.recovery.expiresAt)) {
    order.set('recovery.attempts', (order.recovery.attempts ?? 0) + 1);
    await order.save();
    throw httpError(400, 'Code incorrect ou expiré.');
  }
  const token = newToken();
  order.accessTokenHash = hashToken(token);
  order.set({ 'recovery.codeHash': undefined, 'recovery.expiresAt': undefined, 'recovery.attempts': 0 });
  await order.save();
  return { order: await guestOrderView(order._id), token };
};

/* ---------- Usine ---------- */

exports.listFactoryOrders = async (req) => {
  const filter = { factory: req.factory.id };
  if (req.query.status) filter.status = { $in: String(req.query.status).split(',') };
  return Order.find(filter).populate(ORDER_POPULATE).sort({ createdAt: -1 }).limit(500).lean();
};

async function factoryOrder(req, id) {
  assertId(id, 'Commande');
  const order = await Order.findOne({ _id: id, factory: req.factory.id });
  if (!order) throw httpError(404, 'Commande introuvable.');
  return order;
}

const FLOW = { confirm: ['en_attente'], refuse: ['en_attente'], ready: ['confirmée'], ship: ['prête'], deliver: ['prête', 'expédiée'], cancel: RESERVED };

exports.factoryOrderAction = async (req, id, body = {}) => {
  const order = await factoryOrder(req, id);
  const { action } = body;
  if (!FLOW[action]) throw httpError(400, 'Action inconnue.');
  if (!FLOW[action].includes(order.status)) throw httpError(400, 'Cette action n’est pas possible à cette étape de la commande.');
  const reason = String(body.reason ?? '').trim();
  const before = order.status;
  let detail;

  switch (action) {
    case 'confirm': {
      if (order.fulfilment.mode === 'livraison') {
        const fee = Number(body.deliveryFee ?? 0);
        if (!Number.isInteger(fee) || fee < 0) throw httpError(400, 'Frais de livraison invalides.');
        order.deliveryFee = fee;
        order.total = order.subtotal + fee;
      }
      if (body.plannedAt) order.fulfilment.plannedAt = new Date(body.plannedAt);
      await reserveStock(order);
      order.status = 'confirmée';
      detail = order.deliveryFee ? `Frais de livraison : ${order.deliveryFee.toLocaleString('fr-FR')} GNF` : undefined;
      await notifyBuyer(order, 'Commande confirmée', `${order.ref} est confirmée. Total : ${order.total.toLocaleString('fr-FR')} GNF${order.paymentChoice === 'cash' ? ', à régler en espèces à la remise.' : ` à payer par ${METHOD_LABELS[order.paymentChoice]}, puis indiquez la référence de la transaction dans le suivi de commande.`}`);
      break;
    }
    case 'refuse':
      if (reason.length < 3) throw httpError(400, 'Indiquez le motif du refus.');
      order.status = 'refusée';
      await notifyBuyer(order, 'Commande refusée', `${order.ref} : ${reason}`);
      break;
    case 'ready':
      order.status = 'prête';
      if (body.plannedAt) order.fulfilment.plannedAt = new Date(body.plannedAt);
      await notifyBuyer(order, order.fulfilment.mode === 'retrait' ? 'Commande prête à retirer' : 'Commande prête', `${order.ref} est prête${order.fulfilment.mode === 'retrait' ? ' : vous pouvez venir la retirer à l’usine.' : ' pour la livraison.'}`);
      break;
    case 'ship':
      if (order.fulfilment.mode !== 'livraison') throw httpError(400, 'Cette commande est à retirer à l’usine.');
      order.status = 'expédiée';
      await notifyBuyer(order, 'Commande en livraison', `${order.ref} est en route.`);
      break;
    case 'deliver':
      await recordSale(order);
      order.status = 'livrée';
      await notifyBuyer(order, 'Commande remise', `${order.ref} vous a été remise. Merci pour votre achat de produits recyclés !`);
      break;
    case 'cancel':
      if (reason.length < 3) throw httpError(400, 'Indiquez le motif de l’annulation.');
      if (order.payments.some((p) => p.state === 'confirmé')) throw httpError(400, 'Un paiement a été confirmé : remboursez l’acheteur avant d’annuler (à enregistrer hors plateforme pour l’instant).');
      await releaseStock(order);
      order.status = 'annulée';
      await notifyBuyer(order, 'Commande annulée par l’usine', `${order.ref} : ${reason}`);
      break;
    default:
      break;
  }

  if (reason) order.statusReason = reason;
  order.history.push(historyEntry(req, 'usine', { status: order.status, action: { confirm: 'Commande confirmée', refuse: 'Commande refusée', ready: 'Commande prête', ship: 'Commande expédiée', deliver: 'Commande remise', cancel: 'Commande annulée' }[action], detail: reason || detail }));
  await order.save();
  await factoryAudit(req, order, `sale.${action}`, { before: { status: before }, after: { status: order.status }, reason: reason || undefined });
  return exports.getOrder(req, order._id);
};

exports.factoryPayment = async (req, id, body = {}) => {
  const order = await factoryOrder(req, id);
  if (!req.factory.permissions.includes('payments.manage') && body.action !== 'record') throw httpError(403, 'Votre profil ne permet pas de vérifier les paiements.');
  if (['refusée', 'annulée', 'en_attente'].includes(order.status)) throw httpError(400, 'Aucun paiement à cette étape de la commande.');

  if (body.action === 'record') {
    const { value, ref } = checkPaymentInput(order, body, { requireReference: false });
    if (body.method !== 'cash' && ref) await assertReferenceUnused(body.method, ref);
    order.payments.push({ method: body.method, amount: value, reference: ref || undefined, source: 'usine', state: 'confirmé', note: body.note, by: req.user._id, byName: req.user.name, checkedAt: new Date(), checkedBy: req.user.name });
    order.history.push(historyEntry(req, 'usine', { status: order.status, action: 'Paiement encaissé', detail: `${value.toLocaleString('fr-FR')} GNF · ${METHOD_LABELS[body.method]}${ref ? ` · réf. ${ref}` : ''}` }));
  } else if (['confirm', 'reject'].includes(body.action)) {
    const payment = order.payments.id(body.paymentId);
    if (!payment || payment.state !== 'déclaré') throw httpError(404, 'Paiement à vérifier introuvable.');
    if (body.action === 'confirm') {
      if (payment.amount > remaining(order)) throw httpError(400, 'Ce paiement dépasse le reste à payer.');
      payment.state = 'confirmé';
    } else {
      const reason = String(body.reason ?? '').trim();
      if (reason.length < 3) throw httpError(400, 'Indiquez pourquoi le paiement est rejeté.');
      payment.state = 'rejeté';
      payment.rejectReason = reason;
    }
    payment.checkedAt = new Date();
    payment.checkedBy = req.user.name;
    order.history.push(historyEntry(req, 'usine', { status: order.status, action: body.action === 'confirm' ? 'Paiement confirmé' : 'Paiement rejeté', detail: `${payment.amount.toLocaleString('fr-FR')} GNF · réf. ${payment.reference}${payment.rejectReason ? ` · ${payment.rejectReason}` : ''}` }));
    await notifyBuyer(order, body.action === 'confirm' ? 'Paiement reçu' : 'Paiement non reçu', `${order.ref} : ${payment.amount.toLocaleString('fr-FR')} GNF ${body.action === 'confirm' ? 'confirmés par l’usine.' : `non reconnus (${payment.rejectReason}).`}`);
  } else {
    throw httpError(400, 'Action inconnue.');
  }

  refreshPayment(order);
  await order.save();
  await factoryAudit(req, order, `payment.${body.action}`, { after: { paid: order.paid, paymentStatus: order.paymentStatus } });
  return exports.getOrder(req, order._id);
};

/* ---------- Administration : validation des annonces et supervision ---------- */

exports.listListings = async (query = {}) => {
  const status = query.status || 'en_attente';
  const filter = status === 'toutes' ? { 'listing.status': { $ne: 'brouillon' } } : { 'listing.status': status };
  return FactoryProduct.find(filter)
    .populate('factory', 'name phone factoryInfo.factoryName factoryInfo.commune location.commune accountStatus')
    .sort({ 'listing.submittedAt': 1, updatedAt: -1 })
    .limit(300)
    .lean();
};

exports.decideListing = async (req, id, body = {}) => {
  assertId(id, 'Annonce');
  const product = await FactoryProduct.findById(id);
  if (!product) throw httpError(404, 'Annonce introuvable.');
  const { decision } = body;
  const reason = String(body.reason ?? '').trim();
  const current = product.listing?.status;
  if (decision === 'approve') {
    if (!['en_attente', 'suspendue', 'refusée'].includes(current)) throw httpError(400, 'Cette annonce n’attend pas de validation.');
    product.set({ 'listing.status': 'publiée', 'listing.reason': undefined, 'listing.decidedAt': new Date(), 'listing.decidedBy': req.user.name });
    product.isPublished = true;
    product.publishedDate = new Date();
  } else if (['refuse', 'suspend'].includes(decision)) {
    if (reason.length < 3) throw httpError(400, 'Le motif est obligatoire : il est transmis à l’usine.');
    if (decision === 'refuse' && current !== 'en_attente') throw httpError(400, 'Seule une annonce en attente peut être refusée.');
    if (decision === 'suspend' && current !== 'publiée') throw httpError(400, 'Seule une annonce publiée peut être suspendue.');
    product.set({ 'listing.status': decision === 'refuse' ? 'refusée' : 'suspendue', 'listing.reason': reason, 'listing.decidedAt': new Date(), 'listing.decidedBy': req.user.name });
    product.isPublished = false;
  } else {
    throw httpError(400, 'Décision inconnue.');
  }
  await product.save();
  await AuditLog.create({ factory: product.factory, user: req.user._id, userName: req.user.name, action: `listing.${decision}`, entityType: 'product', entityId: product._id, entityLabel: product.name, before: { status: current }, after: { status: product.listing.status }, reason: reason || undefined });
  const titles = { approve: 'Annonce publiée', refuse: 'Annonce refusée', suspend: 'Annonce suspendue' };
  await createNotification(product.factory, 'listing_review', titles[decision], `${product.name}${decision === 'approve' ? ' est visible sur la marketplace.' : ` : ${reason}`}`, { type: 'product', id: product._id }, decision === 'approve' ? 'medium' : 'high', '/usine/produits');
  return FactoryProduct.findById(product._id).populate('factory', 'name phone factoryInfo.factoryName factoryInfo.commune location.commune accountStatus').lean();
};

exports.listAllOrders = async (query = {}) => {
  const filter = {};
  if (query.status) filter.status = { $in: String(query.status).split(',') };
  return Order.find(filter).populate(ORDER_POPULATE).sort({ createdAt: -1 }).limit(500).lean();
};

exports.OPEN_STATUSES = OPEN;
