const test = require('node:test');
const assert = require('node:assert/strict');
const {
  formatOvers,
  calculateRunRate,
  calculateRequiredRunRate,
  getRunsBucket,
  calculatePredictionPoints,
  createEmptyInnings,
  applyDeliveryToInnings,
  getMatchResultText,
} = require('../src/utils/cricket');

const TEAM_A = {
  name: 'Alpha XI',
  shortName: 'ALX',
  squad: ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11'],
  bowlers: ['A7', 'A8', 'A9', 'A10', 'A11'],
};

const TEAM_B = {
  name: 'Beta XI',
  shortName: 'BTX',
  squad: ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'B10', 'B11'],
  bowlers: ['B7', 'B8', 'B9', 'B10', 'B11'],
};

test('formatOvers never produces decimal .6 overs', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(29), '4.5');
  assert.equal(formatOvers(30), '5.0');
  assert.equal(formatOvers(120), '20.0');
});

test('run rate and required run rate calculations', () => {
  assert.equal(calculateRunRate(0, 0), 0);
  assert.equal(calculateRunRate(9, 6), 9);
  assert.equal(calculateRunRate(45, 30), 9);
  assert.equal(calculateRunRate(10, 8), 7.5);
  assert.equal(calculateRequiredRunRate(121, 61, 60, 20), 6);
  assert.equal(calculateRequiredRunRate(100, 100, 60, 20), 0);
  assert.equal(calculateRequiredRunRate(null, 50, 30, 20), null);
});

test('prediction bucket classification and 10/3/0 scoring', () => {
  assert.equal(getRunsBucket(0), '0-5');
  assert.equal(getRunsBucket(5), '0-5');
  assert.equal(getRunsBucket(6), '6-10');
  assert.equal(getRunsBucket(10), '6-10');
  assert.equal(getRunsBucket(11), '11+');
  assert.equal(getRunsBucket(24), '11+');

  assert.equal(calculatePredictionPoints('0-5', '0-5'), 10);
  assert.equal(calculatePredictionPoints('6-10', '6-10'), 10);
  assert.equal(calculatePredictionPoints('11+', '11+'), 10);

  assert.equal(calculatePredictionPoints('0-5', '6-10'), 3);
  assert.equal(calculatePredictionPoints('6-10', '0-5'), 3);
  assert.equal(calculatePredictionPoints('6-10', '11+'), 3);
  assert.equal(calculatePredictionPoints('11+', '6-10'), 3);

  assert.equal(calculatePredictionPoints('0-5', '11+'), 0);
  assert.equal(calculatePredictionPoints('11+', '0-5'), 0);
});

test('legal and illegal deliveries update overs, runs, extras, and strike correctly', () => {
  const inn = createEmptyInnings({
    inningsNumber: 1,
    battingTeam: TEAM_A,
    bowlingTeam: TEAM_B,
  });

  // 1) Wide: adds 1 extra run, NOT legal, batter balls faced stays 0
  const wd = applyDeliveryToInnings({
    innings: inn,
    battingSquad: TEAM_A.squad,
    bowlerPool: TEAM_B.bowlers,
    totalOvers: 20,
    delivery: { runs: 0, extras: { type: 'wide', runs: 1 }, isWicket: false },
  });
  assert.equal(wd.isLegal, false);
  assert.equal(inn.legalBalls, 0);
  assert.equal(inn.overs, '0.0');
  assert.equal(inn.runs, 1);
  assert.equal(inn.extras.wides, 1);
  assert.equal(inn.startedOver, 1);
  assert.equal(inn.batters[0].balls, 0);

  // 2) No-ball with boundary 4: adds 5 total runs, NOT legal, batter gets 4 & 1 ball
  const nb = applyDeliveryToInnings({
    innings: inn,
    battingSquad: TEAM_A.squad,
    bowlerPool: TEAM_B.bowlers,
    totalOvers: 20,
    delivery: { runs: 4, extras: { type: 'noball', runs: 1 }, isWicket: false },
  });
  assert.equal(nb.isLegal, false);
  assert.equal(nb.totalRuns, 5);
  assert.equal(inn.legalBalls, 0);
  assert.equal(inn.runs, 6);
  assert.equal(inn.extras.noBalls, 1);
  assert.equal(inn.batters[0].runs, 4);
  assert.equal(inn.batters[0].fours, 1);
  assert.equal(inn.batters[0].balls, 1);

  // 3) Bye: legal delivery, adds team run but not bowler runs
  const bye = applyDeliveryToInnings({
    innings: inn,
    battingSquad: TEAM_A.squad,
    bowlerPool: TEAM_B.bowlers,
    totalOvers: 20,
    delivery: { runs: 0, extras: { type: 'bye', runs: 1 }, isWicket: false },
  });
  assert.equal(bye.isLegal, true);
  assert.equal(inn.legalBalls, 1);
  assert.equal(inn.overs, '0.1');
  assert.equal(inn.runs, 7);
  assert.equal(inn.extras.byes, 1);
  assert.equal(inn.striker, 'A2'); // strike rotated on odd bye

  // 4) Leg-bye: legal delivery
  applyDeliveryToInnings({
    innings: inn,
    battingSquad: TEAM_A.squad,
    bowlerPool: TEAM_B.bowlers,
    totalOvers: 20,
    delivery: { runs: 0, extras: { type: 'legbye', runs: 2 }, isWicket: false },
  });
  assert.equal(inn.legalBalls, 2);
  assert.equal(inn.overs, '0.2');
  assert.equal(inn.runs, 9);
  assert.equal(inn.extras.legByes, 2);

  // 5) Bowler completes remaining 4 legal balls (including a wicket and a six)
  applyDeliveryToInnings({
    innings: inn,
    battingSquad: TEAM_A.squad,
    bowlerPool: TEAM_B.bowlers,
    totalOvers: 20,
    delivery: { runs: 6, extras: { type: 'none', runs: 0 }, isWicket: false },
  });
  applyDeliveryToInnings({
    innings: inn,
    battingSquad: TEAM_A.squad,
    bowlerPool: TEAM_B.bowlers,
    totalOvers: 20,
    delivery: {
      runs: 0,
      extras: { type: 'none', runs: 0 },
      isWicket: true,
      wicket: { type: 'caught', fielder: 'B1' },
    },
  });
  assert.equal(inn.wickets, 1);
  assert.equal(inn.striker, 'A3');
  assert.equal(inn.bowlers[0].wickets, 1);

  applyDeliveryToInnings({
    innings: inn,
    battingSquad: TEAM_A.squad,
    bowlerPool: TEAM_B.bowlers,
    totalOvers: 20,
    delivery: { runs: 0, extras: { type: 'none', runs: 0 }, isWicket: false },
  });
  const endOver = applyDeliveryToInnings({
    innings: inn,
    battingSquad: TEAM_A.squad,
    bowlerPool: TEAM_B.bowlers,
    totalOvers: 20,
    delivery: { runs: 0, extras: { type: 'none', runs: 0 }, isWicket: false },
  });

  assert.equal(endOver.overCompleted, true);
  assert.equal(inn.legalBalls, 6);
  assert.equal(inn.overs, '1.0');
  assert.equal(inn.completedOvers, 1);
  assert.equal(inn.runs, 15);
  assert.equal(inn.sixes, 1);
  assert.notEqual(inn.currentBowler, TEAM_B.bowlers[0]); // Bowler rotated
});

test('getMatchResultText handles win by runs, win by wickets, and tie', () => {
  assert.equal(
    getMatchResultText(
      { battingTeam: 'Alpha XI', runs: 150, wickets: 7 },
      { battingTeam: 'Beta XI', runs: 132, wickets: 10 }
    ),
    'Alpha XI won by 18 runs'
  );
  assert.equal(
    getMatchResultText(
      { battingTeam: 'Alpha XI', runs: 150, wickets: 7 },
      { battingTeam: 'Beta XI', runs: 151, wickets: 4 }
    ),
    'Beta XI won by 6 wickets'
  );
  assert.equal(
    getMatchResultText(
      { battingTeam: 'Alpha XI', runs: 150, wickets: 7 },
      { battingTeam: 'Beta XI', runs: 150, wickets: 8 }
    ),
    'Match tied!'
  );
});
