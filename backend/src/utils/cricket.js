const ALLOWED_BUCKETS = ['0-5', '6-10', '11+'];

/**
 * Format legal ball count as cricket overs string (e.g., 24 -> "4.0", 29 -> "4.5").
 * Never uses floating-point arithmetic.
 */
function formatOvers(legalBalls) {
  const count = Math.max(0, Math.floor(Number(legalBalls) || 0));
  const completed = Math.floor(count / 6);
  const remainder = count % 6;
  return `${completed}.${remainder}`;
}

/**
 * Calculate current run rate (runs per 6 legal balls).
 */
function calculateRunRate(runs, legalBalls) {
  const legal = Math.max(0, Math.floor(Number(legalBalls) || 0));
  if (legal === 0) return 0;
  return Number((((Number(runs) || 0) * 6) / legal).toFixed(2));
}

/**
 * Calculate required run rate for second-innings chase.
 */
function calculateRequiredRunRate(target, runs, legalBalls, totalOvers) {
  if (!target) return null;
  const remainingRuns = Math.max(0, target - (Number(runs) || 0));
  if (remainingRuns === 0) return 0;
  const remainingBalls = Math.max(0, totalOvers * 6 - (Number(legalBalls) || 0));
  if (remainingBalls === 0) return null;
  return Number(((remainingRuns * 6) / remainingBalls).toFixed(2));
}

/**
 * Convert runs scored in an over into prediction bucket.
 */
function getRunsBucket(runs) {
  const total = Math.max(0, Math.floor(Number(runs) || 0));
  if (total <= 5) return '0-5';
  if (total <= 10) return '6-10';
  return '11+';
}

/**
 * Award 10 points for exact bucket, 3 points for adjacent bucket, 0 otherwise.
 */
function calculatePredictionPoints(predictedBucket, actualBucket) {
  const predIdx = ALLOWED_BUCKETS.indexOf(predictedBucket);
  const actualIdx = ALLOWED_BUCKETS.indexOf(actualBucket);
  if (predIdx === -1 || actualIdx === -1) return 0;
  const diff = Math.abs(predIdx - actualIdx);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

/**
 * Build a crisp ball badge label for recent-balls ribbon.
 */
function buildBallBadge({ runs = 0, extras = { type: 'none', runs: 0 }, isWicket = false }) {
  if (isWicket) return 'W';
  if (extras?.type === 'wide') return extras.runs > 1 ? `${extras.runs}Wd` : 'Wd';
  if (extras?.type === 'noball') {
    return runs > 0 ? `Nb+${runs}` : 'Nb';
  }
  if (extras?.type === 'bye') return `${extras.runs}B`;
  if (extras?.type === 'legbye') return `${extras.runs}Lb`;
  return String(runs);
}

/**
 * Determine whether a delivery counts as a legal ball.
 * Wides and no-balls do NOT increment legal ball count.
 * Byes and leg-byes DO increment legal ball count.
 */
function isLegalDelivery(extrasType = 'none') {
  return extrasType !== 'wide' && extrasType !== 'noball';
}

/**
 * Create a fresh innings state object.
 */
function createEmptyInnings({ inningsNumber, battingTeam, bowlingTeam, target = null }) {
  const striker = battingTeam.squad[0] || 'Batter 1';
  const nonStriker = battingTeam.squad[1] || 'Batter 2';
  const bowlerPool =
    bowlingTeam.bowlers && bowlingTeam.bowlers.length > 0
      ? bowlingTeam.bowlers
      : bowlingTeam.squad.slice(-5);
  const openingBowler = bowlerPool[0] || 'Bowler 1';

  return {
    inningsNumber,
    battingTeam: battingTeam.name,
    battingShortName: battingTeam.shortName,
    bowlingTeam: bowlingTeam.name,
    bowlingShortName: bowlingTeam.shortName,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 },
    startedOver: 0,
    completedOvers: 0,
    target,
    completed: false,
    striker,
    nonStriker,
    nextBatterIndex: 2,
    currentBowler: openingBowler,
    lastOverBowler: '',
    bowlerIndex: 0,
    lastWicket: '',
    batters: [
      { name: striker, runs: 0, balls: 0, fours: 0, sixes: 0, isOut: false, dismissal: '', order: 1 },
      { name: nonStriker, runs: 0, balls: 0, fours: 0, sixes: 0, isOut: false, dismissal: '', order: 2 },
    ],
    bowlers: [{ name: openingBowler, legalBalls: 0, runs: 0, wickets: 0, wides: 0, noBalls: 0 }],
    fallOfWickets: [],
    fours: 0,
    sixes: 0,
    dots: 0,
  };
}

/**
 * Find or create a batter entry in innings.batters.
 */
function ensureBatter(innings, name) {
  let entry = innings.batters.find((b) => b.name === name);
  if (!entry) {
    entry = {
      name,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      isOut: false,
      dismissal: '',
      order: innings.batters.length + 1,
    };
    innings.batters.push(entry);
  }
  return entry;
}

/**
 * Find or create a bowler entry in innings.bowlers.
 */
function ensureBowler(innings, name) {
  let entry = innings.bowlers.find((b) => b.name === name);
  if (!entry) {
    entry = { name, legalBalls: 0, runs: 0, wickets: 0, wides: 0, noBalls: 0 };
    innings.bowlers.push(entry);
  }
  return entry;
}

/**
 * Format dismissal string cleanly.
 */
function formatDismissal(wicket, bowler) {
  if (!wicket || !wicket.type) return `b ${bowler}`;
  const t = wicket.type.toLowerCase();
  if (t === 'bowled') return `b ${bowler}`;
  if (t === 'lbw') return `lbw b ${bowler}`;
  if (t === 'caught') return wicket.fielder ? `c ${wicket.fielder} b ${bowler}` : `c & b ${bowler}`;
  if (t === 'stumped') return wicket.fielder ? `st ${wicket.fielder} b ${bowler}` : `st b ${bowler}`;
  if (t === 'run out') return wicket.fielder ? `run out (${wicket.fielder})` : 'run out';
  return `${wicket.type} b ${bowler}`;
}

/**
 * Pure delivery application helper. Mutates a working innings copy and returns
 * structured metadata for persisting the Ball doc and checking over/innings end.
 */
function applyDeliveryToInnings({
  innings,
  battingSquad,
  bowlerPool,
  totalOvers,
  delivery,
}) {
  const extrasType = delivery.extras?.type || 'none';
  const extrasRuns = Math.max(0, Math.floor(Number(delivery.extras?.runs) || 0));
  const batRuns = Math.max(0, Math.floor(Number(delivery.runs) || 0));
  const isWicket = Boolean(delivery.isWicket);
  const isLegal = isLegalDelivery(extrasType);
  const totalRuns = batRuns + extrasRuns;

  const legalBallsBefore = innings.legalBalls;
  const overNumber = Math.floor(legalBallsBefore / 6) + 1;
  const ballInOver = (legalBallsBefore % 6) + 1;
  const overLabel = isLegal
    ? `${Math.floor(legalBallsBefore / 6)}.${ballInOver}`
    : `${Math.floor(legalBallsBefore / 6)}.${ballInOver}`;

  const strikerName = innings.striker;
  const nonStrikerName = innings.nonStriker;
  const bowlerName = innings.currentBowler;

  const batterStat = ensureBatter(innings, strikerName);
  const bowlerStat = ensureBowler(innings, bowlerName);

  // Mark over as started so predictions lock immediately on first ball (even extra)
  if (overNumber > innings.startedOver) {
    innings.startedOver = overNumber;
  }

  // Team runs & extras
  innings.runs += totalRuns;
  if (extrasType === 'wide') {
    innings.extras.wides += extrasRuns;
    innings.extras.total += extrasRuns;
    bowlerStat.wides += 1;
    bowlerStat.runs += extrasRuns;
  } else if (extrasType === 'noball') {
    innings.extras.noBalls += extrasRuns;
    innings.extras.total += extrasRuns;
    bowlerStat.noBalls += 1;
    bowlerStat.runs += totalRuns;
  } else if (extrasType === 'bye') {
    innings.extras.byes += extrasRuns;
    innings.extras.total += extrasRuns;
  } else if (extrasType === 'legbye') {
    innings.extras.legByes += extrasRuns;
    innings.extras.total += extrasRuns;
  } else {
    bowlerStat.runs += batRuns;
  }

  // Batter stats: wides do not count as balls faced
  if (extrasType !== 'wide') {
    batterStat.balls += 1;
  }
  batterStat.runs += batRuns;

  const isBoundary = batRuns === 4 && (extrasType === 'none' || extrasType === 'noball');
  const isSix = batRuns === 6 && (extrasType === 'none' || extrasType === 'noball');
  if (isBoundary) {
    batterStat.fours += 1;
    innings.fours += 1;
  }
  if (isSix) {
    batterStat.sixes += 1;
    innings.sixes += 1;
  }
  if (isLegal && totalRuns === 0 && !isWicket) {
    innings.dots += 1;
  }

  // Legal ball count
  if (isLegal) {
    innings.legalBalls += 1;
    bowlerStat.legalBalls += 1;
  }

  innings.overs = formatOvers(innings.legalBalls);
  innings.runRate = calculateRunRate(innings.runs, innings.legalBalls);

  // Wicket handling
  let wicketInfo = { type: '', playerOut: '', fielder: '' };
  if (isWicket) {
    const wType = delivery.wicket?.type || 'caught';
    const fielder = delivery.wicket?.fielder || '';
    const dismissalStr = formatDismissal({ type: wType, fielder }, bowlerName);
    wicketInfo = { type: wType, playerOut: strikerName, fielder };

    innings.wickets += 1;
    batterStat.isOut = true;
    batterStat.dismissal = dismissalStr;
    if (wType.toLowerCase() !== 'run out') {
      bowlerStat.wickets += 1;
    }
    innings.lastWicket = `${strikerName} ${dismissalStr} (${innings.runs}/${innings.wickets})`;
    innings.fallOfWickets.push({
      wicketNumber: innings.wickets,
      score: innings.runs,
      overs: innings.overs,
      playerOut: strikerName,
      dismissal: dismissalStr,
    });

    if (innings.wickets < 10 && innings.nextBatterIndex < battingSquad.length) {
      const nextBatter = battingSquad[innings.nextBatterIndex];
      innings.nextBatterIndex += 1;
      innings.striker = nextBatter;
      ensureBatter(innings, nextBatter);
    }
  }

  // Rotate strike on odd physical runs taken (for wide/noball, odd extra beyond penalty rotates)
  const runningRuns =
    extrasType === 'wide'
      ? Math.max(0, extrasRuns - 1)
      : extrasType === 'bye' || extrasType === 'legbye'
        ? extrasRuns
        : batRuns;

  if (!isWicket && runningRuns % 2 === 1) {
    const tmp = innings.striker;
    innings.striker = innings.nonStriker;
    innings.nonStriker = tmp;
  }

  // Check over completion
  const overCompleted = isLegal && innings.legalBalls > 0 && innings.legalBalls % 6 === 0;
  if (overCompleted) {
    innings.completedOvers = Math.floor(innings.legalBalls / 6);
    // End of over strike swap
    const tmp = innings.striker;
    innings.striker = innings.nonStriker;
    innings.nonStriker = tmp;
  }

  // Check innings completion
  const targetChased = Boolean(innings.target && innings.runs >= innings.target);
  const allOut = innings.wickets >= 10;
  const oversFinished = innings.legalBalls >= totalOvers * 6;
  const inningsCompleted = targetChased || allOut || oversFinished;

  if (inningsCompleted) {
    innings.completed = true;
    innings.completedOvers = Math.max(innings.completedOvers, overNumber);
  } else if (overCompleted && bowlerPool.length > 1) {
    // Rotate bowler so nobody bowls consecutive overs
    innings.lastOverBowler = innings.currentBowler;
    let nextIdx = (innings.bowlerIndex + 1) % bowlerPool.length;
    if (bowlerPool[nextIdx] === innings.lastOverBowler) {
      nextIdx = (nextIdx + 1) % bowlerPool.length;
    }
    innings.bowlerIndex = nextIdx;
    innings.currentBowler = bowlerPool[nextIdx];
    ensureBowler(innings, innings.currentBowler);
  }

  return {
    over: overNumber,
    ballInOver,
    overLabel,
    legalBallsAfter: innings.legalBalls,
    batter: strikerName,
    nonStriker: nonStrikerName,
    bowler: bowlerName,
    runs: batRuns,
    extras: { type: extrasType, runs: extrasRuns },
    totalRuns,
    isLegal,
    isBoundary,
    isSix,
    isWicket,
    wicket: wicketInfo,
    badge: buildBallBadge({ runs: batRuns, extras: { type: extrasType, runs: extrasRuns }, isWicket }),
    shotType: delivery.shotType || '',
    scoreAfter: {
      runs: innings.runs,
      wickets: innings.wickets,
      legalBalls: innings.legalBalls,
      overs: innings.overs,
      runRate: innings.runRate,
    },
    overCompleted,
    inningsCompleted,
    targetChased,
  };
}

/**
 * Determine human-readable match result once innings 2 finishes.
 */
function getMatchResultText(innings1, innings2) {
  if (!innings1 || !innings2) return 'Match completed';
  if (innings2.runs >= innings1.runs + 1) {
    const wicketsLeft = Math.max(0, 10 - innings2.wickets);
    return `${innings2.battingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
  }
  if (innings1.runs > innings2.runs) {
    const margin = innings1.runs - innings2.runs;
    return `${innings1.battingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
  }
  return 'Match tied!';
}

/**
 * Compact scoreboard summary safe for API lists & WebSocket ball payloads.
 */
function buildScoreSummary(match) {
  const inn = match.innings[match.currentInnings - 1] || match.innings[0];
  const inn1 = match.innings[0] || null;
  const inn2 = match.innings[1] || null;
  const target = inn2?.target || (match.currentInnings === 2 && inn1 ? inn1.runs + 1 : null);
  const requiredRunRate =
    match.currentInnings === 2 && target && inn2 && !inn2.completed
      ? calculateRequiredRunRate(target, inn2.runs, inn2.legalBalls, match.totalOvers)
      : null;

  return {
    matchId: match.matchId,
    title: match.title,
    series: match.series,
    venue: match.venue,
    format: match.format,
    totalOvers: match.totalOvers,
    status: match.status,
    isDemo: Boolean(match.isDemo),
    simulatorEnabled: Boolean(match.simulatorEnabled),
    currentCycle: match.currentCycle,
    currentInnings: match.currentInnings,
    lastSeq: match.lastSeq,
    tossText: match.tossText,
    resultText: match.resultText,
    teamA: {
      name: match.teamA.name,
      shortName: match.teamA.shortName,
      color: match.teamA.color,
    },
    teamB: {
      name: match.teamB.name,
      shortName: match.teamB.shortName,
      color: match.teamB.color,
    },
    score: inn
      ? {
          battingTeam: inn.battingTeam,
          battingShortName: inn.battingShortName,
          bowlingTeam: inn.bowlingTeam,
          bowlingShortName: inn.bowlingShortName,
          runs: inn.runs,
          wickets: inn.wickets,
          legalBalls: inn.legalBalls,
          overs: inn.overs,
          runRate: inn.runRate,
          startedOver: inn.startedOver,
          completedOvers: inn.completedOvers,
          target,
          requiredRunRate,
          striker: inn.striker,
          nonStriker: inn.nonStriker,
          currentBowler: inn.currentBowler,
          lastWicket: inn.lastWicket,
          extras: inn.extras,
          fours: inn.fours,
          sixes: inn.sixes,
        }
      : null,
    inningsSummaries: (match.innings || []).map((i) => ({
      inningsNumber: i.inningsNumber,
      battingTeam: i.battingTeam,
      battingShortName: i.battingShortName,
      bowlingTeam: i.bowlingTeam,
      bowlingShortName: i.bowlingShortName,
      runs: i.runs,
      wickets: i.wickets,
      legalBalls: i.legalBalls,
      overs: i.overs,
      runRate: i.runRate,
      startedOver: i.startedOver,
      completedOvers: i.completedOvers,
      completed: i.completed,
      target: i.target,
    })),
    recentBalls: (match.recentBalls || []).slice(-12),
    updatedAt: match.updatedAt || new Date(),
  };
}

module.exports = {
  ALLOWED_BUCKETS,
  formatOvers,
  calculateRunRate,
  calculateRequiredRunRate,
  getRunsBucket,
  calculatePredictionPoints,
  buildBallBadge,
  isLegalDelivery,
  createEmptyInnings,
  applyDeliveryToInnings,
  getMatchResultText,
  buildScoreSummary,
};
