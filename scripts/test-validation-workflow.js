const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const User = require('../models/User.model');
const Notification = require('../models/Notification.model');
const authService = require('../services/auth.service');
const mairieService = require('../services/mairie.service');
const pushService = require('../utils/pushNotification.service');

async function runTests() {
  console.log('====================================================');
  console.log('🧪 TEST COMPLET DU SYSTÈME DE VALIDATION & NOTIFICATION');
  console.log('====================================================');

  await mongoose.connect(process.env.MONGODB_URI);
  console.log('✅ Connecté à MongoDB');

  // Nettoyage des données de tests précédents
  const testPhones = ['629000001', '629000002', '629000003', '629000004', '629000005'];
  await User.deleteMany({ phone: { $in: testPhones } });
  await Notification.deleteMany({ 'metadata.testSuite': true });

  let testsPassed = 0;
  let testsFailed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`  ✅ [PASS] ${message}`);
      testsPassed++;
    } else {
      console.error(`  ❌ [FAIL] ${message}`);
      testsFailed++;
    }
  }

  try {
    // ----------------------------------------------------
    // ÉTAPE 0 : Préparation des Mairies tests
    // ----------------------------------------------------
    console.log('\n--- 1. Configuration des mairies de test ---');
    
    // Mairie 1 : Labé Centre
    const mairieLabe = await User.findOneAndUpdate(
      { phone: '629000001' },
      {
        name: 'Mairie de Labé',
        phone: '629000001',
        email: 'labe@mairie.covades.gn',
        role: 'mairie',
        location: { commune: 'Labé Centre', address: 'Centre administratif Labé' },
        mairieInfo: { commune: 'Labé Centre' },
        isActive: true,
        fcmTokens: [{ token: 'fcm_token_labe_test_123', deviceType: 'android', lastUpdated: new Date() }]
      },
      { upsert: true, new: true }
    );
    assert(mairieLabe && mairieLabe.role === 'mairie', 'Mairie de Labé Centre créée/initialisée avec jeton FCM');

    // Mairie 2 : Kaloum
    const mairieKaloum = await User.findOneAndUpdate(
      { phone: '629000002' },
      {
        name: 'Mairie de Kaloum',
        phone: '629000002',
        email: 'kaloum@mairie.covades.gn',
        role: 'mairie',
        location: { commune: 'Kaloum', address: 'Boulevard du Commerce, Kaloum' },
        mairieInfo: { commune: 'Kaloum' },
        isActive: true,
        fcmTokens: [{ token: 'fcm_token_kaloum_test_456', deviceType: 'android', lastUpdated: new Date() }]
      },
      { upsert: true, new: true }
    );
    assert(mairieKaloum && mairieKaloum.role === 'mairie', 'Mairie de Kaloum créée/initialisée');

    // ----------------------------------------------------
    // SCÉNARIO A : Inscription PME à Labé Centre
    // ----------------------------------------------------
    console.log('\n--- 2. Scénario A : Inscription PME et routage Mairie ---');
    const pmeRes = await authService.register({
      name: 'PME Propre Labé',
      phone: '629000003',
      email: 'contact@pmeproprelabe.gn',
      role: 'pme',
      password: 'password123',
      businessName: 'PME Propre Labé SARL',
      ifu: '123456789',
      rccm: 'GN.TCC.2026.B.001',
      location: {
        commune: 'Labé Centre',
        quartier: 'Hafia',
        address: 'Hafia, Labé Centre'
      }
    });

    const pmeUser = await User.findById(pmeRes.user.id);
    assert(pmeUser.validationStatus === 'pending', 'Statut PME initialisé à "pending"');
    assert(pmeUser.isActive === false, 'PME initialement inactive (isActive: false)');
    assert(pmeUser.pmeInfo.businessName === 'PME Propre Labé SARL', 'pmeInfo correctement sauvegardé dans MongoDB');
    const assignedMairieDoc = await User.findById(pmeUser.assignedMairie);
    assert(
      assignedMairieDoc &&
      assignedMairieDoc.role === 'mairie' &&
      (assignedMairieDoc.mairieInfo?.commune?.toLowerCase().includes('labé') || assignedMairieDoc.location?.commune?.toLowerCase().includes('labé')),
      'PME assignée automatiquement à la Mairie de Labé Centre'
    );

    // Vérification de la notification Mairie de Labé
    const notifsLabe = await Notification.find({ user: mairieLabe._id, type: 'pme_registration' });
    assert(notifsLabe.length > 0, 'Notification "pme_registration" créée pour la Mairie de Labé');
    assert(notifsLabe[0].actionUrl === '/mairie/pmes', 'Lien d\'action orienté vers "/mairie/pmes"');

    // Vérifier que la Mairie de Kaloum n'a PAS reçu cette notification
    const notifsKaloumWrong = await Notification.find({ user: mairieKaloum._id, type: 'pme_registration' });
    assert(notifsKaloumWrong.length === 0, 'Routage étanche : la Mairie de Kaloum n\'a PAS reçu la notification de Labé');

    // ----------------------------------------------------
    // SCÉNARIO B : Inscription ZTT à Kaloum
    // ----------------------------------------------------
    console.log('\n--- 3. Scénario B : Inscription ZTT et routage Mairie ---');
    const zttRes = await authService.register({
      name: 'Centre ZTT Kaloum Recyclage',
      phone: '629000004',
      email: 'contact@zttkaloum.gn',
      role: 'ztt',
      password: 'password123',
      centerName: 'ZTT Kaloum Centre',
      zttInfo: { capacity: 2500 },
      location: {
        commune: 'Kaloum',
        quartier: 'Almamya',
        address: 'Almamya, Kaloum'
      }
    });

    const zttUser = await User.findById(zttRes.user.id);
    assert(zttUser.validationStatus === 'pending', 'Statut ZTT initialisé à "pending"');
    assert(zttUser.isActive === false, 'ZTT initialement inactif (isActive: false)');
    assert(zttUser.zttInfo.capacity === 2500, 'zttInfo correctement sauvegardé dans MongoDB');
    assert(zttUser.assignedMairie.toString() === mairieKaloum._id.toString(), 'ZTT assigné automatiquement à la Mairie de Kaloum');

    // Notification pour Kaloum
    const notifsKaloum = await Notification.find({ user: mairieKaloum._id, type: 'ztt_registration' });
    assert(notifsKaloum.length > 0, 'Notification "ztt_registration" créée pour la Mairie de Kaloum');
    assert(notifsKaloum[0].actionUrl === '/mairie/ztts', 'Lien d\'action orienté vers "/mairie/ztts"');

    // ----------------------------------------------------
    // SCÉNARIO C : Consultation par la Mairie
    // ----------------------------------------------------
    console.log('\n--- 4. Scénario C : Consultation par l\'espace Mairie ---');
    const pmesLabe = await mairieService.getPmesInCommune('Labé Centre', 'pending');
    assert(pmesLabe.some(p => p._id.toString() === pmeUser._id.toString()), 'La PME apparaît dans la liste "En attente" de Labé');

    const zttsKaloum = await mairieService.getZttsInCommune('Kaloum', 'pending');
    assert(zttsKaloum.some(z => z._id.toString() === zttUser._id.toString()), 'Le ZTT apparaît dans la liste "En attente" de Kaloum');

    // ----------------------------------------------------
    // SCÉNARIO D : Tentative de connexion avant validation
    // ----------------------------------------------------
    console.log('\n--- 5. Scénario D : Tentative de connexion avant validation ---');
    try {
      await authService.login('629000003', 'password123');
      assert(false, 'La connexion d\'une PME en attente aurait dû être rejetée');
    } catch (loginErr) {
      assert(loginErr.message.includes('en attente de validation'), `Connexion bloquée avec message explicite : "${loginErr.message}"`);
    }

    // ----------------------------------------------------
    // SCÉNARIO E : Validation de la PME par la Mairie
    // ----------------------------------------------------
    console.log('\n--- 6. Scénario E : Validation de la PME par la Mairie ---');
    const validatedPme = await mairieService.validatePme(
      pmeUser._id,
      true,
      '',
      mairieLabe
    );
    assert(validatedPme.validationStatus === 'approved', 'Statut PME passé à "approved"');
    assert(validatedPme.isActive === true, 'PME activée (isActive: true)');
    assert(validatedPme.validatedBy.toString() === mairieLabe._id.toString(), 'validatedBy enregistré avec l\'identifiant de la Mairie');

    // Vérifier la notification de validation envoyée à la PME
    const pmeNotifs = await Notification.find({ user: pmeUser._id, type: 'pme_validation' });
    assert(pmeNotifs.length > 0, 'Notification "pme_validation" envoyée avec succès à la PME');
    assert(pmeNotifs[0].title.includes('validé'), 'Titre de notification confirmant la validation');

    // Connexion possible désormais
    const pmeLoginRes = await authService.login('629000003', 'password123');
    assert(pmeLoginRes && pmeLoginRes.token, 'La PME validée peut désormais se connecter et obtenir son token JWT');

    // ----------------------------------------------------
    // SCÉNARIO F : Rejet d'une ZTT avec motif
    // ----------------------------------------------------
    console.log('\n--- 7. Scénario F : Rejet d\'une structure avec motif ---');
    const rejectedZtt = await mairieService.validateZtt(
      zttUser._id,
      false,
      'Capacité de stockage insuffisante selon le cahier des charges communal',
      mairieKaloum
    );
    assert(rejectedZtt.validationStatus === 'rejected', 'Statut ZTT passé à "rejected"');
    assert(rejectedZtt.isActive === false, 'ZTT désactivé');
    assert(rejectedZtt.rejectionReason.includes('insuffisante'), 'Motif de rejet correctement enregistré');

    // Vérifier notification reçue par le ZTT
    const zttNotifs = await Notification.find({ user: zttUser._id, type: 'ztt_validation' });
    assert(zttNotifs.length > 0, 'Notification "ztt_validation" envoyée au centre ZTT');
    assert(zttNotifs[0].message.includes('insuffisante'), 'Message de notification contenant le motif de refus');

    // Tentative de connexion post-rejet
    try {
      await authService.login('629000004', 'password123');
      assert(false, 'La connexion d\'un ZTT rejeté aurait dû échouer');
    } catch (rejectedLoginErr) {
      assert(rejectedLoginErr.message.includes('rejetée'), `Connexion post-rejet bloquée avec motif : "${rejectedLoginErr.message}"`);
    }

    // ----------------------------------------------------
    // SCÉNARIO G : Protection territoriale et autorisation
    // ----------------------------------------------------
    console.log('\n--- 8. Scénario G : Protection territoriale & Sécurité ---');
    try {
      // Mairie de Kaloum tente de valider une PME de Labé
      await mairieService.validatePme(pmeUser._id, false, 'Action illégitime', mairieKaloum);
      assert(false, 'Une mairie ne doit pas pouvoir valider/rejeter la PME d\'une autre commune');
    } catch (permErr) {
      assert(permErr.message.includes('Non autorisé'), `Accès refusé pour mauvaise commune : "${permErr.message}"`);
    }

    // ----------------------------------------------------
    // SCÉNARIO H : Structure dans une localité sans mairie
    // ----------------------------------------------------
    console.log('\n--- 9. Scénario H : Inscription dans une commune sans Mairie ---');
    const unknownRes = await authService.register({
      name: 'PME Zone Reculée',
      phone: '629000005',
      role: 'pme',
      password: 'password123',
      location: { commune: 'CommuneInconnue999' }
    });

    const unknownPme = await User.findById(unknownRes.user.id);
    assert(unknownPme.validationStatus === 'pending', 'Structure sans mairie conservée en attente');
    assert(unknownPme.anomaly !== null, 'Anomalie enregistrée sur le document');
    assert(unknownPme.assignedMairie === undefined || unknownPme.assignedMairie === null, 'La structure n\'a pas été assignée au hasard');

    // ----------------------------------------------------
    // SCÉNARIO I : Gestion des jetons push FCM & Nettoyage
    // ----------------------------------------------------
    console.log('\n--- 10. Scénario I : Gestion des jetons FCM & robustesse push ---');
    const pushResult = await pushService.sendPushToUser(mairieLabe._id, {
      title: 'Test Notification',
      body: 'Ceci est un test de robustesse push'
    });
    assert(pushResult !== undefined, 'Service push exécuté de manière sécurisée sans crash');

  } catch (globalErr) {
    console.error('Erreur inattendue dans la suite de tests :', globalErr);
    testsFailed++;
  } finally {
    // Nettoyage final
    await User.deleteMany({ phone: { $in: testPhones } });
    console.log('\n====================================================');
    console.log(`📊 RÉSULTAT DES TESTS : ${testsPassed} PASSÉS, ${testsFailed} ÉCHOUÉS`);
    console.log('====================================================');
    process.exit(testsFailed === 0 ? 0 : 1);
  }
}

runTests();
