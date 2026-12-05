const mongoose = require('mongoose');

const contactRequestSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Le nom ou l\'entité est requis'],
    trim: true
  },
  phone: {
    type: String,
    required: [true, 'Le numéro de téléphone est requis'],
    trim: true
  },
  email: {
    type: String,
    trim: true,
    lowercase: true,
    default: ''
  },
  entityType: {
    type: String,
    enum: ['pme', 'mairie', 'ztt', 'factory', 'autre'],
    default: 'pme'
  },
  commune: {
    type: String,
    trim: true,
    default: 'Conakry'
  },
  message: {
    type: String,
    required: [true, 'Le message est requis'],
    trim: true,
    maxlength: 3000
  },
  status: {
    type: String,
    enum: ['new', 'in_review', 'resolved'],
    default: 'new'
  }
}, {
  timestamps: true
});

contactRequestSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('ContactRequest', contactRequestSchema);
