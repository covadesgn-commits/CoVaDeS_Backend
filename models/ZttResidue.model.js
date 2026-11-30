const mongoose = require('mongoose');

// Résidus et déchets non valorisables : stockés à part, puis enlevés vers une filière autorisée, avec preuve
const zttResidueSchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  ztt: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  nature: { type: String, required: true, trim: true },
  hazardous: { type: Boolean, default: false },
  quantityKg: { type: Number, min: 0, required: true },
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'ZTTEntry', default: null }, // arrivage d'origine (tri)
  storageArea: String,
  destination: String, // filière de traitement autorisée
  status: { type: String, enum: ['stocké', 'enlevé'], default: 'stocké', index: true },
  removal: { date: Date, provider: String, vehicle: String, proofRef: String, byName: String },
  createdBy: String
}, { timestamps: true });

zttResidueSchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `RES-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('ZttResidue', zttResidueSchema);
