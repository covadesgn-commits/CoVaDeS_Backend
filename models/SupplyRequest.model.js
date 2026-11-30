const mongoose = require('mongoose');

const STATUSES = ['envoyée', 'acceptée', 'partiellement_acceptée', 'refusée', 'annulée', 'prête', 'récupérée', 'clôturée'];

// Demande d'approvisionnement d'une usine auprès d'une ZTT, de l'envoi jusqu'à la réception contrôlée.
// Les quantités demandée, acceptée, expédiée et reçue restent distinctes (RG-U06).
const supplyRequestSchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  factory: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  ztt: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  lot: { type: mongoose.Schema.Types.ObjectId, ref: 'MaterialAvailable', required: true },
  material: String,
  subCategory: String,
  quantityRequested: { type: Number, required: true },
  quantityAccepted: Number,
  qualityRequirement: String,
  priceProposed: Number,
  note: String,
  status: { type: String, enum: STATUSES, default: 'envoyée', index: true },
  answer: String,

  // Organisation de l'enlèvement par l'usine
  pickup: {
    plannedAt: Date,
    transport: { type: String, enum: [null, 'camion', 'tricycle', 'utilitaire', 'prestataire'], default: null },
    driver: String,
    driverPhone: String,
    vehicle: String,
    slipRef: String
  },

  // Réception et contrôle à l'usine
  reception: {
    shippedQty: Number,
    receivedQty: Number,
    checks: {
      cleanliness: Boolean,
      conformity: Boolean,
      humidity: Boolean,
      foreignMatter: Boolean,
      contamination: Boolean,
      overall: Boolean
    },
    decision: { type: String, enum: [null, 'acceptée', 'acceptée_réserve', 'quarantaine', 'refusée'], default: null },
    note: String,
    by: String,
    at: Date,
    rawLot: { type: mongoose.Schema.Types.ObjectId, ref: 'RawMaterialLot' }
  },

  history: [{
    status: String,
    action: String,
    detail: String,
    by: String,
    at: { type: Date, default: Date.now }
  }]
}, { timestamps: true });

supplyRequestSchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `DA-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('SupplyRequest', supplyRequestSchema);
module.exports.STATUSES = STATUSES;
