const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema({
  commune: { type: String, trim: true, index: true },
  pme: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  ztt: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  factory: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  userName: String,
  action: { type: String, required: true },
  entityType: { type: String, enum: ['report', 'zone', 'user', 'commune', 'actor', 'collection', 'team', 'employee', 'pme', 'delivery', 'lot', 'site', 'supply', 'raw_lot', 'production', 'product', 'order', 'article', 'message', 'client', 'subscription', 'invoice', 'vehicle', 'equipment', 'incident', 'tour', 'inventory', 'residue', 'worker', 'case', 'campaign', 'inspection', 'quote', 'machine', 'supplier'], required: true },
  entityId: { type: mongoose.Schema.Types.ObjectId },
  entityLabel: String,
  before: mongoose.Schema.Types.Mixed,
  after: mongoose.Schema.Types.Mixed,
  reason: String
}, { timestamps: { createdAt: true, updatedAt: false } });

auditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
