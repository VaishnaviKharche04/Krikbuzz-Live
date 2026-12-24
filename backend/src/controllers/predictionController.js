const Match = require('../models/Match');
const Ball = require('../models/Ball');
const Prediction = require('../models/Prediction');
const { ALLOWED_BUCKETS } = require('../utils/cricket');
const { normalizeMatchId, isValidMatchId, HttpError } = require('../utils/sanitize');
const { getMatchLeaderboard } = require('../services/predictionService');

async function submitPrediction(req, res, next) {
  try {
    const matchId = normalizeMatchId(req.params.id);
    if (!isValidMatchId(matchId)) {
      throw new HttpError(400, 'Invalid match ID.');
    }

    const match = await Match.findOne({ matchId }).lean();
    if (!match) {
      throw new HttpError(404, `Match "${matchId}" not found.`);
    }

    const rawInnings = req.body?.innings;
    const rawOver = req.body?.over;
    const innings =
      typeof rawInnings === 'boolean' || rawInnings === '' || rawInnings === null
        ? NaN
        : Number(rawInnings);
    const over =
      typeof rawOver === 'boolean' || rawOver === '' || rawOver === null
        ? NaN
        : Number(rawOver);
    const bucket = typeof req.body?.bucket === 'string' ? req.body.bucket.trim() : '';

    if (!Number.isInteger(innings) || (innings !== 1 && innings !== 2)) {
      throw new HttpError(400, 'innings must be 1 or 2.');
    }
    if (!Number.isInteger(over) || over < 1 || over > match.totalOvers) {
      throw new HttpError(400, `over must be an integer between 1 and ${match.totalOvers}.`);
    }
    if (!ALLOWED_BUCKETS.includes(bucket)) {
      throw new HttpError(400, `bucket must be one of: ${ALLOWED_BUCKETS.join(', ')}.`);
    }

    if (match.status === 'completed') {
      throw new HttpError(409, 'Predictions are closed because this match has completed.');
    }

    // Over lock check: reject predictions once the innings/over has started
    if (innings < match.currentInnings) {
      throw new HttpError(409, 'Predictions are locked because this innings has already finished.');
    }

    if (innings === match.currentInnings) {
      const activeInn = match.innings[match.currentInnings - 1];
      if (activeInn && activeInn.startedOver >= over) {
        throw new HttpError(
          409,
          `Predictions are locked because over ${over} of innings ${innings} has already started.`
        );
      }

      const ballStarted = await Ball.exists({
        matchId,
        cycle: match.currentCycle,
        innings,
        over,
      });
      if (ballStarted) {
        throw new HttpError(
          409,
          `Predictions are locked because over ${over} of innings ${innings} has already started.`
        );
      }
    }

    const existing = await Prediction.findOne({
      matchId,
      cycle: match.currentCycle,
      userId: req.user._id,
      innings,
      over,
    }).lean();

    if (existing) {
      throw new HttpError(
        409,
        `You have already submitted a prediction for innings ${innings}, over ${over}.`
      );
    }

    const prediction = await Prediction.create({
      matchId,
      cycle: match.currentCycle,
      userId: req.user._id,
      userName: req.user.name,
      innings,
      over,
      bucket,
      scored: false,
      points: 0,
    });

    return res.status(201).json({
      prediction: {
        id: prediction._id.toString(),
        matchId: prediction.matchId,
        cycle: prediction.cycle,
        innings: prediction.innings,
        over: prediction.over,
        bucket: prediction.bucket,
        scored: prediction.scored,
        points: prediction.points,
        createdAt: prediction.createdAt,
      },
    });
  } catch (err) {
    if (err && err.code === 11000) {
      return next(new HttpError(409, 'You have already submitted a prediction for this over.'));
    }
    next(err);
  }
}

async function getMyPredictions(req, res, next) {
  try {
    const matchId = normalizeMatchId(req.params.id);
    if (!isValidMatchId(matchId)) {
      throw new HttpError(400, 'Invalid match ID.');
    }

    const predictions = await Prediction.find({
      matchId,
      userId: req.user._id,
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    return res.status(200).json({ predictions });
  } catch (err) {
    next(err);
  }
}

async function getLeaderboard(req, res, next) {
  try {
    const matchId = normalizeMatchId(req.params.id);
    if (!isValidMatchId(matchId)) {
      throw new HttpError(400, 'Invalid match ID.');
    }

    const match = await Match.findOne({ matchId }).select('matchId title').lean();
    if (!match) {
      throw new HttpError(404, `Match "${matchId}" not found.`);
    }

    const leaderboard = await getMatchLeaderboard(matchId);
    return res.status(200).json({
      matchId,
      leaderboard,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { submitPrediction, getMyPredictions, getLeaderboard };
