const express = require('express');
const router = express.Router();
const { getBatchMessages } = require('../controllers/chatController');
const { protect } = require('../middleware/authMiddleware');

router.route('/:batchId')
  .get(protect, getBatchMessages);

module.exports = router;
