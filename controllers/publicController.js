const User = require('../models/User');
const Submission = require('../models/Submission');
const Grade = require('../models/Grade');
const QuizAttempt = require('../models/QuizAttempt');
const Attendance = require('../models/Attendance');

// @desc    Verify student by roll number and get all performance data
// @route   GET /api/public/verify/:rollNumber
// @access  Public
const verifyStudent = async (req, res) => {
  try {
    const rollNumber = req.params.rollNumber.trim().toUpperCase();
    
    // 1. Find User (Student only)
    const user = await User.findOne({ rollNumber, role: 'student' }).select('-password');
    if (!user) {
      return res.status(404).json({ message: 'Student not found or roll number is invalid.' });
    }

    // 2. Fetch Submissions & Grades
    const submissions = await Submission.find({ studentId: user._id, status: 'graded' })
      .populate('taskId', 'title maxMarks')
      .lean();

    const gradedTasks = [];
    for (const sub of submissions) {
      const grade = await Grade.findOne({ submissionId: sub._id }).lean();
      if (grade && sub.taskId) {
        gradedTasks.push({
          taskTitle: sub.taskId.title,
          maxMarks: sub.taskId.maxMarks,
          marksObtained: grade.marksObtained,
          feedback: grade.feedback,
          submittedAt: sub.submittedAt
        });
      }
    }

    // 3. Fetch Quizzes
    const quizAttempts = await QuizAttempt.find({ studentId: user._id })
      .populate('quizId', 'title maxScore')
      .lean();
    
    const quizzes = quizAttempts.filter(q => q.quizId).map(q => ({
      quizTitle: q.quizId.title,
      maxScore: q.quizId.maxScore,
      score: q.score,
      completedAt: q.completedAt
    }));

    // 4. Fetch Attendance and Aggregate
    const attendanceLogs = await Attendance.find({ studentId: user._id }).lean();
    
    // Using the same logic as the frontend 8-10 hour rule
    const dailyMap = {};
    attendanceLogs.forEach(log => {
      const logDate = log.dateStr; // format YYYY-MM-DD
      if (!dailyMap[logDate]) {
        dailyMap[logDate] = { totalSeconds: 0 };
      }
      dailyMap[logDate].totalSeconds += (log.sessionDurationSeconds || 0);
    });

    let daysPresent = 0;
    let daysAbsent = 0;
    let totalSecondsLogged = 0;

    Object.values(dailyMap).forEach(day => {
      totalSecondsLogged += day.totalSeconds;
      const hours = day.totalSeconds / 3600;
      if (hours >= 8 && hours <= 10) {
        daysPresent += 1;
      } else {
        daysAbsent += 1; // Simplification: anything not present is absent/invalid for public summary
      }
    });

    const attendanceSummary = {
      daysPresent,
      daysAbsent,
      totalHoursLogged: (totalSecondsLogged / 3600).toFixed(2)
    };

    // Return payload
    res.status(200).json({
      profile: {
        name: user.name,
        email: user.email,
        profileImage: user.profileImage,
        github: user.github,
        linkedin: user.linkedin,
        portfolio: user.portfolio,
        leetcode: user.leetcode,
        hackerrank: user.hackerrank
      },
      tasks: gradedTasks.sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt)),
      quizzes: quizzes.sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt)),
      attendance: attendanceSummary
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error fetching verification data.' });
  }
};

module.exports = {
  verifyStudent
};
