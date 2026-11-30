const mongoose = require('mongoose');

// Hygiène, sécurité, environnement d'une usine : accidents, presque-accidents, pollutions, avec suivi et clôture
const TYPES = ['accident_travail', 'blessure', 'incendie', 'deversement', 'exposition_chimique', 'machine_dangereuse', 'panne_machine', 'presque_accident', 'pollution', 'autre'];
const SEVERITIES = ['faible', 'moyenne', 'élevée', 'critique'];

const factoryIncidentSchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  factory: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: { type: String, enum: TYPES, required: true },
  severity: { type: String, enum: SEVERITIES, default: 'moyenne' },
  occurredAt: { type: Date, default: Date.now },
  place: String,
  description: { type: String, required: true, trim: true, maxlength: 2000 },
  machine: { type: mongoose.Schema.Types.ObjectId, ref: 'FactoryMachine', default: null },
  workers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'FactoryWorker' }],
  lostDays: { type: Number, min: 0, default: 0 },
  status: { type: String, enum: ['ouvert', 'en_cours', 'clos'], default: 'ouvert', index: true },
  actions: String,
  resolution: String,
  reportedBy: String,
  history: [{ action: String, detail: String, byName: String, at: { type: Date, default: Date.now } }]
}, { timestamps: true });

factoryIncidentSchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `HSU-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('FactoryIncident', factoryIncidentSchema);
module.exports.TYPES = TYPES;
module.exports.SEVERITIES = SEVERITIES;
