const mongoose = require('mongoose');

// Abonnement d'un client à une formule : les conditions sont figées à la souscription
const STATUSES = ['active', 'suspendue', 'résiliée', 'expirée'];
const DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

const pmeSubscriptionSchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  pme: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  client: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeClient', required: true, index: true },
  plan: { type: mongoose.Schema.Types.ObjectId, ref: 'PmePlan', required: true },
  planName: String,
  frequency: String,
  price: { type: Number, min: 0, required: true },
  billing: String,
  days: [{ type: String, enum: DAYS }],
  slot: String,
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeTeam', default: null },
  startDate: { type: Date, required: true },
  endDate: Date,
  status: { type: String, enum: STATUSES, default: 'active', index: true },
  conditions: { type: String, trim: true, maxlength: 1000 },
  history: [{ action: String, detail: String, byName: String, at: { type: Date, default: Date.now } }]
}, { timestamps: true });

pmeSubscriptionSchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `AB-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('PmeSubscription', pmeSubscriptionSchema);
module.exports.STATUSES = STATUSES;
module.exports.DAYS = DAYS;
