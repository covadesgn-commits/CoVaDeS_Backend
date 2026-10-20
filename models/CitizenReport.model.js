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
    quartier: String
  },
  status: {
    type: String,
    enum: reportStatusEnum,
    default: 'reçu'
  },
  assignedMairie: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  assignedPME: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  isUnassignedPME: {
    type: Boolean,
    default: false
  },
  isAmbiguousLocation: {
    type: Boolean,
    default: false
  },
  audioUrl: {
    type: String,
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
  }
}, {
  timestamps: true
});

// Index for geolocation queries
reportSchema.index({ 'location.coordinates': '2dsphere' });
reportSchema.index({ status: 1 });
reportSchema.index({ citizen: 1 });
reportSchema.index({ assignedPME: 1 });
reportSchema.index({ assignedMairie: 1 });
reportSchema.index({ 'location.commune': 1 });

module.exports = mongoose.model('CitizenReport', reportSchema);

