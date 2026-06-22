const Quiz = require('../models/Quiz');
const QuizAttempt = require('../models/QuizAttempt');
const xlsx = require('xlsx');

// @desc    Get all quizzes
// @route   GET /api/quizzes
// @access  Private
const getQuizzes = async (req, res) => {
  try {
    let query = {};
    if (req.user.role === 'student') {
      // Students can only see published quizzes for their batch
      // Wait, students don't need to fetch quizzes to join a live game via PIN, 
      // but maybe later they want to see completed quizzes
      query = { status: { $in: ['published', 'completed'] } };
    }
    const quizzes = await Quiz.find(query).populate('batchId', 'batchName').sort('-createdAt');
    res.json(quizzes);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get quiz by ID
// @route   GET /api/quizzes/:id
// @access  Private
const getQuizById = async (req, res) => {
  try {
    const quiz = await Quiz.findById(req.params.id).populate('batchId', 'batchName');
    if (!quiz) return res.status(404).json({ message: 'Quiz not found' });
    res.json(quiz);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Create a quiz
// @route   POST /api/quizzes
// @access  Private/Admin
const createQuiz = async (req, res) => {
  try {
    const { title, batchId, questions, status } = req.body;
    
    const quiz = new Quiz({
      title,
      batchId,
      questions,
      status: status || 'draft',
      createdBy: req.user._id
    });

    const createdQuiz = await quiz.save();
    res.status(201).json(createdQuiz);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Update a quiz
// @route   PUT /api/quizzes/:id
// @access  Private/Admin
const updateQuiz = async (req, res) => {
  try {
    const quiz = await Quiz.findById(req.params.id);
    
    if (!quiz) return res.status(404).json({ message: 'Quiz not found' });

    quiz.title = req.body.title || quiz.title;
    quiz.batchId = req.body.batchId || quiz.batchId;
    quiz.questions = req.body.questions || quiz.questions;
    quiz.status = req.body.status || quiz.status;

    const updatedQuiz = await quiz.save();
    res.json(updatedQuiz);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Delete a quiz
// @route   DELETE /api/quizzes/:id
// @access  Private/Admin
const deleteQuiz = async (req, res) => {
  try {
    const quiz = await Quiz.findById(req.params.id);
    if (!quiz) return res.status(404).json({ message: 'Quiz not found' });

    // Delete associated score/attempts records
    await QuizAttempt.deleteMany({ quizId: req.params.id });
    
    await quiz.deleteOne();
    res.json({ message: 'Quiz removed' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Submit a quiz and calculate score
// @route   POST /api/quizzes/:id/submit
// @access  Private (Student)
const submitQuiz = async (req, res) => {
  try {
    const { answers } = req.body; // answers: { [questionId]: selectedOptionIndex }
    const quizId = req.params.id;
    const studentId = req.user._id;

    const quiz = await Quiz.findById(quizId);
    if (!quiz) return res.status(404).json({ message: 'Quiz not found' });

    if (quiz.status !== 'published') {
      return res.status(400).json({ message: 'Quiz is not available' });
    }

    // Check if already attempted
    const existingAttempt = await QuizAttempt.findOne({ quizId, studentId });
    if (existingAttempt) {
      return res.status(400).json({ message: 'You have already attempted this quiz' });
    }

    let score = 0;
    quiz.questions.forEach(q => {
      const qId = q._id.toString();
      if (answers[qId] === q.correctOption) {
        score += 1;
      }
    });

    const attempt = new QuizAttempt({
      quizId,
      studentId,
      score
    });

    await attempt.save();

    res.status(201).json({ attempt, totalQuestions: quiz.questions.length });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Download Excel template for questions
// @route   GET /api/quizzes/template-excel
// @access  Private/Admin
const downloadExcelTemplate = async (req, res) => {
  try {
    const ws_data = [
      ['Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Correct Answer', 'Marks', 'Time'],
      ['What is 2+2?', 2, 3, 4, 5, 'C', 1, 20],
      ['What is 5*2?', 5, 10, 15, 20, 'B', 1, 20],
      ['Stack follows?', 'FIFO', 'LIFO', 'Random', 'None', 'B', 1, 20]
    ];
    
    const ws = xlsx.utils.aoa_to_sheet(ws_data);
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, ws, "QuestionsTemplate");
    
    const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
    
    res.setHeader('Content-Disposition', 'attachment; filename="Quiz_Template.xlsx"');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buffer);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Upload Excel to add questions
// @route   POST /api/quizzes/:id/upload-excel
// @access  Private/Admin
const uploadExcelQuestions = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'No file uploaded' });

    const quiz = await Quiz.findById(req.params.id);
    if (!quiz) return res.status(404).json({ message: 'Quiz not found' });

    const wb = xlsx.read(req.file.buffer, { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const data = xlsx.utils.sheet_to_json(ws);

    if (data.length === 0) return res.status(400).json({ message: 'Excel file is empty' });

    const newQuestions = data.map((row) => {
      let correctOption = 0;
      const ans = String(row['Correct Answer'] || '').toUpperCase().trim();
      if (ans === 'A') correctOption = 0;
      else if (ans === 'B') correctOption = 1;
      else if (ans === 'C') correctOption = 2;
      else if (ans === 'D') correctOption = 3;

      return {
        text: row['Question'] || 'Untitled Question',
        options: [
          row['Option A'] !== undefined ? String(row['Option A']) : 'Option 1',
          row['Option B'] !== undefined ? String(row['Option B']) : 'Option 2',
          row['Option C'] !== undefined ? String(row['Option C']) : 'Option 3',
          row['Option D'] !== undefined ? String(row['Option D']) : 'Option 4'
        ],
        correctOption: correctOption,
        timeLimit: parseInt(row['Time']) || 20
      };
    });

    quiz.questions.push(...newQuestions);
    await quiz.save();

    res.status(200).json({ message: 'Questions imported successfully', quiz });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Parse Excel to return questions without saving
// @route   POST /api/quizzes/parse-excel
// @access  Private/Admin
const parseExcelQuestions = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'No file uploaded' });

    const wb = xlsx.read(req.file.buffer, { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const data = xlsx.utils.sheet_to_json(ws);

    if (data.length === 0) return res.status(400).json({ message: 'Excel file is empty' });

    const newQuestions = data.map((row) => {
      let correctOption = 0;
      const ans = String(row['Correct Answer'] || '').toUpperCase().trim();
      if (ans === 'A') correctOption = 0;
      else if (ans === 'B') correctOption = 1;
      else if (ans === 'C') correctOption = 2;
      else if (ans === 'D') correctOption = 3;

      return {
        text: row['Question'] || 'Untitled Question',
        options: [
          row['Option A'] !== undefined ? String(row['Option A']) : 'Option 1',
          row['Option B'] !== undefined ? String(row['Option B']) : 'Option 2',
          row['Option C'] !== undefined ? String(row['Option C']) : 'Option 3',
          row['Option D'] !== undefined ? String(row['Option D']) : 'Option 4'
        ],
        correctOption: correctOption,
        timeLimit: parseInt(row['Time']) || 20
      };
    });

    res.status(200).json({ message: 'Questions parsed successfully', questions: newQuestions });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get all attempts for a quiz (Admin Leaderboard)
// @route   GET /api/quizzes/:id/attempts
// @access  Private/Admin
const getQuizAttempts = async (req, res) => {
  try {
    const attempts = await QuizAttempt.find({ quizId: req.params.id })
      .populate('studentId', 'name rollNumber')
      .sort('-score');
    res.json(attempts);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get student's quiz attempts
// @route   GET /api/quizzes/student-attempts
// @access  Private (Student)
const getStudentAttempts = async (req, res) => {
  try {
    const attempts = await QuizAttempt.find({ studentId: req.user._id })
      .populate('quizId', 'title')
      .sort('-createdAt');
    res.json(attempts);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Save live quiz attempt
// @route   POST /api/quizzes/:id/attempts
// @access  Private
const saveLiveQuizAttempt = async (req, res) => {
  try {
    const { score } = req.body;
    const quizId = req.params.id;
    const studentId = req.user._id;

    // Check if already attempted
    let attempt = await QuizAttempt.findOne({ quizId, studentId });
    if (attempt) {
      if (score > attempt.score) {
        attempt.score = score;
        await attempt.save();
      }
      return res.status(200).json(attempt);
    }

    attempt = new QuizAttempt({
      quizId,
      studentId,
      score
    });

    await attempt.save();
    res.status(201).json(attempt);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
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
};
