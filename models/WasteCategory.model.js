const mongoose = require('mongoose');

const categorySchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  code: {
    type: String,
    required: true,
    unique: true,
    uppercase: true,
    trim: true
  },
  description: String,
  icon: String, // Icon name or URL
  color: String, // Hex color code
  isActive: {
    type: Boolean,
    default: true
  },
  // Pricing info (if applicable)
  basePrice: {
    type: Number,
    default: 0
  },
  unit: {
    type: String,
    enum: ['kg', 'tonnes', 'unit'],
    default: 'kg'
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('WasteCategory', categorySchema);

