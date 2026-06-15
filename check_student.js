const mongoose = require('mongoose');

const MONGODB_URI = 'mongodb+srv://saranthecodder:saransaran@cluster0.hz2ibvp.mongodb.net/lms';

async function run() {
  try {
    await mongoose.connect(MONGODB_URI);
    const db = mongoose.connection.db;

    const users = db.collection('users');
    const batches = db.collection('batches');
    const leetcode = db.collection('leetcodeproblems');

    const studentName = 'Chanda Venkata Prasanna';
    
    console.log(`Searching for student: ${studentName}`);
    // Search using regex to ignore case/whitespace if needed
    const student = await users.findOne({ name: { $regex: new RegExp('Chanda', 'i') } });
    
    if (!student) {
      console.log('Student not found!');
      process.exit(0);
    }

    console.log('--- STUDENT ---');
    console.log(student);

    if (student.batch) {
      console.log('\n--- BATCH ---');
      const batch = await batches.findOne({ _id: student.batch });
      console.log(batch);
      
      console.log('\n--- LEETCODE PROBLEMS ---');
      const problems = await leetcode.find({ batch: student.batch }).toArray();
      console.log(`Found ${problems.length} problems for this batch`);
    } else {
      console.log('Student has no batch assigned!');
    }

  } catch (error) {
    console.error(error);
  } finally {
    mongoose.disconnect();
  }
}

run();
