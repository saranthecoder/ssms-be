const Task = require('../models/Task');
const User = require('../models/User');
const Submission = require('../models/Submission');

// @desc    Create a task
// @route   POST /api/tasks
// @access  Private/Admin
const createTask = async (req, res) => {
  try {
    const { title, description, dueDate, maxMarks, batchId, taskType, fileUrl, linkUrl, category } = req.body;

    const task = await Task.create({
      title,
      description,
      taskType: taskType || 'text',
      fileUrl,
      linkUrl,
      category: category || 'General',
      dueDate,
      maxMarks,
      batchId,
      createdBy: req.user._id
    });

    res.status(201).json(task);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Get all tasks (optionally filter by batchId)
// @route   GET /api/tasks
// @access  Private
const getTasks = async (req, res) => {
  try {
    const { batchId } = req.query;
    let query = {};

    if (batchId) {
      query.batchId = batchId;
    }

    const tasks = await Task.find(query).populate('batchId', 'batchName');
    res.json(tasks);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get task by ID
// @route   GET /api/tasks/:id
// @access  Private
const getTaskById = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id).populate('batchId', 'batchName');

    if (task) {
      res.json(task);
    } else {
      res.status(404).json({ message: 'Task not found' });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Update a task
// @route   PUT /api/tasks/:id
// @access  Private/Admin
const updateTask = async (req, res) => {
  try {
    const task = await Task.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true
    });

    if (task) {
      res.json(task);
    } else {
      res.status(404).json({ message: 'Task not found' });
    }
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Delete a task
// @route   DELETE /api/tasks/:id
// @access  Private/Admin
const deleteTask = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);

    if (task) {
      await task.deleteOne();
      res.json({ message: 'Task removed' });
    } else {
      res.status(404).json({ message: 'Task not found' });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get batch tracker data
// @route   GET /api/tasks/tracker/:batchId
// @access  Private/Admin
const getBatchTrackerData = async (req, res) => {
  try {
    const { batchId } = req.params;
    
    // First, find all approved enrollments for this batch
    const Enrollment = require('../models/Enrollment');
    const enrollments = await Enrollment.find({ batchId, status: 'approved' }).populate('studentId', 'name rollNumber email');
    
    // Extract the populated student objects
    const students = enrollments.map(e => e.studentId).filter(s => s !== null);
    const studentIds = students.map(s => s._id);
    
    // Get Tasks
    const tasks = await Task.find({ batchId }).sort({ dueDate: 1 });
    const submissions = await Submission.find({
      taskId: { $in: tasks.map(t => t._id) },
      studentId: { $in: studentIds }
    });
    
    // Get LeetCode problems
    const Leetcode = require('../models/Leetcode');
    const LeetcodeSubmission = require('../models/LeetcodeSubmission');
    
    const leetcodeProblems = await Leetcode.find({ batchId }).sort({ deadline: 1 });
    const leetcodeSubmissions = await LeetcodeSubmission.find({
      problemId: { $in: leetcodeProblems.map(p => p._id) },
      studentId: { $in: studentIds }
    });
    
    res.json({ students, tasks, submissions, leetcodeProblems, leetcodeSubmissions });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Toggle task submission
// @route   POST /api/tasks/tracker/toggle
// @access  Private/Admin
const toggleTaskSubmission = async (req, res) => {
  try {
    const { taskId, studentId, completed } = req.body;
    
    if (completed) {
      const existing = await Submission.findOne({ taskId, studentId });
      if (!existing) {
        await Submission.create({
          taskId,
          studentId,
          submissionType: 'text',
          textContent: 'Marked completed by Admin',
          status: 'graded'
        });
      }
    } else {
      await Submission.findOneAndDelete({ taskId, studentId });
    }
    
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  createTask,
  getTasks,
  getTaskById,
  updateTask,
  deleteTask,
  getBatchTrackerData,
  toggleTaskSubmission
};
