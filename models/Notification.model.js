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
      'collection_scheduled',
      'material_available',
      'pickup_request',
      'new_order',
      'order_confirmed',
      'order_status_update',
      'product_order',
      'payment_received',
      'system_alert',
      'pme_registration',
      'pme_validation',
      'pme_rejection',
      'ztt_registration',
      'ztt_validation',
      'ztt_rejection',
      'new_message',
      'new_subscription',
      'new_report',
      'report_created',
      'prestation_request',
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
      enum: ['report', 'material', 'product', 'payment', 'user', 'order', 'other']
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
  metadata: mongoose.Schema.Types.Mixed
}, {
  timestamps: true
});

notificationSchema.index({ user: 1, isRead: 1 });
notificationSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);

