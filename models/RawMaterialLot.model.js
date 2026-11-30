const mongoose = require('mongoose');

// Lot de matière première dans le stock de l'usine. Il n'existe qu'après une réception contrôlée (RG-U05)
// et garde sa traçabilité jusqu'à la ZTT d'origine (RG-U07).
const rawMaterialLotSchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  factory: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  material: { type: String, required: true },
  subCategory: String,
  quality: String,
  // Quantités en kg : disponible, réservée pour la production, consommée
  available: { type: Number, default: 0 },
  reserved: { type: Number, default: 0 },
  consumed: { type: Number, default: 0 },
  blocked: { type: Boolean, default: false },
  blockedReason: String,
  location: String,
  receivedAt: { type: Date, default: Date.now },
  sourceZtt: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  sourceLot: { type: mongoose.Schema.Types.ObjectId, ref: 'MaterialAvailable' },
  supplyRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'SupplyRequest' }
}, { timestamps: true });

rawMaterialLotSchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `MP-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('RawMaterialLot', rawMaterialLotSchema);
