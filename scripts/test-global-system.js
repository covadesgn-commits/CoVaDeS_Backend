const mongoose = require('mongoose');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '../.env') });

const User = require('../models/User.model');
const Notification = require('../models/Notification.model');
const CitizenReport = require('../models/CitizenReport.model');
const Abonnement = require('../models/Abonnement.model');
const Prestation = require('../models/Prestation.model');
const Zone = require('../models/Zone.model');

const authService = require('../services/auth.service');
const mairieService = require('../services/mairie.service');
const abonnementService = require('../services/abonnement.service');
const reportService = require('../services/report.service');

let passedTests = 0;
let failedTests = 0;

function assert(condition, testName) {
  if (condition) {
    console.log(`  ✅ [PASS] ${testName}`);
    passedTests++;
  } else {
    console.error(`  ❌ [FAIL] ${testName}`);
    failedTests++;
  }
}

async function runTestSuite() {
  console.log('====================================================');
  console.log('🧪 BANC D\'ESSAI COMPLET : 12 SCÉNARIOS COVADES');
  console.log('====================================================');

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connecté à MongoDB Atlas\n');

    // Nettoyage contrôlé des entités de test précédentes
    const testPhones = ['630000001', '630000002', '630000003', '630000004', '630000005', '630000006', '630000007', '630000008', '630000009'];
    await User.deleteMany({ phone: { $in: testPhones } });
    await Notification.deleteMany({ 'data.test': true });
    await CitizenReport.deleteMany({ description: /TEST_COVADES/ });
    await Abonnement.deleteMany({ reference: /SUB-TEST/ });
    await Prestation.deleteMany({ notes: /TEST_PRESTATION/ });

    // ----------------------------------------------------
    // INITIALISATION DES MAIRIES DE RÉFÉRENCE
    // ----------------------------------------------------
    console.log('--- Phase 0 : Initialisation des mairies de référence ---');
    const mairieLabe = await User.create({
      name: 'Mairie de Labé Centre (Test)',
      phone: '630000001',
      email: 'mairie.labe.test@covades.gn',
      role: 'mairie',
      location: { commune: 'Labé Centre', address: 'Hôtel de Ville de Labé' },
      mairieInfo: { commune: 'Labé Centre' },
      isActive: true,
      fcmTokens: [{ token: 'fcm_test_labe_token', deviceType: 'android', lastUpdated: new Date() }]
    });
    assert(mairieLabe && mairieLabe.role === 'mairie', 'Mairie de Labé Centre créée et active');

    const mairieDixinn = await User.create({
      name: 'Mairie de Dixinn (Test)',
      phone: '630000002',
      email: 'mairie.dixinn.test@covades.gn',
      role: 'mairie',
      location: { commune: 'Dixinn', address: 'Commune de Dixinn, Conakry' },
      mairieInfo: { commune: 'Dixinn' },
      isActive: true
    });
    assert(mairieDixinn && mairieDixinn.role === 'mairie', 'Mairie de Dixinn créée et active');

    // ----------------------------------------------------
    // SCÉNARIO 1 : Inscription PME et routage Mairie
    // ----------------------------------------------------
    console.log('\n--- Scénario 1 : Inscription PME et routage vers la Mairie compétente ---');
    const pmeRes = await authService.register({
      name: 'PME Assainissement Dixinn',
      phone: '630000003',
      email: 'contact@pmedixinn.gn',
      role: 'pme',
      password: 'password123',
      businessName: 'PME Assainissement Dixinn SARL',
      ifu: '789012345',
      rccm: 'GN.TCC.2026.B.789',
      location: { commune: 'Dixinn', quartier: 'Belle-Vue', address: 'Belle-Vue, Dixinn' }
    });

    const pmeUser = await User.findById(pmeRes.user.id);
    assert(pmeUser.validationStatus === 'pending', 'Statut PME initialisé à "pending"');
    assert(pmeUser.isActive === false, 'PME initialement inactive (isActive: false)');
    assert(pmeUser.assignedMairie && pmeUser.assignedMairie.toString() === mairieDixinn._id.toString(), 'PME assignée automatiquement à la Mairie de Dixinn');

    const notifDixinn = await Notification.findOne({ user: mairieDixinn._id, type: 'pme_registration' });
    assert(notifDixinn !== null, 'Notification "pme_registration" créée pour la Mairie de Dixinn');
    assert(notifDixinn.actionUrl === '/mairie/pmes', 'Lien d\'action pointant vers "/mairie/pmes"');

    // ----------------------------------------------------
    // SCÉNARIO 2 : Inscription ZTT et routage Mairie
    // ----------------------------------------------------
    console.log('\n--- Scénario 2 : Inscription ZTT et routage vers la Mairie compétente ---');
    const zttRes = await authService.register({
      name: 'Centre ZTT Labé Éco',
      phone: '630000004',
      email: 'contact@zttlabe.gn',
      role: 'ztt',
      password: 'password123',
      centerName: 'ZTT Labé Éco',
      zttInfo: { capacity: 3000 },
      location: { commune: 'Labé Centre', quartier: 'Tata', address: 'Tata, Labé Centre' }
    });

    const zttUser = await User.findById(zttRes.user.id);
    assert(zttUser.validationStatus === 'pending', 'Statut ZTT initialisé à "pending"');
    assert(zttUser.isActive === false, 'ZTT initialement inactif (isActive: false)');
    assert(zttUser.assignedMairie !== null, 'ZTT assigné à une Mairie de Labé Centre');

    const notifZttLabe = await Notification.findOne({ user: mairieLabe._id, type: 'ztt_registration' });
    assert(notifZttLabe !== null, 'Notification "ztt_registration" créée pour la Mairie de Labé');

    // ----------------------------------------------------
    // SCÉNARIO 3 : Inscription Usine avec données valides
    // ----------------------------------------------------
    console.log('\n--- Scénario 3 : Inscription Usine avec données valides (rôle usine/factory) ---');
    const usineRes = await authService.register({
      name: 'Usine Plastique Guinée',
      phone: '630000005',
      email: 'contact@usineplastique.gn',
      role: 'usine', // Test du rôle français envoyé par Flutter
      password: 'password123',
      factoryName: 'Usine Plastique Guinée SA',
      factoryInfo: {
        industryType: 'Transformation des plastiques et polyéthylène',
        materialsAccepted: ['plastique']
      },
      location: { commune: 'Dixinn', quartier: 'Camayenne', address: 'Zone Industrielle, Dixinn' }
    });

    const usineUser = await User.findById(usineRes.user.id);
    assert(usineUser && usineUser.role === 'factory', 'Rôle "usine" normalisé avec succès en "factory"');
    assert(usineUser.isActive === true, 'Usine active immédiatement sans validation municipale');
    assert(usineUser.factoryInfo && usineUser.factoryInfo.factoryName === 'Usine Plastique Guinée SA', 'factoryInfo correctement structuré dans MongoDB');
    assert(usineUser.factoryInfo.materialsAccepted.includes('plastique'), 'Matières acceptées persistées');

    // ----------------------------------------------------
    // SCÉNARIO 4 : Usine soumettant des données invalides
    // ----------------------------------------------------
    console.log('\n--- Scénario 4 : Usine soumettant des données invalides (rejet explicite) ---');
    let rejectedError = null;
    try {
      await authService.register({
        name: 'Usine Invalide',
        phone: '630000005', // Numéro de téléphone déjà utilisé au scénario 3
        role: 'factory',
        password: '123'
      });
    } catch (err) {
      rejectedError = err.message;
    }
    assert(rejectedError && rejectedError.includes('existe déjà'), 'Rejet avec message explicite : doublon de téléphone intercepté');

    // ----------------------------------------------------
    // SCÉNARIO 5 : Citoyen récupère les PME de sa localité
    // ----------------------------------------------------
    console.log('\n--- Scénario 5 : Récupération des PME disponibles par localité (Route /api/abonnements/available) ---');
    // Valider la PME de Dixinn pour qu'elle devienne disponible
    await mairieService.validatePme(pmeUser._id, true, '', mairieDixinn);
    const availablePmes = await abonnementService.getAvailablePMEs({ commune: 'Dixinn' });
    assert(Array.isArray(availablePmes), 'Réponse sous forme de tableau');
    assert(availablePmes.length > 0, 'PME disponible trouvée pour Dixinn');
    assert(availablePmes[0].commune === 'Dixinn', 'PME retournée correspond strictement à la commune de Dixinn');
    assert(availablePmes[0].monthlyPrice === 30000, 'Tarif mensuel de 30000 GNF présent');

    // ----------------------------------------------------
    // SCÉNARIO 6 : Abonnement Citoyen -> PME
    // ----------------------------------------------------
    console.log('\n--- Scénario 6 : Souscription d\'un abonnement citoyen auprès d\'une PME ---');
    const citizenRes = await authService.register({
      name: 'Mamadou Citoyen',
      phone: '630000006',
      email: 'mamadou.citoyen@covades.gn',
      role: 'citizen',
      password: 'password123',
      location: { commune: 'Dixinn', quartier: 'Belle-Vue', address: 'Rue DI-12, Dixinn' }
    });
    const citizenUser = await User.findById(citizenRes.user.id);

    const subResult = await abonnementService.processPayment(citizenUser._id, {
      pmeId: pmeUser._id,
      amount: 30000,
      paymentMethod: 'orange_money'
    });
    assert(subResult.statut === 'active', 'Abonnement activé avec succès');
    assert(subResult.montant === 30000, 'Montant de l\'abonnement enregistré');

    const activeSub = await abonnementService.getActiveAbonnement(citizenUser._id);
    assert(activeSub !== null && activeSub.pme._id.toString() === pmeUser._id.toString(), 'Abonnement actif visible dans l\'espace du citoyen');

    const pmeSubNotif = await Notification.findOne({ user: pmeUser._id, type: 'new_subscription' });
    assert(pmeSubNotif !== null, 'Notification d\'abonnement transmise à la PME');

    // Tentative de double souscription (protection doublons)
    let duplicateSubError = null;
    try {
      await abonnementService.processPayment(citizenUser._id, { pmeId: pmeUser._id, amount: 30000 });
    } catch (e) {
      duplicateSubError = e.message;
    }
    assert(duplicateSubError && duplicateSubError.includes('ALREADY_SUBSCRIBED'), 'Double souscription bloquée avec code ALREADY_SUBSCRIBED');

    // ----------------------------------------------------
    // SCÉNARIO 7 : Prestation de Services Citoyen
    // ----------------------------------------------------
    console.log('\n--- Scénario 7 : Création et consultation d\'une prestation de services ---');
    const prestation = await abonnementService.createPrestationRequest(citizenUser._id, {
      pmeId: pmeUser._id,
      eventType: 'Mariage',
      wasteType: 'Jus / Boissons en sachets',
      peopleCount: '250',
      location: { city: 'Conakry', commune: 'Dixinn', quartier: 'Belle-Vue', address: 'Terrain Belle-Vue' },
      notes: 'TEST_PRESTATION : Événement prévu ce week-end'
    });

    assert(prestation.status === 'pending', 'Prestation créée avec statut "pending"');
    assert(prestation.eventType === 'Mariage', 'Type d\'événement correctement enregistré');

    const citizenPrestations = await abonnementService.getMyPrestations(citizenUser._id);
    assert(citizenPrestations.length > 0, 'La prestation apparaît dans la liste du citoyen');

    const pmePrestations = await abonnementService.getPmePrestations(pmeUser._id);
    assert(pmePrestations.length > 0, 'La prestation apparaît dans l\'espace de la PME');

    // PME accepte la prestation
    const updatedPrestation = await abonnementService.updatePrestationStatus(pmeUser._id, prestation._id, {
      status: 'accepted'
    });
    assert(updatedPrestation.status === 'accepted', 'Statut de prestation mis à jour vers "accepted"');

    // ----------------------------------------------------
    // SCÉNARIO 8 : Signalement routé vers la Mairie et la PME de la zone
    // ----------------------------------------------------
    console.log('\n--- Scénario 8 : Signalement routé vers la bonne Mairie et la bonne PME ---');
    const report1 = await reportService.createReport({
      citizen: citizenUser._id,
      category: 'plastique',
      size: 'grand',
      description: 'TEST_COVADES : Dépôt important près du marché de Dixinn',
      location: {
        type: 'Point',
        coordinates: [-13.682, 9.545],
        commune: 'Dixinn',
        quartier: 'Belle-Vue',
        address: 'Marché Belle-Vue, Dixinn'
      },
      priority: 'haute'
    }, []);

    assert(report1.assignedMairie && report1.assignedMairie.toString() === mairieDixinn._id.toString(), 'Signalement assigné à la Mairie de Dixinn');
    assert(report1.assignedPME && report1.assignedPME.toString() === pmeUser._id.toString(), 'Signalement assigné à la PME active de Dixinn');
    assert(report1.location.commune === 'Dixinn', 'Commune déclarée préservée dans MongoDB');

    const mairieReportNotif = await Notification.findOne({ user: mairieDixinn._id, type: 'new_report' });
    assert(mairieReportNotif !== null, 'Notification de signalement envoyée à la Mairie de Dixinn');

    const pmeReportNotif = await Notification.findOne({ user: pmeUser._id, type: 'report_assigned' });
    assert(pmeReportNotif !== null, 'Notification de signalement envoyée à la PME de Dixinn');

    // ----------------------------------------------------
    // SCÉNARIO 9 : Signalement sans PME disponible
    // ----------------------------------------------------
    const mairieMamou = await User.create({
      name: 'Mairie de Mamou (Test)',
      phone: '630000008',
      role: 'mairie',
      location: { commune: 'Mamou', address: 'Hôtel de Ville de Mamou' },
      mairieInfo: { commune: 'Mamou' },
      isActive: true
    });

    const report2 = await reportService.createReport({
      citizen: citizenUser._id,
      category: 'organique',
      size: 'moyen',
      description: 'TEST_COVADES : Décharge sans PME active à Mamou',
      location: {
        type: 'Point',
        coordinates: [-12.085, 10.378],
        commune: 'Mamou',
        quartier: 'Poudrière',
        address: 'Poudrière, Mamou'
      }
    }, []);

    assert(report2.assignedMairie && report2.assignedMairie.toString() === mairieMamou._id.toString(), 'Signalement assigné à la Mairie de Mamou');
    assert(report2.isUnassignedPME === true, 'Signalement correctement marqué sans PME active (isUnassignedPME: true)');
    assert(report2.assignedPME === null, 'Aucune PME assignée au hasard pour une zone sans PME');

    // Consultation par la Mairie via getReportsInCommune
    const mairieMamouReports = await mairieService.getReportsInCommune('Mamou', mairieMamou._id);
    assert(mairieMamouReports.some(r => r._id.toString() === report2._id.toString()), 'Le signalement non-attribué est consultable par la Mairie de Mamou');

    // ----------------------------------------------------
    // SCÉNARIO 10 : Signalement avec localisation ambiguë
    // ----------------------------------------------------
    console.log('\n--- Scénario 10 : Signalement avec localisation ambiguë ou non déclarée ---');
    const reportAmbigu = await reportService.createReport({
      citizen: citizenUser._id,
      category: 'autre',
      size: 'petit',
      description: 'TEST_COVADES : Localisation imprécise',
      location: {
        coordinates: [0, 0],
        commune: '',
        address: ''
      },
      isAmbiguousLocation: true
    }, []);

    assert(reportAmbigu.isAmbiguousLocation === true, 'Signalement marqué comme localisation ambiguë (isAmbiguousLocation: true)');
    assert(reportAmbigu.assignedPME === null, 'Aucune PME assignée au hasard pour localisation ambiguë');

    // ----------------------------------------------------
    // SCÉNARIO 11 : Sécurité et contrôle d'accès
    // ----------------------------------------------------
    console.log('\n--- Scénario 11 : Sécurité et protection des accès inter-utilisateurs ---');
    let securityError = null;
    try {
      // Un autre citoyen tente de consulter le signalement privé de Mamadou
      const citizenAutre = await User.create({
        name: 'Autre Citoyen',
        phone: '630000007',
        role: 'citizen',
        location: { commune: 'Dixinn' }
      });
      await reportService.getReportById(report1._id, citizenAutre._id);
    } catch (e) {
      securityError = e.message;
    }
    assert(securityError && securityError.includes('Non autorisé'), 'Accès refusé pour un utilisateur non autorisé');

    // ----------------------------------------------------
    // SCÉNARIO 12 : Résilience aux pannes et données absentes
    // ----------------------------------------------------
    console.log('\n--- Scénario 12 : Résilience aux formats de requêtes et données absentes ---');
    const statsDixinn = await mairieService.getStatistics('Dixinn');
    assert(typeof statsDixinn.totalReports === 'number', 'totalReports est un entier valide');
    assert(typeof statsDixinn.pendingReports === 'number', 'pendingReports est un entier valide');
    assert(typeof statsDixinn.resolvedReports === 'number', 'resolvedReports est un entier valide');

    // Résiliation d'abonnement
    const cancelRes = await abonnementService.cancelActiveAbonnement(citizenUser._id);
    assert(cancelRes.status === 'cancelled', 'Abonnement correctement résilié');

    console.log('\n====================================================');
    console.log(`📊 RÉSULTAT DU BANC D'ESSAI : ${passedTests} PASSÉS, ${failedTests} ÉCHOUÉS`);
    console.log('====================================================');

    process.exit(failedTests > 0 ? 1 : 0);
  } catch (err) {
    console.error('❌ Erreur inattendue dans le banc d\'essai :', err);
    process.exit(1);
  }
}

runTestSuite();
