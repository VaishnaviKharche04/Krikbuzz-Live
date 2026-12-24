/**
 * Recursively remove MongoDB operator keys (starting with "$" or containing ".")
 * from plain objects/arrays to defend against NoSQL injection.
 */
function stripMongoOperators(value) {
  if (Array.isArray(value)) {
    return value.map(stripMongoOperators);
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.')) {
        continue;
      }
      clean[key] = stripMongoOperators(val);
    }
    return clean;
  }
  return value;
}

/**
 * Strip ASCII control characters while preserving readable punctuation.
 * Safe user content is also escaped automatically by React JSX on render.
 */
function cleanText(input, maxLength = 300) {
  if (typeof input !== 'string') return '';
  return input
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Escape HTML special characters for any non-JSX rendering context.
 */
function escapeHtml(input) {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function isValidEmail(email) {
  return typeof email === 'string' && email.length <= 120 && EMAIL_REGEX.test(email.trim());
}

function normalizeMatchId(raw) {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function isValidMatchId(matchId) {
  return /^[a-z0-9][a-z0-9-_]{1,58}$/.test(matchId);
}

class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

module.exports = {
  stripMongoOperators,
  cleanText,
  escapeHtml,
  isValidEmail,
  normalizeMatchId,
  isValidMatchId,
  HttpError,
};
