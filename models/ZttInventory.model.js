const mongoose = require('mongoose');

// Inventaire d'une ZTT : stock théorique comparé au stock compté, écarts motivés puis validés par un responsable
const zttInventorySchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  ztt: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  area: { type: String, trim: true }, // emplacement inventorié, ou tout le site
  status: { type: String, enum: ['en_cours', 'validé', 'annulé'], default: 'en_cours' },
  lines: [{
    lot: { type: mongoose.Schema.Types.ObjectId, ref: 'MaterialAvailable' },
    lotRef: String,
    material: String,
    theoretical: Number,
    counted: Number,
    reason: String
  }],
  startedBy: String,
  validatedBy: String,
  validatedAt: Date
}, { timestamps: true });

zttInventorySchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `INV-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('ZttInventory', zttInventorySchema);
