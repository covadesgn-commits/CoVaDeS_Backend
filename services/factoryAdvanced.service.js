// Module Usine, priorité 2 : clients et fournisseurs, devis et factures (ventes directes et commandes de la
// marketplace), machines et maintenance, personnel et présences, hygiène-sécurité.
// Règles : données isolées par usine ; montants en GNF entiers ; numérotation continue des devis et factures ;
// une vente directe réserve le stock vendable à l'émission de la facture et le sort à la livraison ;
// un paiement n'est jamais effacé (annulation motivée) ; une référence Mobile Money ne sert qu'une fois.
const mongoose = require('mongoose');
const FactoryClient = require('../models/FactoryClient.model');
const FactorySupplier = require('../models/FactorySupplier.model');
const FactoryQuote = require('../models/FactoryQuote.model');
const FactoryInvoice = require('../models/FactoryInvoice.model');
const FactoryMachine = require('../models/FactoryMachine.model');
const FactoryWorker = require('../models/FactoryWorker.model');
const FactoryIncident = require('../models/FactoryIncident.model');
const { nextNumber } = require('../models/FactoryCounter.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const ProductionOrder = require('../models/ProductionOrder.model');
const SupplyRequest = require('../models/SupplyRequest.model');
const Order = require('../models/Order.model');
const User = require('../models/User.model');
const AuditLog = require('../models/AuditLog.model');
const { permissionsFor } = require('../config/factoryPermissions');
const { httpError } = require('../utils/httpError');
const { createNotification } = require('../utils/notifications');
const { assertReferenceUnused } = require('./commerce.service');

const DAY = 24 * 3600 * 1000;
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const entry = (req, action, detail) => ({ action, detail, byName: req.user.name, at: new Date() });
const gnf = (n) => `${Number(n).toLocaleString('fr-FR')} GNF`;

function assertId(id, label) {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, `${label} introuvable.`);
}

async function own(Model, req, id, label) {
  assertId(id, label);
  const doc = await Model.findOne({ _id: id, factory: req.factory.id });
  if (!doc) throw httpError(404, `${label} introuvable.`);
  return doc;
}

async function audit(req, data) {
  await AuditLog.create({ factory: req.factory.id, user: req.user._id, userName: req.user.name, ...data });
}

function amount(value, label, { min = 0 } = {}) {
  if (value === undefined || value === null || value === '') return 0;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min) throw httpError(400, `${label} invalide (montant entier en GNF).`);
  return n;
}

// Compte principal et agents de l'usine qui ont la permission utile
async function notifyFactory(req, permission, title, message, url, priority = 'high') {
  const agents = await User.find({ role: 'factory', isActive: true, $or: [{ _id: req.factory.id }, { 'factoryInfo.site': req.factory.id }] }).select('_id factoryInfo');
  await Promise.all(agents.filter((u) => permissionsFor(u).includes(permission)).map((u) => createNotification(u._id, 'system_alert', title, message, null, priority, url)));
}

/* =====================================================================
 * Clients
 * ===================================================================== */

const CLIENT_FIELDS = ['name', 'contactName', 'phone', 'email', 'address', 'commune', 'taxId', 'notes'];

exports.listClients = async (req) => {
  const [clients, invoices, quotes] = await Promise.all([
    FactoryClient.find({ factory: req.factory.id }).sort({ isActive: -1, name: 1 }).lean(),
    FactoryInvoice.find({ factory: req.factory.id, client: { $ne: null }, status: { $ne: 'annulée' } }).select('client total paid dueDate status').lean(),
    FactoryQuote.find({ factory: req.factory.id }).select('client status').lean()
  ]);
  const now = new Date();
  return clients.map((c) => {
    const own = invoices.filter((i) => String(i.client) === String(c._id));
    return {
      ...c,
      stats: {
        invoices: own.length,
        invoiced: own.reduce((s, i) => s + i.total, 0),
        outstanding: own.reduce((s, i) => s + (i.total - i.paid), 0),
        overdue: own.filter((i) => i.status !== 'payée' && new Date(i.dueDate) < now).length,
        openQuotes: quotes.filter((q) => String(q.client) === String(c._id) && ['brouillon', 'envoyé', 'accepté'].includes(q.status)).length
      }
    };
  });
};

exports.saveClient = async (req, id, body = {}) => {
  const client = id ? await own(FactoryClient, req, id, 'Client') : new FactoryClient({ factory: req.factory.id });
  const before = id ? client.toObject() : null;
  CLIENT_FIELDS.forEach((f) => body[f] !== undefined && (client[f] = str(body[f], f === 'notes' ? 1000 : 160) || undefined));
  if (body.kind !== undefined) {
    if (!FactoryClient.KINDS.includes(body.kind)) throw httpError(400, 'Type de client inconnu.');
    client.kind = body.kind;
  }
  if (body.isActive !== undefined) client.isActive = Boolean(body.isActive);
  if (!client.name || client.name.length < 2) throw httpError(400, 'Le nom du client est obligatoire.');
  if (!client.phone && !client.email) throw httpError(400, 'Indiquez au moins un téléphone ou un e-mail pour joindre le client.');
  const duplicate = await FactoryClient.findOne({ factory: req.factory.id, _id: { $ne: client._id }, $or: [client.phone ? { phone: client.phone } : null, { name: new RegExp(`^${client.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }].filter(Boolean) });
  if (duplicate) throw httpError(409, `Ce client existe déjà : ${duplicate.name}.`);
  await client.save();
  await audit(req, { action: id ? 'client.update' : 'client.create', entityType: 'client', entityId: client._id, entityLabel: client.name, before: before ? { name: before.name, phone: before.phone, isActive: before.isActive } : undefined, after: { name: client.name, phone: client.phone, isActive: client.isActive } });
  return client.toObject();
};

/* =====================================================================
 * Fournisseurs : ZTT (à partir des approvisionnements) et autres fournisseurs déclarés
 * ===================================================================== */

exports.listSuppliers = async (req) => {
  const [suppliers, requests] = await Promise.all([
    FactorySupplier.find({ factory: req.factory.id }).sort({ isActive: -1, name: 1 }).lean(),
    SupplyRequest.find({ factory: req.factory.id }).populate('ztt', 'name phone zttInfo.centerName location.commune').select('ztt status reception quantityRequested quantityAccepted createdAt').lean()
  ]);
  const byZtt = new Map();
  requests.forEach((r) => {
    if (!r.ztt) return;
    const key = String(r.ztt._id);
    const s = byZtt.get(key) ?? { _id: r.ztt._id, name: r.ztt.zttInfo?.centerName || r.ztt.name, phone: r.ztt.phone, commune: r.ztt.location?.commune, requests: 0, refused: 0, received: 0, receivedKg: 0, gapKg: 0, rejected: 0, lastDelivery: null };
    s.requests += 1;
    if (r.status === 'refusée') s.refused += 1;
    if (r.reception?.at) {
      s.received += 1;
      s.receivedKg += r.reception.receivedQty || 0;
      if (r.reception.shippedQty) s.gapKg += Math.max(0, r.reception.shippedQty - (r.reception.receivedQty || 0));
      if (['refusée', 'quarantaine'].includes(r.reception.decision)) s.rejected += 1;
      if (!s.lastDelivery || new Date(r.reception.at) > new Date(s.lastDelivery)) s.lastDelivery = r.reception.at;
    }
    byZtt.set(key, s);
  });
  const ztts = [...byZtt.values()].map((s) => ({ ...s, conformity: s.received ? Math.round(((s.received - s.rejected) / s.received) * 100) : null })).sort((a, b) => b.receivedKg - a.receivedKg);
  return { ztts, suppliers };
};

exports.saveSupplier = async (req, id, body = {}) => {
  const supplier = id ? await own(FactorySupplier, req, id, 'Fournisseur') : new FactorySupplier({ factory: req.factory.id });
  ['name', 'contactName', 'phone', 'email', 'address', 'supplies', 'notes'].forEach((f) => body[f] !== undefined && (supplier[f] = str(body[f], f === 'notes' ? 1000 : 160) || undefined));
  if (body.kind !== undefined) {
    if (!FactorySupplier.KINDS.includes(body.kind)) throw httpError(400, 'Type de fournisseur inconnu.');
    supplier.kind = body.kind;
  }
  if (body.rating !== undefined) {
    const r = body.rating === null || body.rating === '' ? undefined : Number(body.rating);
    if (r !== undefined && !(Number.isInteger(r) && r >= 1 && r <= 5)) throw httpError(400, 'La note va de 1 à 5.');
    supplier.rating = r;
  }
  if (body.isActive !== undefined) supplier.isActive = Boolean(body.isActive);
  if (!supplier.name || supplier.name.length < 2) throw httpError(400, 'Le nom du fournisseur est obligatoire.');
  await supplier.save();
  await audit(req, { action: id ? 'supplier.update' : 'supplier.create', entityType: 'supplier', entityId: supplier._id, entityLabel: supplier.name, after: { kind: supplier.kind, rating: supplier.rating, isActive: supplier.isActive } });
  return supplier.toObject();
};

/* =====================================================================
 * Devis
 * ===================================================================== */

// Lignes vérifiées sur le serveur : produits de l'usine, quantités entières, prix figés
async function buildLines(req, items) {
  const lines = Array.isArray(items) ? items : [];
  if (!lines.length) throw httpError(400, 'Ajoutez au moins un produit.');
  const out = [];
  for (const line of lines) {
    assertId(line.product, 'Produit');
    const product = await FactoryProduct.findOne({ _id: line.product, factory: req.factory.id }).select('name unit price').lean();
    if (!product) throw httpError(400, 'Un produit n’appartient pas à votre usine.');
    const quantity = Number(line.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) throw httpError(400, `Quantité invalide pour « ${product.name} ».`);
    const unitPrice = line.unitPrice === undefined || line.unitPrice === '' ? product.price : amount(line.unitPrice, `Prix de « ${product.name} »`);
    out.push({ product: product._id, name: product.name, unit: product.unit || 'pièce', unitPrice, quantity, total: unitPrice * quantity });
  }
  return out;
}

function totals(items, body) {
  const subtotal = items.reduce((s, i) => s + i.total, 0);
  const discount = amount(body.discount, 'Remise');
  const deliveryFee = amount(body.deliveryFee, 'Frais de livraison');
  if (discount > subtotal) throw httpError(400, 'La remise dépasse le montant des produits.');
  return { subtotal, discount, deliveryFee, total: subtotal - discount + deliveryFee };
}

function presentQuote(q) {
  const quote = q.toObject ? q.toObject() : q;
  quote.expired = quote.status === 'envoyé' && new Date(quote.validUntil) < new Date(new Date().setHours(0, 0, 0, 0));
  return quote;
}

const QUOTE_POPULATE = [{ path: 'client', select: 'name phone email address' }, { path: 'invoice', select: 'number status' }];

exports.listQuotes = async (req) => {
  const list = await FactoryQuote.find({ factory: req.factory.id }).populate(QUOTE_POPULATE).sort({ createdAt: -1 }).limit(500);
  return list.map(presentQuote);
};

exports.saveQuote = async (req, id, body = {}) => {
  const quote = id ? await own(FactoryQuote, req, id, 'Devis') : null;
  if (quote && quote.status !== 'brouillon') throw httpError(400, 'Seul un devis en brouillon se modifie : établissez un nouveau devis.');
  const client = await own(FactoryClient, req, body.client ?? quote?.client, 'Client');
  if (!client.isActive) throw httpError(400, 'Ce client est désactivé.');
  const items = await buildLines(req, body.items ?? quote?.items);
  const sums = totals(items, { discount: body.discount ?? quote?.discount, deliveryFee: body.deliveryFee ?? quote?.deliveryFee });
  const validUntil = body.validUntil ? new Date(body.validUntil) : quote?.validUntil ?? new Date(Date.now() + 30 * DAY);
  if (Number.isNaN(validUntil.getTime()) || validUntil < new Date(new Date().setHours(0, 0, 0, 0))) throw httpError(400, 'La date de validité est déjà passée.');
  const data = { client: client._id, items, ...sums, validUntil, notes: body.notes !== undefined ? str(body.notes, 1000) || undefined : quote?.notes };
  let doc;
  if (quote) {
    Object.assign(quote, data);
    quote.history.push(entry(req, 'Modification', gnf(quote.total)));
    doc = await quote.save();
  } else {
    doc = await FactoryQuote.create({ factory: req.factory.id, number: await nextNumber(req.factory.id, 'DEV'), ...data, createdByName: req.user.name, history: [entry(req, 'Création', gnf(data.total))] });
  }
  await audit(req, { action: quote ? 'quote.update' : 'quote.create', entityType: 'quote', entityId: doc._id, entityLabel: doc.number, after: { client: client.name, total: doc.total } });
  return presentQuote(await doc.populate(QUOTE_POPULATE));
};

exports.quoteAction = async (req, id, body = {}) => {
  const quote = await own(FactoryQuote, req, id, 'Devis');
  const reason = str(body.reason, 500);
  const before = quote.status;
  let invoice = null;
  switch (body.action) {
    case 'send':
      if (quote.status !== 'brouillon') throw httpError(400, 'Ce devis a déjà été envoyé.');
      quote.status = 'envoyé';
      quote.history.push(entry(req, 'Envoyé au client'));
      break;
    case 'accept':
      if (quote.status !== 'envoyé') throw httpError(400, 'Seul un devis envoyé peut être accepté.');
      if (presentQuote(quote).expired) throw httpError(400, 'Ce devis a expiré : établissez un nouveau devis aux prix actuels.');
      quote.status = 'accepté';
      quote.history.push(entry(req, 'Accepté par le client', reason || undefined));
      break;
    case 'refuse':
      if (quote.status !== 'envoyé') throw httpError(400, 'Seul un devis envoyé peut être refusé.');
      if (reason.length < 3) throw httpError(400, 'Indiquez le motif du refus (prix, délai…).');
      quote.status = 'refusé';
      quote.statusReason = reason;
      quote.history.push(entry(req, 'Refusé par le client', reason));
      break;
    case 'cancel':
      if (!['brouillon', 'envoyé', 'accepté'].includes(quote.status)) throw httpError(400, 'Ce devis ne peut plus être annulé.');
      if (reason.length < 3) throw httpError(400, 'Indiquez le motif de l’annulation.');
      quote.status = 'annulé';
      quote.statusReason = reason;
      quote.history.push(entry(req, 'Annulé', reason));
      break;
    case 'invoice': {
      if (quote.status !== 'accepté') throw httpError(400, 'Seul un devis accepté peut être facturé.');
      const client = await FactoryClient.findById(quote.client).lean();
      invoice = await createDirectInvoice(req, { client, items: quote.items, sums: quote, dueDays: body.dueDays, quote: quote._id, notes: quote.notes });
      quote.status = 'facturé';
      quote.invoice = invoice._id;
      quote.history.push(entry(req, 'Facturé', invoice.number));
      break;
    }
    default:
      throw httpError(400, 'Action inconnue.');
  }
  await quote.save();
  await audit(req, { action: `quote.${body.action}`, entityType: 'quote', entityId: quote._id, entityLabel: quote.number, before: { status: before }, after: { status: quote.status }, reason: reason || undefined });
  return presentQuote(await quote.populate(QUOTE_POPULATE));
};

/* =====================================================================
 * Factures
 * ===================================================================== */

async function reserve(req, items) {
  const done = [];
  for (const item of items) {
    const res = await FactoryProduct.updateOne({ _id: item.product, factory: req.factory.id, stock: { $gte: item.quantity } }, { $inc: { stock: -item.quantity, reserved: item.quantity } });
    if (!res.modifiedCount) {
      await Promise.all(done.map((d) => FactoryProduct.updateOne({ _id: d.product }, { $inc: { stock: d.quantity, reserved: -d.quantity } })));
      throw httpError(409, `Stock vendable insuffisant pour « ${item.name} » : produisez ou faites valider la qualité avant de facturer.`, 'STOCK_INSUFFICIENT');
    }
    done.push(item);
  }
}

function dueDateFrom(dueDays) {
  const days = dueDays === undefined || dueDays === '' ? 30 : Number(dueDays);
  if (!Number.isInteger(days) || days < 0 || days > 180) throw httpError(400, 'Échéance invalide (0 à 180 jours).');
  return new Date(Date.now() + days * DAY);
}

async function createDirectInvoice(req, { client, items, sums, dueDays, quote = null, notes }) {
  await reserve(req, items);
  try {
    return await FactoryInvoice.create({
      factory: req.factory.id,
      number: await nextNumber(req.factory.id, 'FAC'),
      client: client._id,
      clientName: client.name,
      clientPhone: client.phone,
      quote,
      items,
      subtotal: sums.subtotal,
      discount: sums.discount,
      deliveryFee: sums.deliveryFee,
      total: sums.total,
      dueDate: dueDateFrom(dueDays),
      stockReserved: true,
      notes,
      history: [entry(req, 'Émission', `${gnf(sums.total)}${quote ? ' · depuis un devis' : ''}`)]
    });
  } catch (error) {
    await Promise.all(items.map((i) => FactoryProduct.updateOne({ _id: i.product }, { $inc: { stock: i.quantity, reserved: -i.quantity } })));
    throw error;
  }
}

// Une facture liée à une commande suit les paiements de la commande
function presentInvoice(doc) {
  const inv = doc.toObject ? doc.toObject() : doc;
  if (inv.order && typeof inv.order === 'object' && inv.order.paid !== undefined) {
    inv.paid = inv.order.paid;
    if (inv.status !== 'annulée') inv.status = inv.paid >= inv.total ? 'payée' : inv.paid > 0 ? 'partielle' : 'émise';
  }
  inv.remaining = Math.max(0, inv.total - inv.paid);
  inv.overdue = ['émise', 'partielle'].includes(inv.status) && new Date(inv.dueDate) < new Date();
  return inv;
}

const INVOICE_POPULATE = [{ path: 'client', select: 'name phone email address taxId' }, { path: 'quote', select: 'number' }, { path: 'order', select: 'ref status paid total paymentStatus' }];

exports.listInvoices = async (req) => {
  const list = await FactoryInvoice.find({ factory: req.factory.id }).populate(INVOICE_POPULATE).sort({ createdAt: -1 }).limit(1000);
  const invoices = list.map(presentInvoice);
  const live = invoices.filter((i) => i.status !== 'annulée');
  // Commandes de la marketplace qui peuvent encore être facturées
  const billed = new Set(invoices.filter((i) => i.order).map((i) => String(i.order._id)));
  const orders = await Order.find({ factory: req.factory.id, status: { $in: ['confirmée', 'prête', 'expédiée', 'livrée'] } }).select('ref buyerName total status createdAt').sort({ createdAt: -1 }).limit(200).lean();
  return {
    invoices,
    billableOrders: orders.filter((o) => !billed.has(String(o._id))),
    summary: {
      invoiced: live.reduce((s, i) => s + i.total, 0),
      collected: live.reduce((s, i) => s + i.paid, 0),
      outstanding: live.reduce((s, i) => s + i.remaining, 0),
      overdue: live.filter((i) => i.overdue).reduce((s, i) => s + i.remaining, 0),
      overdueCount: live.filter((i) => i.overdue).length
    }
  };
};

exports.createInvoice = async (req, body = {}) => {
  let invoice;
  if (body.order) {
    assertId(body.order, 'Commande');
    const order = await Order.findOne({ _id: body.order, factory: req.factory.id });
    if (!order) throw httpError(404, 'Commande introuvable.');
    if (!['confirmée', 'prête', 'expédiée', 'livrée'].includes(order.status)) throw httpError(400, 'Seule une commande confirmée peut être facturée.');
    if (await FactoryInvoice.exists({ order: order._id })) throw httpError(409, 'Cette commande a déjà sa facture.');
    invoice = await FactoryInvoice.create({
      factory: req.factory.id,
      number: await nextNumber(req.factory.id, 'FAC'),
      clientName: order.buyerName || 'Client marketplace',
      clientPhone: order.buyerPhone,
      order: order._id,
      items: order.items.map((i) => ({ product: i.product, name: i.name, unit: i.unit, unitPrice: i.unitPrice, quantity: i.quantity, total: i.total })),
      subtotal: order.subtotal,
      deliveryFee: order.deliveryFee,
      total: order.total,
      dueDate: dueDateFrom(body.dueDays ?? 0),
      history: [entry(req, 'Émission', `Commande ${order.ref} · ${gnf(order.total)}`)]
    });
  } else {
    const client = await own(FactoryClient, req, body.client, 'Client');
    if (!client.isActive) throw httpError(400, 'Ce client est désactivé.');
    const items = await buildLines(req, body.items);
    invoice = await createDirectInvoice(req, { client, items, sums: totals(items, body), dueDays: body.dueDays, notes: str(body.notes, 1000) || undefined });
  }
  await audit(req, { action: 'invoice.create', entityType: 'invoice', entityId: invoice._id, entityLabel: invoice.number, after: { client: invoice.clientName, total: invoice.total } });
  return presentInvoice(await invoice.populate(INVOICE_POPULATE));
};

function refreshPaid(invoice) {
  invoice.paid = invoice.payments.filter((p) => p.state === 'encaissé').reduce((s, p) => s + p.amount, 0);
  if (invoice.status !== 'annulée') invoice.status = invoice.paid >= invoice.total ? 'payée' : invoice.paid > 0 ? 'partielle' : 'émise';
}

exports.invoiceAction = async (req, id, body = {}) => {
  const invoice = await own(FactoryInvoice, req, id, 'Facture');
  const can = (p) => req.factory.permissions.includes(p);
  const reason = str(body.reason, 500);
  const before = { status: invoice.status, paid: invoice.paid };
  if (invoice.status === 'annulée') throw httpError(400, 'Cette facture est annulée.');
  if (invoice.order && ['pay', 'cancelPayment', 'deliver', 'cancel'].includes(body.action)) {
    const order = await Order.findById(invoice.order).select('ref').lean();
    throw httpError(400, `Cette facture suit la commande ${order?.ref ?? ''} : paiements et remise se gèrent dans Commandes.`);
  }
  switch (body.action) {
    case 'pay': {
      if (!can('payments.manage')) throw httpError(403, 'Votre profil ne permet pas d’encaisser.');
      if (!FactoryInvoice.METHODS.includes(body.method)) throw httpError(400, 'Moyen de paiement inconnu.');
      const value = amount(body.amount, 'Montant', { min: 1 });
      if (value > invoice.total - invoice.paid) throw httpError(400, `Le montant dépasse le reste à payer (${gnf(invoice.total - invoice.paid)}).`);
      const ref = str(body.reference, 60);
      if (['orange_money', 'mtn_momo'].includes(body.method) && ref.length < 4) throw httpError(400, 'Indiquez la référence de la transaction reçue par SMS.');
      if (body.method !== 'cash' && ref) await assertReferenceUnused(body.method, ref);
      invoice.payments.push({ method: body.method, amount: value, reference: ref || undefined, byName: req.user.name });
      refreshPaid(invoice);
      invoice.history.push(entry(req, 'Paiement encaissé', `${gnf(value)}${ref ? ` · réf. ${ref}` : ''}`));
      break;
    }
    case 'cancelPayment': {
      if (!can('payments.manage')) throw httpError(403, 'Votre profil ne permet pas d’annuler un paiement.');
      const payment = invoice.payments.id(body.paymentId);
      if (!payment || payment.state !== 'encaissé') throw httpError(404, 'Paiement introuvable.');
      if (reason.length < 3) throw httpError(400, 'Indiquez pourquoi ce paiement est annulé.');
      payment.state = 'annulé';
      payment.cancelReason = reason;
      refreshPaid(invoice);
      invoice.history.push(entry(req, 'Paiement annulé', `${gnf(payment.amount)} · ${reason}`));
      break;
    }
    case 'deliver':
      if (!can('invoices.manage')) throw httpError(403, 'Votre profil ne permet pas cette action.');
      if (invoice.deliveredAt) throw httpError(400, 'Marchandise déjà remise.');
      await Promise.all(invoice.items.map((i) => FactoryProduct.updateOne({ _id: i.product }, { $inc: { reserved: -i.quantity, 'sales.totalSold': i.quantity, 'sales.totalRevenue': i.total } })));
      invoice.stockReserved = false;
      invoice.deliveredAt = new Date();
      invoice.history.push(entry(req, 'Marchandise remise', reason || undefined));
      break;
    case 'cancel':
      if (!can('invoices.manage')) throw httpError(403, 'Votre profil ne permet pas cette action.');
      if (reason.length < 3) throw httpError(400, 'Indiquez le motif de l’annulation.');
      if (invoice.deliveredAt) throw httpError(400, 'La marchandise a été remise : une facture livrée ne s’annule pas.');
      if (invoice.payments.some((p) => p.state === 'encaissé')) throw httpError(400, 'Des paiements sont encaissés : annulez-les (remboursement) avant d’annuler la facture.');
      if (invoice.stockReserved) {
        await Promise.all(invoice.items.map((i) => FactoryProduct.updateOne({ _id: i.product }, { $inc: { stock: i.quantity, reserved: -i.quantity } })));
        invoice.stockReserved = false;
      }
      invoice.status = 'annulée';
      invoice.cancelReason = reason;
      invoice.history.push(entry(req, 'Annulation', reason));
      break;
    default:
      throw httpError(400, 'Action inconnue.');
  }
  await invoice.save();
  await audit(req, { action: `invoice.${body.action}`, entityType: 'invoice', entityId: invoice._id, entityLabel: invoice.number, before, after: { status: invoice.status, paid: invoice.paid }, reason: reason || undefined });
  return presentInvoice(await invoice.populate(INVOICE_POPULATE));
};

/* =====================================================================
 * Machines et maintenance
 * ===================================================================== */

exports.listMachines = async (req) => {
  const [machines, orders] = await Promise.all([
    FactoryMachine.find({ factory: req.factory.id }).sort({ name: 1 }).lean(),
    ProductionOrder.find({ factory: req.factory.id, machine: { $nin: [null, ''] } }).select('machine status produced').lean()
  ]);
  const soon = new Date(Date.now() + 3 * DAY);
  return machines.map((m) => {
    const runs = orders.filter((o) => String(o.machine).trim().toLowerCase() === m.name.toLowerCase());
    return {
      ...m,
      maintenanceDue: Boolean(m.nextMaintenance && new Date(m.nextMaintenance) <= soon),
      stats: {
        downtimeHours: m.logs.reduce((s, l) => s + (l.downtimeHours || 0), 0),
        cost: m.logs.reduce((s, l) => s + (l.cost || 0), 0),
        breakdowns: m.logs.filter((l) => l.kind === 'panne').length,
        orders: runs.length,
        running: runs.filter((o) => o.status === 'en_cours').length,
        produced: runs.reduce((s, o) => s + (o.produced || 0), 0)
      }
    };
  });
};

exports.saveMachine = async (req, id, body = {}) => {
  const machine = id ? await own(FactoryMachine, req, id, 'Machine') : new FactoryMachine({ factory: req.factory.id });
  ['name', 'code', 'capacity'].forEach((f) => body[f] !== undefined && (machine[f] = str(body[f], 80) || undefined));
  if (body.kind !== undefined) {
    if (!FactoryMachine.KINDS.includes(body.kind)) throw httpError(400, 'Type de machine inconnu.');
    machine.kind = body.kind;
  }
  if (body.nextMaintenance !== undefined) machine.nextMaintenance = body.nextMaintenance ? new Date(body.nextMaintenance) : undefined;
  if (body.status !== undefined) {
    if (!FactoryMachine.STATUSES.includes(body.status)) throw httpError(400, 'État inconnu.');
    if (body.status !== 'en_service' && str(body.reason).length < 3) throw httpError(400, 'Indiquez pourquoi la machine est indisponible.');
    machine.status = body.status;
    machine.statusReason = body.status === 'en_service' ? undefined : str(body.reason, 200);
  }
  if (!machine.name || !machine.kind) throw httpError(400, 'Nom et type sont obligatoires.');
  const escaped = machine.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (await FactoryMachine.exists({ factory: req.factory.id, _id: { $ne: machine._id }, name: new RegExp(`^${escaped}$`, 'i') })) throw httpError(409, 'Une machine porte déjà ce nom.');
  await machine.save();
  await audit(req, { action: id ? 'machine.update' : 'machine.create', entityType: 'machine', entityId: machine._id, entityLabel: machine.name, after: { status: machine.status, statusReason: machine.statusReason } });
  return machine.toObject();
};

exports.addMachineLog = async (req, id, body = {}) => {
  const machine = await own(FactoryMachine, req, id, 'Machine');
  if (!['entretien', 'réparation', 'panne', 'remise_en_service'].includes(body.kind)) throw httpError(400, 'Opération inconnue.');
  const note = str(body.note, 500);
  if (['panne', 'réparation'].includes(body.kind) && note.length < 3) throw httpError(400, body.kind === 'panne' ? 'Décrivez la panne.' : 'Décrivez la réparation.');
  const cost = body.cost === undefined || body.cost === '' ? undefined : amount(body.cost, 'Coût');
  const downtime = body.downtimeHours === undefined || body.downtimeHours === '' ? undefined : Number(body.downtimeHours);
  if (downtime !== undefined && !(downtime >= 0 && downtime <= 2000)) throw httpError(400, 'Temps d’arrêt invalide.');
  const date = body.date ? new Date(body.date) : new Date();
  if (date > new Date(Date.now() + 3600 * 1000)) throw httpError(400, 'Une intervention se saisit une fois faite.');
  machine.logs.push({ kind: body.kind, date, cost, downtimeHours: downtime, note: note || undefined, byName: req.user.name });
  if (body.kind === 'panne') Object.assign(machine, { status: 'en_panne', statusReason: note });
  if (body.kind === 'remise_en_service' || (['entretien', 'réparation'].includes(body.kind) && body.backInService)) Object.assign(machine, { status: 'en_service', statusReason: undefined });
  if (body.nextMaintenance) machine.nextMaintenance = new Date(body.nextMaintenance);
  await machine.save();
  await audit(req, { action: `machine.${body.kind}`, entityType: 'machine', entityId: machine._id, entityLabel: machine.name, after: { status: machine.status, cost } });
  if (body.kind === 'panne') {
    // Les productions en cours sur cette machine sont signalées au responsable de production
    const running = await ProductionOrder.countDocuments({ factory: req.factory.id, status: 'en_cours', machine: new RegExp(`^${machine.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
    await notifyFactory(req, 'production.manage', `Panne : ${machine.name}`, `${note}${running ? ` · ${running} production(s) en cours à suspendre` : ''}`, '/usine/machines', 'urgent');
  }
  return machine.toObject();
};

/* =====================================================================
 * Personnel
 * ===================================================================== */

exports.listWorkers = async (req) => FactoryWorker.find({ factory: req.factory.id }).populate('machines', 'name').sort({ isActive: -1, name: 1 }).lean();

exports.saveWorker = async (req, id, body = {}) => {
  const worker = id ? await own(FactoryWorker, req, id, 'Agent') : new FactoryWorker({ factory: req.factory.id });
  ['name', 'phone', 'team', 'shift'].forEach((f) => body[f] !== undefined && (worker[f] = str(body[f], 80) || undefined));
  if (body.role !== undefined) {
    if (!FactoryWorker.ROLES.includes(body.role)) throw httpError(400, 'Poste inconnu.');
    worker.role = body.role;
  }
  if (body.machines !== undefined) {
    const ids = [].concat(body.machines ?? []).filter(Boolean);
    ids.forEach((m) => assertId(m, 'Machine'));
    if ((await FactoryMachine.countDocuments({ _id: { $in: ids }, factory: req.factory.id })) !== new Set(ids.map(String)).size) throw httpError(400, 'Machine inconnue.');
    worker.machines = ids;
  }
  if (body.isActive !== undefined) worker.isActive = Boolean(body.isActive);
  if (body.training) worker.trainings.push({ title: str(body.training, 120) });
  if (body.ppe) worker.ppe.push({ item: str(body.ppe, 60) });
  if (!worker.name || worker.name.length < 2) throw httpError(400, 'Le nom est obligatoire.');
  await worker.save();
  await audit(req, { action: id ? 'worker.update' : 'worker.create', entityType: 'worker', entityId: worker._id, entityLabel: worker.name, after: { role: worker.role, training: body.training, ppe: body.ppe, isActive: worker.isActive } });
  return (await worker.populate('machines', 'name')).toObject();
};

// Pointage du jour : un statut par agent, modifiable dans la journée, jamais dans le futur
exports.recordAttendance = async (req, body = {}) => {
  const date = body.date ? new Date(body.date) : new Date();
  date.setHours(0, 0, 0, 0);
  if (date > new Date()) throw httpError(400, 'Le pointage ne se fait pas à l’avance.');
  const entries = [].concat(body.entries ?? []);
  if (!entries.length) throw httpError(400, 'Aucun pointage.');
  for (const e of entries) {
    if (!['présent', 'absent', 'retard', 'congé'].includes(e.status)) throw httpError(400, 'Statut de présence inconnu.');
    const worker = await own(FactoryWorker, req, e.worker, 'Agent');
    if (!worker.isActive) throw httpError(400, `${worker.name} n’est plus actif.`);
    worker.attendance = worker.attendance.filter((a) => new Date(a.date).getTime() !== date.getTime());
    worker.attendance.push({ date, status: e.status, byName: req.user.name });
    await worker.save();
  }
  return exports.listWorkers(req);
};

/* =====================================================================
 * Hygiène, sécurité, environnement
 * ===================================================================== */

exports.listIncidents = async (req) => FactoryIncident.find({ factory: req.factory.id }).populate('machine', 'name').populate('workers', 'name').sort({ createdAt: -1 }).limit(300).lean();

exports.createIncident = async (req, body = {}) => {
  if (!FactoryIncident.TYPES.includes(body.type)) throw httpError(400, 'Type d’incident inconnu.');
  if (str(body.description).length < 5) throw httpError(400, 'Décrivez ce qui s’est passé.');
  const critical = ['accident_travail', 'blessure', 'incendie', 'deversement', 'exposition_chimique'].includes(body.type);
  const severity = FactoryIncident.SEVERITIES.includes(body.severity) ? body.severity : critical ? 'élevée' : 'moyenne';
  const occurredAt = body.occurredAt ? new Date(body.occurredAt) : new Date();
  if (occurredAt > new Date(Date.now() + 3600 * 1000)) throw httpError(400, 'La date de l’incident est dans le futur.');
  let machine = null;
  if (body.machine) machine = await own(FactoryMachine, req, body.machine, 'Machine');
  const workers = [].concat(body.workers ?? []).filter(Boolean);
  workers.forEach((w) => assertId(w, 'Agent'));
  if ((await FactoryWorker.countDocuments({ _id: { $in: workers }, factory: req.factory.id })) !== new Set(workers.map(String)).size) throw httpError(400, 'Agent inconnu.');
  const incident = await FactoryIncident.create({
    factory: req.factory.id,
    type: body.type,
    severity,
    occurredAt,
    place: str(body.place, 120) || undefined,
    description: str(body.description, 2000),
    machine: machine?._id ?? null,
    workers,
    lostDays: body.lostDays ? Math.max(0, Math.round(Number(body.lostDays) || 0)) : 0,
    actions: str(body.actions, 1000) || undefined,
    reportedBy: req.user.name,
    history: [entry(req, 'Déclaration', severity)]
  });
  // Une machine dangereuse, en panne ou en feu est arrêtée d'office
  if (machine && ['panne_machine', 'machine_dangereuse', 'incendie'].includes(body.type)) {
    Object.assign(machine, { status: 'en_panne', statusReason: `${incident.ref} : ${str(body.description, 120)}` });
    machine.logs.push({ kind: 'panne', date: occurredAt, note: `Incident ${incident.ref}`, byName: req.user.name });
    await machine.save();
  }
  if (['élevée', 'critique'].includes(severity)) {
    await notifyFactory(req, 'hse.manage', `Incident ${severity === 'critique' ? 'critique' : 'grave'} à l’usine`, `${incident.ref} : ${str(body.description, 120)}`, '/usine/securite', 'urgent');
  }
  await audit(req, { action: 'incident.create', entityType: 'incident', entityId: incident._id, entityLabel: `${incident.ref} · ${body.type}`, after: { severity } });
  return incident.toObject();
};

exports.updateIncident = async (req, id, body = {}) => {
  const incident = await own(FactoryIncident, req, id, 'Incident');
  if (incident.status === 'clos') throw httpError(400, 'Incident clos.');
  const changes = [];
  if (body.actions !== undefined) {
    incident.actions = str(body.actions, 1000);
    changes.push('Mesures prises');
  }
  if (body.lostDays !== undefined) {
    incident.lostDays = Math.max(0, Math.round(Number(body.lostDays) || 0));
    changes.push(`Jours d’arrêt : ${incident.lostDays}`);
  }
  if (body.status !== undefined) {
    if (!['ouvert', 'en_cours', 'clos'].includes(body.status)) throw httpError(400, 'Statut inconnu.');
    if (body.status === 'clos' && str(body.resolution || incident.resolution).length < 3) throw httpError(400, 'Décrivez la résolution et les mesures pour éviter que cela se reproduise.');
    if (body.resolution) incident.resolution = str(body.resolution, 1000);
    changes.push(`Statut : ${incident.status} → ${body.status}`);
    incident.status = body.status;
  }
  if (!changes.length) throw httpError(400, 'Aucun changement.');
  incident.history.push(entry(req, 'Suivi', changes.join(' · ')));
  await incident.save();
  await audit(req, { action: 'incident.update', entityType: 'incident', entityId: incident._id, entityLabel: incident.ref, after: { status: incident.status } });
  return incident.toObject();
};
