const express = require('express');
const { adminOverview } = require('../controllers/matchController');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/overview', requireAuth, requireRole('admin'), adminOverview);

module.exports = router;
