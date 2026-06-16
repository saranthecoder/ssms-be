const mongoose = require('mongoose');
require('dotenv').config({path: './.env'});
const Task = require('./models/Task');
const Submission = require('./models/Submission');
const Grade = require('./models/Grade');

async function fixGrades() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connected to DB');

    // Find all tasks that have a due date in June 2026 (to be safe and cover 16th June)
    const tasks = await Task.find({
      dueDate: {
        $gte: new Date('2026-06-01'),
        $lte: new Date('2026-06-30')
      }
    });

    console.log(`Found ${tasks.length} tasks in June 2026`);

    let fixedCount = 0;

    for (const task of tasks) {
      // Set dueDate to 23:59:59 of that day
      const correctedDueDate = new Date(task.dueDate);
      correctedDueDate.setHours(23, 59, 59, 999);

      // Find all graded submissions for this task
      const submissions = await Submission.find({ taskId: task._id, status: 'graded' });

      for (const submission of submissions) {
        const grade = await Grade.findOne({ submissionId: submission._id });
        if (!grade) continue;

        // Recalculate
        const submissionDate = new Date(submission.submittedAt || submission.createdAt);
        
        let marksObtained = task.maxMarks;
        let feedback = 'Full marks. Submitted on time.';

        if (submissionDate > correctedDueDate) {
          const delayMs = submissionDate - correctedDueDate;
          const delayHours = Math.floor(delayMs / (1000 * 60 * 60));
          
          if (delayHours > 0) {
            marksObtained = Math.max(0, task.maxMarks - delayHours);
            feedback = `Submitted late by ${delayHours} hour(s). Marks reduced accordingly.`;
          }
        }

        // Only update if it's different from what's there
        if (grade.marksObtained !== marksObtained || grade.feedback !== feedback) {
          console.log(`Fixing grade for submission ${submission._id}. Old: ${grade.marksObtained}, New: ${marksObtained}`);
          grade.marksObtained = marksObtained;
          grade.feedback = feedback;
          await grade.save();
          fixedCount++;
        }
      }
    }

    console.log(`Successfully fixed ${fixedCount} grades!`);
    mongoose.disconnect();

  } catch (error) {
    console.error('Error:', error);
    mongoose.disconnect();
  }
}

fixGrades();
