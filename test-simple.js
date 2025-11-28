/**
 * Test simple qui vérifie que le serveur répond
 * N'utilise pas MongoDB - juste pour vérifier que le serveur démarre
 */

const http = require('http');

const PORT = process.env.PORT || 5000;
const BASE_URL = `http://localhost:${PORT}`;

console.log('🧪 Test simple du serveur...\n');
console.log(`📍 URL: ${BASE_URL}\n`);

// Test health check
const req = http.get(`${BASE_URL}/api/health`, (res) => {
  let data = '';
  
  res.on('data', (chunk) => {
    data += chunk;
  });
  
  res.on('end', () => {
    if (res.statusCode === 200) {
      console.log('✅ SUCCESS: Le serveur répond correctement!');
      console.log('   Status:', res.statusCode);
      try {
        const response = JSON.parse(data);
        console.log('   Message:', response.message);
        console.log('   Timestamp:', response.timestamp);
      } catch (e) {
        console.log('   Response:', data);
      }
      console.log('\n✅ Le serveur fonctionne! Vous pouvez maintenant tester les autres endpoints.');
      process.exit(0);
    } else {
      console.log('❌ ERREUR: Le serveur répond mais avec un code d\'erreur');
      console.log('   Status:', res.statusCode);
      console.log('   Response:', data);
      process.exit(1);
    }
  });
});

req.on('error', (error) => {
  console.log('❌ ERREUR: Impossible de se connecter au serveur');
  console.log('   Erreur:', error.message);
  console.log('\n💡 Assurez-vous que:');
  console.log('   1. Le serveur est démarré (npm run dev)');
  console.log('   2. Le serveur écoute sur le port', PORT);
  process.exit(1);
});

req.setTimeout(5000, () => {
  req.destroy();
  console.log('❌ TIMEOUT: Le serveur ne répond pas');
  console.log('\n💡 Assurez-vous que le serveur est démarré avec: npm run dev');
  process.exit(1);
});

