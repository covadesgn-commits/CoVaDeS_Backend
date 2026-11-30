const mongoose = require('mongoose');
const { lineSchema } = require('./FactoryQuote.model');

// Facture d'une usine : vente directe (stock réservé à l'émission, sorti à la livraison)
// ou facture d'une commande de la marketplace (le stock et les paiements restent gérés par la commande).
// Un paiement n'est jamais effacé : il est annulé avec un motif.
const STATUSES = ['émise', 'partielle', 'payée', 'annulée'];
const METHODS = ['cash', 'orange_money', 'mtn_momo', 'virement'];

const factoryInvoiceSchema = new mongoose.Schema({
  factory: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  number: { type: String, required: true },
  client: { type: mongoose.Schema.Types.ObjectId, ref: 'FactoryClient', default: null },
  clientName: { type: String, required: true },
  clientPhone: String,
  quote: { type: mongoose.Schema.Types.ObjectId, ref: 'FactoryQuote', default: null },
  order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
  items: { type: [lineSchema], validate: (v) => v.length > 0 },
  subtotal: { type: Number, min: 0, required: true },
  discount: { type: Number, min: 0, default: 0 },
  deliveryFee: { type: Number, min: 0, default: 0 },
  total: { type: Number, min: 0, required: true },
  issuedAt: { type: Date, default: Date.now },
  dueDate: { type: Date, required: true },
  status: { type: String, enum: STATUSES, default: 'émise', index: true },
  paid: { type: Number, default: 0 },
  payments: [{
    method: { type: String, enum: METHODS, required: true },
    amount: { type: Number, min: 1, required: true },
    reference: { type: String, trim: true },
    state: { type: String, enum: ['encaissé', 'annulé'], default: 'encaissé' },
    cancelReason: String,
    at: { type: Date, default: Date.now },
    byName: String
  }],
  stockReserved: { type: Boolean, default: false },
  deliveredAt: Date,
  cancelReason: String,
  notes: String,
  history: [{ action: String, detail: String, byName: String, at: { type: Date, default: Date.now } }]
}, { timestamps: true });
factoryInvoiceSchema.index({ factory: 1, number: 1 }, { unique: true });
factoryInvoiceSchema.index({ order: 1 }, { unique: true, partialFilterExpression: { order: { $type: 'objectId' } } });

module.exports = mongoose.model('FactoryInvoice', factoryInvoiceSchema);
module.exports.STATUSES = STATUSES;
module.exports.METHODS = METHODS;
