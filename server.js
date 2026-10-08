const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const path = require('path');

// Load environment variables
dotenv.config();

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
const messageRoutes = require('./routes/message.routes');
const orderRoutes = require('./routes/order.routes');

// Import error handler
const { errorHandler } = require('./middleware/errorHandler.middleware');

const app = express();

// Security middleware
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors({
  origin: true, // Allow any origin in dev (physical phone, emulator, web)
  credentials: true
}));

// Body parser middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static files (for uploaded images)
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// MongoDB connection & resilience configuration
const sanitizeDbUri = (uri) => uri ? uri.replace(/\/\/[^:]+:[^@]+@/, '//***:***@') : '';
const rawMongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/ecocollect';

console.log(`📡 Connecting to MongoDB Atlas: ${sanitizeDbUri(rawMongoUri)}`);

mongoose.set('strictQuery', false);

// MongoDB connection event listeners
mongoose.connection.on('connected', () => {
  console.log('✅ MongoDB connected successfully');
});

mongoose.connection.on('error', (err) => {
  console.error(`❌ MongoDB connection error: ${err.message}`);
});

mongoose.connection.on('disconnected', () => {
  console.warn('⚠️ MongoDB disconnected. Attempting to reconnect...');
});

mongoose.connection.on('reconnected', () => {
  console.log('🔄 MongoDB reconnected successfully');
});

// Initial connection with robust timeouts (fail-fast instead of 30s freeze)
mongoose.connect(rawMongoUri, {
  serverSelectionTimeoutMS: 5000,
  connectTimeoutMS: 10000,
  socketTimeoutMS: 45000,
}).catch((err) => {
  console.error(`❌ Initial MongoDB connection failed: ${err.message}`);
  console.warn('⚠️ Server will remain running; requests requiring DB will return 503 until connection is restored.');
});

// Health check endpoints (/health & /api/health)
const handleHealthCheck = (req, res) => {
  const readyState = mongoose.connection.readyState;
  const isDbConnected = readyState === 1;
  const dbStatusMap = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting'
  };

  const responsePayload = {
    status: isDbConnected ? 'OK' : 'DEGRADED',
    message: isDbConnected ? 'CoVaDeS API is healthy' : 'CoVaDeS API is running but database is not connected',
    uptimeSeconds: Math.floor(process.uptime()),
    services: {
      server: 'healthy',
      database: {
        status: dbStatusMap[readyState] || 'unknown',
        readyState: readyState
      }
    },
    timestamp: new Date().toISOString()
  };

  const statusCode = isDbConnected ? 200 : 503;
  return res.status(statusCode).json(responsePayload);
};

app.get('/health', handleHealthCheck);
app.get('/api/health', handleHealthCheck);

// Guard middleware for API routes: fast-fail if DB is completely disconnected
app.use('/api', (req, res, next) => {
  // Allow health check without DB
  if (req.path === '/health') return next();
  
  // If disconnected (0), immediately notify client rather than letting Mongoose buffer freeze for 10-30s
  if (mongoose.connection.readyState === 0) {
    return res.status(503).json({
      success: false,
      message: 'La base de données CoVaDeS est temporairement inaccessible. Veuillez réessayer dans quelques instants.'
    });
  }
  next();
});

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
app.use('/api/messages', messageRoutes);
app.use('/api/orders', orderRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`
  });
});

// Error handler middleware (must be last)
app.use(errorHandler);

const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || '0.0.0.0';

const server = app.listen(PORT, HOST, () => {
  console.log(`🚀 CoVaDeS Server running on http://${HOST}:${PORT}`);
  console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`❌ Erreur : Le port ${PORT} est déjà utilisé.`);
    console.error(`💡 Pour libérer le port 5000 : fuser -k ${PORT}/tcp`);
    process.exit(1);
  } else {
    console.error('❌ Erreur serveur :', err);
    process.exit(1);
  }
});

// Arrêt propre pour libérer le port immédiatement lors du redémarrage
const gracefulShutdown = () => {
  server.close(() => {
    mongoose.connection.close(false).finally(() => {
      process.exit(0);
    });
  });
};

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);

module.exports = app;

