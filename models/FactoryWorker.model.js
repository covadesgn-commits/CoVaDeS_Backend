const mongoose = require('mongoose');

// Personnel d'une usine (avec ou sans compte) : poste, équipe, horaires, formations, protections et présences
const ROLES = ['opérateur', 'conducteur_machine', 'trieur', 'magasinier', 'technicien', 'agent_qualité', 'chauffeur', 'gardien', 'autre'];

const factoryWorkerSchema = new mongoose.Schema({
  factory: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true },
  phone: { type: String, trim: true },
  role: { type: String, enum: ROLES, default: 'opérateur' },
  team: { type: String, trim: true },
  shift: { type: String, trim: true },
  machines: [{ type: mongoose.Schema.Types.ObjectId, ref: 'FactoryMachine' }],
  trainings: [{ title: String, date: { type: Date, default: Date.now } }],
  ppe: [{ item: String, givenAt: { type: Date, default: Date.now } }],
  attendance: [{ date: Date, status: { type: String, enum: ['présent', 'absent', 'retard', 'congé'] }, byName: String }],
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('FactoryWorker', factoryWorkerSchema);
module.exports.ROLES = ROLES;
