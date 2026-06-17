const mongoose = require('mongoose');
const dotenv = require('dotenv');
const User = require('./models/User');

dotenv.config();

const updatePassword = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    const student = await User.findOne({ email: '23691A3311@mits.ac.in' });
    if (student) {
      student.password = 'Password@123';
      await student.save();
      console.log('Student password updated successfully!');
    } else {
      console.log('Student not found');
    }
    process.exit();
  } catch (error) {
    console.error('Error updating password:', error);
    process.exit(1);
  }
};

updatePassword();
