const mongoose = require('mongoose');

const pmeTeamSchema = new mongoose.Schema({
  pme: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true },
  leader: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeEmployee', default: null },
  members: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PmeEmployee' }],
  // Statut posé par la PME ; "en mission" est aussi déduit des collectes en cours
  availability: {
    type: String,
    enum: ['disponible', 'indisponible'],
    default: 'disponible'
  },
  vehicle: { type: String, trim: true }, // charrette, tricycle, moto avec remorque, camion...
  zones: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Zone' }],
  sharedPhone: { type: String, trim: true },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('PmeTeam', pmeTeamSchema);
