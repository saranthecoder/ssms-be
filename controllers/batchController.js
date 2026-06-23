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

    const roundToTwo = (val) => typeof val === 'number' ? Math.round((val + Number.EPSILON) * 100) / 100 : val;

    // 1. Get all students enrolled in this batch
    const enrollments = await Enrollment.find({ batchId, status: 'approved' }).populate('studentId');
    if (!enrollments.length) {
      return res.json([]);
    }

    const students = enrollments.map(e => e.studentId).filter(s => s !== null);
    const studentIds = students.map(s => s._id);

    // 2. Get all tasks for this batch
    const tasks = await Task.find({ batchId }).sort({ createdAt: 1 });
    const taskIds = tasks.map(t => t._id);

    // 3. Get all quizzes for this batch
    const Quiz = require('../models/Quiz');
    const quizzes = await Quiz.find({ batchId }).sort({ createdAt: 1 });
    const quizIds = quizzes.map(q => q._id);

    // 4. Get all mock drives for this batch
    const MockDrive = require('../models/MockDrive');
    const mockDrives = await MockDrive.find({ batchId }).sort({ date: 1 });
    const mockDriveIds = mockDrives.map(md => md._id);

    // 5. Get all submissions, quiz attempts, mock drive scores and attendance records in parallel
    const QuizAttempt = require('../models/QuizAttempt');
    const MockDriveScore = require('../models/MockDriveScore');

    const [submissions, quizAttempts, mockDriveScores, attendanceRecords] = await Promise.all([
      Submission.find({ studentId: { $in: studentIds }, taskId: { $in: taskIds } }),
      QuizAttempt.find({ studentId: { $in: studentIds }, quizId: { $in: quizIds } }),
      MockDriveScore.find({ studentId: { $in: studentIds }, mockDriveId: { $in: mockDriveIds } }),
      Attendance.find({ studentId: { $in: studentIds } }).sort({ dateStr: 1 })
    ]);

    const submissionIds = submissions.map(s => s._id);
    const grades = await Grade.find({ submissionId: { $in: submissionIds } });

    // 6. Calculate ranks
    const studentScores = students.map(student => {
      const studentSubmissions = submissions.filter(s => s.studentId && s.studentId.toString() === student._id.toString());
      const studentSubIds = studentSubmissions.map(s => s._id.toString());
      const studentGrades = grades.filter(g => g.submissionId && studentSubIds.includes(g.submissionId.toString()));
      const totalTaskScore = roundToTwo(studentGrades.reduce((sum, g) => sum + (g.marksObtained || 0), 0));

      const studentQuizAttempts = quizAttempts.filter(q => q.studentId && q.studentId.toString() === student._id.toString());
      const totalQuizScore = roundToTwo(studentQuizAttempts.reduce((sum, q) => sum + (q.score || 0), 0));

      const studentMockScores = mockDriveScores.filter(md => md.studentId && md.studentId.toString() === student._id.toString());
      const totalMockDriveScore = roundToTwo(studentMockScores.reduce((sum, md) => sum + (md.totalMarks || 0), 0));

      const streakScore = (student.leetcodeStreak || 0) * 10;
      const overallScore = roundToTwo(totalTaskScore + totalQuizScore + totalMockDriveScore + streakScore);

      return {
        studentId: student._id.toString(),
        totalTaskScore,
        totalQuizScore,
        totalMockDriveScore,
        overallScore
      };
    });

    studentScores.sort((a, b) => b.overallScore - a.overallScore);
    const studentRanks = {};
    studentScores.forEach((s, idx) => {
      studentRanks[s.studentId] = idx + 1;
    });

    // 7. Determine all unique attendance dateStr values for the batch
    const uniqueDates = Array.from(new Set(attendanceRecords.map(r => r.dateStr))).sort();
    const totalSessions = uniqueDates.length;

    // 8. Aggregate data per student
    const reportData = students.map(student => {
      const studentSubmissions = submissions.filter(s => s.studentId && s.studentId.toString() === student._id.toString());
      const studentSubIds = studentSubmissions.map(s => s._id.toString());
      const studentGrades = grades.filter(g => g.submissionId && studentSubIds.includes(g.submissionId.toString()));
      const totalTaskScore = roundToTwo(studentGrades.reduce((sum, g) => sum + (g.marksObtained || 0), 0));

      const studentQuizAttempts = quizAttempts.filter(q => q.studentId && q.studentId.toString() === student._id.toString());
      const totalQuizScore = roundToTwo(studentQuizAttempts.reduce((sum, q) => sum + (q.score || 0), 0));

      const studentMockScores = mockDriveScores.filter(md => md.studentId && md.studentId.toString() === student._id.toString());
      const totalMockDriveScore = roundToTwo(studentMockScores.reduce((sum, md) => sum + (md.totalMarks || 0), 0));

      const streakScore = (student.leetcodeStreak || 0) * 10;
      const overallScore = roundToTwo(totalTaskScore + totalQuizScore + totalMockDriveScore + streakScore);

      // Calculate attendance statistics
      const studentAttendance = attendanceRecords.filter(r => r.studentId && r.studentId.toString() === student._id.toString());
      let presentCount = 0;
      let absentCount = 0;
      let leaveCount = 0;
      let invalidCount = 0;
      let inProgressCount = 0;

      uniqueDates.forEach(date => {
        const record = studentAttendance.find(r => r.dateStr === date);
        if (record) {
          if (record.isLeave || record.status === 'Leave') {
            leaveCount++;
          } else {
            const hours = (record.sessionDurationSeconds || 0) / 3600;
            const minRequired = 8 - (record.leaveHours || 0);
            if (hours >= minRequired && hours <= 10) {
              presentCount++;
            } else if (hours > 10) {
              invalidCount++;
            } else if (record.isActive) {
              inProgressCount++;
            } else {
              absentCount++;
            }
          }
        } else {
          absentCount++;
        }
      });

      const denominator = totalSessions - leaveCount;
      const attendancePercentage = denominator > 0 ? Math.round((presentCount / denominator) * 100) : (totalSessions > 0 ? Math.round((presentCount / totalSessions) * 100) : 0);

      // Build basic flat report row
      const row = {
        'Student Name': student.name,
        'Roll Number': student.rollNumber || 'N/A',
        'Email': student.email,
        'Phone': student.phone || 'N/A',
        'Leetcode URL': student.leetcodeUrl || 'N/A',
        'Hackerrank URL': student.hackerrankUrl || 'N/A',
        'Leetcode Streak (Days)': student.leetcodeStreak || 0,
        'Leetcode Score': streakScore,
        
        // Attendance
        'Total Sessions': totalSessions,
        'Present Count': presentCount,
        'Absent Count': absentCount,
        'Leave Count': leaveCount,
        'Invalid Count': invalidCount,
        'In Progress Count': inProgressCount,
        'Attendance %': attendancePercentage,

        // Academic Summary
        'Completed Tasks': `${studentSubmissions.length} / ${tasks.length}`,
        'Attempted Quizzes': `${studentQuizAttempts.length} / ${quizzes.length}`,
        'Attended Mock Drives': `${studentMockScores.length} / ${mockDrives.length}`,
        'Total Task Score': totalTaskScore,
        'Total Quiz Score': totalQuizScore,
        'Total Mock Drive Score': totalMockDriveScore,
        'Overall Score': overallScore,
        'Batch Rank': studentRanks[student._id.toString()] || 'N/A'
      };

      // Add individual Task Scores
      tasks.forEach(t => {
        const sub = studentSubmissions.find(s => s.taskId && s.taskId.toString() === t._id.toString());
        if (sub) {
          const g = studentGrades.find(grade => grade.submissionId && grade.submissionId.toString() === sub._id.toString());
          row[`Task: ${t.title} (Score)`] = g ? roundToTwo(g.marksObtained) : 'Submitted (Not Graded)';
        } else {
          row[`Task: ${t.title} (Score)`] = 'Not Submitted';
        }
      });

      // Add individual Quiz Scores
      quizzes.forEach(q => {
        const attempt = studentQuizAttempts.find(qa => qa.quizId && qa.quizId.toString() === q._id.toString());
        row[`Quiz: ${q.title} (Score)`] = attempt ? roundToTwo(attempt.score) : 'Not Attempted';
      });

      // Add individual Mock Drive details
      mockDrives.forEach(md => {
        const score = studentMockScores.find(mds => mds.mockDriveId && mds.mockDriveId.toString() === md._id.toString());
        if (score) {
          row[`Mock Drive: ${md.title} (MCQ)`] = roundToTwo(score.mcq || 0);
          row[`Mock Drive: ${md.title} (Coding)`] = roundToTwo(score.coding || 0);
          row[`Mock Drive: ${md.title} (Tech HR)`] = roundToTwo(score.techHr || 0);
          row[`Mock Drive: ${md.title} (HR)`] = roundToTwo(score.hr || 0);
          row[`Mock Drive: ${md.title} (Total)`] = roundToTwo(score.totalMarks || 0);
          row[`Mock Drive: ${md.title} (Grade)`] = score.grade || 'Fail';
          row[`Mock Drive: ${md.title} (Status)`] = score.attended ? 'Present' : 'Absent';
        } else {
          row[`Mock Drive: ${md.title} (Total)`] = 'Absent';
        }
      });

      // Add individual Attendance Sessions
      uniqueDates.forEach((dateStr, index) => {
        const record = studentAttendance.find(r => r.dateStr === dateStr);
        let status = 'Absent';
        if (record) {
          if (record.isLeave || record.status === 'Leave') {
            status = 'Leave';
          } else {
            const hours = (record.sessionDurationSeconds || 0) / 3600;
            const minRequired = 8 - (record.leaveHours || 0);
            if (hours >= minRequired && hours <= 10) {
              status = 'Present';
            } else if (hours > 10) {
              status = 'Invalid';
            } else if (record.isActive) {
              status = 'In Progress';
            } else {
              status = 'Absent';
            }
          }
        }

        let formattedDate = dateStr;
        try {
          const parts = dateStr.split('-');
          if (parts.length === 3) {
            formattedDate = `${parts[2]}/${parts[1]}/${parts[0]}`;
          }
        } catch (e) {}

        row[`Attendance Session ${index + 1} (${formattedDate})`] = status;
      });

      return row;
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
