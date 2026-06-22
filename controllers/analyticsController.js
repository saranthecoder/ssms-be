const User = require('../models/User');
const Batch = require('../models/Batch');
const Task = require('../models/Task');
const Submission = require('../models/Submission');
const Grade = require('../models/Grade');
const Enrollment = require('../models/Enrollment');
const Quiz = require('../models/Quiz');
const Message = require('../models/Message');
const Leave = require('../models/Leave');

// @desc    Get student performance analytics
// @route   GET /api/analytics/student/:studentId
// @access  Private
const getStudentAnalytics = async (req, res) => {
  try {
    const studentId = req.params.studentId;

    if (req.user.role === 'student' && req.user._id.toString() !== studentId) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    // Get all enrollments for student (select only batchId)
    const enrollments = await Enrollment.find({ studentId, status: 'approved' }).select('batchId');
    const batchIds = enrollments.map(e => e.batchId);

    // Run first batch of queries in parallel
    const [
      totalTasks,
      submissions,
      activeQuizzes,
      recentMessagesList,
      allBatchesCount,
      activeBatchesList,
      pendingLeavesCount,
      latestLeave,
      newTasks,
      newQuizzes,
      leaveUpdates
    ] = await Promise.all([
      Task.countDocuments({ batchId: { $in: batchIds } }),
      Submission.find({ studentId }).select('_id taskId status createdAt updatedAt').populate('taskId', 'title maxMarks'),
      Quiz.countDocuments({ 
        batchId: { $in: batchIds }, 
        status: { $in: ['published', 'active'] } 
      }),
      Message.find({
        batchId: { $in: batchIds },
        senderId: { $ne: studentId },
      }).sort({ createdAt: -1 }).limit(3).populate('senderId', 'name').select('senderId text createdAt'),
      Batch.countDocuments({ status: { $in: ['Active', 'Upcoming'] } }),
      Batch.find({ _id: { $in: batchIds } }).limit(3).select('batchName status'),
      Leave.countDocuments({ studentId, status: 'pending' }),
      Leave.findOne({ studentId }).sort({ createdAt: -1 }).select('date reason status createdAt'),
      Task.find({ batchId: { $in: batchIds } }).sort({ createdAt: -1 }).limit(5).select('title createdAt'),
      Quiz.find({ isActive: true }).sort({ createdAt: -1 }).limit(3).select('title createdAt'),
      Leave.find({ studentId, status: { $ne: 'pending' } }).sort({ updatedAt: -1 }).limit(3).select('date reason status updatedAt')
    ]);

    const completedTasks = submissions.length;
    const taskCompletionRate = totalTasks === 0 ? 0 : Math.round((completedTasks / totalTasks) * 100);
    const recentChats = recentMessagesList.length;
    const myBatchesCount = enrollments.length;
    const availableBatchesCount = Math.max(0, allBatchesCount - myBatchesCount);

    // Get grades for these submissionIds
    const submissionIds = submissions.map(s => s._id);
    const grades = await Grade.find({ submissionId: { $in: submissionIds } }).populate({
      path: 'submissionId',
      select: 'taskId',
      populate: { path: 'taskId', select: 'maxMarks title' }
    }).select('submissionId marksObtained reviewedAt createdAt');

    let totalMarksObtained = 0;
    let totalMaxMarks = 0;

    grades.forEach(grade => {
      totalMarksObtained += grade.marksObtained;
      if (grade.submissionId && grade.submissionId.taskId) {
        totalMaxMarks += grade.submissionId.taskId.maxMarks;
      }
    });

    const averageScore = totalMaxMarks === 0 ? 0 : Math.round((totalMarksObtained / totalMaxMarks) * 100);

    let performanceTrend = 'Needs Improvement';
    if (averageScore >= 80) performanceTrend = 'Improving';
    else if (averageScore >= 60) performanceTrend = 'Stable';

    // Chart Data (Student Performance Trend) - Up to 7 most recent grades
    const sortedGrades = [...grades].sort((a, b) => new Date(a.reviewedAt) - new Date(b.reviewedAt));
    const recentGrades = sortedGrades.slice(-7);
    
    const chartData = recentGrades.map(g => {
      const taskTitle = g.submissionId?.taskId?.title || 'Task';
      return {
        name: taskTitle.length > 15 ? taskTitle.substring(0, 15) + '...' : taskTitle,
        score: g.marksObtained,
        max: g.submissionId?.taskId?.maxMarks || 100
      };
    });

    // Notifications (Recent Activity)
    const latestGrades = [...grades].sort((a, b) => new Date(b.reviewedAt) - new Date(a.reviewedAt)).slice(0, 5);
    const resubmitSubmissions = submissions.filter(s => s.status === 'resubmit');

    let notifications = [];
    newTasks.forEach(t => {
      notifications.push({
        id: 'nt_' + t._id,
        type: 'task',
        title: 'New Task Assigned',
        message: t.title,
        time: t.createdAt
      });
    });
    latestGrades.forEach(g => {
      notifications.push({
        id: 'ng_' + g._id,
        type: 'grade',
        title: `Task Graded: ${g.marksObtained}/${g.submissionId?.taskId?.maxMarks || 100}`,
        message: g.feedback || 'Review completed',
        time: g.reviewedAt || g.createdAt
      });
    });
    resubmitSubmissions.forEach(s => {
      notifications.push({
        id: 'rs_' + s._id,
        type: 'warning',
        title: 'Re-submission Requested',
        message: `Admin requested re-submission for: ${s.taskId?.title || 'Task'}`,
        time: s.updatedAt || s.createdAt
      });
    });
    
    newQuizzes.forEach(q => {
      if (new Date() - new Date(q.createdAt) < 7 * 24 * 60 * 60 * 1000) {
        notifications.push({
          id: 'nq_' + q._id,
          type: 'task',
          title: 'Live Quiz Active',
          message: `Join the live quiz: ${q.title}`,
          time: q.createdAt
        });
      }
    });

    leaveUpdates.forEach(l => {
      if (new Date() - new Date(l.updatedAt) < 7 * 24 * 60 * 60 * 1000) {
        notifications.push({
          id: 'nl_' + l._id,
          type: l.status === 'approved' ? 'grade' : 'warning',
          title: `Leave Request ${l.status.charAt(0).toUpperCase() + l.status.slice(1)}`,
          message: `Your leave for ${new Date(l.date).toLocaleDateString()} was ${l.status}.`,
          time: l.updatedAt
        });
      }
    });

    // Fetch student's leaderboard rank in their primary batch
    let rank = 'N/A';
    if (batchIds.length > 0) {
      const primaryBatchId = batchIds[0];
      
      const batchEnrollments = await Enrollment.find({ batchId: primaryBatchId, status: 'approved' }).select('studentId');
      const batchStudentIds = batchEnrollments.map(e => e.studentId).filter(s => s !== null);

      const batchTasks = await Task.find({ batchId: primaryBatchId }).select('_id');
      const batchTaskIds = batchTasks.map(t => t._id);

      const Quiz = require('../models/Quiz');
      const batchQuizzes = await Quiz.find({ batchId: primaryBatchId }).select('_id');
      const batchQuizIds = batchQuizzes.map(q => q._id);

      const MockDrive = require('../models/MockDrive');
      const MockDriveScore = require('../models/MockDriveScore');
      const batchMockDrives = await MockDrive.find({ batchId: primaryBatchId }).select('_id');
      const batchMockDriveIds = batchMockDrives.map(md => md._id);

      const QuizAttempt = require('../models/QuizAttempt');
      
      const [allSubmissions, allQuizAttempts, allMockScores, allStudents] = await Promise.all([
        Submission.find({ taskId: { $in: batchTaskIds } }).select('_id studentId taskId'),
        QuizAttempt.find({ quizId: { $in: batchQuizIds } }).select('studentId score'),
        MockDriveScore.find({ mockDriveId: { $in: batchMockDriveIds } }).select('studentId totalMarks'),
        User.find({ _id: { $in: batchStudentIds } }).select('_id leetcodeStreak')
      ]);

      const submissionIds = allSubmissions.map(s => s._id);
      const allGrades = await Grade.find({ submissionId: { $in: submissionIds } }).select('submissionId marksObtained');

      const scores = allStudents.map(student => {
        const studentSubmissions = allSubmissions.filter(s => s.studentId && s.studentId.toString() === student._id.toString());
        const studentSubIds = studentSubmissions.map(s => s._id.toString());
        const studentGrades = allGrades.filter(g => g.submissionId && studentSubIds.includes(g.submissionId.toString()));
        const totalTaskScore = studentGrades.reduce((sum, g) => sum + (g.marksObtained || 0), 0);

        const studentQuizAttempts = allQuizAttempts.filter(q => q.studentId && q.studentId.toString() === student._id.toString());
        const totalQuizScore = studentQuizAttempts.reduce((sum, q) => sum + (q.score || 0), 0);

        const studentMockScores = allMockScores.filter(md => md.studentId && md.studentId.toString() === student._id.toString());
        const totalMockDriveScore = studentMockScores.reduce((sum, md) => sum + (md.totalMarks || 0), 0);

        const streakScore = (student.leetcodeStreak || 0) * 10;

        const overall = totalTaskScore + totalQuizScore + totalMockDriveScore + streakScore;
        return { studentId: student._id.toString(), overall };
      });

      scores.sort((a, b) => b.overall - a.overall);

      const myIndex = scores.findIndex(s => s.studentId === studentId.toString());
      if (myIndex !== -1) {
        rank = myIndex + 1;
      }
    }

    notifications.sort((a, b) => new Date(b.time) - new Date(a.time));
    notifications = notifications.slice(0, 10);

    res.json({
      totalTasks,
      completedTasks,
      pendingTasks: totalTasks - completedTasks,
      taskCompletionRate,
      averageScore,
      performanceTrend,
      totalGradesReceived: grades.length,
      chartData,
      notifications,
      activeQuizzes,
      recentChats,
      recentMessagesList,
      myBatchesCount,
      availableBatchesCount,
      activeBatchesList,
      pendingLeavesCount,
      latestLeave,
      rank
    });

  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const getAdminDashboardStats = async (req, res) => {
  try {
    const { timeframe = 'daily' } = req.query;

    let startDate;
    if (timeframe === 'daily') {
      startDate = new Date();
      startDate.setDate(startDate.getDate() - 6);
      startDate.setHours(0, 0, 0, 0);
    } else if (timeframe === 'weekly') {
      startDate = new Date();
      startDate.setDate(startDate.getDate() - 27);
      startDate.setHours(0, 0, 0, 0);
    } else if (timeframe === 'monthly') {
      startDate = new Date();
      startDate.setMonth(startDate.getMonth() - 11);
      startDate.setDate(1);
      startDate.setHours(0, 0, 0, 0);
    } else if (timeframe === 'yearly') {
      startDate = new Date();
      startDate.setFullYear(startDate.getFullYear() - 4);
      startDate.setMonth(0, 1);
      startDate.setHours(0, 0, 0, 0);
    }

    const [
      totalStudents,
      totalBatches,
      totalTasks,
      totalSubmissions,
      totalGrades,
      recentSubmissions,
      latestTasks,
      latestSubs,
      pendingLeaves,
      pendingEnrollmentsCount,
      pendingEnrollments
    ] = await Promise.all([
      User.countDocuments({ role: 'student' }),
      Batch.countDocuments(),
      Task.countDocuments(),
      Submission.countDocuments(),
      Grade.countDocuments(),
      Submission.find({
        $or: [
          { submittedAt: { $gte: startDate } },
          { createdAt: { $gte: startDate } }
        ]
      }).select('submittedAt createdAt'),
      Task.find().sort({ createdAt: -1 }).limit(5).populate('batchId', 'batchName').select('title batchId createdAt'),
      Submission.find().sort({ submittedAt: -1 }).limit(5).populate('studentId', 'name').populate('taskId', 'title').select('studentId taskId submittedAt createdAt'),
      Leave.find({ status: 'pending' }).sort({ createdAt: -1 }).limit(3).populate('studentId', 'name').select('studentId date reason createdAt'),
      Enrollment.countDocuments({ status: 'pending' }),
      Enrollment.find({ status: 'pending' }).sort({ createdAt: -1 }).limit(3).populate('studentId', 'name').populate('batchId', 'batchName').select('studentId batchId status createdAt')
    ]);

    const pendingReviews = totalSubmissions - totalGrades;

    const chartData = [];
    if (timeframe === 'daily') {
      for (let i = 0; i < 7; i++) {
        const d = new Date(startDate);
        d.setDate(d.getDate() + i);
        const dateString = d.toLocaleDateString('en-US', { weekday: 'short' });
        
        const count = recentSubmissions.filter(s => {
          const sDate = new Date(s.submittedAt || s.createdAt);
          return sDate.getDate() === d.getDate() && sDate.getMonth() === d.getMonth();
        }).length;
        
        chartData.push({ name: dateString, submissions: count });
      }
    } else if (timeframe === 'weekly') {
      for (let i = 0; i < 4; i++) {
        const dStart = new Date(startDate);
        dStart.setDate(dStart.getDate() + (i * 7));
        const dEnd = new Date(dStart);
        dEnd.setDate(dEnd.getDate() + 6);
        
        const count = recentSubmissions.filter(s => {
          const sDate = new Date(s.submittedAt || s.createdAt);
          return sDate >= dStart && sDate <= dEnd;
        }).length;
        
        chartData.push({ name: `Week ${i + 1}`, submissions: count });
      }
    } else if (timeframe === 'monthly') {
      for (let i = 0; i < 12; i++) {
        const d = new Date(startDate);
        d.setMonth(d.getMonth() + i);
        const monthString = d.toLocaleDateString('en-US', { month: 'short' });
        
        const count = recentSubmissions.filter(s => {
          const sDate = new Date(s.submittedAt || s.createdAt);
          return sDate.getMonth() === d.getMonth() && sDate.getFullYear() === d.getFullYear();
        }).length;
        
        chartData.push({ name: monthString, submissions: count });
      }
    } else if (timeframe === 'yearly') {
      for (let i = 0; i < 5; i++) {
        const year = startDate.getFullYear() + i;
        
        const count = recentSubmissions.filter(s => {
          const sDate = new Date(s.submittedAt || s.createdAt);
          return sDate.getFullYear() === year;
        }).length;
        
        chartData.push({ name: `${year}`, submissions: count });
      }
    }

    let notifications = [];
    latestTasks.forEach(t => {
      notifications.push({
        id: 't_' + t._id,
        type: 'task',
        title: `New Task Created`,
        message: `"${t.title}" assigned to ${t.batchId?.batchName || 'a batch'}`,
        time: t.createdAt
      });
    });
    latestSubs.forEach(s => {
      notifications.push({
        id: 's_' + s._id,
        type: 'submission',
        title: `New Submission`,
        message: `${s.studentId?.name || 'A student'} submitted "${s.taskId?.title || 'a task'}"`,
        time: s.submittedAt || s.createdAt
      });
    });
    
    pendingLeaves.forEach(l => {
      notifications.push({
        id: 'pl_' + l._id,
        type: 'warning',
        title: 'Leave Request Pending',
        message: `${l.studentId?.name || 'A student'} requested leave for ${new Date(l.date).toLocaleDateString()}`,
        time: l.createdAt
      });
    });

    pendingEnrollments.forEach(e => {
      notifications.push({
        id: 'jr_' + e._id,
        type: 'warning',
        title: 'New Batch Join Request',
        message: `${e.studentId?.name || 'A student'} requested to join ${e.batchId?.batchName || 'a batch'}`,
        time: e.createdAt
      });
    });

    notifications.sort((a, b) => new Date(b.time) - new Date(a.time));
    notifications = notifications.slice(0, 10);

    res.json({
      totalStudents,
      totalBatches,
      totalTasks,
      pendingReviews,
      completedReviews: totalGrades,
      chartData,
      notifications,
      pendingLeavesCount: pendingLeaves.length,
      joinRequestsCount: pendingEnrollmentsCount
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const getBatchAnalytics = async (req, res) => {
  try {
    const batchId = req.params.batchId;

    const [enrollmentsCount, tasks] = await Promise.all([
      Enrollment.countDocuments({ batchId, status: 'approved' }),
      Task.find({ batchId }).select('_id')
    ]);

    const taskIds = tasks.map(t => t._id);

    const submissions = await Submission.find({ taskId: { $in: taskIds } }).select('_id');
    const submissionIds = submissions.map(s => s._id);

    const gradesCount = await Grade.countDocuments({ submissionId: { $in: submissionIds } });

    res.json({
      totalStudentsEnrolled: enrollmentsCount,
      totalTasksAssigned: taskIds.length,
      totalSubmissionsReceived: submissionIds.length,
      totalSubmissionsGraded: gradesCount
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const getLeaderboard = async (req, res) => {
  try {
    const batchId = req.params.batchId;
    
    // Find all approved students in the batch
    const enrollments = await Enrollment.find({ batchId, status: 'approved' }).populate('studentId', 'name profileImage leetcodeStreak');
    
    // Fetch tasks belonging to this batch
    const tasks = await Task.find({ batchId }).select('_id');
    const taskIds = tasks.map(t => t._id);

    // Fetch quizzes belonging to this batch to find associated attempts
    const quizzes = await Quiz.find({ batchId }).select('_id');
    const quizIds = quizzes.map(q => q._id);

    // Fetch quiz score details, submissions, and mock drive scores in parallel
    const QuizAttempt = require('../models/QuizAttempt');
    const MockDrive = require('../models/MockDrive');
    const MockDriveScore = require('../models/MockDriveScore');

    // Fetch mock drives for this batch
    const mockDrives = await MockDrive.find({ batchId }).select('_id');
    const mockDriveIds = mockDrives.map(md => md._id);

    const [submissions, quizAttempts, mockDriveScores] = await Promise.all([
      Submission.find({ taskId: { $in: taskIds } }).select('_id studentId taskId'),
      QuizAttempt.find({ quizId: { $in: quizIds } }).select('studentId score'),
      MockDriveScore.find({ mockDriveId: { $in: mockDriveIds } }).select('studentId totalMarks')
    ]);

    const submissionIds = submissions.map(s => s._id);
    const grades = await Grade.find({ submissionId: { $in: submissionIds } }).select('submissionId marksObtained');

    // Calculate score for each student
    const leaderboard = enrollments.map(e => {
      const student = e.studentId;
      if (!student) return null;

      // 1. Task Scores
      const studentSubmissions = submissions.filter(s => s.studentId && s.studentId.toString() === student._id.toString());
      const studentSubIds = studentSubmissions.map(s => s._id.toString());
      const studentGrades = grades.filter(g => g.submissionId && studentSubIds.includes(g.submissionId.toString()));
      const totalTaskScore = studentGrades.reduce((sum, g) => sum + (g.marksObtained || 0), 0);

      // 2. Quiz Scores
      const studentQuizAttempts = quizAttempts.filter(q => q.studentId && q.studentId.toString() === student._id.toString());
      const totalQuizScore = studentQuizAttempts.reduce((sum, q) => sum + (q.score || 0), 0);

      // 3. Mock Drive Scores
      const studentMockScores = mockDriveScores.filter(md => md.studentId && md.studentId.toString() === student._id.toString());
      const totalMockDriveScore = studentMockScores.reduce((sum, md) => sum + (md.totalMarks || 0), 0);

      // 4. LeetCode Streak (Weight = 10 per streak)
      const streakScore = (student.leetcodeStreak || 0) * 10;

      // Overall Score
      const overallScore = totalTaskScore + totalQuizScore + totalMockDriveScore + streakScore;

      return {
        studentId: student._id,
        name: student.name,
        profileImage: student.profileImage,
        totalTaskScore,
        totalQuizScore,
        totalMockDriveScore,
        leetcodeStreak: student.leetcodeStreak || 0,
        streakScore,
        overallScore
      };
    }).filter(s => s !== null);

    // Sort descending by overallScore
    leaderboard.sort((a, b) => b.overallScore - a.overallScore);

    // Assign ranks
    leaderboard.forEach((student, index) => {
      student.rank = index + 1;
    });

    res.json(leaderboard);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  getStudentAnalytics,
  getAdminDashboardStats,
  getBatchAnalytics,
  getLeaderboard
};
