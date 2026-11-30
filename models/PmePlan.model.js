const mongoose = require('mongoose');

// Formule d'abonnement proposée par une PME (prix et fréquence configurables, en GNF)
const FREQUENCIES = ['quotidienne', 'plusieurs_par_semaine', 'hebdomadaire', 'ponctuelle'];

const pmePlanSchema = new mongoose.Schema({
  pme: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  frequency: { type: String, enum: FREQUENCIES, required: true },
  visitsPerWeek: { type: Number, min: 1, max: 7, default: 1 },
  price: { type: Number, min: 0, required: true },
  billing: { type: String, enum: ['mensuel', 'par_passage'], default: 'mensuel' },
  description: { type: String, trim: true, maxlength: 500 },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('PmePlan', pmePlanSchema);
module.exports.FREQUENCIES = FREQUENCIES;
