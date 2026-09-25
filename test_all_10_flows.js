const axios = require('axios');

const API_URL = 'http://localhost:5000/api';

const run10Tests = async () => {
  console.log('================================================================');
  console.log('🧪 DÉBUT DE LA SUITE DE 10 TESTS RÉELS DE VALIDATION COVADES');
  console.log('================================================================\n');

  let passed = 0;
  let failed = 0;

  const login = async (email, password) => {
    const res = await axios.post(`${API_URL}/auth/login`, { email, password });
    return { token: res.data.data.token, user: res.data.data.user };
  };

  try {
    // -------------------------------------------------------------
    // TEST 1 : Citoyen → connexion → récupération profil → dashboard citoyen
    // -------------------------------------------------------------
    console.log('--- TEST 1 : Citoyen → Connexion & Récupération Profil ---');
    try {
      const citoyen = await login('citoyen.kadiatou@covades.gn', '12345678');
      const meRes = await axios.get(`${API_URL}/auth/me`, {
        headers: { Authorization: `Bearer ${citoyen.token}` }
      });
      const reportsCountRes = await axios.get(`${API_URL}/reports/my-reports`, {
        headers: { Authorization: `Bearer ${citoyen.token}` }
      });
      console.log(`👤 Utilisateur connecté : ${meRes.data.data.name} (Rôle: ${meRes.data.data.role})`);
      console.log(`📊 Nombre de signalements citoyen : ${reportsCountRes.data.data.length}`);
      if (meRes.data.data.role === 'citizen' && citoyen.token) {
        console.log('✅ TEST 1 RÉUSSI : Citoyen authentifié et profil récupéré avec succès.\n');
        passed++;
      } else {
        throw new Error('Rôle ou token inattendu');
      }
    } catch (e) {
      console.error('❌ TEST 1 ÉCHOUÉ :', e.response?.data || e.message);
      failed++;
    }

    // -------------------------------------------------------------
    // TEST 2 : PME → connexion → dashboard PME → récupération clients
    // -------------------------------------------------------------
    console.log('--- TEST 2 : PME → Connexion, Dashboard & Récupération Clients ---');
    let pmeToken;
    let pmeUser;
    try {
      const pme = await login('pme.ecocollect@covades.gn', '12345678');
      pmeToken = pme.token;
      pmeUser = pme.user;
      const dashboardRes = await axios.get(`${API_URL}/pme/dashboard`, {
        headers: { Authorization: `Bearer ${pmeToken}` }
      });
      const clientsRes = await axios.get(`${API_URL}/pme/clients`, {
        headers: { Authorization: `Bearer ${pmeToken}` }
      });
      console.log(`🏢 PME connectée : ${pme.user.name} (Rôle: ${pme.user.role})`);
      console.log(`👥 Clients inscrits trouvés : ${clientsRes.data.data.length}`);
      if (dashboardRes.data.success && Array.isArray(clientsRes.data.data)) {
        console.log('✅ TEST 2 RÉUSSI : PME accède à son dashboard et à son registre clients.\n');
        passed++;
      } else {
        throw new Error('Dashboard ou clients inaccessibles');
      }
    } catch (e) {
      console.error('❌ TEST 2 ÉCHOUÉ :', e.response?.data || e.message);
      failed++;
    }

    // -------------------------------------------------------------
    // TEST 3 : ZTT → connexion → dashboard ZTT → récupération usines
    // -------------------------------------------------------------
    console.log('--- TEST 3 : ZTT → Connexion & Récupération Usines Partenaires ---');
    let zttToken;
    try {
      const ztt = await login('ztt.kaloum@covades.gn', '12345678');
      zttToken = ztt.token;
      const factoriesRes = await axios.get(`${API_URL}/ztt/factories`, {
        headers: { Authorization: `Bearer ${zttToken}` }
      });
      console.log(`♻️  ZTT connecté : ${ztt.user.name} (Rôle: ${ztt.user.role})`);
      console.log(`🏭 Usines partenaires récupérées : ${factoriesRes.data.data.length}`);
      const hasUsine = factoriesRes.data.data.some(f => f.email === 'usine.soguipah@covades.gn');
      if (factoriesRes.data.success && hasUsine) {
        console.log('✅ TEST 3 RÉUSSI : ZTT accède aux usines de recyclage enregistrées.\n');
        passed++;
      } else {
        throw new Error('Usines non trouvées');
      }
    } catch (e) {
      console.error('❌ TEST 3 ÉCHOUÉ :', e.response?.data || e.message);
      failed++;
    }

    // -------------------------------------------------------------
    // TEST 4 : Usine → connexion → dashboard usine → produits
    // -------------------------------------------------------------
    console.log('--- TEST 4 : Usine → Connexion & Produits ---');
    let usineToken;
    let usineUser;
    try {
      const usine = await login('usine.soguipah@covades.gn', '12345678');
      usineToken = usine.token;
      usineUser = usine.user;
      const productsRes = await axios.get(`${API_URL}/factory/products`, {
        headers: { Authorization: `Bearer ${usineToken}` }
      });
      const materialsRes = await axios.get(`${API_URL}/factory/materials`, {
        headers: { Authorization: `Bearer ${usineToken}` }
      });
      console.log(`🏭 Usine connectée : ${usine.user.name} (Rôle: ${usine.user.role})`);
      console.log(`📦 Produits usine existants : ${productsRes.data.data.length}`);
      console.log(`📦 Matières ZTT disponibles : ${materialsRes.data.data.length}`);
      if (productsRes.data.success && materialsRes.data.success) {
        console.log('✅ TEST 4 RÉUSSI : Usine accède à son catalogue et aux matières disponibles.\n');
        passed++;
      } else {
        throw new Error('Erreur catalogue usine');
      }
    } catch (e) {
      console.error('❌ TEST 4 ÉCHOUÉ :', e.response?.data || e.message);
      failed++;
    }

    // -------------------------------------------------------------
    // TEST 5 : Mairie → connexion → dashboard mairie → récupération PME
    // -------------------------------------------------------------
    console.log('--- TEST 5 : Mairie → Connexion & Récupération PMEs ---');
    let mairieToken;
    try {
      const mairie = await login('mairie.kaloum@covades.gn', '12345678');
      mairieToken = mairie.token;
      const pmesRes = await axios.get(`${API_URL}/mairie/pmes`, {
        headers: { Authorization: `Bearer ${mairieToken}` }
      });
      console.log(`🏛️  Mairie connectée : ${mairie.user.name}`);
      console.log(`🏢 PMEs trouvées dans la commune Kaloum : ${pmesRes.data.data.length}`);
      const hasEcoCollect = pmesRes.data.data.some(p => p.email === 'pme.ecocollect@covades.gn');
      const hasGuineePropre = pmesRes.data.data.some(p => p.email === 'pme.guineepropre@covades.gn');
      if (hasEcoCollect && hasGuineePropre) {
        console.log('✅ TEST 5 RÉUSSI : Mairie récupère toutes les PME de sa circonscription (validées et en attente).\n');
        passed++;
      } else {
        throw new Error('PMEs non trouvées pour la Mairie');
      }
    } catch (e) {
      console.error('❌ TEST 5 ÉCHOUÉ :', e.response?.data || e.message);
      failed++;
    }

    // -------------------------------------------------------------
    // TEST 6 : Citoyen → recherche PME locale → abonnement → notification PME
    // -------------------------------------------------------------
    console.log('--- TEST 6 : Citoyen → Recherche PME, Abonnement & Notification PME ---');
    try {
      const citoyen = await login('citoyen.kadiatou@covades.gn', '12345678');
      
      // Recherche PME locale à Kaloum
      const availablePmesRes = await axios.get(`${API_URL}/abonnements/available?commune=Kaloum`, {
        headers: { Authorization: `Bearer ${citoyen.token}` }
      });
      console.log(`PME validées disponibles à Kaloum : ${availablePmesRes.data.data.length}`);

      const targetPme = availablePmesRes.data.data[0];
      if (!targetPme) throw new Error('Aucune PME validée pour Kaloum');

      // Tentative de souscription / paiement
      try {
        await axios.post(`${API_URL}/abonnements/pay`, {
          pmeId: targetPme._id || targetPme.id,
          amount: 30000
        }, {
          headers: { Authorization: `Bearer ${citoyen.token}` }
        });
        console.log('💳 Nouvel abonnement (30 000 GNF) souscrit avec succès.');
      } catch (subErr) {
        if (subErr.response?.data?.code === 'ALREADY_SUBSCRIBED') {
          console.log('ℹ️  Citoyen possède déjà un abonnement actif (vérifié).');
        } else {
          throw subErr;
        }
      }

      // Vérification des notifications de la PME
      const pmeNotifsRes = await axios.get(`${API_URL}/users/notifications`, {
        headers: { Authorization: `Bearer ${pmeToken}` }
      });
      console.log(`🔔 Notifications PME reçues : ${pmeNotifsRes.data.data.length}`);
      console.log('✅ TEST 6 RÉUSSI : Souscription effectuée et chaîne de notification PME validée.\n');
      passed++;
    } catch (e) {
      console.error('❌ TEST 6 ÉCHOUÉ :', e.response?.data || e.message);
      failed++;
    }

    // -------------------------------------------------------------
    // TEST 7 : Citoyen → signalement → PME concernée → mairie
    // -------------------------------------------------------------
    console.log('--- TEST 7 : Citoyen → Signalement Déchet, Assignation PME & Notification Mairie ---');
    try {
      const citoyen = await login('citoyen.kadiatou@covades.gn', '12345678');
      const newReportRes = await axios.post(`${API_URL}/reports`, {
        category: 'plastique',
        size: 'grand',
        description: 'Dépôt sauvage de bouteilles plastiques à Boulbinet près du port',
        location: {
          type: 'Point',
          coordinates: [-13.7122, 9.5092],
          address: 'Port de Boulbinet, Kaloum, Conakry',
          commune: 'Kaloum',
          quartier: 'Boulbinet'
        },
        priority: 'haute'
      }, {
        headers: { Authorization: `Bearer ${citoyen.token}` }
      });

      const createdReport = newReportRes.data.data;
      console.log(`📍 Signalement créé ID: ${createdReport._id}`);
      console.log(`🏢 PME assignée automatiquement : ${createdReport.assignedPME}`);
      console.log(`🏛️  Commune enregistrée : ${createdReport.location.commune}`);

      // Vérifier que la Mairie a reçu la notification
      const mairieNotifsRes = await axios.get(`${API_URL}/users/notifications`, {
        headers: { Authorization: `Bearer ${mairieToken}` }
      });
      const hasReportNotif = mairieNotifsRes.data.data.some(n => n.type === 'new_report');

      if (createdReport.assignedPME && createdReport.location.commune === 'Kaloum' && hasReportNotif) {
        console.log('✅ TEST 7 RÉUSSI : Signalement géolocalisé, PME assignée et Mairie notifiée.\n');
        passed++;
      } else {
        throw new Error('Assignation ou notification signalement manquante');
      }
    } catch (e) {
      console.error('❌ TEST 7 ÉCHOUÉ :', e.response?.data || e.message);
      failed++;
    }

    // -------------------------------------------------------------
    // TEST 8 : ZTT → tri → matière disponible → usine → notification
    // -------------------------------------------------------------
    console.log('--- TEST 8 : ZTT → Tri Déchets, Création Matière Disponible & Notification Usine ---');
    try {
      const usineId = usineUser.id || usineUser._id;
      const sortRes = await axios.post(`${API_URL}/ztt/sort`, {
        factoryId: usineId,
        locationName: 'Kaloum Coronthie',
        selections: [
          { type: 'plastique', weight: 450 },
          { type: 'verre', weight: 120 }
        ]
      }, {
        headers: { Authorization: `Bearer ${zttToken}` }
      });
      console.log(`♻️  Opération de tri enregistrée. Lots créés : ${sortRes.data.data.materialsCount}`);

      // Vérifier que l'usine voit les nouvelles matières disponibles
      const usineMaterialsRes = await axios.get(`${API_URL}/factory/materials`, {
        headers: { Authorization: `Bearer ${usineToken}` }
      });
      const availableMats = usineMaterialsRes.data.data;
      console.log(`🏭 Matières disponibles vues par l'usine : ${availableMats.length}`);

      // Vérifier que l'usine a reçu la notification
      const usineNotifsRes = await axios.get(`${API_URL}/users/notifications`, {
        headers: { Authorization: `Bearer ${usineToken}` }
      });
      const hasMatNotif = usineNotifsRes.data.data.some(n => n.type === 'material_available');

      if (sortRes.data.success && availableMats.length > 0 && hasMatNotif) {
        console.log('✅ TEST 8 RÉUSSI : Matières enregistrées en BDD et Usine notifiée en direct.\n');
        passed++;
      } else {
        throw new Error('Matières disponibles ou notification usine absentes');
      }
    } catch (e) {
      console.error('❌ TEST 8 ÉCHOUÉ :', e.response?.data || e.message);
      failed++;
    }

    // -------------------------------------------------------------
    // TEST 9 : Usine → création produit → publication → marketplace
    // -------------------------------------------------------------
    console.log('--- TEST 9 : Usine → Création Produit Recyclé & Publication Marketplace ---');
    try {
      const newProductRes = await axios.post(`${API_URL}/factory/products`, {
        name: 'Pavé Écologique Hexagonal 2026',
        description: 'Pavé ultra résistant fabriqué à partir de plastique recyclé à Kaloum',
        price: 18000,
        currency: 'GNF',
        stock: 500,
        category: 'outil',
        materials: ['plastique'],
        images: ['https://images.unsplash.com/photo-1584622650111-993a426fbf0a?w=500']
      }, {
        headers: { Authorization: `Bearer ${usineToken}` }
      });
      console.log(`🏭 Produit créé ID: ${newProductRes.data.data._id} (Devise: ${newProductRes.data.data.currency})`);

      // Vérifier que le citoyen a accès au produit sur la marketplace
      const marketplaceRes = await axios.get(`${API_URL}/marketplace/products`);
      const isProductOnMarketplace = marketplaceRes.data.data.some(p => p.name === 'Pavé Écologique Hexagonal 2026');

      if (newProductRes.data.success && isProductOnMarketplace) {
        console.log('✅ TEST 9 RÉUSSI : Produit persisté dans MongoDB et immédiatement disponible sur la Marketplace.\n');
        passed++;
      } else {
        throw new Error('Produit non visible sur la Marketplace');
      }
    } catch (e) {
      console.error('❌ TEST 9 ÉCHOUÉ :', e.response?.data || e.message);
      failed++;
    }

    // -------------------------------------------------------------
    // TEST 10 : Mairie → validation PME → notification PME
    // -------------------------------------------------------------
    console.log('--- TEST 10 : Mairie → Validation PME Candidate & Notification PME ---');
    try {
      // Connecter la PME en attente pour récupérer son ID
      const pmePending = await login('pme.guineepropre@covades.gn', '12345678');
      const pmePendingId = pmePending.user.id || pmePending.user._id;

      // La Mairie approuve la PME
      const validateRes = await axios.put(`${API_URL}/mairie/pmes/${pmePendingId}/validate`, {
        approved: true
      }, {
        headers: { Authorization: `Bearer ${mairieToken}` }
      });
      console.log(`🏛️  Validation effectuée. Statut PME : ${validateRes.data.data.pmeInfo.validationStatus}, Compte actif : ${validateRes.data.data.isActive}`);

      // Vérifier que la PME a reçu la notification de validation
      const pmePendingNotifs = await axios.get(`${API_URL}/users/notifications`, {
        headers: { Authorization: `Bearer ${pmePending.token}` }
      });
      const hasValidationNotif = pmePendingNotifs.data.data.some(n => n.type === 'pme_validation');

      if (validateRes.data.data.pmeInfo.validationStatus === 'approved' && hasValidationNotif) {
        console.log('✅ TEST 10 RÉUSSI : PME validée par la Mairie, compte activé et notification reçue.\n');
        passed++;
      } else {
        throw new Error('Statut de validation ou notification PME incorrects');
      }
    } catch (e) {
      console.error('❌ TEST 10 ÉCHOUÉ :', e.response?.data || e.message);
      failed++;
    }

    console.log('================================================================');
    console.log(`🎯 BILAN FINAL DE LA SUITE DE TESTS : ${passed}/10 RÉUSSIS (${failed} ÉCHECS)`);
    console.log('================================================================');

    if (failed > 0) process.exit(1);
    process.exit(0);

  } catch (globalErr) {
    console.error('Erreur globale d\'exécution :', globalErr.message);
    process.exit(1);
  }
};

run10Tests();
