const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const path = require('path');
const { initSocket } = require('./utils/socket');

// Load environment variables
dotenv.config({ path: path.join(__dirname, '.env') });

// Fail fast if the JWT secret is missing: never fall back to a hardcoded secret.
if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be defined in environment variables (.env). See DEMARRAGE.md.');
}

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
const paymentRoutes = require('./routes/payment.routes');
const abonnementRoutes = require('./routes/abonnement.routes');
const orderRoutes = require('./routes/order.routes');
const messageRoutes = require('./routes/message.routes');
const contactRoutes = require('./routes/contact.routes');

// Import error handler
const { errorHandler } = require('./middleware/errorHandler.middleware');

const app = express();

// Security middleware
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));

const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3000',
  ...(process.env.FRONTEND_URL ? process.env.FRONTEND_URL.split(',').map(u => u.trim()) : [])
];

const corsOriginValidator = (origin, callback) => {
  // Permettre les requêtes sans origine (applications mobiles, curl, Postman)
  if (!origin) return callback(null, true);
  if (allowedOrigins.includes(origin) || allowedOrigins.includes('*') || process.env.NODE_ENV !== 'production') {
    return callback(null, true);
  }
  return callback(new Error(`Origine non autorisée par CORS: ${origin}`));
};

app.use(cors({
  origin: corsOriginValidator,
  credentials: true
}));

// Body parser middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static files (for uploaded images)
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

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
app.use('/api/payments', paymentRoutes);
app.use('/api/abonnements', abonnementRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/contact', contactRoutes);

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
const server = http.createServer(app);
initSocket(server, corsOriginValidator);
app.server = server;

server.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`🔌 Socket.io ready on port ${PORT}`);
  console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
});

module.exports = app;

