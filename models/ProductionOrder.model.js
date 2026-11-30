const mongoose = require('mongoose');

const STATUSES = ['brouillon', 'à_planifier', 'planifiée', 'en_cours', 'suspendue', 'terminée', 'annulée'];

// Ordre de production : chaque production reste liée aux lots de matières consommés (RG-U08),
// avec ses rebuts et pertes (RG-U09). Le produit fini attend la validation qualité avant la vente (RG-U10).
const productionOrderSchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  factory: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'FactoryProduct', required: true },
  quantityPlanned: { type: Number, required: true },
  materials: [{
    lot: { type: mongoose.Schema.Types.ObjectId, ref: 'RawMaterialLot', required: true },
    plannedQty: { type: Number, required: true },
    reservedQty: { type: Number, default: 0 },
    consumedQty: { type: Number, default: 0 }
  }],
  team: String,
  machine: String,
  plannedStart: Date,
  plannedEnd: Date,
  status: { type: String, enum: STATUSES, default: 'à_planifier', index: true },
  startedAt: Date,
  finishedAt: Date,
  produced: { type: Number, default: 0 },
  rejected: { type: Number, default: 0 },
  lost: { type: Number, default: 0 },
  observations: String,
  yieldPercent: Number,
  // Contrôle qualité du lot produit
  qc: {
    status: { type: String, enum: ['non_applicable', 'en_attente', 'validé', 'rejeté'], default: 'non_applicable' },
    validatedQty: Number,
    defectiveQty: Number,
    note: String,
    by: String,
    at: Date
  },
  history: [{
    status: String,
    action: String,
    detail: String,
    by: String,
    at: { type: Date, default: Date.now }
  }]
}, { timestamps: true });

productionOrderSchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `OP-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('ProductionOrder', productionOrderSchema);
module.exports.STATUSES = STATUSES;
