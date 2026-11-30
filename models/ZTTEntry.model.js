const mongoose = require('mongoose');

const zttEntrySchema = new mongoose.Schema({
  ztt: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  report: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'CitizenReport',
    default: null
  },
  // Livraison déclarée par une PME (module PME) : la quantité déclarée reste distincte de la quantité reçue
  pmeCollection: { type: mongoose.Schema.Types.ObjectId, ref: 'Collection', default: null },
  pme: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  declaredWeight: Number,
  gapReason: String,
  confirmedBy: String,
  receivedDate: {
    type: Date,
    default: Date.now
  },
  receivedWeight: {
    type: Number, // poids net accepté, en kg (0 tant que la pesée n'est pas faite)
    default: 0
  },
  ref: { type: String },
  // Réception (module ZTT) : file d'attente, pesée et décision
  status: {
    type: String,
    enum: ['arrivée', 'en_attente_controle', 'en_pesée', 'acceptée', 'acceptée_réserve', 'refusée_partielle', 'refusée'],
    default: 'acceptée'
  },
  arrivedAt: Date,
  unannounced: { type: Boolean, default: false },
  unannouncedReason: String,
  vehicle: String,
  driver: { name: String, phone: String },
  declaredCategories: [String],
  weighing: {
    grossWeight: Number,
    tareWeight: Number,
    netWeight: Number,
    unit: { type: String, default: 'kg' },
    scale: String,
    weighedBy: String,
    weighedAt: Date
  },
  decision: {
    type: { type: String, enum: ['acceptée', 'acceptée_réserve', 'refus_partiel', 'refus_total'] },
    reasons: [String],
    refusedWeight: Number,
    note: String,
    by: String,
    at: Date
  },
  photos: [String],
  // Tri : opération liée au lot reçu d'origine
  sortingStatus: { type: String, enum: ['non_disponible', 'à_trier', 'en_cours', 'terminé'], default: 'à_trier' },
  sortingOperation: {
    startedAt: Date,
    team: String,
    agent: String,
    station: String
  },
  residuesWeight: Number,
  lossWeight: Number,
  sortingNotes: String,
  history: [{
    action: String,
    detail: String,
    by: String,
    at: { type: Date, default: Date.now }
  }],
  sortedMaterials: [{
    material: {
      type: String,
      required: true,
      enum: ['plastique', 'papier', 'métal', 'verre', 'organique', 'électronique', 'textile', 'autre']
    },
    subCategory: String,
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
    }
  }],
  sortingCompleted: {
    type: Boolean,
    default: false
  },
  sortingCompletedDate: Date,
  notes: String,
  // Materials made available for factories
  materialsAvailable: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'MaterialAvailable'
  }]
}, {
  timestamps: true
});

zttEntrySchema.index({ ztt: 1 });
zttEntrySchema.index({ report: 1 });
zttEntrySchema.index({ sortingCompleted: 1 });

module.exports = mongoose.model('ZTTEntry', zttEntrySchema);

