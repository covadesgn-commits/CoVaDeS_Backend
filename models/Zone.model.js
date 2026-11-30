const mongoose = require('mongoose');

const zoneSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Please provide zone name'],
    trim: true
  },
  commune: {
    type: String,
    required: [true, 'Please provide commune'],
    trim: true
  },
  code: { type: String, trim: true },
  sectors: [{ type: String, trim: true }],
  households: { type: Number, default: 0 },
  area: { type: Number, default: 0 },
  accessibility: { type: String, enum: ['facile', 'moyenne', 'difficile'], default: 'facile' },
  collectionFrequency: { type: String, trim: true },
  priority: { type: String, enum: ['faible', 'moyenne', 'élevée', 'urgente'], default: 'moyenne' },
  floodRisk: { type: Boolean, default: false },
  gatheringPoints: [{
    name: { type: String, trim: true },
    landmark: { type: String, trim: true },
    coordinates: [Number]
  }],
  mainProblems: [{ type: String, trim: true }],
  notes: { type: String, trim: true },
  quartier: {
    type: String,
    trim: true
  },
  boundaries: {
    type: {
      type: String,
      enum: ['Polygon'],
      default: 'Polygon'
    },
    coordinates: [[[Number]]] // Array of coordinate arrays
  },
  center: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number],
      default: [0, 0]
    }
  },
  assignedPME: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  isActive: {
    type: Boolean,
    default: true
  },
  population: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true
});

// Index for geospatial queries
zoneSchema.index({ center: '2dsphere' });
zoneSchema.index({ boundaries: '2dsphere' });

module.exports = mongoose.model('Zone', zoneSchema);

