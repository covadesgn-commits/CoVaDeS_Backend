const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const path = require('path');

// Load environment variables
dotenv.config({ path: path.join(__dirname, '.env') });

// Sur certains postes Windows, Node utilise 127.0.0.1 comme DNS et ne peut pas
// résoudre les enregistrements SRV de MongoDB Atlas (mongodb+srv://).
const dns = require('dns');
if (dns.getServers().every((s) => s === '127.0.0.1' || s === '::1')) {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
}

// Import routes
const authRoutes = require('./routes/auth.routes');
const userRoutes = require('./routes/user.routes');
const reportRoutes = require('./routes/report.routes');
const pmeRoutes = require('./routes/pme.routes');
const zttRoutes = require('./routes/ztt.routes');
const factoryRoutes = require('./routes/factory.routes');
const productRoutes = require('./routes/product.routes');
const marketplaceRoutes = require('./routes/marketplace.routes');
const mairieRoutes = require('./routes/mairie.routes');
const adminRoutes = require('./routes/admin.routes');
const orderRoutes = require('./routes/order.routes');
const fieldRoutes = require('./routes/field.routes');
const publicRoutes = require('./routes/public.routes');

// Import error handler
const { errorHandler } = require('./middleware/errorHandler.middleware');
const { sanitizeInput, apiLimiter, authLimiter, otpLimiter } = require('./middleware/security.middleware');

const app = express();

// Security middleware
app.use(helmet());
const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/;

app.use(cors({
  origin(origin, callback) {
    const allowed =
      !origin ||
      allowedOrigins.includes(origin) ||
      (process.env.NODE_ENV !== 'production' && LOCAL_ORIGIN.test(origin));
    callback(null, allowed);
  },
  credentials: true,
  // Le client (web ou application) sait ainsi qu'une réponse rejoue une opération déjà traitée
  exposedHeaders: ['Idempotent-Replayed']
}));

// Body parser middleware (taille limitée : les photos passent par multipart, pas par JSON)
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Neutralise les opérateurs MongoDB ($gt, $where…) glissés dans les requêtes
app.use(sanitizeInput);

// Limitation des requêtes : générale, puis stricte sur l'authentification
app.use('/api', apiLimiter);
app.use(['/api/auth/login', '/api/auth/register'], authLimiter);
app.use(['/api/auth/verify-otp', '/api/auth/resend-otp'], otpLimiter);

// Les photos sont hébergées sur Cloudinary : le dossier local uploads/ ne sert que de transit
// et n'est plus exposé publiquement.

// MongoDB connection
if (!process.env.MONGODB_URI) {
  console.warn('⚠️ MONGODB_URI non définie : connexion à MongoDB local (localhost:27017)');
}
mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/ecocollect', {
  useNewUrlParser: true,
  useUnifiedTopology: true,
})
.then(() => console.log('✅ MongoDB connected successfully'))
.catch((err) => console.error('❌ MongoDB connection error:', err));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/pme', pmeRoutes);
app.use('/api/ztt', zttRoutes);
app.use('/api/factory', factoryRoutes);
app.use('/api/products', productRoutes);
app.use('/api/marketplace', marketplaceRoutes);
app.use('/api/mairie', mairieRoutes);
app.use('/api/admin', adminRoutes);
// Les anciennes routes /api/payments sont retirées : leur « vérification » validait un paiement sans preuve.
// Les paiements sont saisis sur les commandes (/api/orders, /api/factory/module/sales).
app.use('/api/orders', orderRoutes);
app.use('/api/field', fieldRoutes);
app.use('/api/public', publicRoutes);

// Root
app.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'CoVaDeS API is running',
    health: '/api/health'
  });
});

// Health check
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'OK',
    message: 'EcoCollect API is running',
    timestamp: new Date().toISOString()
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found'
  });
});

// Error handler middleware (must be last)
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
});

module.exports = app;

