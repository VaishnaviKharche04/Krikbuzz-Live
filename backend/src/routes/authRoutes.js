const express = require('express');
const { signup, login, me, profile } = require('../controllers/authController');
const { requireAuth } = require('../middleware/auth');
const { authRateLimiter } = require('../middleware/rateLimit');

const router = express.Router();

router.post('/signup', authRateLimiter, signup);
router.post('/login', authRateLimiter, login);
router.get('/me', requireAuth, me);
router.get('/profile', requireAuth, profile);

module.exports = router;
