const Grade = require('../models/Grade');
const Submission = require('../models/Submission');

// @desc    Add grade to a submission
// @route   POST /api/grades
// @access  Private/Admin
const addGrade = async (req, res) => {
  try {
    const { submissionId, marksObtained, feedback } = req.body;

    const submission = await Submission.findById(submissionId);
    if (!submission) {
      return res.status(404).json({ message: 'Submission not found' });
    }

    const gradeExists = await Grade.findOne({ submissionId });
    if (gradeExists) {
      return res.status(400).json({ message: 'Submission already graded. Use update instead.' });
    }

    const grade = await Grade.create({
      submissionId,
      marksObtained,
      feedback,
      reviewedBy: req.user._id
    });

    // Update submission status
    submission.status = 'graded';
    await submission.save();

    res.status(201).json(grade);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Update a grade
// @route   PUT /api/grades/:id
// @access  Private/Admin
const updateGrade = async (req, res) => {
  try {
    const grade = await Grade.findById(req.params.id);

    if (grade) {
      grade.marksObtained = req.body.marksObtained !== undefined ? req.body.marksObtained : grade.marksObtained;
      grade.feedback = req.body.feedback !== undefined ? req.body.feedback : grade.feedback;
      grade.reviewedBy = req.user._id;
      grade.reviewedAt = Date.now();

      const updatedGrade = await grade.save();

      // Ensure the associated submission status is also updated to 'graded'
      const Submission = require('../models/Submission');
      await Submission.findByIdAndUpdate(grade.submissionId, { status: 'graded' });

      res.json(updatedGrade);
    } else {
      res.status(404).json({ message: 'Grade not found' });
    }
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Get student's grades
// @route   GET /api/grades/student/:studentId
// @access  Private
const getStudentGrades = async (req, res) => {
  try {
    const studentId = req.params.studentId;

    // Students can only access their own grades
    if (req.user.role === 'student' && req.user._id.toString() !== studentId) {
      return res.status(403).json({ message: 'Not authorized to view these grades' });
    }

    // Find all submissions for the student
    const submissions = await Submission.find({ studentId });
    const submissionIds = submissions.map(sub => sub._id);

    // Find all grades corresponding to these submissions
    const grades = await Grade.find({ submissionId: { $in: submissionIds } })
      .populate({
        path: 'submissionId',
        populate: {
          path: 'taskId',
          select: 'title maxMarks'
        }
      })
      .populate('reviewedBy', 'name');

    res.json(grades);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get grade by submission ID
// @route   GET /api/grades/submission/:submissionId
// @access  Private
const getGradeBySubmission = async (req, res) => {
  try {
    const grade = await Grade.findOne({ submissionId: req.params.submissionId });
    if (grade) {
      res.json(grade);
    } else {
      res.status(404).json({ message: 'Grade not found' });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Auto evaluate pending submissions
// @route   POST /api/grades/auto-evaluate
// @access  Private/Admin
const autoEvaluateSubmissions = async (req, res) => {
  try {
    // 1. Find pending submissions (all, or just one if specified)
    const query = { status: 'submitted' };
    if (req.body.submissionId) {
      query._id = req.body.submissionId;
    }
    const pendingSubmissions = await Submission.find(query).populate('taskId');
    
    if (pendingSubmissions.length === 0) {
      return res.status(200).json({ message: 'No pending submissions to evaluate', count: 0 });
    }

    let evaluatedCount = 0;

    // 2. Iterate through and grade
    for (const submission of pendingSubmissions) {
      const task = submission.taskId;
      if (!task) continue; // Safety check

      const submissionDate = new Date(submission.submittedAt || submission.createdAt);
      
      // Set dueDate to 23:59:59 of that day
      const dueDate = new Date(task.dueDate);
      dueDate.setHours(23, 59, 59, 999);

      let marksObtained = task.maxMarks;
      let feedback = 'Full marks. Submitted on time.';

      if (submissionDate > dueDate) {
        const delayMs = submissionDate - dueDate;
        const delayHours = Math.floor(delayMs / (1000 * 60 * 60));
        
        if (delayHours > 0) {
          marksObtained = Math.max(0, task.maxMarks - delayHours);
          feedback = `Submitted late by ${delayHours} hour(s). Marks reduced accordingly.`;
        }
      }

      // Check if grade already exists to avoid duplicates
      const gradeExists = await Grade.findOne({ submissionId: submission._id });
      if (!gradeExists) {
        // 3. Create Grade
        await Grade.create({
          submissionId: submission._id,
          marksObtained,
          feedback,
          reviewedBy: req.user._id
        });

        // 4. Update Submission status
        submission.status = 'graded';
        await submission.save();

        evaluatedCount++;
      }
    }

    res.status(200).json({ message: `Successfully auto-evaluated ${evaluatedCount} submissions`, count: evaluatedCount });

  } catch (error) {
    console.error('Error in autoEvaluateSubmissions:', error);
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  addGrade,
  updateGrade,
  getStudentGrades,
  getGradeBySubmission,
  autoEvaluateSubmissions
};
