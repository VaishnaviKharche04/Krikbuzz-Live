const bcrypt = require('bcryptjs');
const config = require('../config/env');
const User = require('../models/User');
const Match = require('../models/Match');
const { createEmptyInnings } = require('../utils/cricket');

const DEMO_TEAM_A = {
  name: 'Mumbai Strikers',
  shortName: 'MST',
  color: '#38bdf8',
  squad: [
    'Aarav Sharma',
    'Rohan Deshmukh',
    'Ishaan Verma',
    'Kabir Nair',
    'Surya Menon',
    'Dev Kulkarni',
    'Kunal Joshi',
    'Pranav Rao',
    'Harsh Iyer',
    'Siddharth More',
    'Neeraj Pawar',
  ],
  bowlers: ['Pranav Rao', 'Harsh Iyer', 'Siddharth More', 'Neeraj Pawar', 'Dev Kulkarni'],
};

const DEMO_TEAM_B = {
  name: 'Bengaluru Warriors',
  shortName: 'BWR',
  color: '#ef4444',
  squad: [
    'Vikram Patel',
    'Arjun Reddy',
    'Manav Bhat',
    'Nikhil Gowda',
    'Raghav Shetty',
    'Tanmay Kapoor',
    'Yash Jain',
    'Varun Chopra',
    'Omkar Singh',
    'Aditya Pillai',
    'Sameer Khan',
  ],
  bowlers: ['Varun Chopra', 'Omkar Singh', 'Aditya Pillai', 'Sameer Khan', 'Tanmay Kapoor'],
};

const SECOND_TEAM_A = {
  name: 'Chennai Kings',
  shortName: 'CHK',
  color: '#facc15',
  squad: [
    'Karthik Subramanian',
    'Ravi Shankar',
    'Deepak Krishnan',
    'Sandeep Natarajan',
    'Vignesh Kumar',
    'Ajay Rathi',
    'Mohan Das',
    'Nitin Agarwal',
    'Gaurav Mishra',
    'Ashwin Murthy',
    'Pavan Yadav',
  ],
  bowlers: ['Nitin Agarwal', 'Gaurav Mishra', 'Ashwin Murthy', 'Pavan Yadav', 'Vignesh Kumar'],
};

const SECOND_TEAM_B = {
  name: 'Delhi Titans',
  shortName: 'DTT',
  color: '#818cf8',
  squad: [
    'Aryan Malhotra',
    'Sahil Verma',
    'Rishabh Bansal',
    'Karan Saxena',
    'Tushar Sethi',
    'Vivek Gupta',
    'Ankit Tiwari',
    'Shubham Rana',
    'Mayank Joshi',
    'Harshit Chauhan',
    'Zaid Ahmed',
  ],
  bowlers: ['Shubham Rana', 'Mayank Joshi', 'Harshit Chauhan', 'Zaid Ahmed', 'Ankit Tiwari'],
};

async function seedAdmin() {
  if (!config.adminEmail || !config.adminPassword) {
    console.log('[seed] ADMIN_EMAIL / ADMIN_PASSWORD not set — skipping admin account seed.');
    return null;
  }

  const existing = await User.findOne({ email: config.adminEmail });
  if (existing) {
    if (existing.role !== 'admin') {
      existing.role = 'admin';
      await existing.save();
    }
    return existing;
  }

  const passwordHash = await bcrypt.hash(config.adminPassword, 10);
  const admin = await User.create({
    name: config.adminName || 'Match Admin',
    email: config.adminEmail,
    passwordHash,
    role: 'admin',
  });
  console.log(`[seed] Created admin account (${admin.email}).`);
  return admin;
}

async function seedMatches() {
  const existingDemo = await Match.findOne({ matchId: 'demo' });
  if (!existingDemo) {
    const inn1 = createEmptyInnings({
      inningsNumber: 1,
      battingTeam: DEMO_TEAM_A,
      bowlingTeam: DEMO_TEAM_B,
    });

    await Match.findOneAndUpdate(
      { matchId: 'demo' },
      {
        $setOnInsert: {
          matchId: 'demo',
          title: 'Mumbai Strikers vs Bengaluru Warriors',
          series: 'Krikbuzz Premier League 2026',
          venue: 'Wankhede Stadium, Mumbai',
          format: 'T20',
          totalOvers: 20,
          status: 'live',
          isDemo: true,
          simulatorEnabled: true,
          teamA: DEMO_TEAM_A,
          teamB: DEMO_TEAM_B,
          tossText: 'Mumbai Strikers won the toss and elected to bat first',
          currentCycle: 1,
          currentInnings: 1,
          innings: [inn1],
          lastSeq: 0,
          recentBalls: [],
          resultText: '',
        },
      },
      { upsert: true, new: true }
    );
    console.log('[seed] Created always-live demo match (matchId: "demo").');
  } else if (!existingDemo.isDemo) {
    existingDemo.isDemo = true;
    await existingDemo.save();
  }

  const existingSecond = await Match.findOne({ matchId: 'chk-vs-dtt' });
  if (!existingSecond) {
    const inn1 = createEmptyInnings({
      inningsNumber: 1,
      battingTeam: SECOND_TEAM_A,
      bowlingTeam: SECOND_TEAM_B,
    });
    await Match.findOneAndUpdate(
      { matchId: 'chk-vs-dtt' },
      {
        $setOnInsert: {
          matchId: 'chk-vs-dtt',
          title: 'Chennai Kings vs Delhi Titans',
          series: 'Krikbuzz Premier League 2026',
          venue: 'MA Chidambaram Stadium, Chennai',
          format: 'T20',
          totalOvers: 20,
          status: 'upcoming',
          isDemo: false,
          simulatorEnabled: false,
          teamA: SECOND_TEAM_A,
          teamB: SECOND_TEAM_B,
          tossText: 'Scheduled — toss pending',
          currentCycle: 1,
          currentInnings: 1,
          innings: [inn1],
          lastSeq: 0,
          recentBalls: [],
          resultText: '',
        },
      },
      { upsert: true, new: true }
    );
    console.log('[seed] Created secondary match (matchId: "chk-vs-dtt").');
  }
}

module.exports = {
  DEMO_TEAM_A,
  DEMO_TEAM_B,
  seedAdmin,
  seedMatches,
};
