// Données de démonstration du module ZTT : paramètres du site, agents par profil et une demande d'usine.
// Ne s'exécute que sur une base dont le nom se termine par _demo.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const User = require('../models/User.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');

const PASSWORD = process.env.DEMO_PASSWORD || 'Demo2026!';

async function run() {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) {
    console.error('Refus : ce script ne s’exécute que sur une base dont le nom se termine par _demo.');
    process.exit(1);
  }
  await mongoose.connect(uri);

  const site = await User.findOne({ phone: '+224620000005' });
  const factory = await User.findOne({ phone: '+224620000006' });
  if (!site) {
    console.error('ZTT de démonstration introuvable : lancez d’abord seed-demo.js.');
    return mongoose.disconnect();
  }
  if (await User.exists({ phone: '+224620000030' })) {
    console.log('Données du module ZTT déjà présentes.');
    return mongoose.disconnect();
  }

  site.set('zttInfo.siteCode', 'ZTT-RAT-01');
  site.set('zttInfo.commune', 'Ratoma');
  site.set('zttInfo.quartier', 'Lambanyi');
  site.set('zttInfo.openingHours', 'Lundi au samedi, 7 h – 18 h');
  site.set('zttInfo.accessRules', 'Véhicules par l’entrée nord, déchargement uniquement sur l’aire de réception, gilet obligatoire.');
  site.set('zttInfo.gapThresholdPercent', 5);
  site.set('zttInfo.reservationDays', 7);
  site.set('zttInfo.lowStockKg', 50);
  site.set('zttInfo.acceptedCategories', ['plastique', 'papier', 'métal', 'verre', 'organique', 'textile']);
  site.set('zttInfo.subCategories', [
    { category: 'plastique', name: 'PET' },
    { category: 'plastique', name: 'PEHD' },
    { category: 'métal', name: 'Aluminium' },
    { category: 'métal', name: 'Fer' },
    { category: 'papier', name: 'Carton' },
  ]);
  site.set('zttInfo.storageAreas', [
    { name: 'Aire de réception', type: 'réception', capacityKg: 3000 },
    { name: 'Hangar A · matières conformes', type: 'conformes', capacityKg: 8000 },
    { name: 'Bac de quarantaine', type: 'quarantaine', capacityKg: 500 },
    { name: 'Aire des résidus', type: 'résidus', capacityKg: 2000 },
  ]);
  site.set('zttInfo.contacts', [{ name: 'Alpha Kourouma', role: 'Responsable du site', phone: '+224620000005' }]);
  await site.save();

  const agents = [
    ['Mamadou Cissé', '+224620000030', 'peseur'],
    ['Fanta Camara', '+224620000031', 'resp_tri'],
    ['Ibrahima Barry', '+224620000032', 'magasinier'],
  ];
  for (const [name, phone, profile] of agents) {
    await User.create({ name, phone, password: PASSWORD, role: 'ztt', isPhoneVerified: true, location: site.location, zttInfo: { site: site._id, profile, createdBy: site._id, centerName: site.zttInfo.centerName } });
  }

  // Une usine demande une partie d'un lot de plastique
  const lot = await MaterialAvailable.findOne({ ztt: site._id, status: 'disponible', material: 'plastique' }).sort({ quantity: -1 });
  if (lot && factory) {
    lot.status = 'demandé';
    lot.request = { factory: factory._id, quantity: Math.round(lot.quantity * 0.6), note: 'Pour la production de granulés', requestedAt: new Date() };
    await lot.save();
  }

  console.log('Module ZTT : paramètres du site, 3 agents (peseur, responsable de tri, magasinier) et une demande d’usine créés.');
  await mongoose.disconnect();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
