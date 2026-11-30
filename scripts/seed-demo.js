require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const dns = require('dns');
if (dns.getServers().every((s) => s === '127.0.0.1' || s === '::1')) {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
}
const mongoose = require('mongoose');
const User = require('../models/User.model');
const Zone = require('../models/Zone.model');
const CitizenReport = require('../models/CitizenReport.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const Notification = require('../models/Notification.model');
const WasteCategory = require('../models/WasteCategory.model');

const PASSWORD = process.env.DEMO_PASSWORD || 'Demo2026!';
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const now = Date.now();

const QUARTIERS = {
  Kaporo: [-13.648, 9.612],
  Kipé: [-13.64, 9.597],
  Lambanyi: [-13.61, 9.636],
  Nongo: [-13.625, 9.649],
  Taouyah: [-13.652, 9.579],
  Koloma: [-13.62, 9.62],
};

let seed = 42;
function rand() {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
}
const pick = (list) => list[Math.floor(rand() * list.length)];
const jitter = ([lng, lat], d = 0.005) => [lng + (rand() - 0.5) * d, lat + (rand() - 0.5) * d];
const square = ([lng, lat], d = 0.006) => [[
  [lng - d, lat - d], [lng + d, lat - d], [lng + d, lat + d], [lng - d, lat + d], [lng - d, lat - d],
]];

function dbName(uri) {
  const match = uri.match(/\/([^/?]+)(\?|$)/);
  return match ? match[1] : '';
}

async function insertRaw(Model, docs) {
  const raw = docs.map(({ createdAt, updatedAt, ...data }) => {
    const doc = new Model(data).toObject();
    doc.createdAt = createdAt ?? new Date();
    doc.updatedAt = updatedAt ?? doc.createdAt;
    return doc;
  });
  if (raw.length) await Model.collection.insertMany(raw);
  return raw;
}

async function run() {
  const uri = process.env.MONGODB_URI || '';
  const name = dbName(uri);
  if (!name.endsWith('_demo')) {
    console.error(`Refus : la base « ${name || '?'} » ne se termine pas par _demo. Ce script vide la base avant de la remplir.`);
    process.exit(1);
  }

  await mongoose.connect(uri);
  console.log(`Connecté à la base ${name}`);

  await mongoose.connection.db.dropDatabase();
  for (const Model of [User, Zone, CitizenReport, ZTTEntry, MaterialAvailable, FactoryProduct, Notification, WasteCategory]) {
    await Model.syncIndexes();
  }

  await WasteCategory.insertMany([
    ['Plastique', 'PLAST'], ['Papier', 'PAPER'], ['Métal', 'METAL'], ['Verre', 'GLASS'],
    ['Organique', 'ORGAN'], ['Électronique', 'ELEC'], ['Textile', 'TEXT'], ['Autre', 'OTHER'],
  ].map(([n, code]) => ({ name: n, code, description: `Déchets : ${n.toLowerCase()}` })));

  const zones = {};
  for (const [quartier, center] of Object.entries(QUARTIERS)) {
    zones[quartier] = await Zone.create({
      name: `Zone ${quartier}`,
      commune: 'Ratoma',
      quartier,
      center: { type: 'Point', coordinates: center },
      boundaries: { type: 'Polygon', coordinates: square(center) },
      population: 20000 + Math.round(rand() * 40000),
    });
  }

  const place = (quartier) => ({ type: 'Point', coordinates: QUARTIERS[quartier], commune: 'Ratoma', quartier, address: `${quartier}, Ratoma` });
  const user = (data) => User.create({ password: PASSWORD, isPhoneVerified: true, ...data });

  const admin = await user({ name: 'Administrateur CoVaDeS', phone: '+224620000001', role: 'admin' });
  const mairie = await user({ name: 'Mariama Soumah', phone: '+224620000002', role: 'mairie', mairieInfo: { commune: 'Ratoma', department: 'Service salubrité' }, location: place('Kipé') });

  const collectors = {
    mamadou: await user({ name: 'Mamadou Bah', phone: '+224620000020', role: 'citizen', location: place('Kipé') }),
    fatoumata: await user({ name: 'Fatoumata Camara', phone: '+224620000021', role: 'citizen', location: place('Kaporo') }),
    ibrahima: await user({ name: 'Ibrahima Sow', phone: '+224620000022', role: 'citizen', location: place('Koloma') }),
  };

  const pme1 = await user({
    name: 'Fodé Camara', phone: '+224620000003', role: 'pme', location: place('Kipé'),
    pmeInfo: { businessName: 'Salubrité Plus', licenseNumber: 'GN.TCC.2024.B.04512', zone: zones.Kaporo._id, collectors: [collectors.mamadou._id, collectors.fatoumata._id] },
  });
  const pme2 = await user({
    name: 'Aïssatou Sylla', phone: '+224620000004', role: 'pme', location: place('Lambanyi'),
    pmeInfo: { businessName: 'Ratoma Propre', licenseNumber: 'GN.TCC.2023.B.11873', zone: zones.Lambanyi._id, collectors: [collectors.ibrahima._id] },
  });
  const ztt = await user({ name: 'Alpha Kourouma', phone: '+224620000005', role: 'ztt', location: place('Lambanyi'), zttInfo: { centerName: 'ZTT de Lambanyi', capacity: 5000, address: 'Route Le Prince, Lambanyi' } });
  const factory = await user({ name: 'Lansana Kouyaté', phone: '+224620000006', role: 'factory', location: place('Taouyah'), factoryInfo: { factoryName: 'Plastiques de Guinée', industryType: 'Recyclage plastique', materialsAccepted: ['plastique', 'métal'], address: 'Zone industrielle de Matoto' } });
  const citizens = [
    await user({ name: 'Aminata Diallo', phone: '+224620000010', role: 'citizen', location: place('Kaporo') }),
    await user({ name: 'Thierno Diallo', phone: '+224620000011', role: 'citizen', location: place('Kipé') }),
    await user({ name: 'Hawa Touré', phone: '+224620000012', role: 'citizen', location: place('Nongo') }),
  ];

  await Zone.updateMany({ _id: { $in: [zones.Kaporo._id, zones.Kipé._id] } }, { assignedPME: pme1._id });
  await Zone.updateMany({ _id: { $in: [zones.Lambanyi._id, zones.Koloma._id] } }, { assignedPME: pme2._id });

  const pmeOf = { Kaporo: pme1, Kipé: pme1, Lambanyi: pme2, Koloma: pme2 };
  const collectorsOf = { [pme1._id]: [collectors.mamadou, collectors.fatoumata], [pme2._id]: [collectors.ibrahima] };
  const categories = ['plastique', 'plastique', 'organique', 'organique', 'métal', 'papier', 'verre', 'autre'];
  const descriptions = {
    plastique: 'Sacs et bouteilles plastiques au bord de la route',
    organique: 'Tas d’ordures ménagères devant le marché',
    métal: 'Ferraille et tôles abandonnées',
    papier: 'Cartons d’emballage entassés',
    verre: 'Bouteilles en verre cassées',
    autre: 'Encombrants : vieux matelas et mobilier',
  };
  const statusPlan = [
    ...Array(6).fill('reçu'), ...Array(4).fill('acceptée'), ...Array(3).fill('en_route'),
    ...Array(12).fill('collectée'), ...Array(4).fill('livrée_ztt'), ...Array(8).fill('disponible_matière'),
    'rejetée', 'rejetée',
  ];

  const reportDocs = statusPlan.map((status, i) => {
    const quartier = i < 4 ? pick(['Nongo', 'Taouyah']) : pick(Object.keys(pmeOf));
    const pme = status === 'reçu' && i < 4 ? null : pmeOf[quartier] ?? null;
    const category = pick(categories);
    const ageDays = status === 'reçu' ? rand() * 4 : 2 + rand() * 40;
    const createdAt = new Date(now - ageDays * DAY);
    const handled = !['reçu', 'rejetée'].includes(status);
    const resolutionHours = 8 + rand() * 70;
    const updatedAt = handled ? new Date(Math.min(createdAt.getTime() + resolutionHours * HOUR, now - HOUR)) : createdAt;
    const collector = handled && pme ? pick(collectorsOf[pme._id]) : null;
    return {
      citizen: pick(citizens)._id,
      category,
      description: descriptions[category],
      photos: ['/assets/covades-mark.png'],
      size: pick(['petit', 'moyen', 'grand']),
      priority: pick(['faible', 'moyenne', 'moyenne', 'moyenne', 'haute', 'haute', 'urgente']),
      location: { type: 'Point', coordinates: jitter(QUARTIERS[quartier]), commune: 'Ratoma', quartier, address: `${quartier}, Ratoma` },
      status,
      assignedPME: pme?._id ?? null,
      assignedZone: zones[quartier]._id,
      assignedCollector: collector?._id ?? null,
      estimatedWeight: 50 + Math.round(rand() * 400),
      collectionDate: ['collectée', 'livrée_ztt', 'disponible_matière'].includes(status) ? updatedAt : undefined,
      deliveredToZTTDate: ['livrée_ztt', 'disponible_matière'].includes(status) ? new Date(updatedAt.getTime() + HOUR) : undefined,
      createdAt,
      updatedAt,
    };
  });
  const reports = await insertRaw(CitizenReport, reportDocs);

  const delivered = reports.filter((r) => r.status === 'disponible_matière' || r.status === 'livrée_ztt');
  const waiting = delivered.filter((r) => r.status === 'livrée_ztt');
  const entryReports = [...delivered.filter((r) => r.status === 'disponible_matière'), ...waiting.slice(0, 2)];

  const prices = { plastique: 1500, métal: 2200, papier: 600, verre: 400, organique: 200, autre: 100 };
  const trucks = { [pme1._id]: 'RC-2241-A', [pme2._id]: 'RC-1187-B' };
  const businessName = { [pme1._id]: 'Salubrité Plus', [pme2._id]: 'Ratoma Propre' };
  const entries = [];
  const materials = [];

  entryReports.forEach((report, i) => {
    const sorted = report.status === 'disponible_matière';
    const receivedDate = new Date(report.updatedAt.getTime() + 2 * HOUR);
    const weight = 250 + Math.round(rand() * 450);
    const entryId = new mongoose.Types.ObjectId();
    const lines = sorted
      ? [
          { material: 'plastique', quantity: Math.round(weight * 0.4), unit: 'kg', quality: 'bonne' },
          { material: pick(['métal', 'papier', 'verre']), quantity: Math.round(weight * 0.2), unit: 'kg', quality: pick(['bonne', 'moyenne']) },
          { material: 'organique', quantity: Math.round(weight * 0.3), unit: 'kg', quality: 'moyenne' },
        ]
      : [];
    const sortingCompletedDate = sorted ? new Date(receivedDate.getTime() + 20 * HOUR) : undefined;
    entries.push({
      _id: entryId,
      ztt: ztt._id,
      report: report._id,
      receivedDate,
      receivedWeight: weight,
      notes: `${businessName[report.assignedPME] ?? 'PME'} · ${trucks[report.assignedPME] ?? 'RC-3305-C'}`,
      sortedMaterials: lines,
      sortingCompleted: sorted,
      sortingCompletedDate,
      createdAt: receivedDate,
      updatedAt: sortingCompletedDate ?? receivedDate,
    });
    lines.forEach((line, j) => {
      const status = i === 0 && j === 0 ? 'récupéré' : i === 1 && j === 0 ? 'réservé' : 'disponible';
      materials.push({
        ztt: ztt._id,
        zttEntry: entryId,
        material: line.material,
        quantity: line.quantity,
        unit: 'kg',
        quality: line.quality,
        pricePerUnit: prices[line.material] ?? 0,
        status,
        reservedBy: status !== 'disponible' ? { factory: factory._id, reservedDate: new Date(now - 3 * DAY), pickupRequestDate: new Date(now - 3 * DAY) } : undefined,
        recoveredBy: status === 'récupéré' ? { factory: factory._id, recoveredDate: new Date(now - DAY) } : undefined,
        location: { type: 'Point', coordinates: report.location.coordinates, address: 'ZTT de Lambanyi' },
        createdAt: sortingCompletedDate,
        updatedAt: sortingCompletedDate,
      });
    });
  });
  await insertRaw(ZTTEntry, entries);
  await insertRaw(MaterialAvailable, materials);
  for (const entry of entries) {
    await CitizenReport.collection.updateOne({ _id: entry.report }, { $set: { zttEntry: entry._id, sortedMaterials: entry.sortedMaterials } });
  }

  await FactoryProduct.insertMany([
    { name: 'Pavés en plastique recyclé', description: 'Pavés autobloquants pour cours et trottoirs', price: 4500, stock: 1200, category: 'outil', materials: ['plastique'], sales: { totalSold: 1900, totalRevenue: 8550000 } },
    { name: 'Seau de 15 L', description: 'Seau robuste en plastique recyclé', price: 35000, stock: 80, category: 'accessoire', materials: ['plastique'], sales: { totalSold: 13, totalRevenue: 455000 } },
    { name: 'Banc de jardin', description: 'Banc en planches de plastique recyclé', price: 650000, stock: 6, category: 'meuble', materials: ['plastique', 'métal'], sales: { totalSold: 2, totalRevenue: 1300000 } },
    { name: 'Compost tamisé, sac de 25 kg', description: 'Compost issu des déchets organiques triés', price: 60000, stock: 40, category: 'autre', materials: ['organique'], sales: { totalSold: 20, totalRevenue: 1200000 } },
  ].map((p) => ({ ...p, factory: factory._id, currency: 'XOF' })));

  await Notification.insertMany([
    { user: pme1._id, type: 'report_assigned', title: 'Nouveau signalement', message: 'Un signalement urgent a été déposé à Kipé.', priority: 'high' },
    { user: pme1._id, type: 'system_alert', title: 'Relance', message: 'Un signalement attend une prise en charge depuis 24 h.', priority: 'medium' },
    { user: mairie._id, type: 'system_alert', title: 'Quartier sans PME', message: 'Nongo et Taouyah ne sont couverts par aucune PME.', priority: 'high' },
    { user: ztt._id, type: 'collection_scheduled', title: 'Camion attendu', message: 'Salubrité Plus livre un chargement cet après-midi.', priority: 'medium' },
    { user: factory._id, type: 'material_available', title: 'Nouveaux lots', message: 'De nouvelles matières triées sont disponibles à Lambanyi.', priority: 'medium' },
    { user: admin._id, type: 'system_alert', title: 'Base de démonstration', message: 'Données fictives générées par scripts/seed-demo.js.', priority: 'low' },
  ]);

  const pendingArrivals = waiting.slice(2);
  console.log('\nComptes créés (mot de passe commun : ' + PASSWORD + ')');
  console.table([
    ['Administrateur', admin.phone], ['Mairie', mairie.phone], ['PME Salubrité Plus', pme1.phone],
    ['PME Ratoma Propre', pme2.phone], ['ZTT de Lambanyi', ztt.phone], ['Usine', factory.phone], ['Citoyen', citizens[0].phone],
  ].map(([role, phone]) => ({ role, phone })));
  console.log(`${reports.length} signalements, ${entries.length} arrivages, ${materials.length} lots, 4 produits.`);
  console.log('Signalements livrés à enregistrer comme arrivage dans l’espace ZTT :');
  pendingArrivals.forEach((r) => console.log(`  ${r._id}`));

  await mongoose.disconnect();
}

run().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect();
  process.exit(1);
});
