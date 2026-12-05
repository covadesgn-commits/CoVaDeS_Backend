const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  type: {
    type: String,
    enum: ['orange_money', 'mtn_momo', 'momo', 'cash', 'simulation', 'other'],
    required: true
  },
  amount: {
    type: Number,
    required: true,
    min: 0
  },
  currency: {
    type: String,
    enum: ['GNF', 'XOF', 'EUR', 'USD'],
    default: 'GNF'
  },
  status: {
    type: String,
    enum: ['pending', 'processing', 'completed', 'failed', 'cancelled', 'refunded'],
    default: 'pending'
  },
  // Payment purpose
  purpose: {
    type: String,
    enum: ['product_purchase', 'service_fee', 'subscription', 'other'],
    required: true
  },
  // Related entities (hydration manuelle sans refPath fragile)
  relatedEntity: {
    type: {
      type: String,
      enum: ['product', 'report', 'service', 'subscription', 'prestation', 'order', 'other']
    },
    id: {
      type: mongoose.Schema.Types.ObjectId
    }
  },
  // Payment provider details
  providerTransactionId: String,
  providerResponse: mongoose.Schema.Types.Mixed,
  // Payment details
  phoneNumber: String, // For mobile money
  transactionDate: Date,
  completedDate: Date,
  failureReason: String,
  metadata: mongoose.Schema.Types.Mixed
}, {
  timestamps: true
});

paymentSchema.index({ user: 1 });
paymentSchema.index({ status: 1 });
paymentSchema.index({ type: 1 });
paymentSchema.index({ providerTransactionId: 1 });

module.exports = mongoose.model('Payment', paymentSchema);

