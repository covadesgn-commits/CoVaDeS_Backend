const mongoose = require('mongoose');

const abonnementSchema = new mongoose.Schema({
  citizen: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Citoyen obligatoire']
  },
  pme: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'PME obligatoire']
  },
  amount: {
    type: Number,
    required: [true, 'Montant obligatoire'],
    default: 30000
  },
  currency: {
    type: String,
    enum: ['GNF', 'XOF', 'EUR', 'USD'],
    default: 'GNF'
  },
  status: {
    type: String,
    enum: ['active', 'cancelled', 'expired'],
    default: 'active'
  },
  startDate: {
    type: Date,
    default: Date.now
  },
  endDate: {
    type: Date,
    default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 jours
  },
  transactionId: {
    type: String,
    trim: true
  },
  reference: {
    type: String,
    trim: true
  },
  paymentMethod: {
    type: String,
    enum: ['orange_money', 'mtn_momo', 'momo', 'cash', 'simulation'],
    default: 'orange_money'
  },
  payment: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Payment',
    default: null
  }
}, {
  timestamps: true
});

abonnementSchema.index({ citizen: 1, status: 1 });
abonnementSchema.index({ pme: 1, status: 1 });

module.exports = mongoose.model('Abonnement', abonnementSchema);
