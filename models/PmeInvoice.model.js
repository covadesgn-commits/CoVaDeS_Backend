const mongoose = require('mongoose');

// Facture d'une PME à son client. Les paiements ne s'effacent jamais : une erreur s'annule par une écriture motivée.
const paymentSchema = new mongoose.Schema({
  receiptRef: String,
  method: { type: String, enum: ['cash', 'orange_money', 'mtn_momo', 'virement'], required: true },
  amount: { type: Number, min: 1, required: true },
  reference: String,
  at: { type: Date, default: Date.now },
  byName: String, // agent qui a encaissé
  cancelled: { type: Boolean, default: false },
  cancelReason: String,
  cancelledBy: String
});

const pmeInvoiceSchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  pme: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  client: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeClient', required: true, index: true },
  subscription: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeSubscription', default: null },
  label: { type: String, required: true, trim: true },
  amount: { type: Number, min: 0, required: true },
  dueDate: Date,
  payments: [paymentSchema],
  paid: { type: Number, default: 0 },
  status: { type: String, enum: ['impayée', 'partielle', 'payée', 'annulée'], default: 'impayée', index: true },
  cancelReason: String,
  createdBy: String
}, { timestamps: true });

pmeInvoiceSchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `FAC-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('PmeInvoice', pmeInvoiceSchema);
