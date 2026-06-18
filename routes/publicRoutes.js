const express = require('express');
const router = express.Router();
const { verifyStudent, getMonitorDashboardData } = require('../controllers/publicController');

router.get('/verify/:rollNumber', verifyStudent);
router.get('/monitor', getMonitorDashboardData);

module.exports = router;
