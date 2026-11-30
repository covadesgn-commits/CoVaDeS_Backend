const mongoose = require('mongoose');

// Fournisseur d'une usine hors ZTT (les ZTT sont suivies à partir des demandes d'approvisionnement)
const KINDS = ['fournisseur_matière', 'pièces_détachées', 'énergie', 'transport', 'service', 'autre'];

const factorySupplierSchema = new mongoose.Schema({
  factory: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  kind: { type: String, enum: KINDS, default: 'fournisseur_matière' },
  contactName: { type: String, trim: true },
  phone: { type: String, trim: true },
  email: { type: String, trim: true, lowercase: true },
  address: { type: String, trim: true },
  supplies: { type: String, trim: true },
  rating: { type: Number, min: 1, max: 5 },
  notes: { type: String, trim: true },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('FactorySupplier', factorySupplierSchema);
module.exports.KINDS = KINDS;
