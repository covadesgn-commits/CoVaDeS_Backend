const mongoose = require('mongoose');

// Machines d'une usine, leur état et leur carnet d'entretien (coûts, temps d'arrêt)
const KINDS = ['broyeur', 'laveuse', 'séchoir', 'extrudeuse', 'presse', 'injection', 'four', 'découpe', 'compacteur', 'autre'];
const STATUSES = ['en_service', 'en_maintenance', 'en_panne', 'hors_service'];

const factoryMachineSchema = new mongoose.Schema({
  factory: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  code: { type: String, trim: true },
  kind: { type: String, enum: KINDS, required: true },
  capacity: { type: String, trim: true },
  status: { type: String, enum: STATUSES, default: 'en_service' },
  statusReason: String,
  nextMaintenance: Date,
  logs: [{
    kind: { type: String, enum: ['entretien', 'réparation', 'panne', 'remise_en_service'], required: true },
    date: { type: Date, default: Date.now },
    cost: Number,
    downtimeHours: Number,
    note: String,
    byName: String
  }]
}, { timestamps: true });

module.exports = mongoose.model('FactoryMachine', factoryMachineSchema);
module.exports.KINDS = KINDS;
module.exports.STATUSES = STATUSES;
