const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Prediction = require('../models/Prediction');
const { signToken } = require('../middleware/auth');
const { cleanText, isValidEmail, HttpError } = require('../utils/sanitize');

async function signup(req, res, next) {
  try {
    const name = cleanText(req.body?.name, 60);
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2) {
      throw new HttpError(400, 'Name must be at least 2 characters long.');
    }
    if (!isValidEmail(email)) {
      throw new HttpError(400, 'Please provide a valid email address.');
    }
    if (password.length < 6) {
      throw new HttpError(400, 'Password must be at least 6 characters long.');
    }
    if (password.length > 128) {
      throw new HttpError(400, 'Password must not exceed 128 characters.');
    }

    const existing = await User.findOne({ email }).lean();
    if (existing) {
      throw new HttpError(409, 'An account with this email already exists.');
    }

    const passwordHash = await bcrypt.hash(password, 10);

    // Public signup always assigns the "fan" role; never trust client-supplied roles.
    const user = await User.create({
      name,
      email,
      passwordHash,
      role: 'fan',
    });

    const token = signToken(user);
    return res.status(201).json({
      token,
      user: user.toSafeJSON(),
    });
  } catch (err) {
    next(err);
  }
}

async function login(req, res, next) {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(email) || !password) {
      throw new HttpError(400, 'Email and password are required.');
    }

    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user) {
      throw new HttpError(401, 'Invalid email or password.');
    }

    const matched = await bcrypt.compare(password, user.passwordHash);
    if (!matched) {
      throw new HttpError(401, 'Invalid email or password.');
    }

    const token = signToken(user);
    return res.status(200).json({
      token,
      user: user.toSafeJSON(),
    });
  } catch (err) {
    next(err);
  }
}

async function me(req, res) {
  return res.status(200).json({ user: req.user.toSafeJSON() });
}

async function profile(req, res, next) {
  try {
    const predictions = await Prediction.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    const scored = predictions.filter((p) => p.scored);
    const totalPoints = scored.reduce((sum, p) => sum + (p.points || 0), 0);
    const exactHits = scored.filter((p) => p.points === 10).length;
    const adjacentHits = scored.filter((p) => p.points === 3).length;

    return res.status(200).json({
      user: req.user.toSafeJSON(),
      stats: {
        totalPredictions: predictions.length,
        scoredPredictions: scored.length,
        pendingPredictions: predictions.length - scored.length,
        exactHits,
        adjacentHits,
        totalPoints,
        accuracy:
          scored.length > 0 ? Number(((exactHits / scored.length) * 100).toFixed(1)) : 0,
      },
      predictions,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { signup, login, me, profile };
