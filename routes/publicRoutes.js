const express = require('express');
const router = express.Router();
const { verifyStudent } = require('../controllers/publicController');

router.get('/verify/:email', verifyStudent);

module.exports = router;
