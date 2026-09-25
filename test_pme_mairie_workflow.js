const axios = require('axios');

const API_BASE = 'http://127.0.0.1:5000/api';

async function runWorkflowTest() {
  console.log('🧪 DÉBUT DU TEST DU WORKFLOW PME ↔ MAIRIE & NOTIFICATIONS\n');

  try {
    // 0. S'assurer qu'une mairie existe à Kaloum (connexion pour vérifier)
    console.log('1. Connexion de la Mairie de Kaloum...');
    let mairieToken;
    const mairieLogin = await axios.post(`${API_BASE}/auth/login`, {
      email: 'mairie.kaloum@covades.gn',
      password: '12345678'
    });
    mairieToken = mairieLogin.data.data.token;
    console.log('   ✅ Mairie connectée avec succès.');

    // TEST 1 : Inscription PME dans une commune SANS mairie enregistrée
    console.log('\n2. Test : Inscription PME dans une commune sans mairie (ex: Dixinn)...');
    const randomPhoneNoMairie = `629${Math.floor(100000 + Math.random() * 900000)}`;
    try {
      await axios.post(`${API_BASE}/auth/register`, {
        name: 'Dirigeant Test',
        business_name: 'PME Sans Mairie SARL',
        phone: randomPhoneNoMairie,
        role: 'pme',
        password: 'password123',
        city: 'Conakry',
        commune: 'Dixinn',
        location: {
          city: 'Conakry',
          commune: 'Dixinn',
          address: 'Dixinn Centre'
        }
      });
      throw new Error('❌ ERREUR : L\'inscription aurait dû être bloquée car aucune mairie n\'est enregistrée à Dixinn !');
    } catch (err) {
      const errorMsg = err.response?.data?.message || err.message;
      console.log(`   Réponse de l'API : "${errorMsg}"`);
      if (errorMsg.includes('pas de mairie enregistrée dans cette localité')) {
        console.log('   ✅ TEST 1 RÉUSSI : Inscription bloquée avec le message explicatif attendu.');
      } else {
        throw new Error(`Message d'erreur inattendu : ${errorMsg}`);
      }
    }

    // TEST 2 : Inscription PME dans une commune AVEC mairie (Kaloum)
    console.log('\n3. Test : Inscription PME dans une commune avec mairie (Kaloum)...');
    const pmePhone = `628${Math.floor(100000 + Math.random() * 900000)}`;
    const registerRes = await axios.post(`${API_BASE}/auth/register`, {
      name: 'Amadou Diallo',
      business_name: 'Clean Guinea SARL',
      phone: pmePhone,
      role: 'pme',
      password: 'password123',
      city: 'Conakry',
      commune: 'Kaloum',
      ifu: '123456789',
      rccm: 'GN.KAL.2026.B.999',
      location: {
        city: 'Conakry',
        commune: 'Kaloum',
        quartier: 'Sandervalia',
        address: 'Sandervalia, Kaloum'
      }
    });

    const newPmeId = registerRes.data.data.user.id;
    console.log(`   ✅ TEST 2 RÉUSSI : PME inscrite avec succès (ID: ${newPmeId}).`);

    // TEST 3 : Vérifier la notification reçue par la Mairie de Kaloum
    console.log('\n4. Test : Vérification de la notification reçue par la Mairie...');
    const mairieNotifsRes = await axios.get(`${API_BASE}/users/notifications`, {
      headers: { Authorization: `Bearer ${mairieToken}` }
    });
    const mairieNotifs = mairieNotifsRes.data.data;
    const pmeNotif = mairieNotifs.find(n => n.type === 'pme_registration' && n.message.includes('Clean Guinea SARL'));

    if (pmeNotif) {
      console.log(`   ✅ TEST 3 RÉUSSI : Notification trouvée pour la Mairie :`);
      console.log(`      Titre : "${pmeNotif.title}"`);
      console.log(`      Message : "${pmeNotif.message}"`);
    } else {
      throw new Error('❌ Notification pme_registration introuvable dans la boîte de la Mairie !');
    }

    // TEST 4 : Tentative de connexion de la PME avant validation
    console.log('\n5. Test : Tentative de connexion de la PME avant validation...');
    try {
      await axios.post(`${API_BASE}/auth/login`, {
        identifier: pmePhone,
        password: 'password123'
      });
      throw new Error('❌ La PME n\'aurait pas dû pouvoir se connecter avant validation !');
    } catch (err) {
      const errorMsg = err.response?.data?.message || err.message;
      console.log(`   Réponse de l'API : "${errorMsg}"`);
      if (errorMsg.includes('en attente de validation par la Mairie')) {
        console.log('   ✅ TEST 4 RÉUSSI : Connexion bloquée avec message pédagogique clair.');
      } else {
        throw new Error(`Message d'erreur inattendu : ${errorMsg}`);
      }
    }

    // TEST 5 : La Mairie valide la PME
    console.log('\n6. Test : Validation de la PME par la Mairie...');
    const validateRes = await axios.put(`${API_BASE}/mairie/pmes/${newPmeId}/validate`, {
      approved: true
    }, {
      headers: { Authorization: `Bearer ${mairieToken}` }
    });
    console.log(`   Statut PME après validation : ${validateRes.data.data.pmeInfo.validationStatus} (isActive: ${validateRes.data.data.isActive})`);
    console.log('   ✅ TEST 5 RÉUSSI : PME validée par la Mairie.');

    // TEST 6 : Connexion de la PME validée
    console.log('\n7. Test : Connexion de la PME désormais validée...');
    const pmeLoginRes = await axios.post(`${API_BASE}/auth/login`, {
      identifier: pmePhone,
      password: 'password123'
    });
    const pmeToken = pmeLoginRes.data.data.token;
    console.log(`   ✅ TEST 6 RÉUSSI : Connexion PME réussie ! Accès au dashboard débloqué.`);

    // TEST 7 : Vérifier la notification de validation reçue par la PME
    console.log('\n8. Test : Vérification de la notification de validation reçue par la PME...');
    const pmeNotifsRes = await axios.get(`${API_BASE}/users/notifications`, {
      headers: { Authorization: `Bearer ${pmeToken}` }
    });
    const pmeNotifs = pmeNotifsRes.data.data;
    const validationNotif = pmeNotifs.find(n => n.type === 'pme_validation');

    if (validationNotif) {
      console.log(`   ✅ TEST 7 RÉUSSI : Notification de validation reçue par la PME :`);
      console.log(`      Titre : "${validationNotif.title}"`);
      console.log(`      Message : "${validationNotif.message}"`);
      console.log(`      Non lue : ${!validationNotif.isRead}`);
    } else {
      throw new Error('❌ Notification pme_validation introuvable pour la PME !');
    }

    // TEST 8 : Marquage des notifications comme lues
    console.log('\n9. Test : Marquage de toutes les notifications comme lues...');
    await axios.put(`${API_BASE}/users/notifications/read-all`, {}, {
      headers: { Authorization: `Bearer ${pmeToken}` }
    });

    const refreshedPmeNotifs = await axios.get(`${API_BASE}/users/notifications`, {
      headers: { Authorization: `Bearer ${pmeToken}` }
    });
    const unreadCount = refreshedPmeNotifs.data.data.filter(n => !n.isRead).length;
    console.log(`   Nombre de notifications non lues après marquage : ${unreadCount}`);
    if (unreadCount === 0) {
      console.log('   ✅ TEST 8 RÉUSSI : Toutes les notifications sont marquées comme lues, badge réinitialisé à 0.');
    } else {
      throw new Error('❌ Des notifications restent non lues après read-all !');
    }

    console.log('\n🎉 TOUS LES 8 TESTS DU WORKFLOW ONT RÉUSSI AVEC SUCCÈS ! 🚀\n');

  } catch (error) {
    console.error('\n❌ ÉCHEC DU TEST :', error.response?.data || error.message);
    process.exit(1);
  }
}

runWorkflowTest();
