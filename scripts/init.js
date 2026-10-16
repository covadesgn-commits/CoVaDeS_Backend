/**
 * Initialization script
 * Creates default waste categories and admin user if they don't exist
 */

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

// Sur certains postes Windows, Node utilise 127.0.0.1 comme DNS et ne peut pas
// résoudre les enregistrements SRV de MongoDB Atlas (mongodb+srv://).
const dns = require('dns');
if (dns.getServers().every((s) => s === '127.0.0.1' || s === '::1')) {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
}
const mongoose = require('mongoose');
const User = require('../models/User.model');
const WasteCategory = require('../models/WasteCategory.model');
const bcrypt = require('bcryptjs');

const defaultCategories = [
  { name: 'Plastique', code: 'PLAST', description: 'Déchets en plastique', color: '#FF6B6B' },
  { name: 'Papier', code: 'PAPER', description: 'Déchets en papier et carton', color: '#4ECDC4' },
  { name: 'Métal', code: 'METAL', description: 'Déchets métalliques', color: '#95E1D3' },
  { name: 'Verre', code: 'GLASS', description: 'Déchets en verre', color: '#F38181' },
  { name: 'Organique', code: 'ORGAN', description: 'Déchets organiques', color: '#AAE3E2' },
  { name: 'Électronique', code: 'ELEC', description: 'Déchets électroniques', color: '#FFD93D' },
  { name: 'Textile', code: 'TEXT', description: 'Déchets textiles', color: '#6BCB77' },
  { name: 'Autre', code: 'OTHER', description: 'Autres types de déchets', color: '#4D96FF' }
];

async function init() {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/ecocollect', {
      useNewUrlParser: true,
      useUnifiedTopology: true,
    });

    console.log('✅ Connected to MongoDB');

    // Create default categories
    for (const category of defaultCategories) {
      const existing = await WasteCategory.findOne({ code: category.code });
      if (!existing) {
        await WasteCategory.create(category);
        console.log(`✅ Created category: ${category.name}`);
      } else {
        console.log(`⏭️  Category already exists: ${category.name}`);
      }
    }

    // Create default admin user (if not exists)
    const adminPhone = process.env.ADMIN_PHONE || '+221771234567';
    const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';
    
    const existingAdmin = await User.findOne({ phone: adminPhone, role: 'admin' });
    if (!existingAdmin) {
      const hashedPassword = await bcrypt.hash(adminPassword, 10);
      await User.create({
        name: 'Admin',
        phone: adminPhone,
        role: 'admin',
        password: hashedPassword,
        isPhoneVerified: true,
        isActive: true
      });
      console.log(`✅ Created default admin user: ${adminPhone}`);
      console.log(`⚠️  Default password: ${adminPassword} - Please change it!`);
    } else {
      console.log(`⏭️  Admin user already exists`);
    }

    console.log('✅ Initialization complete!');
    process.exit(0);
  } catch (error) {
    console.error('❌ Initialization error:', error);
    process.exit(1);
  }
}

init();

