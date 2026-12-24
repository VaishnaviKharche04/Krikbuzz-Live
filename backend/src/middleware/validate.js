const { stripMongoOperators } = require('../utils/sanitize');

function sanitizeRequest(req, _res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = stripMongoOperators(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = stripMongoOperators(req.query);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = stripMongoOperators(req.params);
  }
  next();
}

function notFoundHandler(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, _req, res, _next) {
  // Handle malformed JSON bodies cleanly
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }

  // Handle Mongoose duplicate key errors
  if (err && err.code === 11000) {
    return res.status(409).json({ error: 'Resource already exists.' });
  }

  // Handle Mongoose validation errors
  if (err && err.name === 'ValidationError') {
    const message = Object.values(err.errors || {})
      .map((e) => e.message)
      .join('; ');
    return res.status(400).json({ error: message || 'Validation failed.' });
  }

  const status = err.status || err.statusCode || 500;
  const message =
    status >= 500 ? 'Internal server error.' : err.message || 'Request failed.';

  if (status >= 500) {
    console.error('[error]', err);
  }

  const body = { error: message };
  if (err.details) body.details = err.details;
  return res.status(status).json(body);
}

module.exports = { sanitizeRequest, notFoundHandler, errorHandler };
