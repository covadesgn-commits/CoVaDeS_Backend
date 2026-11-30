const mongoose = require('mongoose');

// Journal des mouvements de stock d'une ZTT : chaque entrée, réservation, sortie ou correction est tracée.
const stockMovementSchema = new mongoose.Schema({
  // Mouvement d'une ZTT ou d'une usine (l'un des deux est renseigné)
  ztt: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  factory: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  type: {
    type: String,
    enum: ['réception', 'tri', 'réservation', 'libération', 'préparation', 'sortie', 'correction', 'perte', 'blocage', 'déblocage', 'refus', 'consommation', 'production', 'inventaire', 'déplacement'],
    required: true
  },
  lot: { type: mongoose.Schema.Types.ObjectId, ref: 'MaterialAvailable' },
  rawLot: { type: mongoose.Schema.Types.ObjectId, ref: 'RawMaterialLot' },
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'ZTTEntry' },
  ref: String,
  material: String,
  quantity: Number,
  before: Number,
  after: Number,
  reason: String,
  partner: String,
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: String
}, { timestamps: { createdAt: true, updatedAt: false } });

stockMovementSchema.index({ ztt: 1, createdAt: -1 });

module.exports = mongoose.model('StockMovement', stockMovementSchema);
