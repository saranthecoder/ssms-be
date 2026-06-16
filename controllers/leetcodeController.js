const Leetcode = require('../models/Leetcode');
const LeetcodeSubmission = require('../models/LeetcodeSubmission');
const User = require('../models/User');

// @desc    Allocate a leetcode problem to a batch
// @route   POST /api/leetcode
// @access  Private/Admin
const allocateProblem = async (req, res) => {
  try {
    const { title, problemLink, batchId } = req.body;
    
    // Set deadline to exactly 24 hours from now
    const deadline = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const problem = await Leetcode.create({
      title,
      problemLink,
      batchId,
      deadline
    });

    res.status(201).json(problem);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Get active problems for student's batches
// @route   GET /api/leetcode/active
// @access  Private (Student)
const getActiveProblems = async (req, res) => {
  try {
    const Enrollment = require('../models/Enrollment');
    const enrollments = await Enrollment.find({ studentId: req.user._id, status: 'approved' });
    const batchIds = enrollments.map(e => e.batchId);

    // Find problems where deadline has not passed yet
    const activeProblems = await Leetcode.find({
      batchId: { $in: batchIds },
      deadline: { $gt: new Date() }
    }).sort({ createdAt: -1 });

    // Also get user's submissions for these problems to know if they already submitted
    const problemIds = activeProblems.map(p => p._id);
    const submissions = await LeetcodeSubmission.find({
      studentId: req.user._id,
      problemId: { $in: problemIds }
    });

    const submittedProblemIds = submissions.map(s => s.problemId.toString());

    // Map to include status
    const result = activeProblems.map(p => {
      return {
        ...p.toObject(),
        isSubmitted: submittedProblemIds.includes(p._id.toString())
      };
    });

    res.json(result);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Submit a leetcode solution
// @route   POST /api/leetcode/:id/submit
// @access  Private (Student)
const submitSolution = async (req, res) => {
  try {
    const problemId = req.params.id;
    const { solutionLink } = req.body;

    const problem = await Leetcode.findById(problemId);
    if (!problem) {
      return res.status(404).json({ message: 'Problem not found' });
    }

    if (new Date() > new Date(problem.deadline)) {
      return res.status(400).json({ message: 'Deadline has passed for this problem' });
    }

    // Check if already submitted
    const existingSubmission = await LeetcodeSubmission.findOne({
      problemId,
      studentId: req.user._id
    });

    if (existingSubmission) {
      existingSubmission.solutionLink = solutionLink;
      await existingSubmission.save();
      return res.json(existingSubmission);
    }

    // Create new submission
    const submission = await LeetcodeSubmission.create({
      problemId,
      studentId: req.user._id,
      solutionLink
    });

    // Increment user streak (only once per day)
    const user = await User.findById(req.user._id);
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    
    let shouldIncrement = false;
    let shouldReset = false;

    if (!user.lastLeetcodeSubmissionDate) {
      shouldIncrement = true;
    } else {
      const lastStr = new Date(user.lastLeetcodeSubmissionDate).toISOString().split('T')[0];
      if (lastStr !== todayStr) {
        const yesterday = new Date(now);
        yesterday.setDate(yesterday.getDate() - 1);
        const yesterdayStr = yesterday.toISOString().split('T')[0];
        
        if (lastStr === yesterdayStr) {
          shouldIncrement = true;
        } else {
          shouldReset = true;
        }
      }
    }

    if (shouldIncrement) {
      user.leetcodeStreak = (user.leetcodeStreak || 0) + 1;
      user.lastLeetcodeSubmissionDate = now;
    } else if (shouldReset) {
      user.leetcodeStreak = 1;
      user.lastLeetcodeSubmissionDate = now;
    }

    // Compute exact total submissions from DB to prevent out-of-sync errors
    const totalSubmissions = await LeetcodeSubmission.countDocuments({ studentId: req.user._id });
    user.totalLeetcodeSubmissions = totalSubmissions;
    await user.save();

    res.status(201).json({
      submission,
      user: {
        leetcodeStreak: user.leetcodeStreak,
        totalLeetcodeSubmissions: user.totalLeetcodeSubmissions
      }
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get all past problems for a batch
// @route   GET /api/leetcode/batch/:batchId
// @access  Private
const getBatchProblems = async (req, res) => {
  try {
    const problems = await Leetcode.find({ batchId: req.params.batchId }).sort({ createdAt: -1 });
    res.json(problems);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get complete leetcode history for student
// @route   GET /api/leetcode/history
// @access  Private (Student)
const getStudentLeetcodeHistory = async (req, res) => {
  try {
    const Enrollment = require('../models/Enrollment');
    const enrollments = await Enrollment.find({ studentId: req.user._id, status: 'approved' });
    const batchIds = enrollments.map(e => e.batchId);

    // Find all problems for the student's batches
    const problems = await Leetcode.find({ batchId: { $in: batchIds } }).sort({ createdAt: -1 });

    // Find all submissions by this student
    const problemIds = problems.map(p => p._id);
    const submissions = await LeetcodeSubmission.find({
      studentId: req.user._id,
      problemId: { $in: problemIds }
    });

    const submissionsMap = {};
    submissions.forEach(s => {
      submissionsMap[s.problemId.toString()] = s.solutionLink;
    });

    const result = problems.map(p => {
      return {
        ...p.toObject(),
        isSubmitted: !!submissionsMap[p._id.toString()],
        solutionLink: submissionsMap[p._id.toString()] || null
      };
    });

    res.json(result);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  allocateProblem,
  getActiveProblems,
  submitSolution,
  getBatchProblems,
  getStudentLeetcodeHistory
};
