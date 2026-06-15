const mongoose = require('mongoose');

const MONGODB_URI = 'mongodb+srv://saranthecodder:saransaran@cluster0.hz2ibvp.mongodb.net/lms';

async function run() {
  try {
    await mongoose.connect(MONGODB_URI);
    const db = mongoose.connection.db;

    const users = await db.collection('users').find({ role: 'student', batch: { $exists: true } }).toArray();
    let unsetCount = 0;
    
    for (const user of users) {
      const enrollment = await db.collection('enrollments').findOne({ studentId: user._id, status: 'approved' });
      if (!enrollment) {
        await db.collection('users').updateOne({ _id: user._id }, { $unset: { batch: "" } });
        unsetCount++;
      }
    }
    
    console.log(`Unassigned batch from ${unsetCount} students who did not formally join the batch!`);

  } catch (error) {
    console.error(error);
  } finally {
    mongoose.disconnect();
  }
}

run();
