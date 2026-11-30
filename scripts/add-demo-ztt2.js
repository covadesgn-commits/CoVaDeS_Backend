// Données de démonstration de la gestion avancée ZTT (priorité 2) pour la ZTT de Lambanyi (+224620000005) :
// emplacements, contrôles qualité, équipements, personnel et présences, résidus, incident de sécurité.
// Ne s'exécute que sur une base dont le nom se termine par _demo. Sans effet si déjà présentes.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const User = require('../models/User.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const ZttResidue = require('../models/ZttResidue.model');
const ZttEquipment = require('../models/ZttEquipment.model');
const ZttWorker = require('../models/ZttWorker.model');
const ZttIncident = require('../models/ZttIncident.model');

const DAY = 24 * 3600 * 1000;
const ago = (days) => new Date(Date.now() - days * DAY);
const AREAS = [
  { name: 'Aire de réception', type: 'réception', capacityKg: 4000 },
  { name: 'Hangar plastiques', type: 'conformes', capacityKg: 3000 },
  { name: 'Hangar papier et métal', type: 'conformes', capacityKg: 2500 },
  { name: 'Quarantaine', type: 'quarantaine', capacityKg: 600 },
  { name: 'Zone résidus', type: 'résidus', capacityKg: 1000 },
  { name: 'Quai d’expédition', type: 'expédition', capacityKg: 2000 },
];

async function run() {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) {
    console.error('Refus : ce script ne s’exécute que sur une base dont le nom se termine par _demo.');
    process.exit(1);
  }
  await mongoose.connect(uri);
  const ztt = await User.findOne({ phone: '+224620000005' });
  if (!ztt) {
    console.error('ZTT de démonstration introuvable : lancez d’abord seed-demo.js.');
    return mongoose.disconnect();
  }
  if (await ZttEquipment.exists({ ztt: ztt._id })) {
    console.log('Gestion avancée ZTT déjà présente.');
    return mongoose.disconnect();
  }
  const by = 'Alpha Kourouma';
  const existing = ztt.zttInfo?.storageAreas ?? [];
  ztt.set('zttInfo.storageAreas', [...existing, ...AREAS.filter((a) => !existing.some((e) => e.name === a.name))]);
  await ztt.save();

  // Emplacement et contrôle qualité des lots en stock
  const lots = await MaterialAvailable.find({ ztt: ztt._id, status: { $in: ['disponible', 'demandé', 'réservé', 'prêt', 'bloqué'] } });
  for (const [i, lot] of lots.entries()) {
    lot.storageArea = lot.status === 'bloqué' ? 'Quarantaine' : ['réservé', 'prêt'].includes(lot.status) ? 'Quai d’expédition' : lot.material === 'plastique' ? 'Hangar plastiques' : 'Hangar papier et métal';
    if (i % 3 !== 2) {
      const grade = lot.status === 'bloqué' ? 'insuffisante' : i % 2 ? 'standard' : 'bonne';
      lot.grade = grade;
      lot.qcChecks.push({ cleanliness: grade !== 'insuffisante', humidity: grade !== 'insuffisante', contamination: true, visual: true, grade, note: grade === 'insuffisante' ? 'Humidité trop élevée' : undefined, byName: by, at: ago(i % 5) });
    }
    await lot.save();
  }

  const [scale, press] = await ZttEquipment.create([
    { ztt: ztt._id, name: 'Balance 3 t', kind: 'balance', nextMaintenance: new Date(Date.now() + 20 * DAY), logs: [{ kind: 'étalonnage', date: ago(40), cost: 250000, note: 'Étalonnage annuel', byName: by }] },
    { ztt: ztt._id, name: 'Presse à balles', kind: 'presse', status: 'en_maintenance', statusReason: 'Vérin hydraulique à remplacer', nextMaintenance: new Date(Date.now() + 2 * DAY), logs: [{ kind: 'panne', date: ago(3), note: 'Fuite d’huile au vérin', byName: by }] },
  ]);
  await ZttEquipment.create({ ztt: ztt._id, name: 'Bacs de tri (12)', kind: 'bac' });

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  await ZttWorker.create([
    { ztt: ztt._id, name: 'Mamadou Cissé', role: 'peseur', team: 'Matin', shift: '06:00-14:00', trainings: [{ title: 'Utilisation de la balance', date: ago(90) }], ppe: [{ item: 'Gants', givenAt: ago(30) }, { item: 'Gilet', givenAt: ago(30) }], attendance: [{ date: today, status: 'présent', byName: by }] },
    { ztt: ztt._id, name: 'Fanta Camara', role: 'trieur', team: 'Matin', shift: '06:00-14:00', trainings: [{ title: 'Déchets dangereux', date: ago(60) }], ppe: [{ item: 'Gants', givenAt: ago(10) }, { item: 'Masque', givenAt: ago(10) }], attendance: [{ date: today, status: 'retard', byName: by }] },
    { ztt: ztt._id, name: 'Ibrahima Barry', role: 'magasinier', team: 'Journée', shift: '08:00-17:00', attendance: [{ date: today, status: 'présent', byName: by }] },
    { ztt: ztt._id, name: 'Saliou Sow', role: 'trieur', team: 'Après-midi', shift: '14:00-22:00', ppe: [{ item: 'Bottes', givenAt: ago(80) }] },
  ]);

  const sorted = await ZTTEntry.findOne({ ztt: ztt._id, sortingCompleted: true }).sort({ updatedAt: -1 });
  await ZttResidue.create([
    { ztt: ztt._id, nature: 'Résidus de tri', quantityKg: 45, entry: sorted?._id ?? null, storageArea: 'Zone résidus', destination: 'Décharge de la Minière', createdBy: by },
    { ztt: ztt._id, nature: 'Piles et batteries', hazardous: true, quantityKg: 6, storageArea: 'Zone résidus', destination: 'Filière agréée piles', status: 'enlevé', removal: { date: ago(4), provider: 'Service municipal', vehicle: 'RC-2210', proofRef: 'BE-2026-088', byName: by }, createdBy: by },
  ]);

  await ZttIncident.create({
    ztt: ztt._id, type: 'presque_accident', severity: 'moyenne', occurredAt: ago(0.3), place: 'Aire de réception',
    description: 'Un camion a reculé sans guide près des trieurs. Aucun blessé.', actions: 'Rappel des consignes de circulation au chauffeur.',
    reportedBy: by, history: [{ action: 'Déclaration', detail: 'moyenne', byName: by, at: ago(0.3) }],
  });

  console.log(`Gestion avancée ZTT : ${AREAS.length} emplacements, ${lots.length} lots classés, 3 équipements, 4 agents, 2 résidus, 1 incident.`);
  await mongoose.disconnect();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
