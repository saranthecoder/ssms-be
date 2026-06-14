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
      grade.marksObtained = req.body.marksObtained || grade.marksObtained;
      grade.feedback = req.body.feedback || grade.feedback;
      grade.reviewedBy = req.user._id;
      grade.reviewedAt = Date.now();

      const updatedGrade = await grade.save();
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

module.exports = {
  addGrade,
  updateGrade,
  getStudentGrades,
  getGradeBySubmission
};
