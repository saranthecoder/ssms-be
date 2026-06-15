const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const User = require('./models/User');
const Attendance = require('./models/Attendance');

async function check() {
  await mongoose.connect(process.env.MONGO_URI);
  const user = await User.findOne({ role: 'student' });
  if (user) {
    console.log("Found user:", user.email, "Phone:", user.phone);
    user.phone = '1234567890';
    try {
      await user.save();
      console.log("Saved successfully. Phone is now:", user.phone);
    } catch (e) {
      console.log("Error saving user:", e.message);
    }
  } else {
    console.log("No student found");
  }
  process.exit(0);
}
check();
