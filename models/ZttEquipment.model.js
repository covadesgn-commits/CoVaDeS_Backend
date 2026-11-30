const mongoose = require('mongoose');

// Équipements et installations d'une ZTT (balances, presses, broyeurs, bacs…) et leur carnet d'entretien
const KINDS = ['balance', 'convoyeur', 'presse', 'broyeur', 'bac', 'conteneur', 'manutention', 'autre'];
const STATUSES = ['opérationnel', 'en_maintenance', 'en_panne', 'hors_service'];

const zttEquipmentSchema = new mongoose.Schema({
  ztt: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true },
  kind: { type: String, enum: KINDS, required: true },
  status: { type: String, enum: STATUSES, default: 'opérationnel' },
  statusReason: String,
  nextMaintenance: Date,
  logs: [{
    kind: { type: String, enum: ['entretien', 'réparation', 'panne', 'étalonnage'], required: true },
    date: { type: Date, default: Date.now },
    cost: Number,
    note: String,
    byName: String
  }]
}, { timestamps: true });

module.exports = mongoose.model('ZttEquipment', zttEquipmentSchema);
module.exports.KINDS = KINDS;
module.exports.STATUSES = STATUSES;
