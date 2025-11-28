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
zoneSchema.index({ 'center.coordinates': '2dsphere' });
zoneSchema.index({ 'boundaries.coordinates': '2dsphere' });

module.exports = mongoose.model('Zone', zoneSchema);

