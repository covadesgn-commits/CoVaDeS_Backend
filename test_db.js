const mongoose = require('mongoose');
mongoose.connect('mongodb+srv://diawaram334:jN6z2hXp03rV35fE@covadescluster.m0f0m.mongodb.net/covades?retryWrites=true&w=majority&appName=CovadesCluster');
const User = require('./models/User.model');
async function test() {
  const users = await User.find({ phone: '622112233' });
  console.log('Found users:', users.length);
  if(users.length > 0) console.log(users[0]);
  process.exit(0);
}
test();
