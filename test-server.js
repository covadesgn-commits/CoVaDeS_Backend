/**
 * Script de test simple pour vérifier que le serveur démarre correctement
 */

const http = require('http');
const dotenv = require('dotenv');

dotenv.config();

const PORT = process.env.PORT || 5000;
const BASE_URL = `http://localhost:${PORT}`;

// Test health check
function testHealthCheck() {
  return new Promise((resolve, reject) => {
    const req = http.get(`${BASE_URL}/api/health`, (res) => {
      let data = '';
      
      res.on('data', (chunk) => {
        data += chunk;
      });
      
      res.on('end', () => {
        if (res.statusCode === 200) {
          console.log('✅ Health check: OK');
          console.log('   Response:', JSON.parse(data));
          resolve(true);
        } else {
          console.log('❌ Health check: FAILED');
          console.log('   Status:', res.statusCode);
          reject(new Error(`Health check failed with status ${res.statusCode}`));
        }
      });
    });
    
    req.on('error', (error) => {
      console.log('❌ Health check: ERROR');
      console.log('   Error:', error.message);
      reject(error);
    });
    
    req.setTimeout(5000, () => {
      req.destroy();
      reject(new Error('Health check timeout'));
    });
  });
}

// Test register endpoint (sans réellement créer un utilisateur)
function testRegisterEndpoint() {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify({
      name: 'Test User',
      phone: '+221771234567',
      role: 'citizen'
    });

    const options = {
      hostname: 'localhost',
      port: PORT,
      path: '/api/auth/register',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    };

    const req = http.request(options, (res) => {
      let data = '';
      
      res.on('data', (chunk) => {
        data += chunk;
      });
      
      res.on('end', () => {
        if (res.statusCode === 201 || res.statusCode === 400) {
          console.log('✅ Register endpoint: Accessible');
          console.log('   Status:', res.statusCode);
          try {
            const response = JSON.parse(data);
            console.log('   Response:', response.message || response.data?.message || 'OK');
          } catch (e) {
            console.log('   Response:', data.substring(0, 100));
          }
          resolve(true);
        } else {
          console.log('❌ Register endpoint: FAILED');
          console.log('   Status:', res.statusCode);
          reject(new Error(`Register endpoint failed with status ${res.statusCode}`));
        }
      });
    });
    
    req.on('error', (error) => {
      console.log('❌ Register endpoint: ERROR');
      console.log('   Error:', error.message);
      reject(error);
    });
    
    req.write(postData);
    req.end();
    
    req.setTimeout(5000, () => {
      req.destroy();
      reject(new Error('Register endpoint timeout'));
    });
  });
}

// Fonction principale
async function runTests() {
  console.log('🧪 Démarrage des tests...\n');
  console.log(`📍 URL de base: ${BASE_URL}\n`);
  
  // Attendre 2 secondes pour que le serveur démarre
  await new Promise(resolve => setTimeout(resolve, 2000));
  
  try {
    await testHealthCheck();
    console.log('');
    await testRegisterEndpoint();
    console.log('\n✅ Tous les tests sont passés!');
  } catch (error) {
    console.log('\n❌ Certains tests ont échoué');
    console.log('   Assurez-vous que le serveur est démarré avec: npm run dev');
    process.exit(1);
  }
}

// Vérifier si le serveur est déjà en cours d'exécution
console.log('⏳ Vérification de la connexion au serveur...\n');
runTests();

