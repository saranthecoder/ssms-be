const express = require('express');
const router = express.Router();
const {
  checkIn,
  checkOut,
  getAllAttendance,
  getMyAttendance,
  getAttendanceSummary,
  getMyAttendanceSummary,
  adminCheckOutStudent,
  adminCheckOutAll
} = require('../controllers/attendanceController');
const { protect, admin } = require('../middleware/authMiddleware');

router.post('/checkin', protect, checkIn);
router.post('/checkout/:id', protect, checkOut);
router.get('/', protect, admin, getAllAttendance);
router.get('/summary', protect, admin, getAttendanceSummary);
router.get('/my', protect, getMyAttendance);
router.get('/my-summary', protect, getMyAttendanceSummary);
router.put('/admin/checkout/:id', protect, admin, adminCheckOutStudent);
router.put('/admin/checkout-all', protect, admin, adminCheckOutAll);

module.exports = router;
