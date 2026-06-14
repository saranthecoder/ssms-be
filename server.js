const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');
const cookieParser = require('cookie-parser');
const connectDB = require('./config/db');

// Load env vars
dotenv.config();

// Connect to database
connectDB();

const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);

// Socket.io setup
const io = new Server(server, {
  cors: {
    origin: ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:5174', 'http://127.0.0.1:5174'],
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    credentials: true,
  }
});

// Import socket handlers
require('./sockets/socketHandlers')(io);

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(cors({
  origin: ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:5174', 'http://127.0.0.1:5174'],
  credentials: true,
}));

// Route files
const authRoutes = require('./routes/authRoutes');
const batchRoutes = require('./routes/batchRoutes');
const enrollmentRoutes = require('./routes/enrollmentRoutes');
const taskRoutes = require('./routes/taskRoutes');
const submissionRoutes = require('./routes/submissionRoutes');
const gradeRoutes = require('./routes/gradeRoutes');
const analyticsRoutes = require('./routes/analyticsRoutes');
const attendanceRoutes = require('./routes/attendanceRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const quizRoutes = require('./routes/quizRoutes');
const chatRoutes = require('./routes/chatRoutes');
const leetcodeRoutes = require('./routes/leetcodeRoutes');
const leaveRoutes = require('./routes/leaveRoutes');
const path = require('path');

app.use('/api/auth', authRoutes);
app.use('/api/batches', batchRoutes);
app.use('/api/enrollments', enrollmentRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/submissions', submissionRoutes);
app.use('/api/grades', gradeRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/quizzes', quizRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/leetcode', leetcodeRoutes);
app.use('/api/leaves', leaveRoutes);

// Make uploads folder publicly accessible
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Root route
app.get('/', (req, res) => {
  res.send('LMS API is running');
});

const PORT = process.env.PORT || 5000;

// Setup node-cron for LeetCode streak logic
const cron = require('node-cron');
const Leetcode = require('./models/Leetcode');
const LeetcodeSubmission = require('./models/LeetcodeSubmission');
const Enrollment = require('./models/Enrollment');
const User = require('./models/User');
const Attendance = require('./models/Attendance');

// Run every day at exactly 12:00 AM (midnight) for Attendance reset
cron.schedule('0 0 * * *', async () => {
  try {
    const now = new Date();
    const todayStr = new Date(now.getTime() - (now.getTimezoneOffset() * 60000)).toISOString().split('T')[0];

    // Find all 'In Progress' records from before today
    const activeRecords = await Attendance.find({ 
      status: 'In Progress',
      dateStr: { $lt: todayStr }
    });

    for (const record of activeRecords) {
      if (record.isActive) {
        // Since cron runs exactly at midnight, use 'now' as the cutoff
        const durationMs = now.getTime() - new Date(record.lastCheckInTime).getTime();
        record.sessionDurationSeconds += Math.floor(durationMs / 1000);
        record.checkOutTime = now;
        record.isActive = false;

        // Auto check-in for the new day
        await Attendance.create({
          studentId: record.studentId,
          dateStr: todayStr,
          checkInTime: now,
          lastCheckInTime: now,
          isActive: true
        });
      }

      // Compute final status for the past day
      if (record.isLeave) {
        record.status = 'Leave';
      } else if (record.sessionDurationSeconds >= 36000 && record.sessionDurationSeconds <= 43200) {
        record.status = 'Present'; // 10 to 12 hours
      } else if (record.sessionDurationSeconds > 43200) {
        record.status = 'Invalid'; // Over 12 hours
      } else {
        record.status = 'Absent'; // Less than 10 hours
      }

      await record.save();
    }
  } catch (error) {
    console.error('Error running cron job for Attendance reset:', error);
  }
});

// Run every hour at minute 0
cron.schedule('0 * * * *', async () => {
  try {
    const expiredProblems = await Leetcode.find({
      deadline: { $lt: new Date() },
      processed: false
    });

    for (const problem of expiredProblems) {
      const enrollments = await Enrollment.find({ batchId: problem.batchId, status: 'approved' });
      for (const enrollment of enrollments) {
        const studentId = enrollment.studentId;
        const submission = await LeetcodeSubmission.findOne({
          problemId: problem._id,
          studentId: studentId
        });

        // If no submission, reset streak
        if (!submission) {
          await User.findByIdAndUpdate(studentId, { leetcodeStreak: 0 });
        }
      }
      problem.processed = true;
      await problem.save();
    }
  } catch (error) {
    console.error('Error running cron job for LeetCode streaks:', error);
  }
});

server.listen(PORT, () => {
  console.log(`Server running in ${process.env.NODE_ENV} mode on port ${PORT}`);
});
