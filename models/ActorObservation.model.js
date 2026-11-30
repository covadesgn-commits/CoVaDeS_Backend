const mongoose = require('mongoose');

const actorObservationSchema = new mongoose.Schema({
  commune: { type: String, required: true, trim: true, index: true },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  authorName: String,
  text: { type: String, required: true, trim: true }
}, { timestamps: true });

module.exports = mongoose.model('ActorObservation', actorObservationSchema);
