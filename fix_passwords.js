const mongoose = require('mongoose');
require('dotenv').config();
const User = require('./models/User.model');

const MONGO_URI = process.env.MONGODB_URI || 'mongodb+srv://diawara:S%40di2003@covadescluster.8j2l5.mongodb.net/covades?retryWrites=true&w=majority&appName=CoVaDeSCluster';

const fixPasswords = async () => {
  try {
    await mongoose.connect(MONGO_URI);
    console.log('Connected to MongoDB');

    const emails = ['pme@gmail.com', 'ztt@gmail.com', 'mairie@gmail.com', 'usine@gmail.com'];
    
    for (const email of emails) {
      const user = await User.findOne({ email });
      if (user) {
        user.password = '12345678';
        await user.save(); // This will trigger the pre('save') hook and hash it correctly
        console.log(`Fixed password for ${email}`);
      }
    }

    console.log('Done!');
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
};

fixPasswords();
