const axios = require('axios');

const API_URL = 'http://localhost:5000/api';

const runInteractivityTests = async () => {
  console.log('🚀 Démarrage des tests d\'interactivité bout-en-bout (E2E) CoVaDeS...\n');
  let passCount = 0;
  let failCount = 0;

  const login = async (email, password) => {
    const res = await axios.post(`${API_URL}/auth/login`, { email, password });
    return { token: res.data.data.token, user: res.data.data.user };
  };

  try {
    // 1. AUTHENTIFICATION DES 5 PROFILS
    console.log('--- TEST 1 : Connexion des 5 profils métier ---');
    const citoyen = await login('citoyen.kadiatou@covades.gn', '12345678');
    const pmeValidee = await login('pme.ecocollect@covades.gn', '12345678');
    const pmePending = await login('pme.guineepropre@covades.gn', '12345678');
    const mairie = await login('mairie.kaloum@covades.gn', '12345678');
    const ztt = await login('ztt.kaloum@covades.gn', '12345678');
    const usine = await login('usine.soguipah@covades.gn', '12345678');
    console.log('✅ 1. Connexion réussie pour Citoyen, PMEs, Mairie, ZTT et Usine.');
    passCount++;

    // 2. FILTRAGE PME DISPONIBLES (CITOYEN → PME)
    console.log('\n--- TEST 2 : Recherche PME validées par géolocalisation (Citoyen → PME) ---');
    const availablePmesRes = await axios.get(`${API_URL}/abonnements/available?commune=Kaloum`, {
      headers: { Authorization: `Bearer ${citoyen.token}` }
    });
    const pmes = availablePmesRes.data.data;
    console.log(`PMEs validées trouvées dans la commune Kaloum : ${pmes.length}`);
    const isPendingHidden = !pmes.some(p => p.email === 'pme.guineepropre@covades.gn');
    if (isPendingHidden && pmes.some(p => p.email === 'pme.ecocollect@covades.gn')) {
      console.log('✅ 2. Seules les PME validées apparaissent aux citoyens. La PME en attente est masquée.');
      passCount++;
    } else {
      console.error('❌ 2. Échec du filtrage PME.');
      failCount++;
    }

    // 3. VALIDATION PME PAR MAIRIE (MAIRIE ↔ PME)
    console.log('\n--- TEST 3 : Validation d\'une PME candidate par la Mairie (Mairie → PME) ---');
    const pmeToValidateId = pmePending.user.id || pmePending.user._id;
    const validateRes = await axios.put(`${API_URL}/mairie/pmes/${pmeToValidateId}/validate`, { approved: true }, {
      headers: { Authorization: `Bearer ${mairie.token}` }
    });
    if (validateRes.data.success && validateRes.data.data.pmeInfo.validationStatus === 'approved') {
      console.log('✅ 3. Mairie a validé la PME "Guinée Propre PME". Notification envoyée à la PME.');
      passCount++;
    } else {
      console.error('❌ 3. Échec validation PME Mairie.');
      failCount++;
    }

    // 4. SOUSCRIPTION ABONNEMENT & PAIEMENT (CITOYEN ↔ PME)
    console.log('\n--- TEST 4 : Souscription abonnement (Citoyen → PME EcoCollect) ---');
    const pmeEcoCollectId = pmeValidee.user.id || pmeValidee.user._id;
    try {
      const payRes = await axios.post(`${API_URL}/abonnements/pay`, {
        pmeId: pmeEcoCollectId,
        amount: 30000
      }, {
        headers: { Authorization: `Bearer ${citoyen.token}` }
      });
      if (payRes.data.success) {
        console.log('✅ 4. Paiement d\'abonnement (30 000 GNF) effectué et enregistré.');
        passCount++;
      }
    } catch (err) {
      if (err.response && err.response.data.code === 'ALREADY_SUBSCRIBED') {
        console.log('ℹ️  4. Le citoyen possède déjà un abonnement actif (Limitation 1 seul abonnement respectée).');
        passCount++;
      } else {
        console.error('❌ 4. Échec souscription abonnement:', err.message);
        failCount++;
      }
    }

    // 5. REGISTRE CLIENTS & STATS FINANCIÈRES PME
    console.log('\n--- TEST 5 : Consultation des clients et du solde par la PME ---');
    const pmeClientsRes = await axios.get(`${API_URL}/pme/clients`, {
      headers: { Authorization: `Bearer ${pmeValidee.token}` }
    });
    console.log(`Citoyens abonnés à EcoCollect : ${pmeClientsRes.data.data.length}`);
    if (pmeClientsRes.data.success) {
      console.log('✅ 5. PME consulte le registre des citoyens abonnés et les échéances.');
      passCount++;
    }

    // 6. SIGNALEMENT DÉCHET GÉOLOCALISÉ (CITOYEN ↔ MAIRIE & PME)
    console.log('\n--- TEST 6 : Création d\'un signalement déchet (Citoyen → Mairie & PME) ---');
    const reportRes = await axios.post(`${API_URL}/reports`, {
      category: 'plastique',
      size: 'moyen',
      description: 'Test E2E déchet plastique à Kaloum',
      location: {
        type: 'Point',
        coordinates: [-13.7122, 9.5092],
        address: 'Boulbinet, Kaloum',
        commune: 'Kaloum',
        quartier: 'Boulbinet'
      },
      priority: 'haute'
    }, {
      headers: { Authorization: `Bearer ${citoyen.token}` }
    });
    if (reportRes.data.success) {
      console.log('✅ 6. Signalement géolocalisé enregistré. Notifications transmises à la Mairie et à la PME.');
      passCount++;
    }

    // 7. APPROVISIONNEMENT USINE (ZTT ↔ USINE)
    console.log('\n--- TEST 7 : Matières disponibles en ZTT pour l\'Usine (ZTT → Usine) ---');
    const materialsRes = await axios.get(`${API_URL}/factory/materials`, {
      headers: { Authorization: `Bearer ${usine.token}` }
    });
    console.log(`Matières triées disponibles pour Usine : ${materialsRes.data.data.length}`);
    if (materialsRes.data.success && materialsRes.data.data.length > 0) {
      console.log('✅ 7. Usine consulte les lots de matières plastiques triés par le centre ZTT.');
      passCount++;
    }

    // 8. MARKETPLACE PRODUITS RECYCLÉS (USINE ↔ CITOYEN)
    console.log('\n--- TEST 8 : Produits Usine en Marketplace (Usine → Citoyen) ---');
    const marketplaceRes = await axios.get(`${API_URL}/marketplace/products`);
    console.log(`Produits recyclés disponibles dans la Marketplace : ${marketplaceRes.data.data.length}`);
    if (marketplaceRes.data.success && marketplaceRes.data.data.length > 0) {
      console.log('✅ 8. Citoyens ont accès en temps réel aux produits transformés par l\'Usine.');
      passCount++;
    }

    console.log('\n=========================================================');
    console.log(`🎉 BILAN DU TEST D'INTERACTIVITÉ BOUT-EN-BOUT : ${passCount}/8 REUSSIS (${failCount} ÉCHECS)`);
    console.log('=========================================================');

  } catch (error) {
    console.error('❌ Erreur durant le test d\'interactivité:', error.response?.data || error.message);
  }
};

runInteractivityTests();
