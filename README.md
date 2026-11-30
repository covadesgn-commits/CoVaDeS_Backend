# CoVaDeS Backend API (FR)

API backend multi-rôle pour la collecte et le recyclage des déchets, adaptée aux cas d’usage en Guinée (Conakry, communes Ratoma/Matam/Matoto/Dixinn/Kaloum, numéros +224).

## 🚀 Fonctionnalités gérées
- Authentification multi-rôle (Citoyen, PME, ZTT, Usine, Mairie, Marketplace, Admin)
- Auth OTP (fallback mot de passe), JWT, RBAC
- Signalement de déchets (photos, GPS, catégories, priorités)
- Workflow complet : Reçu → Acceptée → En route → Collectée → Livrée ZTT → Tri effectué → Disponible matière → Récupéré usine
- PME : suivi des rapports, assignation de collecteurs, statuts
- ZTT : réception, tri, matières disponibles
- Usine : réservation/récupération de matières, création de produits (publis auto marketplace)
- Marketplace publique : produits recyclés, recherche/filtre
- Mairie : carte, statistiques, PDF
- Admin : gestion utilisateurs, zones, catégories, stats système
- Paiements (abstraction Orange Money / MTN MoMo)
- Notifications (push/SMS simulé en dev)
- Intégration cartes (Google Maps / Mapbox), Cloudinary pour images

## 📋 Prérequis
- Node.js 14+
- MongoDB (Atlas recommandé) ou local
- Compte Cloudinary (images)
- Clés API (optionnel) : Google Maps / Mapbox, Twilio (SMS), Orange Money / MTN MoMo

## 🛠️ Installation
```bash
git clone <repository-url>
cd Agriloop_Back
npm install
```

## ⚙️ Configuration (.env)
```bash
cp .env.example .env
```
Renseignez :
- `MONGODB_URI` (ex. Atlas)
- `JWT_SECRET`
- Cloudinary / paiements / cartes / Twilio selon besoins

## ▶️ Démarrage
```bash
# Développement
npm run dev

# Production
npm start
```

## 📁 Structure
```
config/          (database, cloudinary)
controllers/     (logique HTTP)
middleware/      (auth, erreurs, upload)
models/          (User, CitizenReport, Zone, ZTTEntry, MaterialAvailable,
                  FactoryProduct, Payment, Notification, WasteCategory)
routes/          (auth, users, reports, pme, ztt, factory, marketplace, admin, payments)
services/        (couches métier par module)
utils/           (otp, sms, map, payment, notifications, validation)
uploads/         (stockage temporaire)
server.js        (point d’entrée Express)
```

## 🌐 Endpoints principaux
- **Auth** : /api/auth/register, /verify-otp, /login, /me, /profile, /change-password
- **Citizen reports** : /api/reports (POST), /my-reports, /:id
- **PME** : /api/reports/pme, /:id/status, /:id/assign-collector, /api/pme/dashboard, /api/pme/collectors
- **ZTT** : /api/ztt/entries, /entries/:id/complete-sorting, /materials, /stats
- **Factory** : /api/factory/materials, /materials/:id/request-pickup, /materials/:id/recover, /products (CRUD), /stats
- **Marketplace (public)** : /api/marketplace/products, /products/:id, /categories, /search
- **Mairie** : /api/mairie/map, /stats, /uncovered-zones, /report/pdf, /zones/:id/reports
- **Admin** : /api/admin/users (CRUD soft delete), /zones (CRUD + assign-pme), /categories (CRUD), /stats
- **Paiements** : /api/payments (create, verify, list)
- **Profil/notifications** : /api/users/profile, /notifications, /notifications/:id/read, /notifications/read-all

## 🔄 Workflow de collecte
1. Reçu (citoyen crée)
2. Acceptée (PME)
3. En route (collecteur assigné)
4. Collectée
5. Livrée ZTT
6. Tri effectué
7. Disponible matière
8. Récupéré usine

## 🔒 Sécurité
- JWT + RBAC
- Hash mot de passe (bcrypt)
- Validation (express-validator)
- Helmet, CORS

## 🧪 Tests rapides (exemples Guinée)
```bash
# Health check
curl http://localhost:5000/api/health

# Auth (Guinée)
curl -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "name":"Mariam Diallo",
    "phone":"+224622123456",
    "role":"citizen",
    "location":{
      "coordinates":[-13.6773,9.5370],
      "address":"Kipé, Ratoma, Conakry"}
      }'
```
En dev, l’OTP est affiché dans la console du serveur.

## 📝 Notes
- Configurez `MONGODB_URI` (Atlas) pour éviter les erreurs de connexion locale.
- Uploads via Cloudinary (fallback local possible).
- Paiements abstraits : endpoints prêts, branchement providers à finaliser pour la prod.

## 📞 Support
support@ecocollect.com ou ticket.

