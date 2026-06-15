const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const User = require('./models/User');

mongoose.connect(process.env.MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(async () => {
    const users = await User.find({ role: 'student' }).select('name email phone rollNumber');
    console.log(JSON.stringify(users, null, 2));
    process.exit(0);
  });
