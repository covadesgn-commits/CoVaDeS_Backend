const mongoose = require('mongoose');

// Numérotation continue des devis et factures, par usine et par année (DEV-2026-0001, FAC-2026-0001)
const factoryCounterSchema = new mongoose.Schema({
  factory: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  key: { type: String, required: true },
  seq: { type: Number, default: 0 }
});
factoryCounterSchema.index({ factory: 1, key: 1 }, { unique: true });

const FactoryCounter = mongoose.model('FactoryCounter', factoryCounterSchema);

async function nextNumber(factory, prefix) {
  const year = new Date().getFullYear();
  const key = `${prefix}-${year}`;
  const doc = await FactoryCounter.findOneAndUpdate({ factory, key }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  return `${key}-${String(doc.seq).padStart(4, '0')}`;
}

module.exports = FactoryCounter;
module.exports.nextNumber = nextNumber;
