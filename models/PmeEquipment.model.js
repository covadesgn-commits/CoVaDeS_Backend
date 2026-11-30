const mongoose = require('mongoose');

// Stock d'équipements d'une PME (gants, bottes, gilets, masques…) et dotations aux employés
const pmeEquipmentSchema = new mongoose.Schema({
  pme: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true },
  quantity: { type: Number, min: 0, default: 0 },
  minQty: { type: Number, min: 0, default: 0 },
  movements: [{
    kind: { type: String, enum: ['entrée', 'dotation', 'retour', 'perte'], required: true },
    qty: { type: Number, min: 1, required: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeEmployee' },
    employeeName: String,
    note: String,
    byName: String,
    at: { type: Date, default: Date.now }
  }]
}, { timestamps: true });

pmeEquipmentSchema.index({ pme: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('PmeEquipment', pmeEquipmentSchema);
