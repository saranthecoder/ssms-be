const mongoose = require('mongoose');
const dotenv = require('dotenv');

dotenv.config({ path: 'C:/Users/saran/OneDrive/Desktop/LMS/backend/.env' });

const attendanceSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  dateStr: { type: String, required: true },
  checkInTime: { type: Date, required: true },
  lastCheckInTime: { type: Date, required: true },
  checkOutTime: { type: Date },
  sessionDurationSeconds: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
  status: { type: String, enum: ['Present', 'Absent', 'Partial', 'Invalid'], default: 'Partial' }
}, { timestamps: true });

const Attendance = mongoose.models.Attendance || mongoose.model('Attendance', attendanceSchema);

async function run() {
  await mongoose.connect(process.env.MONGO_URI);
  const logs = await Attendance.find({}).populate('studentId', 'name').sort({ createdAt: -1 }).limit(10);
  console.log(JSON.stringify(logs, null, 2));
  process.exit();
}

run();
