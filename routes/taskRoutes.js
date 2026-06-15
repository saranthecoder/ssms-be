const express = require('express');
const router = express.Router();
const {
  createTask,
  getTasks,
  getTaskById,
  updateTask,
  deleteTask,
  getBatchTrackerData,
  toggleTaskSubmission
} = require('../controllers/taskController');
const { protect, admin } = require('../middleware/authMiddleware');

router.route('/tracker/toggle')
  .post(protect, admin, toggleTaskSubmission);

router.route('/tracker/:batchId')
  .get(protect, admin, getBatchTrackerData);

router.route('/')
  .get(protect, getTasks)
  .post(protect, admin, createTask);

router.route('/:id')
  .get(protect, getTaskById)
  .put(protect, admin, updateTask)
  .delete(protect, admin, deleteTask);

module.exports = router;
