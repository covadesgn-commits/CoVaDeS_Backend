const mongoose = require('mongoose');

// Tournée : une journée de travail d'une ou plusieurs équipes avec un véhicule, une suite de collectes
// et une ZTT de destination. Toute réorganisation est motivée et conservée.
const KINDS = ['quotidienne', 'hebdomadaire', 'ponctuelle', 'urgente'];
const STATUSES = ['planifiée', 'en_cours', 'terminée', 'annulée'];
const REASONS = ['embouteillage', 'pluie', 'route_impraticable', 'panne', 'absence', 'autre'];

const pmeTourSchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  pme: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  date: { type: Date, required: true, index: true },
  startTime: String,
  kind: { type: String, enum: KINDS, default: 'quotidienne' },
  teams: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PmeTeam' }],
  vehicle: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeVehicle', default: null },
  quartiers: [String],
  collections: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Collection' }],
  destinationZtt: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  status: { type: String, enum: STATUSES, default: 'planifiée', index: true },
  notes: String,
  changes: [{ reason: { type: String, enum: REASONS }, detail: String, byName: String, at: { type: Date, default: Date.now } }],
  history: [{ action: String, detail: String, byName: String, at: { type: Date, default: Date.now } }]
}, { timestamps: true });

pmeTourSchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `TRN-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('PmeTour', pmeTourSchema);
module.exports.KINDS = KINDS;
module.exports.STATUSES = STATUSES;
module.exports.REASONS = REASONS;
