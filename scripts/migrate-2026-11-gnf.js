// Migration (étape 2 de la modernisation) : passe en GNF les produits et paiements enregistrés en XOF.
// Sans effet si elle a déjà été appliquée. Usage : node scripts/migrate-2026-11-gnf.js
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const mongoose = require('mongoose');

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const products = await db.collection('factoryproducts').updateMany({ currency: { $ne: 'GNF' } }, { $set: { currency: 'GNF' } });
  const payments = await db.collection('payments').updateMany({ currency: { $ne: 'GNF' } }, { $set: { currency: 'GNF' } });
  console.log(`Produits passés en GNF : ${products.modifiedCount} · paiements : ${payments.modifiedCount}`);
  await mongoose.disconnect();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
