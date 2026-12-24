const express = require('express');
const {
  listMatches,
  getMatchById,
  getMatchBalls,
  simulateMatch,
  createMatch,
} = require('../controllers/matchController');
const {
  submitPrediction,
  getMyPredictions,
  getLeaderboard,
} = require('../controllers/predictionController');
const { getChatMessages, postChatMessage } = require('../controllers/chatController');
const { askTheMatch } = require('../controllers/aiController');
const { requireAuth, requireRole } = require('../middleware/auth');
const { chatRateLimitMiddleware } = require('../middleware/rateLimit');

const router = express.Router();

router.get('/', listMatches);
router.post('/', requireAuth, requireRole('admin'), createMatch);
router.get('/:id', getMatchById);
router.get('/:id/balls', getMatchBalls);

// Predictions & Leaderboard
router.post('/:id/predictions', requireAuth, requireRole('fan'), submitPrediction);
router.get('/:id/predictions/me', requireAuth, getMyPredictions);
router.get('/:id/leaderboard', getLeaderboard);

// Real-time Fan Chat (rate limited + AI moderated)
router.get('/:id/chat', getChatMessages);
router.post('/:id/chat', requireAuth, chatRateLimitMiddleware, postChatMessage);

// AI Ask the Match (grounded in stored MongoDB match data)
router.post('/:id/ask', askTheMatch);

// Admin-only simulation control
router.post('/:id/simulate', requireAuth, requireRole('admin'), simulateMatch);

module.exports = router;
