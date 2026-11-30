const mongoose = require('mongoose');

// Devis d'une usine à un client : prix figés à l'émission, transformé en facture une fois accepté
const STATUSES = ['brouillon', 'envoyé', 'accepté', 'refusé', 'facturé', 'annulé'];

const lineSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'FactoryProduct', required: true },
  name: String,
  unit: String,
  unitPrice: { type: Number, min: 0, required: true },
  quantity: { type: Number, min: 1, required: true },
  total: { type: Number, min: 0, required: true }
}, { _id: false });

const factoryQuoteSchema = new mongoose.Schema({
  factory: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  number: { type: String, required: true },
  client: { type: mongoose.Schema.Types.ObjectId, ref: 'FactoryClient', required: true },
  items: { type: [lineSchema], validate: (v) => v.length > 0 },
  subtotal: { type: Number, min: 0, required: true },
  discount: { type: Number, min: 0, default: 0 },
  deliveryFee: { type: Number, min: 0, default: 0 },
  total: { type: Number, min: 0, required: true },
  validUntil: { type: Date, required: true },
  notes: String,
  status: { type: String, enum: STATUSES, default: 'brouillon', index: true },
  statusReason: String,
  invoice: { type: mongoose.Schema.Types.ObjectId, ref: 'FactoryInvoice', default: null },
  createdByName: String,
  history: [{ action: String, detail: String, byName: String, at: { type: Date, default: Date.now } }]
}, { timestamps: true });
factoryQuoteSchema.index({ factory: 1, number: 1 }, { unique: true });

module.exports = mongoose.model('FactoryQuote', factoryQuoteSchema);
module.exports.STATUSES = STATUSES;
module.exports.lineSchema = lineSchema;
