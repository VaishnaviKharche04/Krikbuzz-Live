const Match = require('../models/Match');
const Ball = require('../models/Ball');
const User = require('../models/User');
const Prediction = require('../models/Prediction');
const ChatMessage = require('../models/ChatMessage');
const {
  buildScoreSummary,
  createEmptyInnings,
  calculateRequiredRunRate,
} = require('../utils/cricket');
const {
  normalizeMatchId,
  isValidMatchId,
  cleanText,
  HttpError,
} = require('../utils/sanitize');
const { simulator } = require('../simulator/cricketSimulator');
const { wsHub } = require('../websocket/wsHub');
const { getDBStatus } = require('../config/db');
const { isGeminiConfigured } = require('../services/geminiService');

const ALLOWED_OUTCOMES = new Set([
  'dot',
  '0',
  '1',
  '2',
  '3',
  '4',
  '6',
  'wide',
  'noball',
  'bye',
  'legbye',
  'wicket',
]);

async function listMatches(_req, res, next) {
  try {
    const matches = await Match.find().sort({ isDemo: -1, updatedAt: -1 }).lean();
    const statusOrder = { live: 0, upcoming: 1, completed: 2 };
    matches.sort((a, b) => {
      if (a.isDemo !== b.isDemo) return a.isDemo ? -1 : 1;
      const diff = (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9);
      if (diff !== 0) return diff;
      return new Date(b.updatedAt) - new Date(a.updatedAt);
    });

    return res.status(200).json({
      matches: matches.map(buildScoreSummary),
    });
  } catch (err) {
    next(err);
  }
}

async function getMatchById(req, res, next) {
  try {
    const matchId = normalizeMatchId(req.params.id);
    if (!isValidMatchId(matchId)) {
      throw new HttpError(400, 'Invalid match ID.');
    }

    const match = await Match.findOne({ matchId }).lean();
    if (!match) {
      throw new HttpError(404, `Match "${matchId}" not found.`);
    }

    const summary = buildScoreSummary(match);
    const inn1 = match.innings[0] || null;
    const inn2 = match.innings[1] || null;
    const target = inn2?.target || (match.currentInnings === 2 && inn1 ? inn1.runs + 1 : null);
    const requiredRunRate =
      match.currentInnings === 2 && target && inn2 && !inn2.completed
        ? calculateRequiredRunRate(target, inn2.runs, inn2.legalBalls, match.totalOvers)
        : null;

    return res.status(200).json({
      match: {
        ...summary,
        target,
        requiredRunRate,
        innings: match.innings,
        wsClients: wsHub.getConnectedStats().byMatch[matchId] || 0,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function getMatchBalls(req, res, next) {
  try {
    const matchId = normalizeMatchId(req.params.id);
    if (!isValidMatchId(matchId)) {
      throw new HttpError(400, 'Invalid match ID.');
    }

    const match = await Match.findOne({ matchId }).select('matchId lastSeq').lean();
    if (!match) {
      throw new HttpError(404, `Match "${matchId}" not found.`);
    }

    let since = 0;
    if (req.query.since !== undefined && req.query.since !== '') {
      const parsed = Number(req.query.since);
      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new HttpError(400, 'Query parameter "since" must be a non-negative integer.');
      }
      since = parsed;
    }

    const query = { matchId, seq: { $gt: since } };
    let cursor = Ball.find(query).sort({ seq: 1 });

    if (req.query.limit !== undefined && req.query.limit !== '') {
      const limit = Number.parseInt(req.query.limit, 10);
      if (Number.isInteger(limit) && limit > 0) {
        cursor = cursor.limit(Math.min(limit, 2000));
      }
    }

    const balls = await cursor.lean();
    return res.status(200).json({ balls });
  } catch (err) {
    next(err);
  }
}

async function simulateMatch(req, res, next) {
  try {
    const matchId = normalizeMatchId(req.params.id);
    if (!isValidMatchId(matchId)) {
      throw new HttpError(400, 'Invalid match ID.');
    }

    const match = await Match.findOne({ matchId });
    if (!match) {
      throw new HttpError(404, `Match "${matchId}" not found.`);
    }

    const body = req.body || {};

    if (body.action === 'pause' || body.pause === true) {
      match.simulatorEnabled = false;
      await match.save();
      const summary = buildScoreSummary(match.toObject());
      wsHub.broadcastEvent(matchId, { type: 'match_update', matchId, match: summary });
      return res.status(200).json({
        message: 'Simulator paused.',
        simulatorEnabled: false,
        match: summary,
      });
    }

    if (body.action === 'resume' || body.resume === true) {
      match.simulatorEnabled = true;
      if (match.status === 'upcoming') match.status = 'live';
      await match.save();
      const summary = buildScoreSummary(match.toObject());
      wsHub.broadcastEvent(matchId, { type: 'match_update', matchId, match: summary });
      return res.status(200).json({
        message: 'Simulator resumed.',
        simulatorEnabled: true,
        match: summary,
      });
    }

    if (body.action === 'new_cycle' || body.startNewCycle === true) {
      const summary = await simulator.startNewCycle(matchId);
      return res.status(200).json({
        message: 'Started a fresh match cycle with continuing sequence numbers.',
        match: summary,
      });
    }

    const countRaw = body.count === undefined ? 1 : Number(body.count);
    if (!Number.isInteger(countRaw) || countRaw < 1 || countRaw > 12) {
      throw new HttpError(400, 'count must be an integer between 1 and 12.');
    }

    let outcome = null;
    if (body.outcome !== undefined && body.outcome !== null && body.outcome !== '') {
      const normalized = String(body.outcome).trim().toLowerCase();
      if (!ALLOWED_OUTCOMES.has(normalized)) {
        throw new HttpError(
          400,
          `Invalid outcome. Allowed values: ${Array.from(ALLOWED_OUTCOMES).join(', ')}.`
        );
      }
      outcome = normalized;
    }

    const generatedBalls = [];
    let latestSummary = null;

    for (let i = 0; i < countRaw; i += 1) {
      const result = await simulator.simulateDelivery(matchId, {
        outcome,
        isAutoTick: false,
      });
      if (!result) break;
      if (result.ball) {
        generatedBalls.push(result.ball);
        latestSummary = result.match;
      }
    }

    return res.status(200).json({
      message: `Simulated ${generatedBalls.length} deliver${generatedBalls.length === 1 ? 'y' : 'ies'}.`,
      generated: generatedBalls.length,
      balls: generatedBalls,
      match: latestSummary || buildScoreSummary(match.toObject()),
    });
  } catch (err) {
    next(err);
  }
}

async function createMatch(req, res, next) {
  try {
    const matchId = normalizeMatchId(req.body?.matchId);
    const teamAName = cleanText(req.body?.teamAName, 50);
    const teamAShort = cleanText(req.body?.teamAShort, 5).toUpperCase();
    const teamBName = cleanText(req.body?.teamBName, 50);
    const teamBShort = cleanText(req.body?.teamBShort, 5).toUpperCase();
    const venue = cleanText(req.body?.venue || 'Eden Gardens, Kolkata', 100);
    const format = ['T20', 'T10', 'T5', 'ODI'].includes(req.body?.format) ? req.body.format : 'T20';
    const defaultOvers = format === 'ODI' ? 50 : format === 'T10' ? 10 : format === 'T5' ? 5 : 20;
    const totalOvers = Number.isInteger(Number(req.body?.totalOvers))
      ? Math.max(1, Math.min(50, Number(req.body.totalOvers)))
      : defaultOvers;

    if (!isValidMatchId(matchId)) {
      throw new HttpError(400, 'matchId must be 2-59 chars (lowercase letters, digits, hyphens).');
    }
    if (!teamAName || !teamBName || !teamAShort || !teamBShort) {
      throw new HttpError(400, 'Team names and short names are required.');
    }

    const exists = await Match.findOne({ matchId }).lean();
    if (exists) {
      throw new HttpError(409, `Match "${matchId}" already exists.`);
    }

    const buildSquad = (prefix) =>
      Array.from({ length: 11 }, (_, idx) => `${prefix} Player ${idx + 1}`);

    const teamA = {
      name: teamAName,
      shortName: teamAShort,
      color: '#10b981',
      squad: buildSquad(teamAShort),
      bowlers: buildSquad(teamAShort).slice(6),
    };
    const teamB = {
      name: teamBName,
      shortName: teamBShort,
      color: '#38bdf8',
      squad: buildSquad(teamBShort),
      bowlers: buildSquad(teamBShort).slice(6),
    };

    const match = await Match.create({
      matchId,
      title: `${teamAName} vs ${teamBName}`,
      series: cleanText(req.body?.series || 'Krikbuzz Premier League 2026', 80),
      venue,
      format,
      totalOvers,
      status: 'upcoming',
      isDemo: false,
      simulatorEnabled: false,
      teamA,
      teamB,
      tossText: 'Scheduled — toss pending',
      currentCycle: 1,
      currentInnings: 1,
      innings: [createEmptyInnings({ inningsNumber: 1, battingTeam: teamA, bowlingTeam: teamB })],
      lastSeq: 0,
      recentBalls: [],
    });

    return res.status(201).json({ match: buildScoreSummary(match.toObject()) });
  } catch (err) {
    next(err);
  }
}

async function adminOverview(_req, res, next) {
  try {
    const [users, matches, balls, predictions, messages] = await Promise.all([
      User.countDocuments(),
      Match.find().sort({ isDemo: -1, updatedAt: -1 }).lean(),
      Ball.countDocuments(),
      Prediction.countDocuments(),
      ChatMessage.countDocuments(),
    ]);

    return res.status(200).json({
      system: {
        dbStatus: getDBStatus(),
        geminiConfigured: isGeminiConfigured(),
        simulatorRunning: simulator.running,
        simulatorIntervalMs: simulator.intervalMs,
        ws: wsHub.getConnectedStats(),
        uptimeSec: Math.floor(process.uptime()),
      },
      counts: {
        users,
        matches: matches.length,
        balls,
        predictions,
        messages,
      },
      matches: matches.map(buildScoreSummary),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listMatches,
  getMatchById,
  getMatchBalls,
  simulateMatch,
  createMatch,
  adminOverview,
};
