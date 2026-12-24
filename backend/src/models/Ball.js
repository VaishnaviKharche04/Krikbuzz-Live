const mongoose = require('mongoose');

const ballSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    cycle: {
      type: Number,
      required: true,
      default: 1,
    },
    seq: {
      type: Number,
      required: true,
      min: 1,
    },
    innings: {
      type: Number,
      required: true,
      min: 1,
      max: 2,
    },
    over: {
      type: Number,
      required: true,
      min: 1,
    },
    ballInOver: {
      type: Number,
      required: true,
      min: 1,
    },
    legalBallsAfter: {
      type: Number,
      required: true,
      min: 0,
    },
    overLabel: {
      type: String,
      required: true,
    },
    battingTeam: {
      type: String,
      required: true,
    },
    bowlingTeam: {
      type: String,
      required: true,
    },
    batter: {
      type: String,
      required: true,
    },
    nonStriker: {
      type: String,
      required: true,
    },
    bowler: {
      type: String,
      required: true,
    },
    runs: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    extras: {
      type: {
        type: String,
        enum: ['none', 'wide', 'noball', 'bye', 'legbye'],
        default: 'none',
      },
      runs: {
        type: Number,
        default: 0,
        min: 0,
      },
    },
    totalRuns: {
      type: Number,
      required: true,
      min: 0,
    },
    isLegal: {
      type: Boolean,
      required: true,
      default: true,
    },
    isBoundary: {
      type: Boolean,
      default: false,
    },
    isSix: {
      type: Boolean,
      default: false,
    },
    isWicket: {
      type: Boolean,
      default: false,
    },
    wicket: {
      type: {
        type: String,
        default: '',
      },
      playerOut: {
        type: String,
        default: '',
      },
      fielder: {
        type: String,
        default: '',
      },
    },
    badge: {
      type: String,
      default: '0',
    },
    shotType: {
      type: String,
      default: '',
    },
    commentary: {
      type: String,
      default: '',
    },
    commentarySource: {
      type: String,
      enum: ['pending', 'ai', 'template'],
      default: 'pending',
    },
    scoreAfter: {
      runs: { type: Number, required: true },
      wickets: { type: Number, required: true },
      legalBalls: { type: Number, required: true },
      overs: { type: String, required: true },
      runRate: { type: Number, required: true },
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: false,
  }
);

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1 });
ballSchema.index({ matchId: 1, timestamp: -1 });

module.exports = mongoose.model('Ball', ballSchema);
