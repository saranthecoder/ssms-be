const MockDrive = require('../models/MockDrive');
const MockDriveScore = require('../models/MockDriveScore');
const Enrollment = require('../models/Enrollment');
const User = require('../models/User');
const xlsx = require('xlsx');

// Helper to parse row fields case-insensitively and flexibly
const parseExcelRow = (row) => {
  let studentName = '';
  let studentEmail = '';
  let mcq = 0;
  let coding = 0;
  let techHr = 0;
  let hr = 0;
  let totalMarks = 0;
  let percentage = 0;
  let grade = 'Fail';

  Object.keys(row).forEach(key => {
    const k = key.toLowerCase().trim();
    const value = row[key];

    if (k.includes('email')) {
      studentEmail = String(value).trim();
    } else if (k.includes('name')) {
      studentName = String(value).trim();
    } else if (k.includes('mcq')) {
      mcq = Number(value) || 0;
    } else if (k.includes('coding')) {
      coding = Number(value) || 0;
    } else if (k.includes('tech hr') || k.includes('techhr') || k.includes('technical')) {
      techHr = Number(value) || 0;
    } else if (k.includes('hr') && !k.includes('tech')) {
      hr = Number(value) || 0;
    } else if (k.includes('total')) {
      totalMarks = Number(value) || 0;
    } else if (k.includes('percent')) {
      percentage = Number(value) || 0;
    } else if (k.includes('grade')) {
      grade = String(value).trim();
    }
  });

  return { studentName, studentEmail, mcq, coding, techHr, hr, totalMarks, percentage, grade };
};

// @desc    Parse uploaded Excel sheet and match students in the batch
// @route   POST /api/mock-drives/parse-excel
// @access  Private/Admin
const parseMockDriveExcel = async (req, res) => {
  try {
    const { batchId } = req.body;
    if (!batchId) return res.status(400).json({ message: 'Batch ID is required' });
    if (!req.file) return res.status(400).json({ message: 'No file uploaded' });

    // 1. Fetch all enrolled students in the batch
    const enrollments = await Enrollment.find({ batchId, status: 'approved' }).populate('studentId', 'name email rollNumber');
    const students = enrollments.map(e => e.studentId).filter(s => s !== null);

    // 2. Read spreadsheet
    const wb = xlsx.read(req.file.buffer, { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rawData = xlsx.utils.sheet_to_json(ws);

    if (rawData.length === 0) return res.status(400).json({ message: 'Excel file is empty' });

    // 3. Process rows and try matching automatically
    const parsedRows = [];
    const matchedStudentIds = new Set();

    rawData.forEach((row, index) => {
      const parsedData = parseExcelRow(row);
      if (!parsedData.studentEmail && !parsedData.studentName) return; // skip junk rows

      let matchedStudent = null;
      const normalizedEmail = parsedData.studentEmail.toLowerCase();
      const rollPrefix = normalizedEmail.split('@')[0].trim();

      // Attempt matching:
      // a. Match by exact email
      matchedStudent = students.find(s => s.email.toLowerCase() === normalizedEmail);

      // b. Match by roll number prefix
      if (!matchedStudent && rollPrefix) {
        matchedStudent = students.find(s => s.rollNumber && s.rollNumber.toLowerCase() === rollPrefix);
      }

      // c. Match by studentName
      if (!matchedStudent && parsedData.studentName) {
        matchedStudent = students.find(s => s.name.toLowerCase() === parsedData.studentName.toLowerCase());
      }

      if (matchedStudent) {
        matchedStudentIds.add(matchedStudent._id.toString());
      }

      parsedRows.push({
        id: index,
        rowData: parsedData,
        matchedStudent: matchedStudent ? {
          _id: matchedStudent._id,
          name: matchedStudent.name,
          email: matchedStudent.email,
          rollNumber: matchedStudent.rollNumber
        } : null
      });
    });

    // Find students in the database batch who were NOT matched automatically
    const unmatchedStudents = students.filter(s => !matchedStudentIds.has(s._id.toString())).map(s => ({
      _id: s._id,
      name: s.name,
      email: s.email,
      rollNumber: s.rollNumber
    }));

    res.json({
      message: 'Excel parsed successfully',
      rows: parsedRows,
      unmatchedStudents
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Confirm and save mock drive scores (auto-grading unmatched students to 0)
// @route   POST /api/mock-drives
// @access  Private/Admin
const saveMockDrive = async (req, res) => {
  try {
    const { title, batchId, maxMarks = 749, scores } = req.body;
    if (!title) return res.status(400).json({ message: 'Title is required' });
    if (!batchId) return res.status(400).json({ message: 'Batch ID is required' });
    if (!scores || !Array.isArray(scores)) return res.status(400).json({ message: 'Scores list is required' });

    // 1. Create Mock Drive entry
    const mockDrive = await MockDrive.create({
      title,
      batchId,
      maxMarks,
      createdBy: req.user._id
    });

    // 2. Fetch all approved students in the batch
    const enrollments = await Enrollment.find({ batchId, status: 'approved' });
    const batchStudentIds = enrollments.map(e => e.studentId.toString());

    // 3. Map student scores
    const savedScores = [];
    const matchedStudentIds = new Set();

    // First, save students present in the uploaded sheet
    for (const item of scores) {
      if (item.studentId) {
        const studentIdStr = item.studentId.toString();
        matchedStudentIds.add(studentIdStr);

        const scoreRecord = await MockDriveScore.create({
          mockDriveId: mockDrive._id,
          studentId: item.studentId,
          mcq: item.rowData.mcq,
          coding: item.rowData.coding,
          techHr: item.rowData.techHr,
          hr: item.rowData.hr,
          totalMarks: item.rowData.totalMarks,
          percentage: item.rowData.percentage,
          grade: item.rowData.grade,
          attended: true
        });
        savedScores.push(scoreRecord);
      }
    }

    // Second, grade any absent students (not matched in the sheet) to 0 marks
    for (const studentId of batchStudentIds) {
      if (!matchedStudentIds.has(studentId)) {
        const scoreRecord = await MockDriveScore.create({
          mockDriveId: mockDrive._id,
          studentId: studentId,
          mcq: 0,
          coding: 0,
          techHr: 0,
          hr: 0,
          totalMarks: 0,
          percentage: 0,
          grade: 'Fail',
          attended: false // absent
        });
        savedScores.push(scoreRecord);
      }
    }

    res.status(201).json({
      message: 'Mock drive and score reports saved successfully',
      mockDrive,
      totalStudentsGraded: savedScores.length
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get all mock drives for a batch
// @route   GET /api/mock-drives/batch/:batchId
// @access  Private
const getMockDrivesByBatch = async (req, res) => {
  try {
    const mockDrives = await MockDrive.find({ batchId: req.params.batchId })
      .populate('createdBy', 'name')
      .sort('-date');
    res.json(mockDrives);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get student's mock drive scores
// @route   GET /api/mock-drives/student/:studentId
// @access  Private
const getStudentMockDriveScores = async (req, res) => {
  try {
    const studentId = req.params.studentId;
    if (req.user.role === 'student' && req.user._id.toString() !== studentId) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    const scores = await MockDriveScore.find({ studentId })
      .populate('mockDriveId', 'title maxMarks date')
      .sort('-createdAt');
      
    res.json(scores);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Delete mock drive and its score reports
// @route   DELETE /api/mock-drives/:id
// @access  Private/Admin
const deleteMockDrive = async (req, res) => {
  try {
    const mockDrive = await MockDrive.findById(req.params.id);
    if (!mockDrive) return res.status(404).json({ message: 'Mock drive not found' });

    // Remove score records
    await MockDriveScore.deleteMany({ mockDriveId: req.params.id });
    
    // Remove the mock drive itself
    await mockDrive.deleteOne();

    res.json({ message: 'Mock drive and score reports deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Manually update score for a student
// @route   PUT /api/mock-drives/:id/score
// @access  Private/Admin
const updateStudentScoreManually = async (req, res) => {
  try {
    const { studentId, mcq, coding, techHr, hr, totalMarks, percentage, grade, attended } = req.body;
    const mockDriveId = req.params.id;

    let scoreRecord = await MockDriveScore.findOne({ mockDriveId, studentId });
    if (!scoreRecord) {
      scoreRecord = new MockDriveScore({ mockDriveId, studentId });
    }

    scoreRecord.mcq = mcq !== undefined ? mcq : scoreRecord.mcq;
    scoreRecord.coding = coding !== undefined ? coding : scoreRecord.coding;
    scoreRecord.techHr = techHr !== undefined ? techHr : scoreRecord.techHr;
    scoreRecord.hr = hr !== undefined ? hr : scoreRecord.hr;
    scoreRecord.totalMarks = totalMarks !== undefined ? totalMarks : scoreRecord.totalMarks;
    scoreRecord.percentage = percentage !== undefined ? percentage : scoreRecord.percentage;
    scoreRecord.grade = grade !== undefined ? grade : scoreRecord.grade;
    scoreRecord.attended = attended !== undefined ? attended : scoreRecord.attended;

    await scoreRecord.save();
    res.json({ message: 'Score record updated successfully', scoreRecord });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get all scores for a mock drive (admin details)
// @route   GET /api/mock-drives/:id/scores
// @access  Private/Admin
const getMockDriveScores = async (req, res) => {
  try {
    const scores = await MockDriveScore.find({ mockDriveId: req.params.id })
      .populate('studentId', 'name email rollNumber')
      .sort('studentId');
    res.json(scores);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Update mock drive metadata (title, maxMarks, date)
// @route   PUT /api/mock-drives/:id
// @access  Private/Admin
const updateMockDrive = async (req, res) => {
  try {
    const { title, maxMarks, date } = req.body;
    const mockDrive = await MockDrive.findById(req.params.id);
    if (!mockDrive) return res.status(404).json({ message: 'Mock drive not found' });

    mockDrive.title = title !== undefined ? title : mockDrive.title;
    mockDrive.maxMarks = maxMarks !== undefined ? Number(maxMarks) : mockDrive.maxMarks;
    mockDrive.date = date !== undefined ? date : mockDrive.date;

    await mockDrive.save();
    res.json({ message: 'Mock drive updated successfully', mockDrive });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  parseMockDriveExcel,
  saveMockDrive,
  getMockDrivesByBatch,
  getStudentMockDriveScores,
  deleteMockDrive,
  updateStudentScoreManually,
  getMockDriveScores,
  updateMockDrive
};
