const mongoose = require('mongoose');

const mockDriveScoreSchema = new mongoose.Schema({
  mockDriveId: {
    type: mongoose.Schema.ObjectId,
    ref: 'MockDrive',
    required: true
  },
  studentId: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
    required: true
  },
  mcq: {
    type: Number,
    default: 0
  },
  coding: {
    type: Number,
    default: 0
  },
  techHr: {
    type: Number,
    default: 0
  },
  hr: {
    type: Number,
    default: 0
  },
  totalMarks: {
    type: Number,
    default: 0
  },
  percentage: {
    type: Number,
    default: 0
  },
  grade: {
    type: String,
    default: 'Fail'
  },
  attended: {
    type: Boolean,
    default: false
  }
}, {
  timestamps: true
});

// Prevent duplicate score entries for a student in a single mock drive
mockDriveScoreSchema.index({ mockDriveId: 1, studentId: 1 }, { unique: true });

module.exports = mongoose.model('MockDriveScore', mockDriveScoreSchema);
