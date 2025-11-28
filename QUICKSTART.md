# 🚀 Quick Start Guide

## Installation rapide

1. **Installer les dépendances**
   ```bash
   npm install
   ```

2. **Configurer l'environnement**
   ```bash
   cp .env.example .env
   ```
   
   Modifier `.env` avec vos clés API :
   - `MONGODB_URI` - URL de connexion MongoDB
   - `JWT_SECRET` - Clé secrète JWT (générer une clé aléatoire)
   - `CLOUDINARY_*` - Credentials Cloudinary
   - Autres clés API selon vos besoins

3. **Initialiser la base de données**
   ```bash
   npm run init
   ```
   
   Ce script crée :
   - Les catégories de déchets par défaut
   - Un utilisateur admin par défaut (phone: +221771234567, password: admin123)

4. **Démarrer le serveur**
   ```bash
   # Mode développement
   npm run dev
   
   # Mode production
   npm start
   ```

5. **Tester l'API**
   - Le serveur démarre sur `http://localhost:5000`
   - Health check: `GET http://localhost:5000/api/health`
   - Importer `postman_collection.json` dans Postman pour tester les endpoints

## Structure des rôles

- **citizen** - Citoyens qui signalent les déchets
- **pme** - Collecteurs de déchets (PME)
- **ztt** - Centres de tri
- **factory** - Usines de recyclage
- **mairie** - Mairies (visualisation et statistiques)
- **marketplace** - Accès marketplace (optionnel)
- **admin** - Administrateurs système

## Workflow des rapports

1. **Citizen** crée un rapport → Status: `reçu`
2. **PME** accepte → Status: `acceptée`
3. **PME** assigne un collecteur → Status: `en_route`
4. Collecteur collecte → Status: `collectée`
5. Livré au **ZTT** → Status: `livrée_ztt`
6. **ZTT** trie → Status: `tri_effectué`
7. Matières disponibles → Status: `disponible_matière`
8. **Factory** récupère → Status: `récupéré_usine`

## Endpoints principaux

### Authentification
- `POST /api/auth/register` - Inscription
- `POST /api/auth/verify-otp` - Vérifier OTP
- `POST /api/auth/login` - Connexion avec mot de passe

### Rapports (Citizen)
- `POST /api/reports` - Créer un rapport
- `GET /api/reports/my-reports` - Mes rapports

### Marketplace (Public)
- `GET /api/marketplace/products` - Liste des produits
- `GET /api/marketplace/products/:id` - Détails produit

### Admin
- `GET /api/admin/users` - Liste des utilisateurs
- `GET /api/admin/stats` - Statistiques système

## Notes importantes

- Les images sont uploadées sur Cloudinary
- Les paiements Orange Money / MTN MoMo nécessitent des credentials API
- L'OTP SMS nécessite un compte Twilio (ou simule en développement)
- Les cartes nécessitent une clé Google Maps ou Mapbox

## Support

Consultez `README.md` pour la documentation complète.

