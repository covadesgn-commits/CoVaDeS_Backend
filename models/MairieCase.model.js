const mongoose = require('mongoose');

// Plainte ou incident traité par la mairie : de l'enregistrement à la réponse au plaignant,
// avec transmission éventuelle à l'acteur concerné (PME ou ZTT) et historique complet.
const KINDS = ['plainte', 'incident'];
const CATEGORIES = ['collecte_non_effectuee', 'retard_collecte', 'depot_sauvage', 'caniveau_bouche', 'inondation', 'brulage', 'nuisance_ztt', 'comportement_agent', 'dechets_dangereux', 'facturation', 'autre'];
const CHANNELS = ['guichet', 'telephone', 'courrier', 'terrain', 'application', 'site_web'];
const PRIORITIES = ['faible', 'moyenne', 'élevée', 'urgente'];
const STATUSES = ['reçue', 'en_traitement', 'transmise', 'résolue', 'clôturée', 'rejetée'];
const OPEN = ['reçue', 'en_traitement', 'transmise'];

const mairieCaseSchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  commune: { type: String, required: true, trim: true, index: true },
  kind: { type: String, enum: KINDS, default: 'plainte' },
  category: { type: String, enum: CATEGORIES, required: true },
  channel: { type: String, enum: CHANNELS, default: 'guichet' },
  complainant: { name: { type: String, trim: true }, phone: { type: String, trim: true } },
  quartier: { type: String, trim: true, required: true },
  zone: { type: mongoose.Schema.Types.ObjectId, ref: 'Zone', default: null },
  address: { type: String, trim: true },
  description: { type: String, required: true, trim: true, maxlength: 2000 },
  priority: { type: String, enum: PRIORITIES, default: 'moyenne' },
  dueAt: Date,
  report: { type: mongoose.Schema.Types.ObjectId, ref: 'CitizenReport', default: null },
  target: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  targetRole: { type: String, enum: [null, 'pme', 'ztt'], default: null },
  status: { type: String, enum: STATUSES, default: 'reçue', index: true },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  assignedName: String,
  actorResponse: { text: String, byName: String, at: Date },
  resolution: String,
  answer: String,
  resolvedAt: Date,
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdByName: String,
  history: [{ action: String, detail: String, byName: String, at: { type: Date, default: Date.now } }]
}, { timestamps: true });

mairieCaseSchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `PLT-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('MairieCase', mairieCaseSchema);
Object.assign(module.exports, { KINDS, CATEGORIES, CHANNELS, PRIORITIES, STATUSES, OPEN });
