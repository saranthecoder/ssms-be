const Batch = require('../models/Batch');
const Enrollment = require('../models/Enrollment');
const Task = require('../models/Task');
const Submission = require('../models/Submission');
const Grade = require('../models/Grade');
const Attendance = require('../models/Attendance');

// @desc    Create a batch
// @route   POST /api/batches
// @access  Private/Admin
const createBatch = async (req, res) => {
  try {
    const { batchName, description, startDate, endDate, status } = req.body;

    const batch = await Batch.create({
      batchName,
      description,
      startDate,
      endDate,
      status
    });

    res.status(201).json(batch);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Get all batches
// @route   GET /api/batches
// @access  Private
const getBatches = async (req, res) => {
  try {
    const batches = await Batch.find({});
    res.json(batches);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get single batch
// @route   GET /api/batches/:id
// @access  Private
const getBatchById = async (req, res) => {
  try {
    const batch = await Batch.findById(req.params.id);

    if (batch) {
      res.json(batch);
    } else {
      res.status(404).json({ message: 'Batch not found' });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Update a batch
// @route   PUT /api/batches/:id
// @access  Private/Admin
const updateBatch = async (req, res) => {
  try {
    const batch = await Batch.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true
    });

    if (batch) {
      res.json(batch);
    } else {
      res.status(404).json({ message: 'Batch not found' });
    }
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Delete a batch
// @route   DELETE /api/batches/:id
// @access  Private/Admin
const deleteBatch = async (req, res) => {
  try {
    const batch = await Batch.findById(req.params.id);

    if (batch) {
      await batch.deleteOne();
      res.json({ message: 'Batch removed' });
    } else {
      res.status(404).json({ message: 'Batch not found' });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get batch report data
// @route   GET /api/batches/:id/report
// @access  Private/Admin
const getBatchReport = async (req, res) => {
  try {
    const batchId = req.params.id;

    // 1. Get all students enrolled in this batch
    const enrollments = await Enrollment.find({ batchId, status: 'approved' }).populate('studentId');
    if (!enrollments.length) {
      return res.json([]);
    }

    const students = enrollments.map(e => e.studentId);
    const studentIds = students.map(s => s._id);

    // 2. Get all tasks for this batch
    const tasks = await Task.find({ batchId });
    const taskIds = tasks.map(t => t._id);

    // 3. Get all submissions by these students for these tasks
    const submissions = await Submission.find({ 
      studentId: { $in: studentIds },
      taskId: { $in: taskIds }
    });
    const submissionIds = submissions.map(s => s._id);

    // 4. Get all grades for these submissions
    const grades = await Grade.find({ submissionId: { $in: submissionIds } }).populate({
      path: 'submissionId',
      populate: { path: 'taskId', select: 'maxMarks' }
    });

    // 5. Get attendance records for this batch
    const attendanceRecords = await Attendance.find({ batchId });
    const totalSessions = attendanceRecords.length;

    // 6. Aggregate data per student
    const reportData = students.map(student => {
      // Task count
      const studentSubmissions = submissions.filter(s => s.studentId.toString() === student._id.toString());
      
      // Calculate scores
      let totalObtained = 0;
      let totalMax = 0;
      const studentGrades = grades.filter(g => g.submissionId && g.submissionId.studentId.toString() === student._id.toString());
      
      studentGrades.forEach(g => {
        totalObtained += g.marksObtained;
        totalMax += g.submissionId.taskId.maxMarks;
      });
      const averageScore = totalMax > 0 ? Math.round((totalObtained / totalMax) * 100) : 0;

      // Calculate attendance
      let presentCount = 0;
      attendanceRecords.forEach(record => {
        const studentRecord = record.records.find(r => r.studentId.toString() === student._id.toString());
        if (studentRecord && studentRecord.status === 'present') {
          presentCount++;
        }
      });
      const attendancePercentage = totalSessions > 0 ? Math.round((presentCount / totalSessions) * 100) : 0;

      return {
        Name: student.name,
        Email: student.email,
        Phone: student.phone || 'N/A',
        LeetCode: student.leetcodeUrl || 'N/A',
        HackerRank: student.hackerrankUrl || 'N/A',
        'Tasks Completed': `${studentSubmissions.length} / ${tasks.length}`,
        'Average Score (%)': averageScore,
        'Attendance (%)': attendancePercentage
      };
    });

    res.json(reportData);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  createBatch,
  getBatches,
  getBatchById,
  updateBatch,
  deleteBatch,
  getBatchReport
};
