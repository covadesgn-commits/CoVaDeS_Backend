require('dotenv').config();
const mongoose = require('mongoose');
const User = require('./models/User.model');

async function check() {
  await mongoose.connect(process.env.MONGODB_URI);
  const mairies = await User.find({ role: 'mairie' }).select('+password name email phone location mairieInfo');
  console.log('Mairies trouvées :', mairies.map(m => ({
    name: m.name,
    email: m.email,
    phone: m.phone,
    hasPassword: !!m.password,
    commune: m.mairieInfo?.commune || m.location?.commune
  })));
  await mongoose.disconnect();
}

check();
