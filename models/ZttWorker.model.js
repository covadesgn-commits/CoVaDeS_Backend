const mongoose = require('mongoose');

// Personnel d'une ZTT (avec ou sans compte) : poste, équipe, horaires, formations, protections et présences
const ROLES = ['responsable', 'peseur', 'trieur', 'magasinier', 'opérateur', 'agent_reception', 'gardien', 'autre'];

const zttWorkerSchema = new mongoose.Schema({
  ztt: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true },
  phone: { type: String, trim: true },
  role: { type: String, enum: ROLES, default: 'trieur' },
  team: { type: String, trim: true },
  shift: { type: String, trim: true }, // ex. 06:00-14:00
  trainings: [{ title: String, date: { type: Date, default: Date.now } }],
  ppe: [{ item: String, givenAt: { type: Date, default: Date.now } }],
  attendance: [{ date: Date, status: { type: String, enum: ['présent', 'absent', 'retard', 'congé'] }, byName: String }],
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('ZttWorker', zttWorkerSchema);
module.exports.ROLES = ROLES;
