const mongoose = require('mongoose');

// Mémoire des opérations déjà traitées, pour qu'un envoi répété (réseau coupé, nouvel essai,
// file hors ligne de l'application) ne soit exécuté qu'une fois. La clé est choisie par le client.
const idempotencyRecordSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  key: { type: String, required: true },
  scope: { type: String, required: true }, // ex. « POST /api/reports » ou « sync mission.status »
  state: { type: String, enum: ['pending', 'done'], default: 'pending' },
  statusCode: Number,
  body: mongoose.Schema.Types.Mixed,
  createdAt: { type: Date, default: Date.now, expires: 7 * 24 * 3600 } // oublié après 7 jours
});

idempotencyRecordSchema.index({ user: 1, key: 1 }, { unique: true });

module.exports = mongoose.model('IdempotencyRecord', idempotencyRecordSchema);
