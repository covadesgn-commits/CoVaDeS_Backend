const mongoose = require('mongoose');
const User = require('./models/User.model');
require('dotenv').config();

mongoose.connect(process.env.MONGODB_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true,
}).then(async () => {
  console.log('Connected to MongoDB');
  const user = await User.findOne({ role: 'citizen' }).select('+password');
  console.log(user);
  process.exit(0);
}).catch(err => {
  console.error(err);
  process.exit(1);
});
