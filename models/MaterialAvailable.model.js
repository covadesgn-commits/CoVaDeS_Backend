const mongoose = require('mongoose');

const materialSchema = new mongoose.Schema({
  ztt: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  zttEntry: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ZTTEntry',
    required: true
  },
  material: {
    type: String,
    required: true,
    enum: ['plastique', 'papier', 'métal', 'verre', 'organique', 'électronique', 'textile', 'autre']
  },
  quantity: {
    type: Number,
    required: true
  },
  unit: {
    type: String,
    enum: ['kg', 'tonnes'],
    default: 'kg'
  },
  quality: {
    type: String,
    enum: ['excellente', 'bonne', 'moyenne', 'faible'],
    default: 'moyenne'
  },
  pricePerUnit: {
    type: Number,
    default: 0
  },
  // disponible → demandé (par une usine) → réservé → prêt → sorti (validé par la ZTT) → récupéré (confirmé par l'usine)
  status: {
    type: String,
    enum: ['disponible', 'demandé', 'réservé', 'prêt', 'sorti', 'récupéré', 'bloqué'],
    default: 'disponible'
  },
  lotRef: String,
  subCategory: String,
  storageArea: String,
  parentLot: { type: mongoose.Schema.Types.ObjectId, ref: 'MaterialAvailable', default: null },
  blockedReason: String,
  // Contrôle qualité détaillé (priorité 2) : grade courant et historique des contrôles
  grade: { type: String, enum: ['à_vérifier', 'standard', 'bonne', 'insuffisante', 'rejetée'], default: 'à_vérifier' },
  qcChecks: [{
    cleanliness: Boolean,
    humidity: Boolean,
    contamination: Boolean,
    visual: Boolean,
    grade: String,
    note: String,
    photos: [String],
    byName: String,
    at: { type: Date, default: Date.now }
  }],
  request: {
    factory: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    quantity: Number,
    note: String,
    requestedAt: Date,
    answer: String
  },
  exit: {
    ref: String,
    weight: Number,
    vehicle: String,
    transporter: String,
    pickedBy: String,
    validatedBy: String,
    validatedAt: Date,
    factoryConfirmedAt: Date
  },
  reservedBy: {
    factory: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    reservedDate: Date,
    pickupRequestDate: Date,
    expiresAt: Date,
    readyAt: Date
  },
  recoveredBy: {
    factory: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    recoveredDate: Date
  },
  location: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number],
      default: [0, 0]
    },
    address: String
  },
  description: String
}, {
  timestamps: true
});

materialSchema.index({ status: 1 });
materialSchema.index({ material: 1 });
materialSchema.index({ ztt: 1 });

module.exports = mongoose.model('MaterialAvailable', materialSchema);

