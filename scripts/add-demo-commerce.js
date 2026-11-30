// Données de démonstration du commerce : annonces validées par CoVaDeS, une annonce à valider, deux commandes.
// Ne s'exécute que sur une base dont le nom se termine par _demo. Sans effet si des commandes existent déjà.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const User = require('../models/User.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const Order = require('../models/Order.model');

const DAY = 24 * 3600 * 1000;
const ago = (days) => new Date(Date.now() - days * DAY);

async function run() {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) {
    console.error('Refus : ce script ne s’exécute que sur une base dont le nom se termine par _demo.');
    process.exit(1);
  }
  await mongoose.connect(uri);
  const factory = await User.findOne({ phone: '+224620000006' });
  const admin = await User.findOne({ role: 'admin' });
  const buyers = await User.find({ phone: { $in: ['+224620000020', '+224620000021'] } }).sort({ phone: 1 });
  if (!factory || buyers.length < 2) {
    console.error('Comptes de démonstration introuvables : lancez d’abord seed-demo.js.');
    return mongoose.disconnect();
  }
  if (await Order.exists({ factory: factory._id })) {
    console.log('Données du commerce déjà présentes.');
    return mongoose.disconnect();
  }

  factory.set('factoryInfo.orangeMoney', '+224620000006');
  factory.set('factoryInfo.pickupAddress', 'Zone industrielle de Matoto, entrée nord');
  await factory.save();

  const products = await FactoryProduct.find({ factory: factory._id }).sort({ createdAt: 1 });
  const byName = (start) => products.find((p) => p.name.startsWith(start));
  const decidedBy = admin?.name || 'Administration CoVaDeS';
  // Trois annonces validées par CoVaDeS ; le compost reste à valider (démonstration de la modération)
  for (const p of products) {
    if (p.name.startsWith('Compost')) {
      p.set({ 'listing.status': 'en_attente', 'listing.submittedAt': ago(1), isPublished: false });
    } else {
      p.set({ 'listing.status': 'publiée', 'listing.submittedAt': ago(6), 'listing.decidedAt': ago(5), 'listing.decidedBy': decidedBy, isPublished: true, publishedDate: ago(5) });
    }
    await p.save();
  }

  const line = (p, quantity) => ({ product: p._id, name: p.name, ref: p.ref, unit: p.unit || 'pièce', unitPrice: p.price, quantity, total: p.price * quantity });
  const entry = (user, side, status, action, at, detail) => ({ by: user._id, byName: user.name, side, status, action, at, detail });

  // 1. Commande à confirmer
  const paves = byName('Pavés');
  if (paves) {
    const [mamadou] = buyers;
    await Order.create({
      buyer: mamadou._id, buyerName: mamadou.name, buyerPhone: mamadou.phone, factory: factory._id,
      items: [line(paves, 200)], subtotal: paves.price * 200, total: paves.price * 200,
      fulfilment: { mode: 'retrait', phone: mamadou.phone, notes: 'Pour la cour de l’école, je passe avec un camion.' },
      history: [entry(mamadou, 'acheteur', 'en_attente', 'Commande passée', ago(0.2))],
      createdAt: ago(0.2),
    });
  }

  // 2. Commande confirmée en livraison, paiement Orange Money déclaré à vérifier
  const seau = byName('Seau');
  if (seau) {
    const fatoumata = buyers[1];
    const subtotal = seau.price * 4;
    const fee = 15000;
    await Order.create({
      buyer: fatoumata._id, buyerName: fatoumata.name, buyerPhone: fatoumata.phone, factory: factory._id,
      items: [line(seau, 4)], subtotal, deliveryFee: fee, total: subtotal + fee,
      fulfilment: { mode: 'livraison', address: 'Rue RO-112', commune: 'Ratoma', quartier: 'Kipé', landmark: 'Face à la pharmacie', phone: fatoumata.phone, plannedAt: new Date(Date.now() + DAY) },
      status: 'confirmée', stockReserved: true,
      payments: [{ method: 'orange_money', amount: subtotal + fee, reference: 'MP261127.0912.B40217', source: 'acheteur', state: 'déclaré', by: fatoumata._id, byName: fatoumata.name, at: ago(0.1) }],
      history: [
        entry(fatoumata, 'acheteur', 'en_attente', 'Commande passée', ago(1)),
        entry(factory, 'usine', 'confirmée', 'Commande confirmée', ago(0.5), `Frais de livraison : ${fee.toLocaleString('fr-FR')} GNF`),
        entry(fatoumata, 'acheteur', 'confirmée', 'Paiement déclaré', ago(0.1), `${(subtotal + fee).toLocaleString('fr-FR')} GNF · Orange Money · réf. MP261127.0912.B40217`),
      ],
      createdAt: ago(1),
    });
    await FactoryProduct.updateOne({ _id: seau._id }, { $inc: { stock: -4, reserved: 4 } });
  }

  console.log('Commerce : 3 annonces validées, 1 à valider, 2 commandes de démonstration.');
  await mongoose.disconnect();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
