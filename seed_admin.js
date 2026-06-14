const mongoose = require('mongoose');
const dotenv = require('dotenv');
const User = require('./models/User');

dotenv.config();

const seedAdmin = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    
    const adminExists = await User.findOne({ email: 'admin@saran.com' });
    if (adminExists) {
      console.log('Admin user already exists! Updating password...');
      adminExists.password = 'Password@123';
      await adminExists.save();
      console.log('Admin password updated successfully!');
      process.exit();
    }

    const admin = await User.create({
      name: 'Admin User',
      email: 'admin@saran.com',
      password: 'Password@123', // Will be hashed by pre-save hook
      role: 'admin'
    });

    console.log('Admin user created successfully!');
    process.exit();
  } catch (error) {
    console.error('Error seeding admin:', error.message);
    process.exit(1);
  }
};

seedAdmin();
