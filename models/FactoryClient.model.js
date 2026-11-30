const mongoose = require('mongoose');

// Client professionnel ou particulier d'une usine (ventes directes, devis, factures)
const KINDS = ['entreprise', 'commerçant', 'administration', 'ong', 'particulier', 'autre'];

const factoryClientSchema = new mongoose.Schema({
  factory: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  kind: { type: String, enum: KINDS, default: 'entreprise' },
  contactName: { type: String, trim: true },
  phone: { type: String, trim: true },
  email: { type: String, trim: true, lowercase: true },
  address: { type: String, trim: true },
  commune: { type: String, trim: true },
  taxId: { type: String, trim: true },
  notes: { type: String, trim: true },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('FactoryClient', factoryClientSchema);
module.exports.KINDS = KINDS;
