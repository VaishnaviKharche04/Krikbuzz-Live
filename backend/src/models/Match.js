const mongoose = require('mongoose');

const teamSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    shortName: { type: String, required: true, trim: true, uppercase: true, maxlength: 5 },
    color: { type: String, default: '#10b981' },
    squad: [{ type: String, trim: true }],
    bowlers: [{ type: String, trim: true }],
  },
  { _id: false }
);

const batterStatSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    runs: { type: Number, default: 0 },
    balls: { type: Number, default: 0 },
    fours: { type: Number, default: 0 },
    sixes: { type: Number, default: 0 },
    isOut: { type: Boolean, default: false },
    dismissal: { type: String, default: '' },
    order: { type: Number, default: 0 },
  },
  { _id: false }
);

const bowlerStatSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    legalBalls: { type: Number, default: 0 },
    runs: { type: Number, default: 0 },
    wickets: { type: Number, default: 0 },
    wides: { type: Number, default: 0 },
    noBalls: { type: Number, default: 0 },
  },
  { _id: false }
);

const fallOfWicketSchema = new mongoose.Schema(
  {
    wicketNumber: { type: Number, required: true },
    score: { type: Number, required: true },
    overs: { type: String, required: true },
    playerOut: { type: String, required: true },
    dismissal: { type: String, default: '' },
  },
  { _id: false }
);

const inningsSchema = new mongoose.Schema(
  {
    inningsNumber: { type: Number, required: true },
    battingTeam: { type: String, required: true },
    battingShortName: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    bowlingShortName: { type: String, required: true },
    runs: { type: Number, default: 0 },
    wickets: { type: Number, default: 0 },
    legalBalls: { type: Number, default: 0 },
    overs: { type: String, default: '0.0' },
    runRate: { type: Number, default: 0 },
    extras: {
      wides: { type: Number, default: 0 },
      noBalls: { type: Number, default: 0 },
      byes: { type: Number, default: 0 },
      legByes: { type: Number, default: 0 },
      total: { type: Number, default: 0 },
    },
    startedOver: { type: Number, default: 0 },
    completedOvers: { type: Number, default: 0 },
    target: { type: Number, default: null },
    completed: { type: Boolean, default: false },
    striker: { type: String, default: '' },
    nonStriker: { type: String, default: '' },
    nextBatterIndex: { type: Number, default: 2 },
    currentBowler: { type: String, default: '' },
    lastOverBowler: { type: String, default: '' },
    bowlerIndex: { type: Number, default: 0 },
    lastWicket: { type: String, default: '' },
    batters: [batterStatSchema],
    bowlers: [bowlerStatSchema],
    fallOfWickets: [fallOfWicketSchema],
    fours: { type: Number, default: 0 },
    sixes: { type: Number, default: 0 },
    dots: { type: Number, default: 0 },
  },
  { _id: false }
);

const recentBallSchema = new mongoose.Schema(
  {
    seq: Number,
    innings: Number,
    over: Number,
    overLabel: String,
    badge: String,
    totalRuns: Number,
    isWicket: Boolean,
    isBoundary: Boolean,
    isSix: Boolean,
    extrasType: String,
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 60,
    },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    series: { type: String, default: 'Krikbuzz Premier League 2026', trim: true },
    venue: { type: String, default: 'Wankhede Stadium, Mumbai', trim: true },
    format: { type: String, enum: ['T20', 'ODI', 'T10', 'T5'], default: 'T20' },
    totalOvers: { type: Number, default: 20, min: 1, max: 50 },
    status: {
      type: String,
      enum: ['upcoming', 'live', 'completed'],
      default: 'live',
      index: true,
    },
    isDemo: { type: Boolean, default: false },
    simulatorEnabled: { type: Boolean, default: false },
    teamA: { type: teamSchema, required: true },
    teamB: { type: teamSchema, required: true },
    tossText: { type: String, default: '' },
    currentCycle: { type: Number, default: 1, min: 1 },
    currentInnings: { type: Number, default: 1, min: 1, max: 2 },
    innings: [inningsSchema],
    lastSeq: { type: Number, default: 0, min: 0 },
    recentBalls: [recentBallSchema],
    resultText: { type: String, default: '' },
    cooldownTicks: { type: Number, default: 0 },
    lockOwner: { type: String, default: null },
    lockUntil: { type: Date, default: null },
    startedAt: { type: Date, default: Date.now },
  },
  {
    timestamps: true,
  }
);

matchSchema.index({ isDemo: 1, status: 1 });

module.exports = mongoose.model('Match', matchSchema);
