const mongoose = require('mongoose');

const COLLECTION_STATUSES = [
  'en_attente', 'acceptée', 'planifiée', 'équipe_affectée', 'en_route', 'sur_site', 'collecte_en_cours',
  'collectée', 'en_transport', 'livrée_ztt', 'réception_confirmée', 'clôturée',
  // statuts complémentaires
  'refusée', 'annulée', 'reportée', 'impossible', 'contestée'
];

const COLLECTION_ORIGINS = ['signalement', 'abonnement', 'client', 'tournée', 'mairie', 'contrat', 'urgence'];

const historySchema = new mongoose.Schema({
  status: String,
  from: String,
  action: String,
  reason: String,
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: String,
  byRole: String,
  // Saisie terrain : heure réelle de l'action (si faite hors ligne) et canal (web, app)
  clientAt: Date,
  via: String,
  at: { type: Date, default: Date.now }
}, { _id: false });

// Une collecte est traçable de sa création jusqu'à la confirmation de réception par la ZTT.
const collectionSchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  pme: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  origin: { type: String, enum: COLLECTION_ORIGINS, required: true },
  report: { type: mongoose.Schema.Types.ObjectId, ref: 'CitizenReport', default: null },
  zone: { type: mongoose.Schema.Types.ObjectId, ref: 'Zone', default: null },

  client: {
    name: { type: String, trim: true },
    phone: { type: String, trim: true }
  },
  location: {
    type: { type: String, enum: ['Point'], default: 'Point' },
    coordinates: { type: [Number], default: undefined },
    address: String,
    commune: String,
    quartier: String,
    sector: String,
    landmark: String
  },

  wasteType: { type: String, default: 'autre' },
  hazardous: { type: Boolean, default: false },
  estimatedWeight: { type: Number, default: 0 },
  scheduledDate: Date,
  slot: { type: String, trim: true }, // ex. 08:00-10:00

  team: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeTeam', default: null },
  collector: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeEmployee', default: null },
  vehicle: { type: String, trim: true },
  destinationZtt: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  // Abonnement et tournée de rattachement (gestion avancée PME)
  subscription: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeSubscription', default: null },
  pmeClient: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeClient', default: null },
  tour: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeTour', default: null },

  status: { type: String, enum: COLLECTION_STATUSES, default: 'en_attente', index: true },
  statusReason: String,

  // Preuves de réalisation
  collectedWeight: Number,
  photosBefore: [String],
  photosAfter: [String],
  observations: String,
  collectedAt: Date,

  // Livraison à la ZTT : quantité déclarée et quantité reçue ne s'écrasent jamais
  delivery: {
    ztt: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    declaredWeight: Number,
    declaredAt: Date,
    declaredBy: String,
    receivedWeight: Number,
    confirmedAt: Date,
    confirmedBy: String,
    gapReason: String,
    contestReason: String,
    zttEntry: { type: mongoose.Schema.Types.ObjectId, ref: 'ZTTEntry' }
  },

  history: [historySchema]
}, { timestamps: true });

collectionSchema.index({ pme: 1, status: 1, scheduledDate: 1 });
collectionSchema.index({ destinationZtt: 1, status: 1 });

// Référence courte et unique dérivée de l'identifiant (pas de compteur : aucun risque de collision)
collectionSchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `C-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('Collection', collectionSchema);
module.exports.COLLECTION_STATUSES = COLLECTION_STATUSES;
module.exports.COLLECTION_ORIGINS = COLLECTION_ORIGINS;
