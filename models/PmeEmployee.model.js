const mongoose = require('mongoose');

// Employé d'une PME (collecteur, chauffeur, chef d'équipe...). Il n'a pas forcément de compte :
// sur le terrain, un téléphone peut être partagé par toute l'équipe.
const pmeEmployeeSchema = new mongoose.Schema({
  pme: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true },
  phone: { type: String, trim: true },
  role: {
    type: String,
    enum: ['collecteur', 'chauffeur', 'chef_equipe', 'superviseur', 'autre'],
    default: 'collecteur'
  },
  availability: {
    type: String,
    enum: ['disponible', 'absent', 'conge', 'indisponible'],
    default: 'disponible'
  },
  equipment: [{
    item: { type: String, trim: true },
    givenAt: { type: Date, default: Date.now }
  }],
  trainings: [{
    title: { type: String, trim: true },
    date: { type: Date, default: Date.now }
  }],
  notes: { type: String, trim: true },
  // Compte personnel de l'employé (application terrain), s'il en a un
  account: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('PmeEmployee', pmeEmployeeSchema);
