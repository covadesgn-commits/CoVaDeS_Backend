// Données de démonstration du module Usine : profil, matières recherchées, réceptions passées,
// stock de matières premières, ordres de production et agents. Base _demo uniquement.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const User = require('../models/User.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const SupplyRequest = require('../models/SupplyRequest.model');
const RawMaterialLot = require('../models/RawMaterialLot.model');
const ProductionOrder = require('../models/ProductionOrder.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const StockMovement = require('../models/StockMovement.model');

const PASSWORD = process.env.DEMO_PASSWORD || 'Demo2026!';
const DAY = 24 * 3600 * 1000;
const ago = (days) => new Date(Date.now() - days * DAY);
const STATUS_FROM_LOT = { demandé: 'envoyée', réservé: 'acceptée', prêt: 'prête', sorti: 'récupérée', récupéré: 'clôturée' };

async function run() {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) {
    console.error('Refus : ce script ne s’exécute que sur une base dont le nom se termine par _demo.');
    process.exit(1);
  }
  await mongoose.connect(uri);

  const factory = await User.findOne({ phone: '+224620000006' });
  const ztt = await User.findOne({ phone: '+224620000005' });
  if (!factory || !ztt) {
    console.error('Comptes de démonstration introuvables : lancez d’abord seed-demo.js.');
    return mongoose.disconnect();
  }
  if (await User.exists({ phone: '+224620000040' })) {
    console.log('Données du module Usine déjà présentes.');
    return mongoose.disconnect();
  }

  const info = {
    legalName: 'Plastiques de Guinée SARL',
    description: 'Transformation de plastiques triés en granulés, seaux et pavés.',
    region: 'Conakry',
    commune: 'Matoto',
    quartier: 'Zone industrielle',
    phone: '+224620000006',
    responsible: 'Lansana Kouyaté',
    storageCapacityKg: 20000,
    productionCapacity: '2 tonnes de plastique par jour',
    rccm: 'GN.TCC.2022.B.07788',
    nif: '398 220 117',
    pickupAddress: 'Zone industrielle de Matoto, portail B',
    lowStockKg: 150,
    wanted: [
      { name: 'PET clair', category: 'plastique', subCategory: 'PET', quantityWanted: 2000, minQty: 100, maxQty: 3000, frequency: 'Hebdomadaire', priceProposed: 1400, quality: 'bonne', cleanliness: 'Lavé, sans étiquette' },
      { name: 'PEHD (bidons, seaux)', category: 'plastique', subCategory: 'PEHD', quantityWanted: 800, minQty: 50, frequency: 'Mensuelle', priceProposed: 1200 },
      { name: 'Aluminium', category: 'métal', subCategory: 'Aluminium', quantityWanted: 300, minQty: 50, frequency: 'Mensuelle', priceProposed: 2500 },
    ],
  };
  Object.entries(info).forEach(([k, v]) => factory.set(`factoryInfo.${k}`, v));
  factory.set('factoryInfo.materialsAccepted', ['plastique', 'métal']);
  await factory.save();

  // Les demandes déjà en cours côté ZTT reçoivent leur fiche de demande
  const pending = await MaterialAvailable.find({ $or: [{ 'request.factory': factory._id }, { 'reservedBy.factory': factory._id }], status: { $in: Object.keys(STATUS_FROM_LOT) } });
  for (const lot of pending) {
    if (await SupplyRequest.exists({ lot: lot._id })) continue;
    await SupplyRequest.create({
      factory: factory._id, ztt: lot.ztt, lot: lot._id, material: lot.material, subCategory: lot.subCategory,
      quantityRequested: lot.request?.quantity || lot.quantity, quantityAccepted: lot.status === 'demandé' ? undefined : lot.quantity,
      note: lot.request?.note, status: STATUS_FROM_LOT[lot.status],
      reception: lot.exit?.weight ? { shippedQty: lot.exit.weight } : undefined,
      history: [{ status: 'envoyée', action: 'Demande envoyée', by: factory.name, at: lot.request?.requestedAt || lot.updatedAt }],
    });
  }

  // Deux réceptions passées alimentent le stock de matières premières
  const receipts = [
    { material: 'plastique', subCategory: 'PET', requested: 700, accepted: 650, shipped: 648, received: 640, days: 20, decision: 'acceptée' },
    { material: 'métal', subCategory: 'Aluminium', requested: 300, accepted: 300, shipped: 300, received: 286, days: 9, decision: 'acceptée_réserve', note: 'Quelques canettes souillées' },
  ];
  const rawLots = [];
  for (const r of receipts) {
    const entry = await ZTTEntry.create({ ztt: ztt._id, receivedWeight: r.shipped + 40, status: 'acceptée', sortingStatus: 'terminé', sortingCompleted: true, receivedDate: ago(r.days + 3) });
    const lot = await MaterialAvailable.create({ ztt: ztt._id, zttEntry: entry._id, material: r.material, subCategory: r.subCategory, quantity: r.accepted, quality: 'bonne', status: 'récupéré', lotRef: `L-${String(entry._id).slice(-6).toUpperCase()}`, reservedBy: { factory: factory._id, reservedDate: ago(r.days + 2) }, recoveredBy: { factory: factory._id, recoveredDate: ago(r.days) }, exit: { ref: `BS-${String(entry._id).slice(-6).toUpperCase()}`, weight: r.shipped, pickedBy: 'Chauffeur usine', validatedBy: ztt.name, validatedAt: ago(r.days), factoryConfirmedAt: ago(r.days) } });
    const request = new SupplyRequest({
      factory: factory._id, ztt: ztt._id, lot: lot._id, material: r.material, subCategory: r.subCategory,
      quantityRequested: r.requested, quantityAccepted: r.accepted, status: 'clôturée',
      pickup: { plannedAt: ago(r.days), transport: 'camion', driver: 'Ibrahima Camara', vehicle: 'RC-4471-B' },
      reception: { shippedQty: r.shipped, receivedQty: r.received, decision: r.decision, note: r.note, by: factory.name, at: ago(r.days), checks: { cleanliness: !r.note, conformity: true, humidity: true, foreignMatter: true, contamination: !r.note, overall: true } },
      history: [
        { status: 'envoyée', action: 'Demande envoyée', by: factory.name, at: ago(r.days + 4) },
        { status: 'acceptée', action: 'Demande acceptée par la ZTT', by: ztt.name, at: ago(r.days + 3) },
        { status: 'récupérée', action: 'Sortie validée par la ZTT', by: ztt.name, at: ago(r.days) },
        { status: 'clôturée', action: 'Réception contrôlée', by: factory.name, at: ago(r.days) },
      ],
      createdAt: ago(r.days + 4),
    });
    request.pickup.slipRef = `BR-${String(request._id).slice(-6).toUpperCase()}`;
    await request.save();
    const raw = await RawMaterialLot.create({ factory: factory._id, material: r.material, subCategory: r.subCategory, quality: 'bonne', available: r.received, receivedAt: ago(r.days), location: 'Hangar matières', sourceZtt: ztt._id, sourceLot: lot._id, supplyRequest: request._id });
    request.reception.rawLot = raw._id;
    await request.save();
    await StockMovement.create({ factory: factory._id, type: 'réception', rawLot: raw._id, ref: raw.ref, material: raw.material, quantity: raw.available, reason: request.ref, byName: factory.name, createdAt: ago(r.days) });
    rawLots.push(raw);
  }

  // Fiches produits complétées
  const fiches = { 'Pavés en plastique recyclé': ['pièce', 2.4, 'matériau'], 'Seau de 15 L': ['pièce', 0.8, 'accessoire'], 'Banc de jardin': ['pièce', 18, 'meuble'], 'Compost tamisé, sac de 25 kg': ['sac', 25, 'autre'] };
  const products = await FactoryProduct.find({ factory: factory._id });
  for (const p of products) {
    const [unit, weightKg, category] = fiches[p.name] ?? ['pièce', undefined, p.category];
    p.ref = p.ref || `PF-${String(p._id).slice(-6).toUpperCase()}`;
    p.unit = unit;
    p.weightKg = weightKg;
    p.category = category;
    p.quantityProduced = (p.stock || 0) + (p.sales?.totalSold || 0);
    await p.save();
  }

  // Ordres de production : un terminé et validé, un en cours, un planifié
  const seau = products.find((p) => p.name === 'Seau de 15 L');
  const paves = products.find((p) => p.name.startsWith('Pavés'));
  const [pet] = rawLots;
  if (seau && pet) {
    pet.consumed = 160;
    pet.available = pet.available - 160 - 120 - 90;
    pet.reserved = 120 + 90;
    await pet.save();
    const actor = factory.name;
    await ProductionOrder.create({ factory: factory._id, product: seau._id, quantityPlanned: 200, materials: [{ lot: pet._id, plannedQty: 160, consumedQty: 160 }], machine: 'Presse à injection', team: 'Équipe du matin', plannedStart: ago(12), plannedEnd: ago(10), status: 'terminée', startedAt: ago(12), finishedAt: ago(10), produced: 180, rejected: 12, lost: 4, yieldPercent: 90, qc: { status: 'validé', validatedQty: 176, defectiveQty: 4, note: 'Anses fragiles', by: 'Responsable qualité', at: ago(9) }, history: [{ status: 'terminée', action: 'Production terminée', detail: '180 produits · 12 rebuts', by: actor, at: ago(10) }] });
    await ProductionOrder.create({ factory: factory._id, product: seau._id, quantityPlanned: 140, materials: [{ lot: pet._id, plannedQty: 120, reservedQty: 120 }], machine: 'Presse à injection', team: 'Équipe du matin', plannedStart: ago(1), plannedEnd: new Date(Date.now() + DAY), status: 'en_cours', startedAt: ago(1), history: [{ status: 'en_cours', action: 'Production démarrée', by: actor, at: ago(1) }] });
    if (paves) await ProductionOrder.create({ factory: factory._id, product: paves._id, quantityPlanned: 35, materials: [{ lot: pet._id, plannedQty: 90, reservedQty: 90 }], machine: 'Broyeur et moules', plannedStart: new Date(Date.now() + 2 * DAY), plannedEnd: new Date(Date.now() + 3 * DAY), status: 'planifiée', history: [{ status: 'planifiée', action: 'Matières réservées et ordre planifié', by: actor, at: ago(0) }] });
  }

  const agents = [
    ['Mohamed Sylla', '+224620000040', 'resp_production'],
    ['Aïcha Bah', '+224620000041', 'operateur'],
    ['Saliou Diallo', '+224620000042', 'resp_qualite'],
  ];
  for (const [name, phone, profile] of agents) {
    await User.create({ name, phone, password: PASSWORD, role: 'factory', isPhoneVerified: true, accountStatus: 'active', location: factory.location, factoryInfo: { site: factory._id, profile, createdBy: factory._id, factoryName: factory.factoryInfo.factoryName } });
  }

  console.log('Module Usine : profil, matières recherchées, réceptions, stock, 3 ordres de production et 3 agents créés.');
  await mongoose.disconnect();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
