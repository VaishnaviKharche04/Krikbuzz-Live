const Ball = require('../models/Ball');
const Prediction = require('../models/Prediction');
const { getRunsBucket, calculatePredictionPoints } = require('../utils/cricket');

/**
 * Atomically score all unscored predictions for a completed over.
 * Uses `scored: false` filter inside findOneAndUpdate to guarantee duplicate scoring
 * can never occur even under concurrent invocations.
 */
async function scoreOverPredictions({ matchId, cycle, innings, over }) {
  const unscoredCount = await Prediction.countDocuments({
    matchId,
    cycle,
    innings,
    over,
    scored: false,
  });
  if (unscoredCount === 0) return { scored: 0, results: [] };

  const balls = await Ball.find({ matchId, cycle, innings, over }).lean();
  const actualRuns = balls.reduce((sum, b) => sum + (b.totalRuns || 0), 0);
  const actualBucket = getRunsBucket(actualRuns);

  const pending = await Prediction.find({
    matchId,
    cycle,
    innings,
    over,
    scored: false,
  }).lean();

  const results = [];
  for (const pred of pending) {
    const points = calculatePredictionPoints(pred.bucket, actualBucket);
    const updated = await Prediction.findOneAndUpdate(
      { _id: pred._id, scored: false },
      {
        $set: {
          scored: true,
          actualRuns,
          actualBucket,
          points,
          scoredAt: new Date(),
        },
      },
      { new: true }
    ).lean();

    if (updated) {
      results.push({
        predictionId: updated._id.toString(),
        userId: updated.userId.toString(),
        userName: updated.userName,
        predictedBucket: updated.bucket,
        actualRuns,
        actualBucket,
        points,
      });
    }
  }

  return { scored: results.length, actualRuns, actualBucket, results };
}

/**
 * Build leaderboard directly from stored Prediction documents for a match.
 */
async function getMatchLeaderboard(matchId, limit = 50) {
  const pipeline = [
    { $match: { matchId } },
    {
      $group: {
        _id: '$userId',
        username: { $first: '$userName' },
        totalPoints: { $sum: { $cond: ['$scored', '$points', 0] } },
        totalPredictions: { $sum: 1 },
        scoredPredictions: { $sum: { $cond: ['$scored', 1, 0] } },
        correctPredictions: {
          $sum: {
            $cond: [{ $and: ['$scored', { $eq: ['$points', 10] }] }, 1, 0],
          },
        },
        adjacentPredictions: {
          $sum: {
            $cond: [{ $and: ['$scored', { $eq: ['$points', 3] }] }, 1, 0],
          },
        },
      },
    },
    {
      $sort: {
        totalPoints: -1,
        correctPredictions: -1,
        totalPredictions: 1,
        username: 1,
      },
    },
    { $limit: Math.max(1, Math.min(200, limit)) },
  ];

  const rows = await Prediction.aggregate(pipeline);
  return rows.map((row, idx) => ({
    rank: idx + 1,
    userId: row._id.toString(),
    username: row.username,
    totalPoints: row.totalPoints,
    correctPredictions: row.correctPredictions,
    adjacentPredictions: row.adjacentPredictions,
    scoredPredictions: row.scoredPredictions,
    totalPredictions: row.totalPredictions,
  }));
}

module.exports = { scoreOverPredictions, getMatchLeaderboard };
