# EcoCollect Backend API

Backend API for EcoCollect - A multi-role platform for waste collection & recycling.

## 🚀 Features

- **Multi-role authentication** (Citizen, PME, ZTT, Factory, Mairie, Marketplace, Admin)
- **OTP-based authentication** with password fallback
- **JWT token-based authorization**
- **Role-based access control (RBAC)**
- **Waste reporting system** with GPS and photo uploads
- **PME dashboard** for waste collectors
- **ZTT (sorting center) management**
- **Factory product management** with automatic marketplace publishing
- **Public marketplace** for recycled products
- **Mairie dashboard** with statistics and map visualization
- **Admin back-office** for system management
- **Payment integration** (Orange Money & MTN MoMo)
- **Notification system**
- **Map/GPS integration** (Google Maps & Mapbox)

## 📋 Prerequisites

- Node.js (v14 or higher)
- MongoDB (local or cloud instance)
- Cloudinary account (for image storage)
- Google Maps API key (optional)
- Twilio account (optional, for SMS OTP)

## 🛠️ Installation

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd Agriloop_Back
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Set up environment variables**
   ```bash
   cp .env.example .env
   ```
   
   Edit `.env` and fill in your configuration:
   - MongoDB connection string
   - JWT secret
   - Cloudinary credentials
   - Payment API keys (Orange Money, MTN MoMo)
   - Map API keys (Google Maps, Mapbox)
   - Twilio credentials (for SMS)

4. **Create uploads directory**
   ```bash
   mkdir uploads
   ```

5. **Start the server**
   ```bash
   # Development mode
   npm run dev
   
   # Production mode
   npm start
   ```

## 📁 Project Structure

```
├── config/
│   ├── database.js          # MongoDB connection
│   └── cloudinary.js        # Cloudinary configuration
├── controllers/             # Route controllers
│   ├── admin.controller.js
│   ├── auth.controller.js
│   ├── factory.controller.js
│   ├── mairie.controller.js
│   ├── marketplace.controller.js
│   ├── payment.controller.js
│   ├── report.controller.js
│   ├── user.controller.js
│   └── ztt.controller.js
├── middleware/
│   ├── auth.middleware.js   # JWT authentication
│   ├── errorHandler.middleware.js
│   └── upload.middleware.js # File upload handling
├── models/                  # Mongoose models
│   ├── CitizenReport.model.js
│   ├── FactoryProduct.model.js
│   ├── MaterialAvailable.model.js
│   ├── Notification.model.js
│   ├── Payment.model.js
│   ├── User.model.js
│   ├── WasteCategory.model.js
│   ├── Zone.model.js
│   └── ZTTEntry.model.js
├── routes/                  # Express routes
│   ├── admin.routes.js
│   ├── auth.routes.js
│   ├── factory.routes.js
│   ├── mairie.routes.js
│   ├── marketplace.routes.js
│   ├── payment.routes.js
│   ├── pme.routes.js
│   ├── product.routes.js
│   ├── report.routes.js
│   ├── user.routes.js
│   └── ztt.routes.js
├── services/                # Business logic
│   ├── admin.service.js
│   ├── auth.service.js
│   ├── factory.service.js
│   ├── mairie.service.js
│   ├── marketplace.service.js
│   ├── report.service.js
│   └── ztt.service.js
├── utils/                   # Utility functions
│   ├── map.js              # GPS/Map utilities
│   ├── notifications.js    # Notification helpers
│   ├── otp.js              # OTP generation
│   ├── payment.js          # Payment abstraction
│   ├── sms.js              # SMS sending
│   └── validation.js       # Input validation
├── uploads/                 # Temporary file storage
├── server.js                # Main server file
├── package.json
└── README.md
```

## 🔐 Authentication

### Register
```http
POST /api/auth/register
Content-Type: application/json

{
  "name": "John Doe",
  "phone": "+221771234567",
  "role": "citizen",
  "password": "optional",
  "location": {
    "coordinates": [-17.4677, 14.7167],
    "address": "Dakar, Senegal"
  }
}
```

### Verify OTP
```http
POST /api/auth/verify-otp
Content-Type: application/json

{
  "phone": "+221771234567",
  "otp": "123456"
}
```

### Login (Password)
```http
POST /api/auth/login
Content-Type: application/json

{
  "phone": "+221771234567",
  "password": "password123"
}
```

## 📡 API Endpoints

### Authentication
- `POST /api/auth/register` - Register new user
- `POST /api/auth/verify-otp` - Verify OTP
- `POST /api/auth/resend-otp` - Resend OTP
- `POST /api/auth/login` - Login with password
- `GET /api/auth/me` - Get current user
- `PUT /api/auth/profile` - Update profile
- `PUT /api/auth/change-password` - Change password

### Reports (Citizen)
- `POST /api/reports` - Create waste report
- `GET /api/reports/my-reports` - Get citizen reports
- `GET /api/reports/:id` - Get report by ID

### Reports (PME)
- `GET /api/reports/pme` - Get PME reports
- `PUT /api/reports/:id/status` - Update report status
- `PUT /api/reports/:id/assign-collector` - Assign collector

### ZTT
- `POST /api/ztt/entries` - Create ZTT entry
- `GET /api/ztt/entries` - Get ZTT entries
- `PUT /api/ztt/entries/:id/complete-sorting` - Complete sorting
- `GET /api/ztt/materials` - Get available materials
- `GET /api/ztt/stats` - Get ZTT statistics

### Factory
- `GET /api/factory/materials` - Get available materials
- `POST /api/factory/materials/:id/request-pickup` - Request pickup
- `PUT /api/factory/materials/:id/recover` - Mark recovered
- `POST /api/factory/products` - Create product
- `GET /api/factory/products` - Get factory products
- `PUT /api/factory/products/:id` - Update product
- `DELETE /api/factory/products/:id` - Delete product
- `GET /api/factory/stats` - Get factory statistics

### Marketplace
- `GET /api/marketplace/products` - Get all products
- `GET /api/marketplace/products/:id` - Get product by ID
- `GET /api/marketplace/categories` - Get categories
- `GET /api/marketplace/search` - Search products

### Mairie
- `GET /api/mairie/map` - Get map data
- `GET /api/mairie/stats` - Get statistics
- `GET /api/mairie/uncovered-zones` - Get uncovered zones
- `GET /api/mairie/report/pdf` - Generate PDF report
- `GET /api/mairie/zones/:id/reports` - Get reports by zone

### Admin
- `GET /api/admin/users` - Get all users
- `GET /api/admin/users/:id` - Get user by ID
- `PUT /api/admin/users/:id` - Update user
- `DELETE /api/admin/users/:id` - Delete user
- `GET /api/admin/zones` - Get all zones
- `POST /api/admin/zones` - Create zone
- `PUT /api/admin/zones/:id` - Update zone
- `DELETE /api/admin/zones/:id` - Delete zone
- `PUT /api/admin/zones/:id/assign-pme` - Assign PME to zone
- `GET /api/admin/categories` - Get all categories
- `POST /api/admin/categories` - Create category
- `PUT /api/admin/categories/:id` - Update category
- `DELETE /api/admin/categories/:id` - Delete category
- `GET /api/admin/stats` - Get system statistics

### Payments
- `POST /api/payments` - Create payment
- `POST /api/payments/:id/verify` - Verify payment
- `GET /api/payments` - Get user payments

### Users
- `GET /api/users/profile` - Get user profile
- `PUT /api/users/profile` - Update profile
- `GET /api/users/notifications` - Get notifications
- `PUT /api/users/notifications/:id/read` - Mark notification as read
- `PUT /api/users/notifications/read-all` - Mark all as read

## 🔄 Workflow

### Waste Report Workflow
1. **Reçu** - Citizen creates report
2. **Acceptée** - PME accepts report
3. **En route** - Collector assigned and en route
4. **Collectée** - Waste collected
5. **Livrée ZTT** - Delivered to sorting center
6. **Tri effectué** - Sorting completed
7. **Disponible matière** - Materials available for factories
8. **Récupéré usine** - Recovered by factory

## 🔒 Security

- JWT token authentication
- Password hashing with bcrypt
- Role-based access control
- Input validation
- Helmet.js for security headers
- CORS configuration

## 📝 Environment Variables

See `.env.example` for all required environment variables.

## 🧪 Testing

```bash
npm test
```

## 📄 License

ISC

## 👥 Contributors

- Your team

## 📞 Support

For support, email support@ecocollect.com or create an issue in the repository.

