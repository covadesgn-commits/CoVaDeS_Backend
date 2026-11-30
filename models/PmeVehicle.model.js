const mongoose = require('mongoose');

// Véhicule d'une PME et son carnet : carburant, entretiens, réparations, pannes
const TYPES = ['tricycle', 'moto_remorque', 'charrette', 'camion', 'utilitaire', 'autre'];
const STATUSES = ['disponible', 'en_maintenance', 'en_panne', 'hors_service'];

const pmeVehicleSchema = new mongoose.Schema({
  pme: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  code: { type: String, required: true, trim: true },
  type: { type: String, enum: TYPES, required: true },
  plate: { type: String, trim: true },
  capacityKg: { type: Number, min: 0 },
  status: { type: String, enum: STATUSES, default: 'disponible' },
  statusReason: String,
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeTeam', default: null },
  nextMaintenance: Date,
  logs: [{
    kind: { type: String, enum: ['carburant', 'entretien', 'réparation', 'panne'], required: true },
    date: { type: Date, default: Date.now },
    cost: { type: Number, min: 0 },
    liters: Number,
    odometer: Number,
    note: String,
    byName: String
  }]
}, { timestamps: true });

pmeVehicleSchema.index({ pme: 1, code: 1 }, { unique: true });

module.exports = mongoose.model('PmeVehicle', pmeVehicleSchema);
module.exports.TYPES = TYPES;
module.exports.STATUSES = STATUSES;
