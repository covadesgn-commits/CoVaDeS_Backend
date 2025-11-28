# 🧪 Guide de Test - EcoCollect Backend

## Prérequis

1. **MongoDB doit être installé et démarré**
   - Local: `mongodb://localhost:27017`
   - Ou utilisez MongoDB Atlas (cloud)

2. **Node.js installé** (v14+)

## Étapes de test

### 1. Configuration initiale

```bash
# Les dépendances sont déjà installées
# Le fichier .env est créé avec des valeurs par défaut
```

### 2. Démarrer MongoDB

**Windows:**
```bash
# Si MongoDB est installé comme service, il démarre automatiquement
# Sinon, démarrez-le manuellement
mongod
```

**Vérifier que MongoDB fonctionne:**
```bash
# Dans un autre terminal
mongosh
# ou
mongo
```

### 3. Initialiser la base de données

```bash
npm run init
```

Ce script crée:
- ✅ Les catégories de déchets par défaut
- ✅ Un utilisateur admin (phone: +221771234567, password: admin123)

### 4. Démarrer le serveur

```bash
# Terminal 1 - Démarrer le serveur
npm run dev
```

Vous devriez voir:
```
✅ MongoDB connected successfully
🚀 Server running on port 5000
🌍 Environment: development
```

### 5. Tester l'API

#### Option A: Script de test automatique

Dans un **nouveau terminal** (Terminal 2):

```bash
npm run test:server
```

Ce script teste:
- ✅ Health check endpoint
- ✅ Register endpoint

#### Option B: Test manuel avec curl/Postman

**1. Health Check:**
```bash
curl http://localhost:5000/api/health
```

**2. Register un utilisateur:**
```bash
curl -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Test User",
    "phone": "+221771234568",
    "role": "citizen",
    "location": {
      "coordinates": [-17.4677, 14.7167],
      "address": "Dakar, Senegal"
    }
  }'
```

**Réponse attendue:**
```json
{
  "success": true,
  "data": {
    "user": {
      "id": "...",
      "name": "Test User",
      "phone": "+221771234568",
      "role": "citizen"
    },
    "message": "OTP sent to your phone number"
  }
}
```

**Note:** L'OTP sera affiché dans la console du serveur (Terminal 1) car Twilio n'est pas configuré.

**3. Vérifier l'OTP:**
```bash
# Regardez dans Terminal 1 pour voir l'OTP généré
# Exemple: 📱 OTP for +221771234568: 123456

curl -X POST http://localhost:5000/api/auth/verify-otp \
  -H "Content-Type: application/json" \
  -d '{
    "phone": "+221771234568",
    "otp": "123456"
  }'
```

**Réponse attendue:**
```json
{
  "success": true,
  "data": {
    "user": {...},
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```

**4. Login avec mot de passe (si défini):**
```bash
curl -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "phone": "+221771234567",
    "password": "admin123"
  }'
```

**5. Accéder à un endpoint protégé:**
```bash
# Utiliser le token obtenu précédemment
curl http://localhost:5000/api/auth/me \
  -H "Authorization: Bearer YOUR_TOKEN_HERE"
```

**6. Marketplace (Public - pas besoin de token):**
```bash
curl http://localhost:5000/api/marketplace/products
```

#### Option C: Utiliser Postman

1. Importer `postman_collection.json` dans Postman
2. Configurer la variable `baseUrl` = `http://localhost:5000/api`
3. Tester les endpoints

#### Option D: Utiliser VS Code REST Client

1. Installer l'extension "REST Client" dans VS Code
2. Ouvrir `test-api.http`
3. Cliquer sur "Send Request" au-dessus de chaque requête

## Tests par module

### ✅ Authentication
- [ ] Register
- [ ] Verify OTP
- [ ] Login
- [ ] Get current user (avec token)

### ✅ Reports (Citizen)
- [ ] Créer un rapport (nécessite token citizen)
- [ ] Voir mes rapports

### ✅ PME
- [ ] Dashboard PME
- [ ] Voir rapports assignés
- [ ] Mettre à jour statut

### ✅ ZTT
- [ ] Créer entrée ZTT
- [ ] Compléter le tri

### ✅ Factory
- [ ] Voir matières disponibles
- [ ] Créer un produit

### ✅ Marketplace
- [ ] Voir tous les produits (public)
- [ ] Rechercher produits

### ✅ Admin
- [ ] Voir tous les utilisateurs
- [ ] Statistiques système
- [ ] Gérer les zones

## Dépannage

### Erreur: "MongoDB connection error"
- ✅ Vérifiez que MongoDB est démarré
- ✅ Vérifiez `MONGODB_URI` dans `.env`

### Erreur: "Port 5000 already in use"
- ✅ Changez `PORT` dans `.env`
- ✅ Ou arrêtez le processus utilisant le port 5000

### Erreur: "JWT_SECRET is required"
- ✅ Vérifiez que `.env` existe et contient `JWT_SECRET`

### OTP non reçu
- ✅ En développement, l'OTP est affiché dans la console du serveur
- ✅ Regardez Terminal 1 où le serveur tourne

## Prochaines étapes

Une fois les tests de base passés:
1. Configurez Cloudinary pour les uploads d'images
2. Configurez Twilio pour les SMS réels
3. Configurez les APIs de paiement (Orange Money/MTN MoMo)
4. Configurez Google Maps/Mapbox pour les cartes

## Support

Si vous rencontrez des problèmes:
1. Vérifiez les logs du serveur (Terminal 1)
2. Vérifiez que MongoDB est accessible
3. Vérifiez que tous les fichiers `.env` sont correctement configurés

