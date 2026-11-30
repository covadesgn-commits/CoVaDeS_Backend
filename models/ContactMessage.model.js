const mongoose = require('mongoose');

// Message envoyé depuis le formulaire de contact du site public, traité par l'administration
const contactMessageSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  phone: { type: String, trim: true },
  email: { type: String, trim: true, lowercase: true },
  profile: { type: String, trim: true }, // PME, mairie, citoyen…
  commune: { type: String, trim: true },
  subject: { type: String, trim: true, maxlength: 160 },
  message: { type: String, required: true, trim: true, maxlength: 2000 },
  status: { type: String, enum: ['nouveau', 'en_cours', 'traité'], default: 'nouveau', index: true },
  notes: { type: String, trim: true, maxlength: 2000 },
  handledBy: String,
  handledAt: Date
}, { timestamps: true });

module.exports = mongoose.model('ContactMessage', contactMessageSchema);
