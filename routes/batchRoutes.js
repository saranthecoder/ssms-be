const express = require('express');
const router = express.Router();
const {
  createBatch,
  getBatches,
  getBatchById,
  updateBatch,
  deleteBatch,
  getBatchReport
} = require('../controllers/batchController');
const { protect, admin } = require('../middleware/authMiddleware');

router.route('/')
  .get(protect, getBatches)
  .post(protect, admin, createBatch);

router.route('/:id')
  .get(protect, getBatchById)
  .put(protect, admin, updateBatch)
  .delete(protect, admin, deleteBatch);

router.route('/:id/report')
  .get(protect, admin, getBatchReport);

module.exports = router;
