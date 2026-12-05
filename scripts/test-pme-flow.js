const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const User = require('../models/User.model');
const CitizenReport = require('../models/CitizenReport.model');
const Abonnement = require('../models/Abonnement.model');
const Prestation = require('../models/Prestation.model');
const pmeService = require('../services/pme.service');
const reportService = require('../services/report.service');
const authService = require('../services/auth.service');

async function runPmeTests() {
  console.log('====================================================');
  console.log('🧪 TEST COMPLET DES FONCTIONNALITÉS PME COVADES');
  console.log('====================================================');

  await mongoose.connect(process.env.MONGODB_URI);
  console.log('✅ Connecté à MongoDB Atlas');

  let passed = 0;
  let failed = 0;

  function assert(cond, name) {
    if (cond) {
      console.log(`  ✅ [PASS] ${name}`);
      passed++;
    } else {
      console.error(`  ❌ [FAIL] ${name}`);
      failed++;
    }
  }

  try {
    // 1. PME de test
    const testPmePhone = '630000003';
    let pme = await User.findOne({ phone: testPmePhone });
    if (!pme) {
      pme = await User.create({
        name: 'PME Test Assainissement',
        phone: testPmePhone,
        email: 'pme.test@covades.gn',
        role: 'pme',
        password: 'password123',
        location: { commune: 'Dixinn', quartier: 'Belle-Vue', address: 'Belle-Vue, Dixinn' },
        pmeInfo: { businessName: 'PME Test SARL', ifu: '123456789', rccm: 'GN.2026.B.123', validationStatus: 'approved' },
        validationStatus: 'approved',
        isActive: true
      });
    } else {
      pme.isActive = true;
      pme.validationStatus = 'approved';
      await pme.save();
    }

    console.log('\n--- 1. Authentification PME validée ---');
    const loginRes = await authService.login(testPmePhone, 'password123');
    assert(loginRes && loginRes.token, 'Connexion PME réussie avec token JWT');
    assert(loginRes.user.role === 'pme', 'Rôle PME correctement retourné');

    console.log('\n--- 2. Service Dashboard PME ---');
    const dashboard = await pmeService.getDashboardData(pme._id);
    assert(dashboard && dashboard.stats, 'Dashboard récupéré avec structure stats');
    assert(typeof dashboard.stats.totalReports === 'number', 'totalReports est un nombre');
    assert(typeof dashboard.stats.totalSubscribers === 'number', 'totalSubscribers est un nombre');
    assert(Array.isArray(dashboard.recentReports), 'recentReports est un tableau');

    console.log('\n--- 3. Service Statistiques Opérationnelles & Financières ---');
    const stats = await pmeService.getStats(pme._id);
    assert(stats && typeof stats.activeClients === 'number', 'activeClients est calculé');
    assert(typeof stats.monthlyRevenue === 'number', 'monthlyRevenue est calculé');
    assert(typeof stats.dailyRevenue === 'number', 'dailyRevenue est calculé');
    assert(typeof stats.totalRevenue === 'number', 'totalRevenue est calculé');
    assert(typeof stats.totalCollections === 'number', 'totalCollections est calculé');

    console.log('\n--- 4. Service Abonnés / Clients PME ---');
    const clients = await pmeService.getClients(pme._id);
    assert(Array.isArray(clients), 'getClients retourne une liste');
    if (clients.length > 0) {
      assert(clients[0].name && clients[0].phone, 'Client contient nom et contact');
      assert(clients[0].paymentStatus, 'Client contient paymentStatus');
    }

    console.log('\n--- 5. Service Paiements perçus ---');
    const payments = await pmeService.getPaymentHistory(pme._id);
    assert(Array.isArray(payments), 'getPaymentHistory retourne une liste');

    console.log('\n--- 6. Service Signalements PME & Auto-attribution ---');
    const reports = await reportService.getPMEReports(pme._id);
    assert(Array.isArray(reports), 'getPMEReports retourne une liste');

    // Test mise à jour statut signalement
    if (reports.length > 0) {
      const rep = reports[0];
      const updated = await reportService.updateReportStatus(rep._id, pme._id, 'acceptée', 'Pris en charge');
      assert(updated.status === 'acceptée', 'Statut signalement mis à jour vers "acceptée"');
    }

    console.log('\n--- 7. Mise à jour autorisée du profil PME ---');
    const updatedProfile = await pmeService.updatePmeProfile(pme._id, {
      businessName: 'PME Test SARL Modifiée',
      ifu: '999888777',
      location: { address: 'Nouveau quartier, Dixinn', commune: 'Dixinn' }
    });
    assert(updatedProfile.pmeInfo.businessName === 'PME Test SARL Modifiée', 'Nom commercial mis à jour');
    assert(updatedProfile.pmeInfo.ifu === '999888777', 'IFU mis à jour');
    assert(updatedProfile.validationStatus === 'approved', 'Statut de validation protégé contre altération');

    console.log('\n====================================================');
    console.log(`📊 BILAN TESTS PME : ${passed} PASSÉS, ${failed} ÉCHOUÉS`);
    console.log('====================================================');

    process.exit(failed > 0 ? 1 : 0);
  } catch (err) {
    console.error('❌ Erreur inattendue dans la suite PME:', err);
    process.exit(1);
  }
}

runPmeTests();
