require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const User = require('../models/User.model');
const Zone = require('../models/Zone.model');
const CitizenReport = require('../models/CitizenReport.model');

const PASSWORD = process.env.DEMO_PASSWORD || 'Demo2026!';
const CENTER = [-13.676, 9.548];
const square = ([lng, lat], d = 0.006) => [[[lng - d, lat - d], [lng + d, lat - d], [lng + d, lat + d], [lng - d, lat + d], [lng - d, lat - d]]];

async function run() {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) {
    console.error('Refus : ce script ne s’exécute que sur une base dont le nom se termine par _demo.');
    process.exit(1);
  }
  await mongoose.connect(uri);

  if (await User.findOne({ phone: '+224620000007' })) {
    console.log('Commune de Dixinn déjà présente.');
    return mongoose.disconnect();
  }

  const zone = await Zone.create({
    name: 'Zone Dixinn Centre',
    commune: 'Dixinn',
    quartier: 'Dixinn Centre',
    center: { type: 'Point', coordinates: CENTER },
    boundaries: { type: 'Polygon', coordinates: square(CENTER) },
  });
  const place = { type: 'Point', coordinates: CENTER, commune: 'Dixinn', quartier: 'Dixinn Centre', address: 'Dixinn Centre' };
  await User.create({ name: 'Ousmane Barry', phone: '+224620000007', role: 'mairie', password: PASSWORD, isPhoneVerified: true, mairieInfo: { commune: 'Dixinn', department: 'Service salubrité' }, location: place });
  const citizen = await User.create({ name: 'Kadiatou Keïta', phone: '+224620000013', role: 'citizen', password: PASSWORD, isPhoneVerified: true, location: place });

  await CitizenReport.create([
    { citizen: citizen._id, category: 'plastique', description: 'Bouteilles près du marché de Dixinn', photos: ['/assets/covades-mark.png'], priority: 'haute', assignedZone: zone._id, location: { ...place, coordinates: [CENTER[0] + 0.002, CENTER[1] + 0.001] } },
    { citizen: citizen._id, category: 'organique', description: 'Ordures ménagères au carrefour', photos: ['/assets/covades-mark.png'], priority: 'moyenne', assignedZone: zone._id, location: { ...place, coordinates: [CENTER[0] - 0.002, CENTER[1] - 0.001] } },
  ]);

  console.log('Commune de Dixinn ajoutée : mairie +224620000007 (mot de passe ' + PASSWORD + '), 1 quartier, 2 signalements.');
  await mongoose.disconnect();
}

run().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect();
  process.exit(1);
});
