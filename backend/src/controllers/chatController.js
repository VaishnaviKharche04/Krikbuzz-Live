const Match = require('../models/Match');
const ChatMessage = require('../models/ChatMessage');
const { moderateChatMessage } = require('../services/geminiService');
const { wsHub } = require('../websocket/wsHub');
const { normalizeMatchId, isValidMatchId, cleanText, HttpError } = require('../utils/sanitize');

async function getChatMessages(req, res, next) {
  try {
    const matchId = normalizeMatchId(req.params.id);
    if (!isValidMatchId(matchId)) {
      throw new HttpError(400, 'Invalid match ID.');
    }

    const match = await Match.findOne({ matchId }).select('matchId').lean();
    if (!match) {
      throw new HttpError(404, `Match "${matchId}" not found.`);
    }

    const messages = await ChatMessage.find({ matchId })
      .sort({ createdAt: -1 })
      .limit(60)
      .lean();

    messages.reverse();
    return res.status(200).json({
      messages: messages.map((m) => ({
        id: m._id.toString(),
        matchId: m.matchId,
        userId: m.userId.toString(),
        userName: m.userName,
        userRole: m.userRole,
        text: m.text,
        createdAt: m.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
}

async function postChatMessage(req, res, next) {
  try {
    const matchId = normalizeMatchId(req.params.id);
    if (!isValidMatchId(matchId)) {
      throw new HttpError(400, 'Invalid match ID.');
    }

    const match = await Match.findOne({ matchId }).select('matchId').lean();
    if (!match) {
      throw new HttpError(404, `Match "${matchId}" not found.`);
    }

    const rawText = req.body?.text;
    if (typeof rawText !== 'string') {
      throw new HttpError(400, 'Message text is required.');
    }

    const trimmedRaw = rawText.trim();
    if (!trimmedRaw) {
      throw new HttpError(400, 'Message cannot be empty.');
    }
    if (trimmedRaw.length > 300) {
      throw new HttpError(400, 'Message must be 300 characters or fewer.');
    }

    const text = cleanText(trimmedRaw, 300);
    if (!text) {
      throw new HttpError(400, 'Message cannot be empty.');
    }

    // Fail-safe AI moderation:
    // - Abusive / unsafe message -> HTTP 422
    // - Provider failure / missing key -> HTTP 503 (never silently allow!)
    let moderation;
    try {
      moderation = await moderateChatMessage(text);
    } catch (err) {
      if (err.serviceUnavailable) {
        return res.status(503).json({
          error: err.message || 'Chat moderation service is unavailable. Please try again later.',
        });
      }
      return res.status(503).json({
        error: 'Chat moderation service failed safely. Please try again later.',
      });
    }

    if (!moderation.allowed) {
      return res.status(422).json({
        error: 'Message blocked by AI moderation.',
        reason: moderation.reason || 'Content violates community guidelines.',
      });
    }

    const doc = await ChatMessage.create({
      matchId,
      userId: req.user._id,
      userName: req.user.name,
      userRole: req.user.role,
      text,
      moderationSource: moderation.source || 'gemini',
      createdAt: new Date(),
    });

    const safeMessage = {
      id: doc._id.toString(),
      matchId: doc.matchId,
      userId: doc.userId.toString(),
      userName: doc.userName,
      userRole: doc.userRole,
      text: doc.text,
      createdAt: doc.createdAt,
    };

    wsHub.broadcastEvent(matchId, {
      type: 'chat',
      matchId,
      message: safeMessage,
    });

    return res.status(201).json({ message: safeMessage });
  } catch (err) {
    next(err);
  }
}

module.exports = { getChatMessages, postChatMessage };
