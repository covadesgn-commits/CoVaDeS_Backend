const mongoose = require('mongoose');

// Commande passée sur la marketplace CoVaDeS. Une commande concerne une seule usine :
// le panier est découpé par usine. Les prix sont figés au moment de la commande.
const ORDER_STATUSES = ['en_attente', 'confirmée', 'prête', 'expédiée', 'livrée', 'refusée', 'annulée'];
const PAYMENT_METHODS = ['cash', 'orange_money', 'mtn_momo', 'virement'];

const itemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'FactoryProduct', required: true },
  name: String,
  ref: String,
  unit: String,
  unitPrice: { type: Number, min: 0, required: true },
  quantity: { type: Number, min: 1, required: true },
  total: { type: Number, min: 0, required: true }
}, { _id: false });

// Paiement saisi à la main (pas encore d'intégration Orange Money / MTN) :
// l'acheteur déclare sa référence de transaction, l'usine confirme la réception des fonds.
const paymentSchema = new mongoose.Schema({
  method: { type: String, enum: PAYMENT_METHODS, required: true },
  amount: { type: Number, min: 1, required: true },
  reference: { type: String, trim: true },
  source: { type: String, enum: ['acheteur', 'usine'], required: true },
  state: { type: String, enum: ['déclaré', 'confirmé', 'rejeté'], default: 'déclaré' },
  note: String,
  at: { type: Date, default: Date.now },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: String,
  checkedAt: Date,
  checkedBy: String,
  rejectReason: String
});

const historySchema = new mongoose.Schema({
  status: String,
  action: String,
  detail: String,
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: String,
  side: { type: String, enum: ['acheteur', 'usine', 'covades'] },
  at: { type: Date, default: Date.now }
}, { _id: false });

const orderSchema = new mongoose.Schema({
  ref: { type: String, unique: true },
  // Acheteur avec compte, ou achat express sans compte (invité identifié par son nom et son téléphone)
  buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  guest: { type: Boolean, default: false },
  // Lien de suivi privé de l'invité : seule son empreinte est stockée
  accessTokenHash: { type: String, select: false },
  // Identifiant d'envoi choisi par le navigateur : un double envoi ne crée pas deux commandes
  clientKey: { type: String, select: false },
  // Code SMS pour retrouver une commande depuis un autre appareil
  recovery: {
    codeHash: { type: String, select: false },
    expiresAt: { type: Date, select: false },
    attempts: { type: Number, default: 0, select: false }
  },
  buyerName: String,
  buyerPhone: String,
  factory: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  items: { type: [itemSchema], validate: (v) => v.length > 0 },
  subtotal: { type: Number, min: 0, required: true },
  deliveryFee: { type: Number, min: 0, default: 0 },
  total: { type: Number, min: 0, required: true },
  currency: { type: String, enum: ['GNF'], default: 'GNF' },
  fulfilment: {
    mode: { type: String, enum: ['retrait', 'livraison'], required: true },
    address: String,
    commune: String,
    quartier: String,
    landmark: String,
    phone: String,
    notes: String,
    plannedAt: Date
  },
  status: { type: String, enum: ORDER_STATUSES, default: 'en_attente', index: true },
  statusReason: String,
  payments: [paymentSchema],
  // Moyen de paiement choisi à la commande : Orange Money, MTN Mobile Money ou espèces à la remise
  paymentChoice: { type: String, enum: ['orange_money', 'mtn_momo', 'cash'], default: 'cash' },
  paid: { type: Number, default: 0 },
  paymentStatus: { type: String, enum: ['non_payée', 'partielle', 'payée'], default: 'non_payée' },
  // Les quantités ont été retirées du stock vendable (à la confirmation) puis comptées comme vendues (à la remise)
  stockReserved: { type: Boolean, default: false },
  history: [historySchema]
}, { timestamps: true });

orderSchema.index({ factory: 1, status: 1, createdAt: -1 });
orderSchema.index({ buyerPhone: 1, guest: 1 });
orderSchema.index({ clientKey: 1 }, { unique: true, sparse: true });

orderSchema.pre('save', function setRef(next) {
  if (!this.ref) this.ref = `CMD-${String(this._id).slice(-6).toUpperCase()}`;
  next();
});

module.exports = mongoose.model('Order', orderSchema);
module.exports.ORDER_STATUSES = ORDER_STATUSES;
module.exports.PAYMENT_METHODS = PAYMENT_METHODS;
