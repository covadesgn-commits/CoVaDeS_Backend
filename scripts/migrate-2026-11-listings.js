// Migration (étape 6, commerce) : les annonces de la marketplace sont désormais validées par CoVaDeS.
// Les produits déjà publiés passent « en attente de validation » ; les autres deviennent des brouillons.
// Sans effet si elle a déjà été appliquée. Usage : node scripts/migrate-2026-11-listings.js
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const mongoose = require('mongoose');

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);
  const products = mongoose.connection.db.collection('factoryproducts');
  const now = new Date();
  const submitted = await products.updateMany(
    { 'listing.status': { $exists: false }, isPublished: true },
    { $set: { 'listing.status': 'en_attente', 'listing.submittedAt': now, isPublished: false } }
  );
  const drafts = await products.updateMany({ 'listing.status': { $exists: false } }, { $set: { 'listing.status': 'brouillon', isPublished: false } });
  const reserved = await products.updateMany({ reserved: { $exists: false } }, { $set: { reserved: 0 } });
  console.log(`Annonces à valider : ${submitted.modifiedCount} · brouillons : ${drafts.modifiedCount} · réservations initialisées : ${reserved.modifiedCount}`);
  await mongoose.disconnect();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
