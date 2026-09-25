const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const User = require('./models/User.model');
const CitizenReport = require('./models/CitizenReport.model');
const MaterialAvailable = require('./models/MaterialAvailable.model');
const FactoryProduct = require('./models/FactoryProduct.model');
const Notification = require('./models/Notification.model');

const MONGO_URI = process.env.MONGODB_URI || 'mongodb+srv://diawara:S%40di2003@covadescluster.8j2l5.mongodb.net/covades?retryWrites=true&w=majority&appName=CoVaDeSCluster';

const seedData = async () => {
  try {
    await mongoose.connect(MONGO_URI);
    console.log('✅ Connecté à MongoDB pour initialiser la Guinée...');

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash('12345678', salt);

    // Clean existing test data
    const emailsToClean = [
      'mairie.kaloum@covades.gn',
      'pme.ecocollect@covades.gn',
      'pme.guineepropre@covades.gn',
      'citoyen.kadiatou@covades.gn',
      'ztt.kaloum@covades.gn',
      'usine.soguipah@covades.gn',
      'usine.plastique@covades.gn'
    ];
    await User.deleteMany({ email: { $in: emailsToClean } });

    // 1. MAIRIE KALOUM
    const mairieKaloum = await User.create({
      name: 'Mairie de Kaloum',
      email: 'mairie.kaloum@covades.gn',
      password: '12345678',
      phone: '622112233',
      role: 'mairie',
      location: { commune: 'Kaloum', address: 'Avenue de la République, Kaloum' },
      mairieInfo: { commune: 'Kaloum', department: 'Service Assainissement' },
      isPhoneVerified: true,
      isActive: true
    });
    console.log('🏛️  Mairie Kaloum créée');

    // 2. PME ECOCOLLECT (Validée)
    const pmeEcoCollect = await User.create({
      name: 'EcoCollect Guinée PME',
      email: 'pme.ecocollect@covades.gn',
      password: '12345678',
      phone: '628445566',
      role: 'pme',
      location: { commune: 'Kaloum', address: 'Boulbinet, Kaloum' },
      pmeInfo: {
        businessName: 'EcoCollect Guinée SARL',
        ifu: '109823457',
        rccm: 'GN.KAL.2023.B.1234',
        validationStatus: 'approved',
        balance: 150000
      },
      isPhoneVerified: true,
      isActive: true
    });
    console.log('🏢 PME EcoCollect (Validée) créée');

    // 3. PME GUINEEPROPRE (En attente de validation par Mairie)
    const pmeGuineePropre = await User.create({
      name: 'Guinée Propre PME',
      email: 'pme.guineepropre@covades.gn',
      password: '12345678',
      phone: '621998877',
      role: 'pme',
      location: { commune: 'Kaloum', address: 'Sandervalia, Kaloum' },
      pmeInfo: {
        businessName: 'Guinée Propre Propreté',
        ifu: '998877661',
        rccm: 'GN.KAL.2024.B.5678',
        validationStatus: 'pending',
        balance: 0
      },
      isPhoneVerified: true,
      isActive: true
    });
    console.log('⏳ PME Guinée Propre (En attente) créée');

    // 4. CITOYEN KADIATOU
    const citoyenKadiatou = await User.create({
      name: 'Kadiatou Camara',
      email: 'citoyen.kadiatou@covades.gn',
      password: '12345678',
      phone: '625001122',
      role: 'citizen',
      location: { commune: 'Kaloum', quartier: 'Boulbinet', address: 'Port de Boulbinet, Kaloum' },
      isPhoneVerified: true,
      isActive: true
    });
    console.log('👤 Citoyen Kadiatou créée');

    // 5. ZTT KALOUM
    const zttKaloum = await User.create({
      name: 'Centre de Tri ZTT Kaloum',
      email: 'ztt.kaloum@covades.gn',
      password: '12345678',
      phone: '623334455',
      role: 'ztt',
      location: { commune: 'Kaloum', address: 'Zone Industrielle Coronthie, Kaloum' },
      zttInfo: { centerName: 'ZTT Kaloum Coronthie', capacity: 50000 },
      isPhoneVerified: true,
      isActive: true
    });
    console.log('♻️  ZTT Kaloum créée');

    // 6. USINE SOGUIPAH RECYCLAGE
    const usineSoguipah = await User.create({
      name: 'Usine Soguipah Recyclage',
      email: 'usine.soguipah@covades.gn',
      password: '12345678',
      phone: '620556677',
      role: 'factory',
      location: { commune: 'Kaloum', address: 'Zone Portuaire, Kaloum' },
      factoryInfo: {
        factoryName: 'Soguipah Recyclage Guinéenne',
        materialsAccepted: ['Plastique PET', 'Plastique HDPE', 'Carton'],
        address: 'Zone Portuaire'
      },
      isPhoneVerified: true,
      isActive: true
    });
    console.log('🏭 Usine Soguipah créée');

    // 7. SIGNALEMENT INITIAL
    await CitizenReport.deleteMany({ citizen: citoyenKadiatou._id });
    const report = await CitizenReport.create({
      citizen: citoyenKadiatou._id,
      category: 'plastique',
      size: 'moyen',
      description: 'Accumulation de bouteilles en plastique près du débarcadère de Boulbinet',
      photos: ['https://images.unsplash.com/photo-1530587191325-3db32d826c18?w=500'],
      location: {
        type: 'Point',
        coordinates: [-13.7122, 9.5092],
        address: 'Port de Boulbinet, Kaloum, Conakry',
        commune: 'Kaloum',
        quartier: 'Boulbinet'
      },
      assignedPME: pmeEcoCollect._id,
      priority: 'haute',
      status: 'reçu'
    });
    console.log('📌 Signalement de déchet créé');

    // 8. LOT TRIÉ ZTT (Matière disponible)
    const ZTTEntry = require('./models/ZTTEntry.model');
    await ZTTEntry.deleteMany({ ztt: zttKaloum._id });
    const zttEntry = await ZTTEntry.create({
      ztt: zttKaloum._id,
      report: report._id,
      receivedWeight: 500,
      sortedMaterials: [{ material: 'plastique', quantity: 500, unit: 'kg', quality: 'excellente' }],
      sortingCompleted: true,
      sortingCompletedDate: new Date()
    });

    await MaterialAvailable.deleteMany({ ztt: zttKaloum._id });
    const material = await MaterialAvailable.create({
      ztt: zttKaloum._id,
      zttEntry: zttEntry._id,
      material: 'plastique',
      quantity: 500,
      unit: 'kg',
      quality: 'excellente',
      status: 'disponible',
      location: {
        type: 'Point',
        coordinates: [-13.7050, 9.5150],
        address: 'Coronthie, Kaloum'
      }
    });
    console.log('📦 Matière disponible ZTT (500kg Plastique) créée');

    // 9. PRODUITS USINE MARKETPLACE
    await FactoryProduct.deleteMany({ factory: usineSoguipah._id });
    await FactoryProduct.create({
      factory: usineSoguipah._id,
      name: 'Pavé Écologique Plastique Recyclé',
      description: 'Pavé ultra-résistant fabriqué à partir de 100% de plastiques collectés à Conakry',
      images: ['https://images.unsplash.com/photo-1584622650111-993a426fbf0a?w=500'],
      price: 15000,
      currency: 'GNF',
      stock: 250,
      category: 'outil',
      materials: ['plastique'],
      isPublished: true,
      isAvailable: true
    });

    await FactoryProduct.create({
      factory: usineSoguipah._id,
      name: 'Bac à Ordures Recyclé 100L',
      description: 'Poubelle de tri robuste moulée à partir de plastique recyclé',
      images: ['https://images.unsplash.com/photo-1532996122724-e3c354a0b15b?w=500'],
      price: 85000,
      currency: 'GNF',
      stock: 80,
      category: 'accessoire',
      materials: ['plastique'],
      isPublished: true,
      isAvailable: true
    });
    console.log('🛍️  2 Produits Usine publiés dans la Marketplace');

    // 10. NOTIFICATION TEST MAIRIE
    await Notification.create({
      user: mairieKaloum._id,
      type: 'pme_registration',
      title: 'Nouvelle PME en attente de validation',
      message: 'La PME Guinée Propre PME a demandé une validation pour opérer dans la commune de Kaloum.',
      relatedEntity: { type: 'user', id: pmeGuineePropre._id },
      priority: 'high'
    });
    console.log('🔔 Notification Mairie créée');

    console.log('\n✅ SEEDING TERMINÉ AVEC SUCCÈS POUR TOUS LES 5 PROFILS EN GUINÉE !');
    console.log('---------------------------------------------------------');
    console.log('Comptes de test (Mot de passe pour tous: 12345678) :');
    console.log('- Mairie: mairie.kaloum@covades.gn');
    console.log('- PME Validée: pme.ecocollect@covades.gn');
    console.log('- PME En attente: pme.guineepropre@covades.gn');
    console.log('- Citoyen: citoyen.kadiatou@covades.gn');
    console.log('- ZTT: ztt.kaloum@covades.gn');
    console.log('- Usine: usine.soguipah@covades.gn');
    console.log('---------------------------------------------------------');

    process.exit(0);
  } catch (error) {
    console.error('❌ Erreur lors du seeding:', error);
    process.exit(1);
  }
};

seedData();
