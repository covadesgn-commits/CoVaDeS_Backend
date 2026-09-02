const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const User = require('./models/User.model');

const MONGO_URI = process.env.MONGODB_URI || 'mongodb+srv://diawara:S%40di2003@covadescluster.8j2l5.mongodb.net/covades?retryWrites=true&w=majority&appName=CoVaDeSCluster';

const createUsers = async () => {
  try {
    await mongoose.connect(MONGO_URI);
    console.log('Connected to MongoDB');

    // Create users
    const usersData = [
      {
        name: 'PME Ratoma',
        email: 'pme@gmail.com',
        password: 'password123', // I will set 12345678 in DB logic below
        phone: '620000001',
        role: 'pme',
        location: { commune: 'ratoma', address: 'Ratoma' },
        pmeInfo: {
          businessName: 'PME Ratoma',
          ifu: '1234IFU',
          rccm: '1234RCCM',
          validationStatus: 'approved'
        },
        isPhoneVerified: true,
        isActive: true
      },
      {
        name: 'ZTT Ratoma',
        email: 'ztt@gmail.com',
        password: 'password123',
        phone: '620000002',
        role: 'ztt',
        location: { commune: 'ratoma', address: 'Ratoma' },
        zttInfo: {
          centerName: 'ZTT Ratoma',
          address: 'Ratoma'
        },
        isPhoneVerified: true,
        isActive: true
      },
      {
        name: 'Mairie Ratoma',
        email: 'mairie@gmail.com',
        password: 'password123',
        phone: '620000003',
        role: 'mairie',
        location: { commune: 'ratoma', address: 'Ratoma' },
        mairieInfo: {
          commune: 'ratoma',
          department: 'Mairie de Ratoma'
        },
        isPhoneVerified: true,
        isActive: true
      },
      {
        name: 'Usine Ratoma',
        email: 'usine@gmail.com',
        password: 'password123',
        phone: '620000004',
        role: 'factory',
        location: { commune: 'ratoma', address: 'Ratoma' },
        factoryInfo: {
          factoryName: 'Usine Ratoma',
          materialsAccepted: ['Plastique', 'Carton'],
          address: 'Ratoma'
        },
        isPhoneVerified: true,
        isActive: true
      }
    ];

    // Delete existing test users if they exist
    await User.deleteMany({ email: { $in: ['pme@gmail.com', 'ztt@gmail.com', 'mairie@gmail.com', 'usine@gmail.com'] } });

    // Hash password 12345678 for all users
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash('12345678', salt);

    for (const userData of usersData) {
      userData.password = hashedPassword;
      await User.create(userData);
      console.log(`Created user ${userData.email}`);
    }

    console.log('All test users created successfully!');
    process.exit(0);
  } catch (error) {
    console.error('Error creating users:', error);
    process.exit(1);
  }
};

createUsers();
