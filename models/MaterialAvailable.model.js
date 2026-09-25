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
    enum: ['plastique', 'papier', 'carton', 'métal', 'fer', 'verre', 'organique', 'électronique', 'textile', 'débris', 'sans_intérêt', 'autre']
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
  status: {
    type: String,
    enum: ['disponible', 'réservé', 'récupéré'],
    default: 'disponible'
  },
  reservedBy: {
    factory: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    reservedDate: Date,
    pickupRequestDate: Date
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

