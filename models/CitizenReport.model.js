const mongoose = require('mongoose');

const reportStatusEnum = [
  'reçu',           // Received
  'acceptée',       // Accepted by PME
  'en_route',       // Collector en route
  'collectée',      // Collected
  'livrée_ztt',     // Delivered to ZTT
  'tri_effectué',   // Sorting completed
  'disponible_matière', // Material available
  'récupéré_usine', // Recovered by factory
  'rejetée',        // Rejected
  'annulée'         // Cancelled
];

const reportSchema = new mongoose.Schema({
  citizen: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  category: {
    type: String,
    required: [true, 'Please provide waste category'],
    enum: ['plastique', 'papier', 'métal', 'verre', 'organique', 'électronique', 'textile', 'autre']
  },
  size: {
    type: String,
    enum: ['petit', 'moyen', 'grand', 'très_grand'],
    default: 'moyen'
  },
  description: {
    type: String,
    trim: true
  },
  photos: [{
    type: String, // Cloudinary URLs
    required: true
  }],
  location: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number],
      required: true // [longitude, latitude]
    },
    address: String,
    commune: String,
    quartier: String,
    sector: String,
    landmark: String
  },
  status: {
    type: String,
    enum: reportStatusEnum,
    default: 'reçu'
  },
  assignedPME: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  assignedCollector: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  assignedZone: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    default: null
  },
  // Collection details
  collectionDate: Date,
  collectionNotes: String,
  // ZTT details
  zttEntry: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ZTTEntry',
    default: null
  },
  deliveredToZTTDate: Date,
  // Sorting details
  sortedMaterials: [{
    material: String,
    quantity: Number,
    unit: String
  }],
  // Factory details
  factoryRecovery: {
    factory: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    material: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MaterialAvailable'
    },
    recoveredDate: Date
  },
  priority: {
    type: String,
    enum: ['faible', 'moyenne', 'haute', 'urgente'],
    default: 'moyenne'
  },
  estimatedWeight: {
    type: Number, // in kg
    default: 0
  },
  actualWeight: {
    type: Number, // in kg
    default: 0
  },
  // Suivi administratif de la mairie : n'altère jamais les données de collecte de la PME
  mairieFollowUp: {
    state: {
      type: String,
      enum: ['aucun', 'information_demandée', 'vérification_demandée', 'urgence_signalée', 'contesté', 'rouvert'],
      default: 'aucun'
    },
    updatedAt: Date
  },
  // Traitement par la PME : refus motivés, signalements particuliers et historique des actions
  pmeFlag: {
    type: String,
    enum: [null, 'doublon', 'mauvaise_localisation', 'hors_zone'],
    default: null
  },
  pmeRefusals: [{
    pme: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reason: String,
    at: { type: Date, default: Date.now }
  }],
  pmeHistory: [{
    action: String,
    from: String,
    to: String,
    reason: String,
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: String,
    at: { type: Date, default: Date.now }
  }],
  pmeCollection: { type: mongoose.Schema.Types.ObjectId, ref: 'Collection', default: null },
  mairieNotes: [{
    action: {
      type: String,
      enum: ['observation', 'demande_information', 'urgence', 'verification', 'contestation', 'reouverture', 'transmission']
    },
    text: String,
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    authorName: String,
    createdAt: { type: Date, default: Date.now }
  }]
}, {
  timestamps: true
});

// Index for geolocation queries
reportSchema.index({ 'location.coordinates': '2dsphere' });
reportSchema.index({ status: 1 });
reportSchema.index({ citizen: 1 });
reportSchema.index({ assignedPME: 1 });

module.exports = mongoose.model('CitizenReport', reportSchema);

