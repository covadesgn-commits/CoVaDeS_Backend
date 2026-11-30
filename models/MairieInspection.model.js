const mongoose = require('mongoose');

// Contrôle d'une prestation de collecte sur le terrain, selon une grille fixe.
// Une prestation non conforme ouvre une action corrective : la PME répond, la mairie vérifie puis lève.
const CRITERIA = [
  { key: 'passage', label: 'Passage effectué au jour prévu' },
  { key: 'horaires', label: 'Horaires respectés' },
  { key: 'proprete', label: 'Site propre après la collecte' },
  { key: 'points', label: 'Points de regroupement vidés' },
  { key: 'dangereux', label: 'Déchets dangereux mis à part' },
  { key: 'epi', label: 'Agents équipés (gants, bottes, gilet)' },
  { key: 'vehicule', label: 'Véhicule bâché et en état' },
  { key: 'comportement', label: 'Comportement correct avec les habitants' },
  { key: 'destination', label: 'Déchets livrés à une ZTT' }
];
const RESULTS = ['conforme', 'à_améliorer', 'non_conforme'];
const STATUSES = ['clos', 'action_demandée', 'répondu', 'levé'];

const mairieInspectionSchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  commune: { type: String, required: true, trim: true, index: true },
  date: { type: Date, required: true, index: true },
  quartier: { type: String, trim: true, required: true },
  zone: { type: mongoose.Schema.Types.ObjectId, ref: 'Zone', default: null },
  pme: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tour: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeTour', default: null },
  items: [{ key: String, label: String, result: { type: String, enum: ['conforme', 'non_conforme', 'na'] }, comment: String }],
  score: { type: Number, min: 0, max: 100 },
  result: { type: String, enum: RESULTS },
  observations: String,
  correctiveAction: { text: String, dueDate: Date },
  pmeResponse: { text: String, byName: String, at: Date },
  liftNote: String,
  status: { type: String, enum: STATUSES, default: 'clos', index: true },
  inspector: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  inspectorName: String,
  history: [{ action: String, detail: String, byName: String, at: { type: Date, default: Date.now } }]
}, { timestamps: true });

mairieInspectionSchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `CTL-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('MairieInspection', mairieInspectionSchema);
Object.assign(module.exports, { CRITERIA, RESULTS, STATUSES });
