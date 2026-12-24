const Ball = require('../models/Ball');
const { formatOvers, calculateRunRate, calculateRequiredRunRate } = require('../utils/cricket');
const { REFUSAL_MESSAGE } = require('./geminiService');

/**
 * Compute verified, exact match statistics directly from stored Ball documents
 * for the match's current cycle. Never guesses or extrapolates.
 */
async function computeVerifiedMatchStats(match) {
  const balls = await Ball.find({
    matchId: match.matchId,
    cycle: match.currentCycle,
  })
    .sort({ seq: 1 })
    .lean();

  const inningsMap = new Map();

  for (const ball of balls) {
    if (!inningsMap.has(ball.innings)) {
      inningsMap.set(ball.innings, {
        inningsNumber: ball.innings,
        battingTeam: ball.battingTeam,
        bowlingTeam: ball.bowlingTeam,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        fours: 0,
        sixes: 0,
        dots: 0,
        extras: { wide: 0, noball: 0, bye: 0, legbye: 0, total: 0 },
        batters: new Map(),
        bowlers: new Map(),
        oversMap: new Map(),
        fallOfWickets: [],
      });
    }

    const inn = inningsMap.get(ball.innings);
    inn.runs += ball.totalRuns;
    if (ball.isLegal) inn.legalBalls += 1;
    if (ball.isBoundary) inn.fours += 1;
    if (ball.isSix) inn.sixes += 1;
    if (ball.isLegal && ball.totalRuns === 0 && !ball.isWicket) inn.dots += 1;

    if (ball.extras && ball.extras.type !== 'none') {
      inn.extras[ball.extras.type] = (inn.extras[ball.extras.type] || 0) + ball.extras.runs;
      inn.extras.total += ball.extras.runs;
    }

    // Batter stats
    if (!inn.batters.has(ball.batter)) {
      inn.batters.set(ball.batter, {
        name: ball.batter,
        team: ball.battingTeam,
        innings: ball.innings,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        dismissal: '',
      });
    }
    const bStat = inn.batters.get(ball.batter);
    if (ball.extras?.type !== 'wide') bStat.balls += 1;
    bStat.runs += ball.runs;
    if (ball.isBoundary) bStat.fours += 1;
    if (ball.isSix) bStat.sixes += 1;

    // Bowler stats
    if (!inn.bowlers.has(ball.bowler)) {
      inn.bowlers.set(ball.bowler, {
        name: ball.bowler,
        team: ball.bowlingTeam,
        innings: ball.innings,
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
      });
    }
    const bwStat = inn.bowlers.get(ball.bowler);
    if (ball.isLegal) bwStat.legalBalls += 1;
    if (ball.extras?.type === 'wide') {
      bwStat.wides += 1;
      bwStat.runsConceded += ball.extras.runs;
    } else if (ball.extras?.type === 'noball') {
      bwStat.noBalls += 1;
      bwStat.runsConceded += ball.totalRuns;
    } else if (ball.extras?.type === 'none') {
      bwStat.runsConceded += ball.runs;
    }

    if (ball.isWicket) {
      inn.wickets += 1;
      bStat.isOut = true;
      bStat.dismissal = ball.wicket?.type || 'out';
      if ((ball.wicket?.type || '').toLowerCase() !== 'run out') {
        bwStat.wickets += 1;
      }
      inn.fallOfWickets.push({
        wicket: inn.wickets,
        score: `${inn.runs}/${inn.wickets}`,
        over: ball.overLabel,
        playerOut: ball.wicket?.playerOut || ball.batter,
        bowler: ball.bowler,
        type: ball.wicket?.type || 'out',
      });
    }

    // Over grouping
    if (!inn.oversMap.has(ball.over)) {
      inn.oversMap.set(ball.over, {
        over: ball.over,
        innings: ball.innings,
        bowler: ball.bowler,
        runs: 0,
        wickets: 0,
        fours: 0,
        sixes: 0,
        balls: [],
      });
    }
    const ov = inn.oversMap.get(ball.over);
    ov.runs += ball.totalRuns;
    if (ball.isWicket) ov.wickets += 1;
    if (ball.isBoundary) ov.fours += 1;
    if (ball.isSix) ov.sixes += 1;
    ov.balls.push({
      seq: ball.seq,
      overLabel: ball.overLabel,
      batter: ball.batter,
      bowler: ball.bowler,
      badge: ball.badge,
      totalRuns: ball.totalRuns,
      isWicket: ball.isWicket,
    });
  }

  const inningsStats = Array.from(inningsMap.values())
    .sort((a, b) => a.inningsNumber - b.inningsNumber)
    .map((inn) => {
      const batters = Array.from(inn.batters.values())
        .map((b) => ({
          ...b,
          strikeRate: b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(1)) : 0,
        }))
        .sort((a, b) => b.runs - a.runs || a.balls - b.balls);

      const bowlers = Array.from(inn.bowlers.values())
        .map((bw) => ({
          ...bw,
          overs: formatOvers(bw.legalBalls),
          economy: bw.legalBalls > 0 ? Number(((bw.runsConceded * 6) / bw.legalBalls).toFixed(2)) : 0,
        }))
        .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);

      const overs = Array.from(inn.oversMap.values()).sort((a, b) => a.over - b.over);

      return {
        inningsNumber: inn.inningsNumber,
        battingTeam: inn.battingTeam,
        bowlingTeam: inn.bowlingTeam,
        runs: inn.runs,
        wickets: inn.wickets,
        legalBalls: inn.legalBalls,
        overs: formatOvers(inn.legalBalls),
        runRate: calculateRunRate(inn.runs, inn.legalBalls),
        fours: inn.fours,
        sixes: inn.sixes,
        dots: inn.dots,
        extras: inn.extras,
        batters,
        bowlers,
        fallOfWickets: inn.fallOfWickets,
        overSummaries: overs,
      };
    });

  const allBatters = inningsStats.flatMap((i) => i.batters).sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const allBowlers = inningsStats
    .flatMap((i) => i.bowlers)
    .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);

  const currentInnStat =
    inningsStats.find((i) => i.inningsNumber === match.currentInnings) ||
    inningsStats[inningsStats.length - 1] ||
    null;

  const inn1 = inningsStats.find((i) => i.inningsNumber === 1) || null;
  const inn2 = inningsStats.find((i) => i.inningsNumber === 2) || null;
  const target = inn1 && match.currentInnings === 2 ? inn1.runs + 1 : null;
  const requiredRunRate =
    target && inn2
      ? calculateRequiredRunRate(target, inn2.runs, inn2.legalBalls, match.totalOvers)
      : null;

  const lastBall = balls[balls.length - 1] || null;
  const lastOver =
    currentInnStat && currentInnStat.overSummaries.length > 0
      ? currentInnStat.overSummaries[currentInnStat.overSummaries.length - 1]
      : null;

  return {
    matchId: match.matchId,
    title: match.title,
    venue: match.venue,
    status: match.status,
    resultText: match.resultText,
    totalOvers: match.totalOvers,
    currentCycle: match.currentCycle,
    currentInnings: match.currentInnings,
    totalDeliveriesRecorded: balls.length,
    totals: {
      runs: inningsStats.reduce((sum, i) => sum + i.runs, 0),
      wickets: inningsStats.reduce((sum, i) => sum + i.wickets, 0),
      fours: inningsStats.reduce((sum, i) => sum + i.fours, 0),
      sixes: inningsStats.reduce((sum, i) => sum + i.sixes, 0),
      dots: inningsStats.reduce((sum, i) => sum + i.dots, 0),
      extras: inningsStats.reduce((sum, i) => sum + i.extras.total, 0),
      wides: inningsStats.reduce((sum, i) => sum + i.extras.wide, 0),
      noBalls: inningsStats.reduce((sum, i) => sum + i.extras.noball, 0),
    },
    target,
    requiredRunRate,
    currentInningsStats: currentInnStat,
    innings: inningsStats.map(({ overSummaries, ...rest }) => rest),
    overLookup: inningsStats.flatMap((i) => i.overSummaries),
    topScorer: allBatters[0] || null,
    bestBowler: allBowlers[0] || null,
    lastOver,
    lastBall: lastBall
      ? {
          seq: lastBall.seq,
          overLabel: lastBall.overLabel,
          batter: lastBall.batter,
          bowler: lastBall.bowler,
          badge: lastBall.badge,
          totalRuns: lastBall.totalRuns,
          isWicket: lastBall.isWicket,
          commentary: lastBall.commentary,
        }
      : null,
  };
}

/**
 * Classify user question against available stored match stats and produce a
 * strictly grounded deterministic answer (or explicit unsupported refusal).
 */
function analyzeQuestion(question, stats) {
  const q = String(question || '').trim().toLowerCase();
  if (!q) {
    return { supported: false, deterministicAnswer: REFUSAL_MESSAGE, focusedData: null };
  }

  // Explicit out-of-scope / unstored external facts
  const outOfScopePatterns = [
    /\b(weather|temperature|rain\s+forecast|humidity|wind\s+speed|forecast)\b/,
    /\b(career|lifetime|ipl\s+history|world\s+cup|trophy|ranking|net\s+worth|salary|age|birthday|wife|height|coach|owner)\b/,
    /\b(who\s+will\s+win|predict|guarantee|betting|odds|dream11|fantasy)\b/,
    /\b(pitch\s+report|umpire|referee|tv\s+channel|ticket|price|president|capital\s+of|recipe|code|python)\b/,
    /\b(next\s+match|head\s+to\s+head|last\s+year|previous\s+season|202[0-5])\b/,
  ];
  if (outOfScopePatterns.some((re) => re.test(q))) {
    return { supported: false, deterministicAnswer: REFUSAL_MESSAGE, focusedData: null };
  }

  if (stats.totalDeliveriesRecorded === 0) {
    return {
      supported: true,
      deterministicAnswer: `No deliveries have been bowled yet in ${stats.title}. The current score is 0/0 after 0.0 overs.`,
      focusedData: { match: stats.title, deliveries: 0, score: '0/0', overs: '0.0' },
    };
  }

  const cur = stats.currentInningsStats;

  // Specific over question: e.g. "over 3", "3rd over"
  const overMatch = q.match(/\bover\s+(\d{1,2})\b/) || q.match(/\b(\d{1,2})(?:st|nd|rd|th)\s+over\b/);
  if (overMatch) {
    const overNum = Number.parseInt(overMatch[1], 10);
    const innNum = /\b(first|1st|innings\s*1)\b/.test(q)
      ? 1
      : /\b(second|2nd|innings\s*2)\b/.test(q)
        ? 2
        : stats.currentInnings;
    const foundOver = stats.overLookup.find((o) => o.innings === innNum && o.over === overNum);
    if (!foundOver) {
      return { supported: false, deterministicAnswer: REFUSAL_MESSAGE, focusedData: null };
    }
    const ballSeq = foundOver.balls.map((b) => b.badge).join(', ');
    return {
      supported: true,
      deterministicAnswer: `In innings ${foundOver.innings}, over ${foundOver.over} (bowled by ${foundOver.bowler}), ${foundOver.runs} run${foundOver.runs === 1 ? '' : 's'} were scored with ${foundOver.wickets} wicket${foundOver.wickets === 1 ? '' : 's'}. Deliveries: ${ballSeq}.`,
      focusedData: foundOver,
    };
  }

  // Last over
  if (/\b(last|previous|recent|latest)\s+over\b/.test(q)) {
    const ov = stats.lastOver;
    if (!ov) return { supported: false, deterministicAnswer: REFUSAL_MESSAGE, focusedData: null };
    const ballSeq = ov.balls.map((b) => b.badge).join(', ');
    return {
      supported: true,
      deterministicAnswer: `In the latest over (innings ${ov.innings}, over ${ov.over} by ${ov.bowler}), ${ov.runs} run${ov.runs === 1 ? '' : 's'} were scored and ${ov.wickets} wicket${ov.wickets === 1 ? '' : 's'} fell. Deliveries: ${ballSeq}.`,
      focusedData: ov,
    };
  }

  // Top scorer / leading run scorer
  if (/\b(top\s*scorer|highest\s*scorer|most\s*runs|leading\s*scorer|best\s*bat|who\s*has\s*scored\s*the\s*most)\b/.test(q)) {
    const top = stats.topScorer;
    if (!top) return { supported: false, deterministicAnswer: REFUSAL_MESSAGE, focusedData: null };
    return {
      supported: true,
      deterministicAnswer: `${top.name} (${top.team}) is the top scorer with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}).`,
      focusedData: { topScorer: top, currentInningsTop: cur?.batters?.slice(0, 3) || [] },
    };
  }

  // Best bowler / most wickets
  if (/\b(best\s*bowler|most\s*wickets|leading\s*wicket|top\s*bowler|who\s*took\s*the\s*most\s*wickets)\b/.test(q)) {
    const bw = stats.bestBowler;
    if (!bw) return { supported: false, deterministicAnswer: REFUSAL_MESSAGE, focusedData: null };
    return {
      supported: true,
      deterministicAnswer: `${bw.name} (${bw.team}) leads the bowling with ${bw.wickets} wicket${bw.wickets === 1 ? '' : 's'} for ${bw.runsConceded} runs in ${bw.overs} overs (economy ${bw.economy}).`,
      focusedData: { bestBowler: bw, topBowlers: cur?.bowlers?.slice(0, 3) || [] },
    };
  }

  // Sixes / fours / boundaries
  if (/\b(six|sixes|6s|four|fours|4s|boundar(y|ies))\b/.test(q)) {
    if (/\b(six|sixes|6s)\b/.test(q) && !/\b(four|fours|4s|boundar)\b/.test(q)) {
      const innBreakdown = stats.innings
        .map((i) => `${i.battingTeam}: ${i.sixes}`)
        .join(', ');
      return {
        supported: true,
        deterministicAnswer: `There have been ${stats.totals.sixes} six${stats.totals.sixes === 1 ? '' : 'es'} hit in this match (${innBreakdown}).`,
        focusedData: { totalSixes: stats.totals.sixes, byInnings: stats.innings.map((i) => ({ innings: i.inningsNumber, team: i.battingTeam, sixes: i.sixes })) },
      };
    }
    if (/\b(four|fours|4s)\b/.test(q) && !/\b(six|sixes|6s)\b/.test(q)) {
      const innBreakdown = stats.innings
        .map((i) => `${i.battingTeam}: ${i.fours}`)
        .join(', ');
      return {
        supported: true,
        deterministicAnswer: `There have been ${stats.totals.fours} four${stats.totals.fours === 1 ? '' : 's'} hit in this match (${innBreakdown}).`,
        focusedData: { totalFours: stats.totals.fours, byInnings: stats.innings.map((i) => ({ innings: i.inningsNumber, team: i.battingTeam, fours: i.fours })) },
      };
    }
    return {
      supported: true,
      deterministicAnswer: `So far there have been ${stats.totals.fours} fours and ${stats.totals.sixes} sixes (${stats.totals.fours + stats.totals.sixes} total boundaries) in the match.`,
      focusedData: { totalFours: stats.totals.fours, totalSixes: stats.totals.sixes },
    };
  }

  // Run rate / required run rate
  if (/\b(run\s*rate|rrr|crr|economy)\b/.test(q)) {
    const rrrText =
      stats.requiredRunRate !== null
        ? ` Required run rate for the target of ${stats.target} is ${stats.requiredRunRate}.`
        : '';
    return {
      supported: true,
      deterministicAnswer: `${cur.battingTeam}'s current run rate is ${cur.runRate} (${cur.runs}/${cur.wickets} in ${cur.overs} overs).${rrrText}`,
      focusedData: {
        battingTeam: cur.battingTeam,
        runRate: cur.runRate,
        score: `${cur.runs}/${cur.wickets}`,
        overs: cur.overs,
        target: stats.target,
        requiredRunRate: stats.requiredRunRate,
      },
    };
  }

  // Extras / wides / no-balls
  if (/\b(extra|extras|wide|wides|no[\s-]?ball|no[\s-]?balls|bye|leg[\s-]?bye)\b/.test(q)) {
    return {
      supported: true,
      deterministicAnswer: `${cur.battingTeam} has ${cur.extras.total} extra${cur.extras.total === 1 ? '' : 's'} in innings ${cur.inningsNumber} (wides: ${cur.extras.wide}, no-balls: ${cur.extras.noball}, byes: ${cur.extras.bye}, leg-byes: ${cur.extras.legbye}). Match total extras: ${stats.totals.extras}.`,
      focusedData: { currentExtras: cur.extras, totalMatchExtras: stats.totals.extras },
    };
  }

  // Wickets / fall of wickets
  if (/\b(wicket|wickets|out|dismissed|fall\s+of\s+wickets)\b/.test(q)) {
    const lastFow = cur.fallOfWickets[cur.fallOfWickets.length - 1];
    const fowNote = lastFow
      ? ` Most recent dismissal: ${lastFow.playerOut} (${lastFow.type}, bowled by ${lastFow.bowler}) at ${lastFow.score} (${lastFow.over} ov).`
      : '';
    return {
      supported: true,
      deterministicAnswer: `${cur.wickets} wicket${cur.wickets === 1 ? '' : 's'} ${cur.wickets === 1 ? 'has' : 'have'} fallen in innings ${cur.inningsNumber} (${cur.battingTeam}: ${cur.runs}/${cur.wickets} in ${cur.overs} overs). Total match wickets: ${stats.totals.wickets}.${fowNote}`,
      focusedData: {
        currentInnings: cur.inningsNumber,
        battingTeam: cur.battingTeam,
        wickets: cur.wickets,
        fallOfWickets: cur.fallOfWickets,
        totalMatchWickets: stats.totals.wickets,
      },
    };
  }

  // Last ball / latest delivery
  if (/\b(last\s+ball|latest\s+ball|previous\s+ball|just\s+happened)\b/.test(q)) {
    const lb = stats.lastBall;
    return {
      supported: true,
      deterministicAnswer: `Last delivery (${lb.overLabel}): ${lb.bowler} to ${lb.batter} — ${lb.isWicket ? 'WICKET' : `${lb.totalRuns} run${lb.totalRuns === 1 ? '' : 's'}`} (${lb.badge}). ${lb.commentary || ''}`.trim(),
      focusedData: lb,
    };
  }

  // Score / runs / target / overs / status / summary
  if (/\b(score|runs|overs|target|status|summary|match|happening|innings|chasing|need|won|result)\b/.test(q)) {
    const innText = stats.innings
      .map((i) => `${i.battingTeam}: ${i.runs}/${i.wickets} (${i.overs} ov, RR ${i.runRate})`)
      .join(' | ');
    const extra = stats.resultText
      ? ` Result: ${stats.resultText}.`
      : stats.target
        ? ` Target: ${stats.target}${stats.requiredRunRate !== null ? ` (RRR ${stats.requiredRunRate})` : ''}.`
        : '';
    return {
      supported: true,
      deterministicAnswer: `${stats.title} — ${innText}.${extra}`,
      focusedData: {
        title: stats.title,
        status: stats.status,
        innings: stats.innings.map((i) => ({
          inningsNumber: i.inningsNumber,
          battingTeam: i.battingTeam,
          runs: i.runs,
          wickets: i.wickets,
          overs: i.overs,
          runRate: i.runRate,
        })),
        target: stats.target,
        requiredRunRate: stats.requiredRunRate,
        resultText: stats.resultText,
        topScorer: stats.topScorer,
        bestBowler: stats.bestBowler,
      },
    };
  }

  // Specific player lookup if their name appears in the question
  const allPlayers = [
    ...stats.innings.flatMap((i) => i.batters.map((b) => ({ kind: 'batter', data: b }))),
    ...stats.innings.flatMap((i) => i.bowlers.map((bw) => ({ kind: 'bowler', data: bw }))),
  ];
  const matchedPlayers = allPlayers.filter((p) => {
    const full = p.data.name.toLowerCase();
    const parts = full.split(' ');
    return q.includes(full) || parts.some((part) => part.length >= 4 && q.includes(part));
  });

  if (matchedPlayers.length > 0) {
    const summaries = matchedPlayers.slice(0, 3).map((p) => {
      if (p.kind === 'batter') {
        const b = p.data;
        return `${b.name} batted for ${b.runs} runs off ${b.balls} balls (${b.fours} fours, ${b.sixes} sixes, SR ${b.strikeRate}${b.isOut ? `, ${b.dismissal}` : ', not out'})`;
      }
      const bw = p.data;
      return `${bw.name} bowled ${bw.overs} overs for ${bw.runsConceded} runs and ${bw.wickets} wicket${bw.wickets === 1 ? '' : 's'} (Econ ${bw.economy})`;
    });
    return {
      supported: true,
      deterministicAnswer: `${summaries.join('; ')}.`,
      focusedData: matchedPlayers.slice(0, 4),
    };
  }

  // Otherwise refuse honestly rather than letting the LLM hallucinate
  return { supported: false, deterministicAnswer: REFUSAL_MESSAGE, focusedData: null };
}

module.exports = { computeVerifiedMatchStats, analyzeQuestion };
