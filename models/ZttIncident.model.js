const mongoose = require('mongoose');

// Hygiène, sécurité, environnement d'une ZTT : incidents, accidents, presque-accidents, avec suivi et clôture
const TYPES = ['incendie', 'deversement', 'fuite', 'degradation', 'surcharge', 'accident', 'blessure', 'presque_accident', 'dechets_dangereux', 'panne_equipement', 'autre'];
const SEVERITIES = ['faible', 'moyenne', 'élevée', 'critique'];

const zttIncidentSchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  ztt: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: { type: String, enum: TYPES, required: true },
  severity: { type: String, enum: SEVERITIES, default: 'moyenne' },
  occurredAt: { type: Date, default: Date.now },
  place: String,
  description: { type: String, required: true, trim: true, maxlength: 2000 },
  equipment: { type: mongoose.Schema.Types.ObjectId, ref: 'ZttEquipment', default: null },
  workers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ZttWorker' }],
  status: { type: String, enum: ['ouvert', 'en_cours', 'clos'], default: 'ouvert', index: true },
  actions: String,
  resolution: String,
  reportedBy: String,
  history: [{ action: String, detail: String, byName: String, at: { type: Date, default: Date.now } }]
}, { timestamps: true });

zttIncidentSchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `HSE-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('ZttIncident', zttIncidentSchema);
module.exports.TYPES = TYPES;
module.exports.SEVERITIES = SEVERITIES;
