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
    origin: (origin, callback) => callback(null, true),
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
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
  origin: (origin, callback) => callback(null, true),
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
const publicRoutes = require('./routes/publicRoutes');
const mockDriveRoutes = require('./routes/mockDriveRoutes');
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
app.use('/api/public', publicRoutes);
app.use('/api/mock-drives', mockDriveRoutes);

// Make uploads folder publicly accessible
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Root route
app.get('/', (req, res) => {
  res.send('LMS API is running');
});

let PORT = process.env.PORT || 5000;
if (process.env.RENDER === 'true') {
  // Render's dashboard config defaults/expects port 5000 if auto-detected from 'PORT || 5000',
  // but Render still injects PORT=10000 into the env variables. Force port 5000 to match routing.
  PORT = 5000;
}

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

        // The user will need to manually check-in again for the new day
      }

      // Compute final status for the past day
      if (record.isLeave) {
        record.status = 'Leave';
      } else if (record.sessionDurationSeconds >= 28800 && record.sessionDurationSeconds <= 36000) {
        record.status = 'Present'; // 8 to 10 hours
      } else if (record.sessionDurationSeconds > 36000) {
        record.status = 'Invalid'; // Over 10 hours
      } else {
        record.status = 'Absent'; // Less than 8 hours
      }

      await record.save();
    }
  } catch (error) {
    console.error('Error running cron job for Attendance reset:', error);
  }
});

// Auto Check-Out Cron Job - runs every minute
cron.schedule('* * * * *', async () => {
  try {
    const Attendance = require('./models/Attendance');
    const Enrollment = require('./models/Enrollment');
    const Batch = require('./models/Batch');

    const now = new Date();
    const istTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const hours = String(istTime.getHours()).padStart(2, '0');
    const minutes = String(istTime.getMinutes()).padStart(2, '0');
    const currentTimeStr = `${hours}:${minutes}`;

    // Find all active attendance records
    const activeRecords = await Attendance.find({ isActive: true });

    for (const record of activeRecords) {
      // Find the student's active batches
      const enrollments = await Enrollment.find({ studentId: record.studentId, status: 'approved' }).populate('batchId');
      const activeBatches = enrollments.map(e => e.batchId).filter(b => b.status === 'Active');

      if (activeBatches.length > 0) {
        let shouldCheckout = false;

        // If ALL active batches with restrictions have passed their checkOutTime, we should check them out
        // Or if there's only one batch and it has a checkout time that passed
        // We'll check them out if NONE of their batches currently allow checkin/active session
        let isAnyBatchAllowing = false;

        for (const batch of activeBatches) {
          if (batch.checkInTime && batch.checkOutTime) {
            if (currentTimeStr >= batch.checkInTime && currentTimeStr < batch.checkOutTime) {
              isAnyBatchAllowing = true;
              break;
            }
          } else {
            // Batch has no restrictions, so always allowed
            isAnyBatchAllowing = true;
            break;
          }
        }

        if (!isAnyBatchAllowing) {
          shouldCheckout = true;
        }

        if (shouldCheckout) {
          // Check them out
          const durationMs = now.getTime() - new Date(record.lastCheckInTime).getTime();
          record.sessionDurationSeconds += Math.floor(durationMs / 1000);
          record.checkOutTime = now;
          record.isActive = false;
          await record.save();
          console.log(`Auto checked out student ${record.studentId} as their batch time ended.`);
        }
      }
    }
  } catch (error) {
    console.error('Error running auto-checkout cron job:', error);
  }
});

// Leetcode Deadline Cron Job - runs every hour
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
