const Leave = require('../models/Leave');
const Attendance = require('../models/Attendance');

// @desc    Apply for a leave
// @route   POST /api/leaves
// @access  Private (Student)
const applyLeave = async (req, res) => {
  try {
    const { date, reason } = req.body;
    
    // Check if leave already requested for this date
    const existingLeave = await Leave.findOne({ studentId: req.user._id, date });
    if (existingLeave) {
      return res.status(400).json({ message: 'Leave already requested for this date.' });
    }

    const leave = await Leave.create({
      studentId: req.user._id,
      date,
      reason
    });

    res.status(201).json(leave);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get my leaves
// @route   GET /api/leaves/my
// @access  Private (Student)
const getMyLeaves = async (req, res) => {
  try {
    const leaves = await Leave.find({ studentId: req.user._id }).sort({ date: -1 });
    res.json(leaves);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get all leave requests
// @route   GET /api/leaves
// @access  Private/Admin
const getAllLeaves = async (req, res) => {
  try {
    const leaves = await Leave.find()
      .populate('studentId', 'name email rollNumber batch')
      .sort({ createdAt: -1 });
    res.json(leaves);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Update leave status (Approve/Reject)
// @route   PUT /api/leaves/:id/status
// @access  Private/Admin
const updateLeaveStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const leave = await Leave.findById(req.params.id);

    if (!leave) {
      return res.status(404).json({ message: 'Leave not found' });
    }

    leave.status = status;
    await leave.save();

    // If approved, create or update Attendance record for that date
    if (status === 'approved') {
      // Find if there is any attendance log for this date
      // We search by seeing if there is a log that starts on this day
      const startOfDay = new Date(leave.date);
      startOfDay.setUTCHours(0, 0, 0, 0);
      
      const endOfDay = new Date(leave.date);
      endOfDay.setUTCHours(23, 59, 59, 999);

      let attendance = await Attendance.findOne({
        studentId: leave.studentId,
        checkInTime: { $gte: startOfDay, $lte: endOfDay }
      });

      if (attendance) {
        attendance.isLeave = true;
        attendance.status = 'Leave';
        await attendance.save();
      } else {
        // Create a dummy record just so it appears in the logs
        await Attendance.create({
          studentId: leave.studentId,
          dateStr: leave.date, // Required field
          checkInTime: startOfDay, // default to start of day
          lastCheckInTime: startOfDay, // Required field
          checkOutTime: startOfDay,
          sessionDurationSeconds: 0,
          isActive: false,
          isLeave: true,
          status: 'Leave'
        });
      }
    }

    res.json(leave);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  applyLeave,
  getMyLeaves,
  getAllLeaves,
  updateLeaveStatus
};
