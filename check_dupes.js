const mongoose = require('mongoose');
require('dotenv').config();

async function checkDupes() {
  await mongoose.connect(process.env.MONGODB_URI);
  const Grade = require('./models/Grade');
  const res = await Grade.aggregate([
    { $group: { _id: '$submissionId', count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } }
  ]);
  console.log('Duplicates:', res);
  mongoose.disconnect();
}
checkDupes();
