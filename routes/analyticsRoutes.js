const express = require('express');
const router = express.Router();
const {
  getStudentAnalytics,
  getAdminDashboardStats,
  getBatchAnalytics,
  getLeaderboard
} = require('../controllers/analyticsController');
const { protect, admin } = require('../middleware/authMiddleware');

router.get('/student/:studentId', protect, getStudentAnalytics);
router.get('/dashboard', protect, admin, getAdminDashboardStats);
router.get('/batch/:batchId', protect, admin, getBatchAnalytics);
router.get('/leaderboard/:batchId', protect, getLeaderboard);

module.exports = router;
