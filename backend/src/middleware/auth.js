const jwt = require('jsonwebtoken');
const config = require('../config/env');
const User = require('../models/User');
const { HttpError } = require('../utils/sanitize');

function signToken(user) {
  return jwt.sign(
    {
      sub: user._id ? user._id.toString() : user.id,
      role: user.role,
      email: user.email,
      name: user.name,
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

function extractBearerToken(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

async function requireAuth(req, _res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw new HttpError(401, 'Authentication required. Please provide a Bearer token.');
    }

    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch (err) {
      throw new HttpError(401, 'Invalid or expired authentication token.');
    }

    const user = await User.findById(payload.sub);
    if (!user) {
      throw new HttpError(401, 'Account no longer exists.');
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

async function optionalAuth(req, _res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      req.user = null;
      return next();
    }
    const payload = jwt.verify(token, config.jwtSecret);
    const user = await User.findById(payload.sub);
    req.user = user || null;
    next();
  } catch {
    req.user = null;
    next();
  }
}

function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new HttpError(401, 'Authentication required.'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new HttpError(403, `Forbidden. Required role: ${allowedRoles.join(' or ')}.`)
      );
    }
    next();
  };
}

module.exports = { signToken, requireAuth, optionalAuth, requireRole };
