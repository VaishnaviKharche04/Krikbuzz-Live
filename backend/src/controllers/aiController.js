const Match = require('../models/Match');
const { computeVerifiedMatchStats, analyzeQuestion } = require('../services/matchStatsService');
const { answerWithVerifiedData } = require('../services/geminiService');
const { normalizeMatchId, isValidMatchId, cleanText, HttpError } = require('../utils/sanitize');

async function askTheMatch(req, res, next) {
  try {
    const matchId = normalizeMatchId(req.params.id);
    if (!isValidMatchId(matchId)) {
      throw new HttpError(400, 'Invalid match ID.');
    }

    const match = await Match.findOne({ matchId }).lean();
    if (!match) {
      throw new HttpError(404, `Match "${matchId}" not found.`);
    }

    const rawQuestion = req.body?.question;
    if (typeof rawQuestion !== 'string' || !rawQuestion.trim()) {
      throw new HttpError(400, 'Please provide a non-empty question.');
    }
    if (rawQuestion.trim().length > 300) {
      throw new HttpError(400, 'Question must be 300 characters or fewer.');
    }

    const question = cleanText(rawQuestion, 300);
    const stats = await computeVerifiedMatchStats(match);
    const { supported, deterministicAnswer, focusedData } = analyzeQuestion(question, stats);

    const response = await answerWithVerifiedData({
      question,
      verifiedData: focusedData,
      deterministicAnswer,
      supported,
    });

    return res.status(200).json({
      answer: response.answer,
      source: response.source,
      supported,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { askTheMatch };
