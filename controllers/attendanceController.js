const Attendance = require('../models/Attendance');

// @desc    Check-in student
// @route   POST /api/attendance/checkin
// @access  Private (Student)
const checkIn = async (req, res) => {
  try {
    const Enrollment = require('../models/Enrollment');
    const Batch = require('../models/Batch');

    // Get current time in HH:MM format
    const now = new Date();
    // Force IST timezone for currentTimeStr
    const istTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const hours = String(istTime.getHours()).padStart(2, '0');
    const minutes = String(istTime.getMinutes()).padStart(2, '0');
    const currentTimeStr = `${hours}:${minutes}`;

    // Verify against batch allowed times
    const myEnrollments = await Enrollment.find({ studentId: req.user._id, status: 'approved' }).populate('batchId');
    const activeBatches = myEnrollments.map(e => e.batchId).filter(b => b && b.status === 'Active');

    if (activeBatches.length > 0) {
      let isAllowed = false;
      let hasTimeRestrictions = false;

      for (const batch of activeBatches) {
        if (batch.checkInTime && batch.checkOutTime) {
          hasTimeRestrictions = true;
          if (currentTimeStr >= batch.checkInTime && currentTimeStr < batch.checkOutTime) {
            isAllowed = true;
            break;
          }
        } else {
          // If a batch has no restrictions, they are allowed to check in anytime for that batch
          isAllowed = true;
          break;
        }
      }

      if (hasTimeRestrictions && !isAllowed) {
        return res.status(400).json({ message: 'Check-in is currently restricted outside of your batch scheduled hours.' });
      }
    }

    const date = new Date();
    const dateStr = new Date(date.getTime() - (date.getTimezoneOffset() * 60000)).toISOString().split('T')[0];

    let attendance = await Attendance.findOne({
      studentId: req.user._id,
      dateStr: dateStr
    });

    if (attendance) {
      if (attendance.isActive) {
        return res.status(200).json(attendance);
      }
      attendance.lastCheckInTime = Date.now();
      attendance.isActive = true;
      attendance.status = 'In Progress';
      await attendance.save();
    } else {
      attendance = await Attendance.create({
        studentId: req.user._id,
        dateStr: dateStr,
        checkInTime: Date.now(),
        lastCheckInTime: Date.now(),
        isActive: true
      });
    }

    res.status(201).json(attendance);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Check-out student
// @route   POST /api/attendance/checkout/:id
// @access  Private (Student)
const checkOut = async (req, res) => {
  try {
    const attendance = await Attendance.findById(req.params.id);

    if (!attendance) {
      return res.status(404).json({ message: 'Session not found' });
    }

    if (attendance.studentId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    if (attendance.isActive) {
      const now = Date.now();
      const clientTotal = req.body.totalSeconds || req.query.totalSeconds;
      
      if (clientTotal !== undefined && !isNaN(clientTotal)) {
        attendance.sessionDurationSeconds = parseInt(clientTotal);
      } else {
        const durationMs = now - new Date(attendance.lastCheckInTime).getTime();
        attendance.sessionDurationSeconds += Math.floor(durationMs / 1000);
      }
      
      attendance.checkOutTime = now;
      attendance.isActive = false;
      await attendance.save();
    }

    res.json(attendance);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get all attendance logs
// @route   GET /api/attendance
// @access  Private/Admin
const getAllAttendance = async (req, res) => {
  try {
    const { batchId } = req.query;
    let query = {};
    
    if (batchId) {
      const Enrollment = require('../models/Enrollment');
      const enrollments = await Enrollment.find({ batchId, status: 'approved' });
      const studentIds = enrollments.map(e => e.studentId);
      query = { studentId: { $in: studentIds } };
    }
    
    const logs = await Attendance.find(query)
      .populate('studentId', 'name email')
      .sort({ createdAt: -1 });
    
    res.json(logs);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get my attendance logs
// @route   GET /api/attendance/my
// @access  Private (Student)
const getMyAttendance = async (req, res) => {
  try {
    const logs = await Attendance.find({ studentId: req.user._id })
      .sort({ createdAt: -1 });
    res.json(logs);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get summary of all attendance (Admin)
// @route   GET /api/attendance/summary
// @access  Private/Admin
const getAttendanceSummary = async (req, res) => {
  try {
    const { batchId } = req.query;
    let query = {};
    
    if (batchId) {
      const Enrollment = require('../models/Enrollment');
      const enrollments = await Enrollment.find({ batchId, status: 'approved' });
      const studentIds = enrollments.map(e => e.studentId);
      query = { studentId: { $in: studentIds } };
    }
    
    const logs = await Attendance.find(query)
      .populate('studentId', 'name email rollNumber')
      .sort({ dateStr: -1, createdAt: -1 });
    
    const summaryList = logs.map(log => {
      let currentDuration = log.sessionDurationSeconds;
      if (log.isActive) {
        currentDuration += Math.floor((Date.now() - new Date(log.lastCheckInTime).getTime()) / 1000);
      }
      
      return {
        _id: log._id,
        studentId: log.studentId?._id,
        name: log.studentId?.name || 'Unknown',
        email: log.studentId?.email,
        rollNumber: log.studentId?.rollNumber,
        date: log.dateStr,
        totalSeconds: currentDuration,
        firstCheckIn: log.checkInTime,
        lastCheckOut: log.checkOutTime,
        isActive: log.isActive,
        isLeave: log.isLeave,
        leaveHours: log.leaveHours,
        status: log.status
      };
    });
    
    res.json(summaryList);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get my attendance summary (Student)
// @route   GET /api/attendance/my-summary
// @access  Private (Student)
const getMyAttendanceSummary = async (req, res) => {
  try {
    const logs = await Attendance.find({ studentId: req.user._id }).sort({ dateStr: -1, createdAt: -1 });
    
    const summaryList = logs.map(log => {
      let currentDuration = log.sessionDurationSeconds;
      if (log.isActive) {
        currentDuration += Math.floor((Date.now() - new Date(log.lastCheckInTime).getTime()) / 1000);
      }
      
      return {
        _id: log._id,
        date: log.dateStr,
        totalSeconds: currentDuration,
        firstCheckIn: log.checkInTime,
        lastCheckOut: log.checkOutTime,
        isActive: log.isActive,
        isLeave: log.isLeave,
        leaveHours: log.leaveHours,
        status: log.status
      };
    });
    
    res.json(summaryList);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Admin check-out specific student
// @route   PUT /api/attendance/admin/checkout/:id
// @access  Private/Admin
const adminCheckOutStudent = async (req, res) => {
  try {
    const attendance = await Attendance.findById(req.params.id);

    if (!attendance) {
      return res.status(404).json({ message: 'Session not found' });
    }

    if (attendance.isActive) {
      const now = Date.now();
      const durationMs = now - new Date(attendance.lastCheckInTime).getTime();
      attendance.sessionDurationSeconds += Math.floor(durationMs / 1000);
      
      attendance.checkOutTime = now;
      attendance.isActive = false;
      await attendance.save();
    }

    res.json(attendance);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Admin check-out all active students
// @route   PUT /api/attendance/admin/checkout-all
// @access  Private/Admin
const adminCheckOutAll = async (req, res) => {
  try {
    const { studentIds } = req.body;
    let query = { isActive: true };
    
    if (studentIds && Array.isArray(studentIds) && studentIds.length > 0) {
      query.studentId = { $in: studentIds };
    }

    const activeSessions = await Attendance.find(query);
    const now = Date.now();

    for (let attendance of activeSessions) {
      const durationMs = now - new Date(attendance.lastCheckInTime).getTime();
      attendance.sessionDurationSeconds += Math.floor(durationMs / 1000);
      
      attendance.checkOutTime = now;
      attendance.isActive = false;
      await attendance.save();
    }

    res.json({ message: `Successfully checked out ${activeSessions.length} students` });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get count of active students
// @route   GET /api/attendance/active-count
// @access  Private (Student/Admin)
const getActiveCount = async (req, res) => {
  try {
    const activeCount = await Attendance.countDocuments({ isActive: true });
    res.json({ activeCount });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  checkIn,
  checkOut,
  getAllAttendance,
  getMyAttendance,
  getAttendanceSummary,
  getMyAttendanceSummary,
  adminCheckOutStudent,
  adminCheckOutAll,
  getActiveCount
};
