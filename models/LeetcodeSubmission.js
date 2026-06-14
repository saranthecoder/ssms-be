const mongoose = require('mongoose');

const leetcodeSubmissionSchema = new mongoose.Schema({
  problemId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Leetcode',
    required: true
  },
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  solutionLink: {
    type: String,
    required: true
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('LeetcodeSubmission', leetcodeSubmissionSchema);
