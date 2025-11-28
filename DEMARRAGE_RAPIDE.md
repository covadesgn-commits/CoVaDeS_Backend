# 🚀 Démarrage Rapide - Guide de Test

## ✅ Étape 1: Vérifier MongoDB

MongoDB doit être installé et démarré. Vérifiez avec:

```bash
# Vérifier si MongoDB tourne
mongosh
# ou
mongo
```

Si ça ne fonctionne pas, démarrez MongoDB:

**Windows (Service):**
```bash
# MongoDB devrait démarrer automatiquement comme service
# Sinon, démarrez-le depuis les Services Windows
```

**Windows (Manuel):**
```bash
# Naviguez vers le dossier d'installation MongoDB
cd "C:\Program Files\MongoDB\Server\7.0\bin"
mongod
```

**Alternative: MongoDB Atlas (Cloud)**
- Créez un compte gratuit sur https://www.mongodb.com/cloud/atlas
- Créez un cluster gratuit
- Copiez la connection string dans `.env` comme `MONGODB_URI`

## ✅ Étape 2: Initialiser la base de données

Une fois MongoDB démarré:

```bash
npm run init
```

Cela crée:
- Les catégories de déchets
- Un utilisateur admin (phone: +221771234567, password: admin123)

## ✅ Étape 3: Démarrer le serveur

**Terminal 1:**
```bash
npm run dev
```

Vous devriez voir:
```
✅ MongoDB connected successfully
🚀 Server running on port 5000
🌍 Environment: development
```

## ✅ Étape 4: Tester l'API

### Test 1: Health Check (dans un nouveau terminal)

**Terminal 2:**
```bash
curl http://localhost:5000/api/health
```

Ou dans PowerShell:
```powershell
Invoke-WebRequest -Uri http://localhost:5000/api/health
```

**Réponse attendue:**
```json
{
  "status": "OK",
  "message": "EcoCollect API is running",
  "timestamp": "2024-..."
}
```

### Test 2: Register un utilisateur

```bash
curl -X POST http://localhost:5000/api/auth/register ^
  -H "Content-Type: application/json" ^
  -d "{\"name\":\"Test User\",\"phone\":\"+221771234568\",\"role\":\"citizen\",\"location\":{\"coordinates\":[-17.4677,14.7167],\"address\":\"Dakar\"}}"
```

**PowerShell:**
```powershell
$body = @{
    name = "Test User"
    phone = "+221771234568"
    role = "citizen"
    location = @{
        coordinates = @(-17.4677, 14.7167)
        address = "Dakar, Senegal"
    }
} | ConvertTo-Json

Invoke-RestMethod -Uri http://localhost:5000/api/auth/register -Method Post -Body $body -ContentType "application/json"
```

**Important:** Regardez le Terminal 1 (où le serveur tourne) pour voir l'OTP généré:
```
📱 OTP for +221771234568: 123456
```

### Test 3: Vérifier l'OTP

```powershell
$body = @{
    phone = "+221771234568"
    otp = "123456"  # Remplacez par l'OTP affiché dans Terminal 1
} | ConvertTo-Json

Invoke-RestMethod -Uri http://localhost:5000/api/auth/verify-otp -Method Post -Body $body -ContentType "application/json"
```

Vous recevrez un **token JWT** à utiliser pour les endpoints protégés.

### Test 4: Login avec mot de passe (Admin)

```powershell
$body = @{
    phone = "+221771234567"
    password = "admin123"
} | ConvertTo-Json

$response = Invoke-RestMethod -Uri http://localhost:5000/api/auth/login -Method Post -Body $body -ContentType "application/json"
$token = $response.data.token
Write-Host "Token: $token"
```

### Test 5: Accéder à un endpoint protégé

```powershell
$headers = @{
    Authorization = "Bearer $token"
}

Invoke-RestMethod -Uri http://localhost:5000/api/auth/me -Headers $headers
```

### Test 6: Marketplace (Public - pas besoin de token)

```powershell
Invoke-RestMethod -Uri http://localhost:5000/api/marketplace/products
```

## 🧪 Script de test automatique

Une fois le serveur démarré (Terminal 1), dans Terminal 2:

```bash
npm run test:server
```

## 📋 Checklist de test

- [ ] MongoDB est démarré
- [ ] `npm run init` exécuté avec succès
- [ ] Serveur démarre sans erreur (`npm run dev`)
- [ ] Health check fonctionne
- [ ] Register fonctionne
- [ ] OTP visible dans la console
- [ ] Verify OTP fonctionne et retourne un token
- [ ] Login admin fonctionne
- [ ] Endpoint protégé fonctionne avec token
- [ ] Marketplace (public) fonctionne

## 🐛 Dépannage

### Erreur: "MongoDB connection error"
**Solution:** 
1. Vérifiez que MongoDB est démarré
2. Testez: `mongosh` ou `mongo`
3. Si MongoDB n'est pas installé, installez-le ou utilisez MongoDB Atlas

### Erreur: "Port 5000 already in use"
**Solution:**
1. Changez `PORT` dans `.env` (ex: `PORT=5001`)
2. Ou arrêtez le processus utilisant le port 5000

### Erreur: "JWT_SECRET is required"
**Solution:**
1. Vérifiez que `.env` existe
2. Vérifiez que `JWT_SECRET` est défini dans `.env`

### OTP non visible
**Solution:**
- En développement, l'OTP est affiché dans la console du serveur (Terminal 1)
- Regardez les logs où vous avez lancé `npm run dev`

## 📚 Ressources

- Documentation complète: `README.md`
- Guide de test détaillé: `GUIDE_TEST.md`
- Collection Postman: `postman_collection.json`

