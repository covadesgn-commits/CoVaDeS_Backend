const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  type: {
    type: String,
    enum: [
      'report_status_update',
      'report_assigned',
      'new_report',
      'prestation',
      'prestation_request',
      'new_subscription',
      'collection_scheduled',
      'material_available',
      'pickup_request',
      'product_order',
      'payment_received',
      'system_alert',
      'pme_registration',
      'ztt_registration',
      'pme_validation',
      'ztt_validation',
      'other'
    ],
    required: true
  },
  title: {
    type: String,
    required: true
  },
  message: {
    type: String,
    required: true
  },
  relatedEntity: {
    type: {
      type: String,
      enum: ['report', 'material', 'product', 'payment', 'user', 'subscription', 'prestation', 'other']
    },
    id: {
      type: mongoose.Schema.Types.ObjectId,
      refPath: 'relatedEntity.type'
    }
  },
  isRead: {
    type: Boolean,
    default: false
  },
  readAt: Date,
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'urgent'],
    default: 'medium'
  },
  actionUrl: String, // URL to navigate when notification is clicked
  metadata: mongoose.Schema.Types.Mixed,
  // Push Notification delivery tracking
  pushStatus: {
    type: String,
    enum: ['pending', 'sent', 'failed', 'no_token', 'skipped'],
    default: 'pending'
  },
  pushError: String,
  pushSentAt: Date
}, {
  timestamps: true
});

notificationSchema.index({ user: 1, isRead: 1 });
notificationSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);

