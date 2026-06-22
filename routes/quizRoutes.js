const express = require('express');
const router = express.Router();
const multer = require('multer');

// Configure multer for memory storage
const upload = multer({ storage: multer.memoryStorage() });

const { 
  getQuizzes, 
  getQuizById, 
  createQuiz, 
  updateQuiz, 
  deleteQuiz,
  submitQuiz,
  downloadExcelTemplate,
  uploadExcelQuestions,
  parseExcelQuestions,
  getQuizAttempts,
  getStudentAttempts,
  saveLiveQuizAttempt
} = require('../controllers/quizController');
const { protect, admin } = require('../middleware/authMiddleware');

// Get Excel Template
router.get('/template-excel', protect, admin, downloadExcelTemplate);

// Parse Excel Questions (no quiz saving)
router.post('/parse-excel', protect, admin, upload.single('file'), parseExcelQuestions);

// Get student's past attempts
router.get('/student-attempts', protect, getStudentAttempts);

router.route('/')
  .get(protect, getQuizzes)
  .post(protect, admin, createQuiz);

router.route('/:id')
  .get(protect, getQuizById)
  .put(protect, admin, updateQuiz)
  .delete(protect, admin, deleteQuiz);

// Upload questions via Excel
router.post('/:id/upload-excel', protect, admin, upload.single('file'), uploadExcelQuestions);

// Attempt Routes
router.post('/:id/submit', protect, submitQuiz); // Student submits quiz

router.route('/:id/attempts')
  .get(protect, admin, getQuizAttempts) // Admin gets attempts for a quiz
  .post(protect, saveLiveQuizAttempt);   // Student saves live quiz score

module.exports = router;
