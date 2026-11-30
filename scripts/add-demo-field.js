// Comptes personnels de démonstration pour l'application terrain (un compte par collecteur).
// Ne s'exécute que sur une base dont le nom se termine par _demo. Peut être relancé sans doublon.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const User = require('../models/User.model');
const PmeEmployee = require('../models/PmeEmployee.model');

const PASSWORD = process.env.DEMO_PASSWORD || 'Demo2026!';

// Employés de Salubrité Plus (PME +224620000003) qui reçoivent un accès
const ACCOUNTS = [
  { name: 'Moussa Keïta', profile: 'collecteur' },
  { name: 'Sékou Condé', profile: 'chef_equipe' },
];

async function run() {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) {
    console.error('Refus : ce script ne s’exécute que sur une base dont le nom se termine par _demo.');
    process.exit(1);
  }
  await mongoose.connect(uri);
  const pme = await User.findOne({ phone: '+224620000003' });
  if (!pme) {
    console.error('PME de démonstration introuvable : lancez d’abord seed-demo.js et add-demo-pme.js.');
    return mongoose.disconnect();
  }
  for (const { name, profile } of ACCOUNTS) {
    const employee = await PmeEmployee.findOne({ pme: pme._id, name });
    if (!employee?.phone) {
      console.log(`${name} : fiche employé introuvable, ignoré.`);
      continue;
    }
    if (employee.account || (await User.exists({ phone: employee.phone }))) {
      console.log(`${name} : accès déjà présent (${employee.phone}).`);
      continue;
    }
    const account = await User.create({
      name,
      phone: employee.phone,
      password: PASSWORD,
      role: 'pme',
      isPhoneVerified: true,
      accountStatus: 'active',
      location: pme.location,
      pmeInfo: { site: pme._id, profile, employee: employee._id, createdBy: pme._id, businessName: pme.pmeInfo?.businessName },
    });
    employee.account = account._id;
    await employee.save();
    console.log(`${name} (${profile}) : accès créé, ${employee.phone}.`);
  }
  await mongoose.disconnect();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
