// Données de démonstration du module Usine, priorité 2, pour Plastiques de Guinée (+224620000006) :
// clients et fournisseurs, devis et factures (passés par le service : stock et numérotation cohérents),
// machines et carnet d'entretien, personnel et présences, incidents d'hygiène-sécurité.
// Ne s'exécute que sur une base dont le nom se termine par _demo. Sans effet si déjà présentes.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const User = require('../models/User.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const FactoryClient = require('../models/FactoryClient.model');
const FactorySupplier = require('../models/FactorySupplier.model');
const FactoryMachine = require('../models/FactoryMachine.model');
const FactoryWorker = require('../models/FactoryWorker.model');
const FactoryIncident = require('../models/FactoryIncident.model');
const Order = require('../models/Order.model');
const { permissionsFor } = require('../config/factoryPermissions');
const service = require('../services/factoryAdvanced.service');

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
  if (!factory) {
    console.error('Usine de démonstration introuvable : lancez d’abord seed-demo.js et add-demo-factory.js.');
    return mongoose.disconnect();
  }
  if (await FactoryClient.exists({ factory: factory._id })) {
    console.log('Module Usine priorité 2 déjà présent.');
    return mongoose.disconnect();
  }
  const by = factory.name;
  const req = { factory: { id: factory._id, permissions: permissionsFor(factory) }, user: { _id: factory._id, name: by } };
  const products = await FactoryProduct.find({ factory: factory._id }).lean();
  const product = (re) => products.find((p) => re.test(p.name));
  const paves = product(/Pavés/);
  const seau = product(/Seau/);
  const banc = product(/Banc/);

  // Clients et fournisseurs
  const btp = await service.saveClient(req, null, { name: 'Entreprise BTP Kaloum Bâtir', kind: 'entreprise', contactName: 'Sékou Touré', phone: '+224622450011', address: 'Avenue de la République', commune: 'Kaloum', taxId: 'NIF 2023-114578' });
  const ecole = await service.saveClient(req, null, { name: 'Groupe scolaire Les Palmiers', kind: 'administration', contactName: 'Mme Kaba', phone: '+224628330512', commune: 'Ratoma' });
  await service.saveClient(req, null, { name: 'Quincaillerie Madina Centre', kind: 'commerçant', phone: '+224621778899', commune: 'Matam' });
  await service.saveSupplier(req, null, { name: 'Guinée Pièces Industrielles', kind: 'pièces_détachées', supplies: 'Couteaux de broyeur, courroies', phone: '+224624010203', rating: 4, notes: 'Délai de 10 jours pour les pièces importées.' });
  await service.saveSupplier(req, null, { name: 'Station Total Bambeto', kind: 'énergie', supplies: 'Gasoil du groupe électrogène', phone: '+224625667788', rating: 3 });

  // Machines (noms déjà utilisés par les ordres de production de démonstration)
  const presse = await service.saveMachine(req, null, { name: 'Presse à injection', kind: 'injection', capacity: '40 seaux/h', nextMaintenance: new Date(Date.now() + 12 * DAY) });
  const broyeur = await service.saveMachine(req, null, { name: 'Broyeur et moules', kind: 'broyeur', capacity: '250 kg/h', nextMaintenance: new Date(Date.now() + 2 * DAY) });
  const laveuse = await service.saveMachine(req, null, { name: 'Laveuse à friction', kind: 'laveuse', capacity: '300 kg/h' });
  await service.addMachineLog(req, presse._id, { kind: 'entretien', date: ago(25), cost: 350000, downtimeHours: 4, note: 'Vidange hydraulique' });
  await service.addMachineLog(req, broyeur._id, { kind: 'panne', date: ago(9), downtimeHours: 18, note: 'Couteaux émoussés, broyage irrégulier' });
  await service.addMachineLog(req, broyeur._id, { kind: 'réparation', date: ago(8), cost: 1800000, note: 'Couteaux remplacés', backInService: true });
  await service.addMachineLog(req, laveuse._id, { kind: 'panne', date: ago(1), downtimeHours: 6, note: 'Moteur grillé après une coupure de courant' });

  // Personnel et présences
  const workers = [];
  for (const w of [
    { name: 'Kadiatou Soumah', role: 'conducteur_machine', team: 'Matin', shift: '07:00-15:00', machines: [presse._id], training: 'Conduite de la presse à injection', ppe: 'Gants anti-chaleur' },
    { name: 'Mamadou Diallo', role: 'opérateur', team: 'Matin', shift: '07:00-15:00', machines: [broyeur._id], training: 'Sécurité broyeur', ppe: 'Bouchons d’oreilles' },
    { name: 'Alseny Camara', role: 'technicien', team: 'Journée', shift: '08:00-17:00', machines: [presse._id, broyeur._id, laveuse._id] },
    { name: 'Fatou Bangoura', role: 'agent_qualité', team: 'Journée', shift: '08:00-17:00' },
  ]) workers.push(await service.saveWorker(req, null, w));
  await service.recordAttendance(req, { entries: [{ worker: workers[0]._id, status: 'présent' }, { worker: workers[1]._id, status: 'retard' }, { worker: workers[2]._id, status: 'présent' }] });

  // Hygiène et sécurité
  await service.createIncident(req, { type: 'presque_accident', severity: 'moyenne', occurredAt: ago(6), place: 'Atelier de broyage', description: 'Un sac de paillettes est tombé du palettier à côté d’un opérateur.', actions: 'Palettier rangé, charges lourdes en bas.' });
  const cut = await service.createIncident(req, { type: 'blessure', occurredAt: ago(15), place: 'Presse à injection', description: 'Brûlure légère à l’avant-bras en dégageant une pièce chaude.', machine: undefined, workers: [workers[0]._id], lostDays: 1, actions: 'Premiers soins, consultation au centre de santé.' });
  await service.updateIncident(req, cut._id, { status: 'clos', resolution: 'Gants anti-chaleur longs fournis, pince de dégagement installée.' });
  await FactoryIncident.updateMany({ factory: factory._id }, [{ $set: { createdAt: '$occurredAt' } }]);

  // Devis et factures
  if (paves && seau) {
    const q1 = await service.saveQuote(req, null, { client: btp._id, items: [{ product: paves._id, quantity: 400 }], deliveryFee: 150000, discount: 80000, notes: 'Livraison sur chantier à Kaloum sous 5 jours.' });
    await service.quoteAction(req, q1._id, { action: 'send' });
    await service.quoteAction(req, q1._id, { action: 'accept' });
    const billed = await service.quoteAction(req, q1._id, { action: 'invoice', dueDays: 30 });
    await service.invoiceAction(req, billed.invoice._id, { action: 'pay', method: 'virement', amount: 1000000, reference: 'VIR-ECO-2026-118' });

    const q2 = await service.saveQuote(req, null, { client: ecole._id, items: [{ product: seau._id, quantity: 20, unitPrice: 32000 }, ...(banc ? [{ product: banc._id, quantity: 2 }] : [])], notes: 'Prix scolaire.' });
    await service.quoteAction(req, q2._id, { action: 'send' });
    await service.saveQuote(req, null, { client: btp._id, items: [{ product: paves._id, quantity: 1500 }], notes: 'Deuxième phase du chantier.' });

    const direct = await service.createInvoice(req, { client: ecole._id, items: [{ product: seau._id, quantity: 6 }], dueDays: 0 });
    await service.invoiceAction(req, direct._id, { action: 'pay', method: 'orange_money', amount: direct.total, reference: 'OM-PP-552190' });
    await service.invoiceAction(req, direct._id, { action: 'deliver' });
  }
  const confirmed = await Order.findOne({ factory: factory._id, status: 'confirmée' });
  if (confirmed) await service.createInvoice(req, { order: confirmed._id, dueDays: 7 });

  console.log('Usine priorité 2 : 3 clients, 2 fournisseurs, 3 machines, 4 agents, 2 incidents, 3 devis, factures.');
  await mongoose.disconnect();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
