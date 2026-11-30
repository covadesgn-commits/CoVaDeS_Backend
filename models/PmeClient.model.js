const mongoose = require('mongoose');

// Client d'une PME (ménage, boutique, restaurant, marché, école, institution…)
const KINDS = ['ménage', 'boutique', 'restaurant', 'marché', 'hôtel', 'école', 'entreprise', 'institution', 'autre'];

const pmeClientSchema = new mongoose.Schema({
  pme: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  kind: { type: String, enum: KINDS, default: 'ménage' },
  phone: { type: String, trim: true },
  contactName: { type: String, trim: true },
  address: { type: String, trim: true },
  commune: { type: String, trim: true },
  quartier: { type: String, trim: true },
  landmark: { type: String, trim: true },
  wasteTypes: [String],
  notes: { type: String, trim: true, maxlength: 1000 },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

pmeClientSchema.index({ pme: 1, name: 1 });

module.exports = mongoose.model('PmeClient', pmeClientSchema);
module.exports.KINDS = KINDS;
