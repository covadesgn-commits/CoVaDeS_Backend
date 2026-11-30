const mongoose = require('mongoose');

// Incident ou réclamation d'une PME : du signalement à la clôture, avec historique
const TYPES = ['panne_vehicule', 'accident', 'route_inaccessible', 'intemperies', 'dechets_dangereux', 'blessure', 'client_absent', 'reclamation_client', 'contestation', 'autre'];
const SEVERITIES = ['faible', 'moyenne', 'élevée', 'critique'];
const STATUSES = ['ouvert', 'en_cours', 'résolu', 'clos'];

const pmeIncidentSchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  pme: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: { type: String, enum: TYPES, required: true },
  severity: { type: String, enum: SEVERITIES, default: 'moyenne' },
  occurredAt: { type: Date, default: Date.now },
  location: { address: String, quartier: String },
  description: { type: String, required: true, trim: true, maxlength: 2000 },
  photos: [String],
  pmeCollection: { type: mongoose.Schema.Types.ObjectId, ref: 'Collection', default: null },
  vehicle: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeVehicle', default: null },
  client: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeClient', default: null },
  employees: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PmeEmployee' }],
  assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeEmployee', default: null },
  status: { type: String, enum: STATUSES, default: 'ouvert', index: true },
  resolution: String,
  reportedBy: String,
  history: [{ action: String, detail: String, byName: String, at: { type: Date, default: Date.now } }]
}, { timestamps: true });

pmeIncidentSchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `INC-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('PmeIncident', pmeIncidentSchema);
module.exports.TYPES = TYPES;
module.exports.SEVERITIES = SEVERITIES;
module.exports.STATUSES = STATUSES;
