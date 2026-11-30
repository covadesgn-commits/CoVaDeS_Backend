const mongoose = require('mongoose');

// Campagne communale (curage avant l'hivernage, journée de salubrité, dépôts sauvages…) :
// planifiée sur des quartiers et des dates, avec les PME mobilisées, un objectif et un suivi jour par jour.
const TYPES = ['curage_caniveaux', 'salubrite', 'depots_sauvages', 'sensibilisation', 'collecte_speciale', 'autre'];
const STATUSES = ['planifiée', 'en_cours', 'terminée', 'annulée'];

const mairieCampaignSchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  commune: { type: String, required: true, trim: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 150 },
  type: { type: String, enum: TYPES, required: true },
  quartiers: [{ type: String, trim: true }],
  startDate: { type: Date, required: true, index: true },
  endDate: { type: Date, required: true },
  pmes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  partners: { type: String, trim: true },
  targetKg: { type: Number, min: 0, default: 0 },
  targetPoints: { type: Number, min: 0, default: 0 },
  budget: { type: Number, min: 0, default: 0 },
  notes: { type: String, trim: true },
  status: { type: String, enum: STATUSES, default: 'planifiée', index: true },
  progress: [{
    date: Date,
    quartier: String,
    kg: { type: Number, min: 0, default: 0 },
    points: { type: Number, min: 0, default: 0 },
    participants: { type: Number, min: 0, default: 0 },
    spent: { type: Number, min: 0, default: 0 },
    note: String,
    byName: String,
    at: { type: Date, default: Date.now }
  }],
  result: String,
  cancelReason: String,
  createdByName: String,
  history: [{ action: String, detail: String, byName: String, at: { type: Date, default: Date.now } }]
}, { timestamps: true });

mairieCampaignSchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `CMP-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('MairieCampaign', mairieCampaignSchema);
Object.assign(module.exports, { TYPES, STATUSES });
