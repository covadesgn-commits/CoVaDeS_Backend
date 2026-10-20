const mongoose = require('mongoose');

const prestationSchema = new mongoose.Schema({
  citizen: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Citoyen obligatoire']
  },
  pme: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'PME obligatoire']
  },
  eventType: {
    type: String,
    required: [true, 'Type d\'événement obligatoire'],
    trim: true
  },
  wasteType: {
    type: String,
    required: [true, 'Type de déchets majoritaires obligatoire'],
    trim: true
  },
  peopleCount: {
    type: String,
    required: [true, 'Nombre approximatif de personnes obligatoire'],
    trim: true
  },
  location: {
    city: { type: String, default: 'Conakry' },
    commune: { type: String, required: true },
    quartier: { type: String, default: '' },
    address: { type: String, default: '' }
  },
  eventDate: {
    type: Date,
    default: Date.now
  },
  notes: {
    type: String,
    trim: true,
    default: ''
  },
  status: {
    type: String,
    enum: ['pending', 'accepted', 'rejected', 'completed'],
    default: 'pending'
  },
  rejectionReason: {
    type: String,
    trim: true
  },
  acceptedAt: Date,
  completedAt: Date
}, {
  timestamps: true
});

prestationSchema.index({ citizen: 1, status: 1 });
prestationSchema.index({ pme: 1, status: 1 });

module.exports = mongoose.model('Prestation', prestationSchema);
