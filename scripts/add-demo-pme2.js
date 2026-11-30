// Données de démonstration de la gestion avancée PME (priorité 2) pour Salubrité Plus (+224620000003) :
// formules, clients, abonnements, factures, véhicules, équipements, incidents et une tournée.
// Ne s'exécute que sur une base dont le nom se termine par _demo. Sans effet si déjà présentes.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const User = require('../models/User.model');
const PmeTeam = require('../models/PmeTeam.model');
const PmeEmployee = require('../models/PmeEmployee.model');
const PmeClient = require('../models/PmeClient.model');
const PmePlan = require('../models/PmePlan.model');
const PmeSubscription = require('../models/PmeSubscription.model');
const PmeInvoice = require('../models/PmeInvoice.model');
const PmeVehicle = require('../models/PmeVehicle.model');
const PmeEquipment = require('../models/PmeEquipment.model');
const PmeIncident = require('../models/PmeIncident.model');
const PmeTour = require('../models/PmeTour.model');
const Collection = require('../models/Collection.model');

const DAY = 24 * 3600 * 1000;
const ago = (days) => new Date(Date.now() - days * DAY);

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
  if (await PmePlan.exists({ pme: pme._id })) {
    console.log('Gestion avancée PME déjà présente.');
    return mongoose.disconnect();
  }
  const by = pme.name;
  const teams = await PmeTeam.find({ pme: pme._id, isActive: true }).sort({ name: 1 });
  const kipe = teams.find((t) => t.name.includes('Kipé')) ?? teams[0];
  const kaporo = teams.find((t) => t.name.includes('Kaporo')) ?? teams[1] ?? teams[0];
  const moussa = await PmeEmployee.findOne({ pme: pme._id, name: 'Moussa Keïta' });
  const ousmane = await PmeEmployee.findOne({ pme: pme._id, name: 'Ousmane Touré' });

  const [menage, commerce] = await PmePlan.create([
    { pme: pme._id, name: 'Ménage · 2 passages', frequency: 'plusieurs_par_semaine', visitsPerWeek: 2, price: 40000, billing: 'mensuel', description: 'Ramassage des ordures ménagères deux fois par semaine.' },
    { pme: pme._id, name: 'Commerce · tous les jours', frequency: 'quotidienne', price: 300000, billing: 'mensuel', description: 'Restaurants et boutiques : passage du lundi au samedi.' },
  ]);
  await PmePlan.create({ pme: pme._id, name: 'Enlèvement ponctuel', frequency: 'ponctuelle', price: 75000, billing: 'par_passage' });

  const [famille, damier, ecole] = await PmeClient.create([
    { pme: pme._id, name: 'Famille Bah', kind: 'ménage', phone: '+224622334455', quartier: 'Kipé', commune: 'Ratoma', address: 'Rue KI-112', wasteTypes: ['organique', 'plastique'] },
    { pme: pme._id, name: 'Restaurant Le Damier', kind: 'restaurant', phone: '+224621445566', contactName: 'Mme Camara', quartier: 'Kaporo', commune: 'Ratoma', address: 'Corniche Nord', wasteTypes: ['organique'] },
    { pme: pme._id, name: 'École primaire de Kipé', kind: 'école', phone: '+224622778899', contactName: 'M. le Directeur', quartier: 'Kipé', commune: 'Ratoma', wasteTypes: ['papier', 'plastique'] },
  ]);

  const subFamille = await PmeSubscription.create({ pme: pme._id, client: famille._id, plan: menage._id, planName: menage.name, frequency: menage.frequency, price: menage.price, billing: menage.billing, days: ['mardi', 'vendredi'], slot: '07:00-09:00', team: kipe?._id, startDate: ago(60), history: [{ action: 'Souscription', detail: `${menage.name} · 40 000 GNF`, byName: by, at: ago(60) }] });
  const subDamier = await PmeSubscription.create({ pme: pme._id, client: damier._id, plan: commerce._id, planName: commerce.name, frequency: commerce.frequency, price: commerce.price, billing: commerce.billing, days: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'], slot: '21:00-23:00', team: kaporo?._id, startDate: ago(40), endDate: new Date(Date.now() + 20 * DAY), history: [{ action: 'Souscription', detail: `${commerce.name} · 300 000 GNF`, byName: by, at: ago(40) }] });
  await PmeSubscription.create({ pme: pme._id, client: ecole._id, plan: menage._id, planName: menage.name, frequency: menage.frequency, price: menage.price, billing: menage.billing, days: ['lundi', 'jeudi'], team: kipe?._id, startDate: ago(90), status: 'suspendue', history: [{ action: 'Souscription', byName: by, at: ago(90) }, { action: 'Suspension', detail: 'Vacances scolaires', byName: by, at: ago(10) }] });

  const invPaid = new PmeInvoice({ pme: pme._id, client: famille._id, subscription: subFamille._id, label: `${menage.name} · novembre 2026`, amount: 40000, createdBy: by });
  const p1 = invPaid.payments.create({ method: 'orange_money', amount: 40000, reference: 'MP261103.0815.C21540', byName: by, at: ago(25) });
  p1.receiptRef = `REC-${String(p1._id).slice(-6).toUpperCase()}`;
  invPaid.payments.push(p1);
  Object.assign(invPaid, { paid: 40000, status: 'payée' });
  await invPaid.save();
  const invPartial = new PmeInvoice({ pme: pme._id, client: damier._id, subscription: subDamier._id, label: `${commerce.name} · novembre 2026`, amount: 300000, dueDate: ago(-5), createdBy: by });
  const p2 = invPartial.payments.create({ method: 'cash', amount: 150000, byName: by, at: ago(8) });
  p2.receiptRef = `REC-${String(p2._id).slice(-6).toUpperCase()}`;
  invPartial.payments.push(p2);
  Object.assign(invPartial, { paid: 150000, status: 'partielle' });
  await invPartial.save();

  const [tr01, camion] = await PmeVehicle.create([
    { pme: pme._id, code: 'TR-01', type: 'tricycle', capacityKg: 400, team: kipe?._id, nextMaintenance: new Date(Date.now() + 2 * DAY), logs: [{ kind: 'carburant', date: ago(3), cost: 95000, liters: 8, byName: by }, { kind: 'entretien', date: ago(28), cost: 60000, note: 'Vidange et freins', byName: by }] },
    { pme: pme._id, code: 'RC-3305-C', type: 'camion', plate: 'RC-3305-C', capacityKg: 3500, team: kaporo?._id, logs: [{ kind: 'carburant', date: ago(2), cost: 480000, liters: 40, byName: by }] },
  ]);
  await PmeVehicle.create({ pme: pme._id, code: 'CH-02', type: 'charrette', capacityKg: 150, status: 'en_panne', statusReason: 'Roue cassée', logs: [{ kind: 'panne', date: ago(1), note: 'Roue cassée', byName: by }] });

  await PmeEquipment.create([
    { pme: pme._id, name: 'Gants', quantity: 36, minQty: 10, movements: [{ kind: 'entrée', qty: 40, byName: by, at: ago(30) }, { kind: 'dotation', qty: 4, employee: moussa?._id, employeeName: moussa?.name, byName: by, at: ago(20) }] },
    { pme: pme._id, name: 'Bottes', quantity: 4, minQty: 5, movements: [{ kind: 'entrée', qty: 12, byName: by, at: ago(60) }, { kind: 'dotation', qty: 8, byName: by, at: ago(55) }] },
    { pme: pme._id, name: 'Gilets', quantity: 15, minQty: 5, movements: [{ kind: 'entrée', qty: 15, byName: by, at: ago(45) }] },
  ]);

  await PmeIncident.create([
    { pme: pme._id, type: 'route_inaccessible', severity: 'moyenne', occurredAt: ago(0.2), location: { quartier: 'Kaporo', address: 'Carrefour Kaporo rails' }, description: 'Route inondée après la pluie de cette nuit, le camion ne peut pas passer.', vehicle: camion._id, employees: ousmane ? [ousmane._id] : [], reportedBy: ousmane?.name ?? by, history: [{ action: 'Déclaration', detail: 'moyenne', byName: ousmane?.name ?? by, at: ago(0.2) }] },
    { pme: pme._id, type: 'reclamation_client', severity: 'faible', occurredAt: ago(6), client: famille._id, description: 'Le passage de vendredi n’a pas eu lieu.', status: 'clos', resolution: 'Passage rattrapé samedi matin, client prévenu.', reportedBy: by, history: [{ action: 'Déclaration', byName: by, at: ago(6) }, { action: 'Suivi', detail: 'Statut : ouvert → clos', byName: by, at: ago(5) }] },
  ]);

  // Une tournée aujourd'hui pour l'équipe Kipé avec les collectes encore à faire du jour (ou sans date)
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const open = await Collection.find({ pme: pme._id, tour: null, status: { $in: ['acceptée', 'planifiée', 'équipe_affectée'] } }).limit(3);
  const tour = await PmeTour.create({ pme: pme._id, date: start, startTime: '07:00', kind: 'quotidienne', teams: [kipe._id], vehicle: tr01._id, quartiers: ['Kipé'], collections: open.map((c) => c._id), destinationZtt: pme.pmeInfo?.defaultZtt ?? null, history: [{ action: 'Création', detail: `${open.length} collecte(s)`, byName: by }] });
  await Collection.updateMany({ _id: { $in: open.map((c) => c._id) } }, { $set: { tour: tour._id, team: kipe._id, vehicle: 'TR-01', scheduledDate: start } });

  console.log('Gestion avancée PME : 3 formules, 3 clients, 3 abonnements, 2 factures, 3 véhicules, 3 équipements, 2 incidents, 1 tournée.');
  await mongoose.disconnect();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
