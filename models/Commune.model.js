const mongoose = require('mongoose');

const communeSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, unique: true },
  code: { type: String, trim: true },
  region: { type: String, trim: true },
  prefecture: { type: String, trim: true },
  address: { type: String, trim: true },
  phone: { type: String, trim: true },
  email: { type: String, trim: true, lowercase: true },
  responsible: { type: String, trim: true },
  sanitationService: { type: String, trim: true },
  settings: {
    urgentDelayHours: { type: Number, default: 48, min: 1 },
    normalDelayHours: { type: Number, default: 72, min: 1 },
    uncollectedAlertDays: { type: Number, default: 7, min: 1 },
    zttSaturationPercent: { type: Number, default: 85, min: 1, max: 100 },
    unit: { type: String, enum: ['kg', 'tonnes'], default: 'kg' }
  }
}, { timestamps: true });

module.exports = mongoose.model('Commune', communeSchema);
