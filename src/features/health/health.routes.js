const express = require('express');
const router = express.Router();
const { getHealth } = require('./health.controller');

// Health check endpoints
router.get('/health', getHealth);
router.get('/api/health', getHealth);

module.exports = router;
