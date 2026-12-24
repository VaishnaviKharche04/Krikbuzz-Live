const crypto = require('crypto');
const Match = require('../models/Match');
const Ball = require('../models/Ball');
const config = require('../config/env');
const {
  createEmptyInnings,
  applyDeliveryToInnings,
  getMatchResultText,
  buildScoreSummary,
} = require('../utils/cricket');
const { generateBallCommentary } = require('../services/geminiService');
const { scoreOverPredictions, getMatchLeaderboard } = require('../services/predictionService');
const { wsHub } = require('../websocket/wsHub');

const SHOT_TYPES = {
  0: ['solid defensive block', 'forward press', 'left alone outside off', 'mistimed push', 'cut straight to point'],
  1: ['flick to square leg', 'push into the covers', 'nudge down to third man', 'punch to long-on', 'clip to mid-wicket'],
  2: ['driven into the gap at deep cover', 'tucked behind square', 'lofted safely to deep mid-wicket', 'placed past point'],
  3: ['timed beautifully into the deep outfield', 'driven between mid-off and extra cover'],
  4: ['crisp cover drive', 'fierce pull shot', 'elegant straight drive', 'razor-sharp square cut', 'wristy flick'],
  6: ['towering slog sweep', 'massive lofted straight drive', 'effortless pull over deep square leg', 'crisp inside-out loft'],
};

const WICKET_TYPES = ['caught', 'caught', 'bowled', 'lbw', 'caught', 'run out', 'stumped'];

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

/**
 * Generate a realistic randomized delivery, or honour an explicit forced outcome
 * (used by admin simulation controls and deterministic tests).
 */
function generateDeliverySpec({ outcome, fieldingSquad = [] }) {
  const randomFielder =
    fieldingSquad.length > 0 ? pick(fieldingSquad) : 'the fielder';

  if (outcome) {
    const normalized = String(outcome).toLowerCase();
    if (normalized === 'dot' || normalized === '0') {
      return { runs: 0, extras: { type: 'none', runs: 0 }, isWicket: false, shotType: pick(SHOT_TYPES[0]) };
    }
    if (normalized === '1' || normalized === '2' || normalized === '3') {
      const r = Number(normalized);
      return { runs: r, extras: { type: 'none', runs: 0 }, isWicket: false, shotType: pick(SHOT_TYPES[r]) };
    }
    if (normalized === '4') {
      return { runs: 4, extras: { type: 'none', runs: 0 }, isWicket: false, shotType: pick(SHOT_TYPES[4]) };
    }
    if (normalized === '6') {
      return { runs: 6, extras: { type: 'none', runs: 0 }, isWicket: false, shotType: pick(SHOT_TYPES[6]) };
    }
    if (normalized === 'wide') {
      return { runs: 0, extras: { type: 'wide', runs: 1 }, isWicket: false, shotType: '' };
    }
    if (normalized === 'noball') {
      return { runs: 0, extras: { type: 'noball', runs: 1 }, isWicket: false, shotType: '' };
    }
    if (normalized === 'bye') {
      return { runs: 0, extras: { type: 'bye', runs: 1 }, isWicket: false, shotType: '' };
    }
    if (normalized === 'legbye') {
      return { runs: 0, extras: { type: 'legbye', runs: 1 }, isWicket: false, shotType: '' };
    }
    if (normalized === 'wicket') {
      const wType = pick(WICKET_TYPES);
      return {
        runs: 0,
        extras: { type: 'none', runs: 0 },
        isWicket: true,
        wicket: {
          type: wType,
          fielder: wType === 'caught' || wType === 'run out' || wType === 'stumped' ? randomFielder : '',
        },
        shotType: 'mistimed stroke',
      };
    }
  }

  // Weighted realistic T20 distribution
  const roll = Math.random() * 100;
  if (roll < 26) {
    return { runs: 0, extras: { type: 'none', runs: 0 }, isWicket: false, shotType: pick(SHOT_TYPES[0]) };
  }
  if (roll < 58) {
    return { runs: 1, extras: { type: 'none', runs: 0 }, isWicket: false, shotType: pick(SHOT_TYPES[1]) };
  }
  if (roll < 69) {
    return { runs: 2, extras: { type: 'none', runs: 0 }, isWicket: false, shotType: pick(SHOT_TYPES[2]) };
  }
  if (roll < 71) {
    return { runs: 3, extras: { type: 'none', runs: 0 }, isWicket: false, shotType: pick(SHOT_TYPES[3]) };
  }
  if (roll < 83) {
    return { runs: 4, extras: { type: 'none', runs: 0 }, isWicket: false, shotType: pick(SHOT_TYPES[4]) };
  }
  if (roll < 89) {
    return { runs: 6, extras: { type: 'none', runs: 0 }, isWicket: false, shotType: pick(SHOT_TYPES[6]) };
  }
  if (roll < 92.5) {
    return { runs: 0, extras: { type: 'wide', runs: Math.random() < 0.15 ? 2 : 1 }, isWicket: false, shotType: '' };
  }
  if (roll < 94) {
    return { runs: Math.random() < 0.35 ? 4 : Math.random() < 0.5 ? 1 : 0, extras: { type: 'noball', runs: 1 }, isWicket: false, shotType: '' };
  }
  if (roll < 95) {
    return { runs: 0, extras: { type: 'bye', runs: 1 }, isWicket: false, shotType: '' };
  }
  if (roll < 96.2) {
    return { runs: 0, extras: { type: 'legbye', runs: 1 }, isWicket: false, shotType: '' };
  }
  const wType = pick(WICKET_TYPES);
  return {
    runs: 0,
    extras: { type: 'none', runs: 0 },
    isWicket: true,
    wicket: {
      type: wType,
      fielder: wType === 'caught' || wType === 'run out' || wType === 'stumped' ? randomFielder : '',
    },
    shotType: 'mistimed stroke',
  };
}

class CricketSimulator {
  constructor() {
    this.instanceId = crypto.randomUUID();
    this.timer = null;
    this.running = false;
    this.tickInFlight = false;
    this.matchQueues = new Map();
    this.commentaryInFlight = 0;
    this.maxConcurrentCommentary = 3;
    this.intervalMs = config.demoSimulatorIntervalMs;
  }

  /**
   * Serialize operations per match inside a single Node process so `persist -> broadcast`
   * always executes strictly in ascending sequence order.
   */
  _withMatchQueue(matchId, task) {
    const prev = this.matchQueues.get(matchId) || Promise.resolve();
    const next = prev.then(task, task);
    this.matchQueues.set(
      matchId,
      next.finally(() => {
        if (this.matchQueues.get(matchId) === next) {
          this.matchQueues.delete(matchId);
        }
      })
    );
    return next;
  }

  /**
   * Ensure Match.lastSeq is never behind the highest persisted Ball.seq
   * (protects against crash between Ball insert and Match update).
   */
  async reconcileLastSeq(matchId) {
    const [latestBall, match] = await Promise.all([
      Ball.findOne({ matchId }).sort({ seq: -1 }).select('seq').lean(),
      Match.findOne({ matchId }).select('lastSeq').lean(),
    ]);
    const maxBallSeq = latestBall ? latestBall.seq : 0;
    if (match && maxBallSeq > (match.lastSeq || 0)) {
      await Match.updateOne({ matchId }, { $set: { lastSeq: maxBallSeq } });
      console.log(`[sim] Reconciled lastSeq for "${matchId}" -> ${maxBallSeq}`);
    }
    return Math.max(maxBallSeq, match?.lastSeq || 0);
  }

  /**
   * Acquire or renew a distributed MongoDB lease lock so multiple backend
   * instances never independently generate duplicate deliveries for the demo match.
   */
  async _acquireDemoLease(matchId = 'demo') {
    const now = new Date();
    const leaseDurationMs = Math.max(10000, this.intervalMs * 3);
    const lockUntil = new Date(now.getTime() + leaseDurationMs);

    const locked = await Match.findOneAndUpdate(
      {
        matchId,
        $or: [
          { lockUntil: null },
          { lockUntil: { $lt: now } },
          { lockOwner: this.instanceId },
        ],
      },
      {
        $set: {
          lockOwner: this.instanceId,
          lockUntil,
        },
      },
      { new: true }
    ).lean();

    return Boolean(locked);
  }

  async _releaseDemoLease(matchId = 'demo') {
    try {
      await Match.updateOne(
        { matchId, lockOwner: this.instanceId },
        { $set: { lockOwner: null, lockUntil: null } }
      );
    } catch {
      // ignore during shutdown
    }
  }

  async start() {
    if (this.running) return;
    if (!config.demoSimulatorEnabled) {
      console.log('[sim] Demo simulator disabled via DEMO_SIMULATOR_ENABLED=false.');
      return;
    }

    await this.reconcileLastSeq('demo');
    this.running = true;

    const runTick = async () => {
      if (!this.running || this.tickInFlight) return;
      this.tickInFlight = true;
      try {
        const hasLease = await this._acquireDemoLease('demo');
        if (!hasLease) return;

        const match = await Match.findOne({ matchId: 'demo' }).lean();
        if (!match || !match.simulatorEnabled) return;

        await this.simulateDelivery('demo', { isAutoTick: true });
      } catch (err) {
        console.error('[sim] Demo tick error:', err.message);
      } finally {
        this.tickInFlight = false;
      }
    };

    this.timer = setInterval(runTick, this.intervalMs);
    if (this.timer.unref) this.timer.unref();
    console.log(`[sim] Always-live demo simulator started (interval: ${this.intervalMs}ms, instance: ${this.instanceId.slice(0, 8)}).`);
  }

  async stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this._releaseDemoLease('demo');
  }

  /**
   * Reset a match into a fresh cycle while preserving monotonic `lastSeq`
   * so sequence numbers NEVER restart from 0.
   */
  async startNewCycle(matchId) {
    return this._withMatchQueue(matchId, async () => {
      const match = await Match.findOne({ matchId });
      if (!match) return null;

      await this.reconcileLastSeq(matchId);
      const nextCycle = (match.currentCycle || 1) + 1;
      const swapSides = nextCycle % 2 === 0;
      const battingFirst = swapSides ? match.teamB : match.teamA;
      const bowlingFirst = swapSides ? match.teamA : match.teamB;

      match.currentCycle = nextCycle;
      match.currentInnings = 1;
      match.innings = [
        createEmptyInnings({
          inningsNumber: 1,
          battingTeam: battingFirst,
          bowlingTeam: bowlingFirst,
        }),
      ];
      match.status = 'live';
      match.resultText = '';
      match.cooldownTicks = 0;
      match.recentBalls = [];
      match.tossText = `${battingFirst.name} won the toss and elected to bat first`;
      match.startedAt = new Date();
      await match.save();

      const summary = buildScoreSummary(match.toObject());
      wsHub.broadcastEvent(matchId, {
        type: 'match_update',
        matchId,
        match: summary,
      });
      return summary;
    });
  }

  /**
   * Persist a single delivery, update scoreboard, broadcast over WebSocket
   * BEFORE waiting for Gemini commentary, score predictions when an over ends,
   * and trigger async AI commentary enrichment.
   */
  async simulateDelivery(matchId, { outcome = null, isAutoTick = false, skipCommentary = false } = {}) {
    return this._withMatchQueue(matchId, async () => {
      const match = await Match.findOne({ matchId });
      if (!match) return null;

      // Keep demo rolling indefinitely after a brief post-match pause
      if (match.status === 'completed') {
        if (!match.isDemo) {
          return { skipped: true, reason: 'Match is already completed.' };
        }
        if (isAutoTick && match.cooldownTicks > 0) {
          match.cooldownTicks -= 1;
          await match.save();
          return { skipped: true, reason: 'Post-match summary pause.', cooldownTicks: match.cooldownTicks };
        }
        // Start next cycle seamlessly while keeping seq monotonically increasing
        const nextCycle = (match.currentCycle || 1) + 1;
        const swapSides = nextCycle % 2 === 0;
        const battingFirst = swapSides ? match.teamB : match.teamA;
        const bowlingFirst = swapSides ? match.teamA : match.teamB;

        match.currentCycle = nextCycle;
        match.currentInnings = 1;
        match.innings = [
          createEmptyInnings({
            inningsNumber: 1,
            battingTeam: battingFirst,
            bowlingTeam: bowlingFirst,
          }),
        ];
        match.status = 'live';
        match.resultText = '';
        match.cooldownTicks = 0;
        match.recentBalls = [];
        match.tossText = `${battingFirst.name} won the toss and elected to bat first`;
        match.startedAt = new Date();
        await match.save();
      }

      if (match.status === 'upcoming') {
        match.status = 'live';
        if (!match.tossText || match.tossText.toLowerCase().includes('pending')) {
          match.tossText = `${match.teamA.name} won the toss and elected to bat first`;
        }
      }

      // Ensure innings array has current innings
      if (!match.innings || match.innings.length === 0) {
        match.innings = [
          createEmptyInnings({
            inningsNumber: 1,
            battingTeam: match.teamA,
            bowlingTeam: match.teamB,
          }),
        ];
      }

      const activeInnIdx = match.currentInnings - 1;
      const activeInn = match.innings[activeInnIdx];
      const battingTeam =
        activeInn.battingTeam === match.teamA.name ? match.teamA : match.teamB;
      const bowlingTeam =
        activeInn.battingTeam === match.teamA.name ? match.teamB : match.teamA;
      const bowlerPool =
        bowlingTeam.bowlers && bowlingTeam.bowlers.length > 0
          ? bowlingTeam.bowlers
          : bowlingTeam.squad.slice(-5);

      const deliverySpec = generateDeliverySpec({
        outcome,
        fieldingSquad: bowlingTeam.squad || [],
      });

      const innObj = activeInn.toObject ? activeInn.toObject() : { ...activeInn };
      const outcomeData = applyDeliveryToInnings({
        innings: innObj,
        battingSquad: battingTeam.squad,
        bowlerPool,
        totalOvers: match.totalOvers,
        delivery: deliverySpec,
      });

      match.innings.set(activeInnIdx, innObj);
      match.markModified('innings');

      // Allocate strictly increasing sequence number
      const nextSeq = (match.lastSeq || 0) + 1;
      match.lastSeq = nextSeq;

      const timestamp = new Date();

      const recentEntry = {
        seq: nextSeq,
        innings: match.currentInnings,
        over: outcomeData.over,
        overLabel: outcomeData.overLabel,
        badge: outcomeData.badge,
        totalRuns: outcomeData.totalRuns,
        isWicket: outcomeData.isWicket,
        isBoundary: outcomeData.isBoundary,
        isSix: outcomeData.isSix,
        extrasType: outcomeData.extras.type,
      };
      match.recentBalls.push(recentEntry);
      if (match.recentBalls.length > 18) {
        match.recentBalls = match.recentBalls.slice(-18);
      }

      const currentInningsNumber = match.currentInnings;

      // Transition innings or finish match
      if (outcomeData.inningsCompleted) {
        if (match.currentInnings === 1) {
          const target = innObj.runs + 1;
          const inn2 = createEmptyInnings({
            inningsNumber: 2,
            battingTeam: bowlingTeam,
            bowlingTeam: battingTeam,
            target,
          });
          match.innings.push(inn2);
          match.currentInnings = 2;
        } else {
          match.status = 'completed';
          match.resultText = getMatchResultText(match.innings[0], innObj);
          if (match.isDemo) {
            match.cooldownTicks = 2;
          }
        }
      }

      // 1) Persist Ball first (guarantee persistence before broadcast)
      const ballDoc = await Ball.create({
        matchId: match.matchId,
        cycle: match.currentCycle,
        seq: nextSeq,
        innings: currentInningsNumber,
        over: outcomeData.over,
        ballInOver: outcomeData.ballInOver,
        legalBallsAfter: outcomeData.legalBallsAfter,
        overLabel: outcomeData.overLabel,
        battingTeam: battingTeam.name,
        bowlingTeam: bowlingTeam.name,
        batter: outcomeData.batter,
        nonStriker: outcomeData.nonStriker,
        bowler: outcomeData.bowler,
        runs: outcomeData.runs,
        extras: outcomeData.extras,
        totalRuns: outcomeData.totalRuns,
        isLegal: outcomeData.isLegal,
        isBoundary: outcomeData.isBoundary,
        isSix: outcomeData.isSix,
        isWicket: outcomeData.isWicket,
        wicket: outcomeData.wicket,
        badge: outcomeData.badge,
        shotType: outcomeData.shotType,
        commentary: '',
        commentarySource: 'pending',
        scoreAfter: outcomeData.scoreAfter,
        timestamp,
      });

      // 2) Persist updated Match scoreboard
      await match.save();

      const plainBall = ballDoc.toObject();
      const summary = buildScoreSummary(match.toObject());

      // 3) Broadcast immediately over WebSocket (sub-100ms, never blocked by AI!)
      wsHub.broadcastBall(matchId, plainBall, summary);

      // 4) Score predictions if over completed OR innings finished early
      if (outcomeData.overCompleted || outcomeData.inningsCompleted) {
        this._scoreAndBroadcastPredictions({
          matchId,
          cycle: match.currentCycle,
          innings: currentInningsNumber,
          over: outcomeData.over,
        });
      }

      // 5) Fire-and-forget async AI commentary enrichment
      if (!skipCommentary) {
        this._generateAndAttachCommentary(plainBall);
      }

      return { ball: plainBall, match: summary };
    });
  }

  async _scoreAndBroadcastPredictions({ matchId, cycle, innings, over }) {
    try {
      const outcome = await scoreOverPredictions({ matchId, cycle, innings, over });
      if (outcome.scored > 0) {
        wsHub.broadcastEvent(matchId, {
          type: 'prediction_scored',
          matchId,
          cycle,
          innings,
          over,
          actualRuns: outcome.actualRuns,
          actualBucket: outcome.actualBucket,
          results: outcome.results,
        });
        const leaderboard = await getMatchLeaderboard(matchId);
        wsHub.broadcastEvent(matchId, {
          type: 'leaderboard',
          matchId,
          leaderboard,
        });
      }
    } catch (err) {
      console.error('[sim] Failed to score over predictions:', err.message);
    }
  }

  _generateAndAttachCommentary(ball) {
    if (this.commentaryInFlight >= this.maxConcurrentCommentary) {
      return;
    }
    this.commentaryInFlight += 1;
    generateBallCommentary(ball)
      .then(async ({ text, source }) => {
        await Ball.updateOne(
          { _id: ball._id },
          { $set: { commentary: text, commentarySource: source } }
        );
        wsHub.broadcastEvent(ball.matchId, {
          type: 'commentary',
          matchId: ball.matchId,
          seq: ball.seq,
          commentary: text,
          commentarySource: source,
        });
      })
      .catch((err) => {
        console.warn('[sim] Commentary update failed:', err.message);
      })
      .finally(() => {
        this.commentaryInFlight -= 1;
      });
  }
}

module.exports = {
  CricketSimulator,
  generateDeliverySpec,
  simulator: new CricketSimulator(),
};
