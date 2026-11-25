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
    required: false,
    default: null
  },
  targetFactory: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  locationName: {
    type: String,
    trim: true,
    default: ''
  },
  receivedDate: {
    type: Date,
    default: Date.now
  },
  receivedWeight: {
    type: Number, // in kg
    required: true
  },
  sortedMaterials: [{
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

