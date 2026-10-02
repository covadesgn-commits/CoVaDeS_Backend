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

// MongoDB connection
const sanitizeDbUri = (uri) => uri ? uri.replace(/\/\/[^:]+:[^@]+@/, '//***:***@') : '';
mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/ecocollect', {
  useNewUrlParser: true,
  useUnifiedTopology: true,
})
.then(() => console.log('✅ MongoDB connected successfully'))
.catch((err) => console.error(`❌ MongoDB connection failed: ${err.message}`));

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

// Health check
app.get('/api/health', (req, res) => {
  const isDbConnected = mongoose.connection.readyState === 1;
  res.status(200).json({
    status: 'OK',
    message: 'EcoCollect API is running',
    database: isDbConnected ? 'connected' : 'disconnected',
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
const HOST = process.env.HOST || '0.0.0.0';

const server = app.listen(PORT, HOST, () => {
  console.log(`🚀 Server running on http://${HOST}:${PORT}`);
  console.log(`📡 Local Network Access: http://192.168.1.113:${PORT}`);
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

