const mongoose = require('mongoose');

const subscriptionSchema = new mongoose.Schema({
  citizen: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  pme: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  status: {
    type: String,
    enum: ['active', 'expired', 'cancelled', 'pending'],
    default: 'active'
  },
  amount: {
    type: Number,
    required: true,
    default: 30000
  },
  startDate: {
    type: Date,
    default: Date.now
  },
  endDate: {
    type: Date
  },
  paymentHistory: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Payment'
  }],
  notes: String
}, {
  timestamps: true
});

subscriptionSchema.index({ citizen: 1, status: 1 });
subscriptionSchema.index({ pme: 1, status: 1 });

module.exports = mongoose.model('Subscription', subscriptionSchema);
