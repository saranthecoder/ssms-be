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

    // Get all enrollments for student
    const enrollments = await Enrollment.find({ studentId, status: 'approved' });
    const batchIds = enrollments.map(e => e.batchId);

    // Get all tasks assigned to these batches
    const totalTasks = await Task.countDocuments({ batchId: { $in: batchIds } });

    // Get all submissions by the student
    const submissions = await Submission.find({ studentId }).populate('taskId', 'title maxMarks');
    const completedTasks = submissions.length;

    const taskCompletionRate = totalTasks === 0 ? 0 : Math.round((completedTasks / totalTasks) * 100);

    // Get Active Quizzes (Published or Active status) for the student's batches
    const activeQuizzes = await Quiz.countDocuments({ 
      batchId: { $in: batchIds }, 
      status: { $in: ['published', 'active'] } 
    });

    // Get Recent Chats (messages in the last 24h not sent by the student)
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentMessagesList = await Message.find({
      batchId: { $in: batchIds },
      senderId: { $ne: studentId },
    }).sort({ createdAt: -1 }).limit(3).populate('senderId', 'name');
    const recentChats = recentMessagesList.length;

    // Batches data
    const myBatchesCount = enrollments.length;
    const allBatchesCount = await Batch.countDocuments({ status: { $in: ['Active', 'Upcoming'] } });
    const availableBatchesCount = Math.max(0, allBatchesCount - myBatchesCount);
    const activeBatchesList = await Batch.find({ _id: { $in: batchIds } }).limit(3).select('batchName status');

    // Leaves data
    let pendingLeavesCount = 0;
    let latestLeave = null;
    try {
      const Leave = require('../models/Leave');
      pendingLeavesCount = await Leave.countDocuments({ studentId, status: 'pending' });
      latestLeave = await Leave.findOne({ studentId }).sort({ createdAt: -1 });
    } catch (err) {
      console.log('Leave model might not exist or error fetching leaves', err);
    }

    // Get grades
    const submissionIds = submissions.map(s => s._id);
    const grades = await Grade.find({ submissionId: { $in: submissionIds } }).populate({
      path: 'submissionId',
      populate: { path: 'taskId', select: 'maxMarks title' }
    });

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

    // ---------------------------------------------------------
    // Chart Data (Student Performance Trend)
    // ---------------------------------------------------------
    // Get up to 7 most recent grades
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

    // ---------------------------------------------------------
    // Notifications (Recent Activity)
    // ---------------------------------------------------------
    const newTasks = await Task.find({ batchId: { $in: batchIds } }).sort({ createdAt: -1 }).limit(5);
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
    
    // Add Quiz Notifications
    const newQuizzes = await Quiz.find({ isActive: true }).sort({ createdAt: -1 }).limit(3);
    newQuizzes.forEach(q => {
      // Only notify if created within the last 7 days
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

    // Add Leave Notifications
    const leaveUpdates = await Leave.find({ studentId: req.params.id, status: { $ne: 'pending' } }).sort({ updatedAt: -1 }).limit(3);
    leaveUpdates.forEach(l => {
      // Only notify if updated recently (last 7 days)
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

    notifications.sort((a, b) => new Date(b.time) - new Date(a.time));
    notifications = notifications.slice(0, 10); // Top 10 recent events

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
      latestLeave
    });

  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get Admin Dashboard Stats
// @route   GET /api/analytics/dashboard
// @access  Private/Admin
const getAdminDashboardStats = async (req, res) => {
  try {
    const totalStudents = await User.countDocuments({ role: 'student' });
    const totalBatches = await Batch.countDocuments();
    const totalTasks = await Task.countDocuments();
    
    const totalSubmissions = await Submission.countDocuments();
    const totalGrades = await Grade.countDocuments();
    
    const pendingReviews = totalSubmissions - totalGrades;

    const { timeframe = 'daily' } = req.query;

    // ---------------------------------------------------------
    // Chart Data (Submission Trend)
    // ---------------------------------------------------------
    const chartData = [];

    if (timeframe === 'daily') {
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
      sevenDaysAgo.setHours(0, 0, 0, 0);

      const recentSubmissions = await Submission.find({ submittedAt: { $gte: sevenDaysAgo } });
      
      for (let i = 0; i < 7; i++) {
        const d = new Date(sevenDaysAgo);
        d.setDate(d.getDate() + i);
        const dateString = d.toLocaleDateString('en-US', { weekday: 'short' });
        
        const count = recentSubmissions.filter(s => {
          const sDate = new Date(s.submittedAt || s.createdAt);
          return sDate.getDate() === d.getDate() && sDate.getMonth() === d.getMonth();
        }).length;
        
        chartData.push({ name: dateString, submissions: count });
      }
    } else if (timeframe === 'weekly') {
      const fourWeeksAgo = new Date();
      fourWeeksAgo.setDate(fourWeeksAgo.getDate() - 27);
      fourWeeksAgo.setHours(0, 0, 0, 0);

      const recentSubmissions = await Submission.find({ submittedAt: { $gte: fourWeeksAgo } });
      
      for (let i = 0; i < 4; i++) {
        const dStart = new Date(fourWeeksAgo);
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
      const twelveMonthsAgo = new Date();
      twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 11);
      twelveMonthsAgo.setDate(1);
      twelveMonthsAgo.setHours(0, 0, 0, 0);

      const recentSubmissions = await Submission.find({ submittedAt: { $gte: twelveMonthsAgo } });
      
      for (let i = 0; i < 12; i++) {
        const d = new Date(twelveMonthsAgo);
        d.setMonth(d.getMonth() + i);
        const monthString = d.toLocaleDateString('en-US', { month: 'short' });
        
        const count = recentSubmissions.filter(s => {
          const sDate = new Date(s.submittedAt || s.createdAt);
          return sDate.getMonth() === d.getMonth() && sDate.getFullYear() === d.getFullYear();
        }).length;
        
        chartData.push({ name: monthString, submissions: count });
      }
    } else if (timeframe === 'yearly') {
      const fiveYearsAgo = new Date();
      fiveYearsAgo.setFullYear(fiveYearsAgo.getFullYear() - 4);
      fiveYearsAgo.setMonth(0, 1);
      fiveYearsAgo.setHours(0, 0, 0, 0);

      const recentSubmissions = await Submission.find({ submittedAt: { $gte: fiveYearsAgo } });
      
      for (let i = 0; i < 5; i++) {
        const year = fiveYearsAgo.getFullYear() + i;
        
        const count = recentSubmissions.filter(s => {
          const sDate = new Date(s.submittedAt || s.createdAt);
          return sDate.getFullYear() === year;
        }).length;
        
        chartData.push({ name: `${year}`, submissions: count });
      }
    }

    // ---------------------------------------------------------
    // Notifications (Recent Activity)
    // ---------------------------------------------------------
    const latestTasks = await Task.find().sort({ createdAt: -1 }).limit(5).populate('batchId', 'batchName');
    const latestSubs = await Submission.find().sort({ submittedAt: -1 }).limit(5).populate('studentId', 'name').populate('taskId', 'title');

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
    
    // Add pending leaves notifications
    const pendingLeaves = await Leave.find({ status: 'pending' }).sort({ createdAt: -1 }).limit(3).populate('studentId', 'name');
    pendingLeaves.forEach(l => {
      notifications.push({
        id: 'pl_' + l._id,
        type: 'warning',
        title: 'Leave Request Pending',
        message: `${l.studentId?.name || 'A student'} requested leave for ${new Date(l.date).toLocaleDateString()}`,
        time: l.createdAt
      });
    });

    // Add new join requests notifications
    const pendingEnrollmentsCount = await Enrollment.countDocuments({ status: 'pending' });
    const pendingEnrollments = await Enrollment.find({ status: 'pending' })
      .sort({ createdAt: -1 })
      .limit(3)
      .populate('studentId', 'name')
      .populate('batchId', 'batchName');
      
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

// @desc    Get Batch Analytics
// @route   GET /api/analytics/batch/:batchId
// @access  Private/Admin
const getBatchAnalytics = async (req, res) => {
  try {
    const batchId = req.params.batchId;

    const enrollments = await Enrollment.find({ batchId, status: 'approved' }).populate('studentId', 'name');
    const tasks = await Task.find({ batchId });
    const submissions = await Submission.find({ taskId: { $in: tasks.map(t => t._id) } });
    const grades = await Grade.find({ submissionId: { $in: submissions.map(s => s._id) } });

    res.json({
      totalStudentsEnrolled: enrollments.length,
      totalTasksAssigned: tasks.length,
      totalSubmissionsReceived: submissions.length,
      totalSubmissionsGraded: grades.length
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get Batch Leaderboard
// @route   GET /api/analytics/leaderboard/:batchId
// @access  Private
const getLeaderboard = async (req, res) => {
  try {
    const batchId = req.params.batchId;
    
    // Find all approved students in the batch
    const enrollments = await Enrollment.find({ batchId, status: 'approved' }).populate('studentId', 'name profileImage leetcodeStreak');
    
    // Fetch all grades for submissions in tasks belonging to this batch
    const tasks = await Task.find({ batchId }).select('_id');
    const taskIds = tasks.map(t => t._id);
    const submissions = await Submission.find({ taskId: { $in: taskIds } });
    const submissionIds = submissions.map(s => s._id);
    const grades = await Grade.find({ submissionId: { $in: submissionIds } });

    // Fetch quiz scores for this batch
    const QuizAttempt = require('../models/QuizAttempt');
    const quizAttempts = await QuizAttempt.find({ batchId });

    // Calculate score for each student
    const leaderboard = enrollments.map(e => {
      const student = e.studentId;
      if (!student) return null;

      // 1. Task Scores
      const studentSubmissions = submissions.filter(s => s.studentId.toString() === student._id.toString());
      const studentSubIds = studentSubmissions.map(s => s._id.toString());
      const studentGrades = grades.filter(g => studentSubIds.includes(g.submissionId.toString()));
      const totalTaskScore = studentGrades.reduce((sum, g) => sum + (g.marksObtained || 0), 0);

      // 2. Quiz Scores
      const studentQuizAttempts = quizAttempts.filter(q => q.studentId.toString() === student._id.toString());
      const totalQuizScore = studentQuizAttempts.reduce((sum, q) => sum + (q.score || 0), 0);

      // 3. LeetCode Streak (Weight = 10 per streak)
      const streakScore = (student.leetcodeStreak || 0) * 10;

      // Overall Score
      const overallScore = totalTaskScore + totalQuizScore + streakScore;

      return {
        studentId: student._id,
        name: student.name,
        profileImage: student.profileImage,
        totalTaskScore,
        totalQuizScore,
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
