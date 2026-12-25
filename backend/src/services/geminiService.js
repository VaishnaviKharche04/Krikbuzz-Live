const { GoogleGenerativeAI } = require('@google/generative-ai');
const config = require('../config/env');

const REFUSAL_MESSAGE = "I don't have enough match data to answer that question.";

// Obvious severe abuse / threat patterns rejected immediately before LLM call.
const SEVERE_BLOCK_PATTERNS = [
  /\b(kill\s+yourself|kys)\b/i,
  /\b(i\s+will\s+kill\s+you|murder\s+you|bomb\s+threat)\b/i,
  /\b(fuck\s+you|motherfucker|bitch|cunt|bastard|asshole|slut|whore)\b/i,
  /\b(nigger|faggot|retard|chutiya|madarchod|bhenchod|randi)\b/i,
];

let customModelFactory = null;
let cachedClient = null;
let cachedKey = null;

function setCustomProvider(provider) {
  customModelFactory = provider;
}

function isGeminiConfigured() {
  return Boolean(customModelFactory || config.groqApiKey || config.geminiApiKey);
}

function createGroqModel(systemInstruction, modelOverride = null) {
  return {
    async generateContent(prompt) {
      const messages = [];
      if (systemInstruction) {
        messages.push({ role: 'system', content: systemInstruction });
      }
      messages.push({ role: 'user', content: String(prompt) });

      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.groqApiKey}`,
        },
        body: JSON.stringify({
          model: modelOverride || config.groqModel,
          messages,
          temperature: 0.3,
          max_tokens: 1000,
        }),
      });

      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Groq API error ${res.status}: ${body.slice(0, 160)}`);
      }

      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content || '';
      return { response: { text: () => text } };
    },
  };
}

function getModel(systemInstruction, modelOverride = null) {
  if (customModelFactory) {
    return customModelFactory({ systemInstruction });
  }
  if (config.groqApiKey) {
    return createGroqModel(systemInstruction, modelOverride);
  }
  if (!config.geminiApiKey) {
    return null;
  }
  if (!cachedClient || cachedKey !== config.geminiApiKey) {
    cachedClient = new GoogleGenerativeAI(config.geminiApiKey);
    cachedKey = config.geminiApiKey;
  }
  return cachedClient.getGenerativeModel({
    model: config.geminiModel,
    ...(systemInstruction ? { systemInstruction } : {}),
  });
}

function withTimeout(promise, timeoutMs, label) {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Deterministic factual commentary built strictly from the delivery's own data.
 * Used only as a non-blocking fallback when Gemini is unavailable.
 */
function buildTemplateCommentary(ball) {
  const { batter, bowler, runs, extras, isWicket, wicket, shotType, scoreAfter, overLabel } = ball;
  const shot = shotType ? ` with a ${shotType}` : '';

  if (isWicket) {
    const type = wicket?.type ? ` (${wicket.type})` : '';
    const fielder = wicket?.fielder ? `, taken by ${wicket.fielder}` : '';
    return `${overLabel} — WICKET! ${bowler} dismisses ${batter}${type}${fielder}. Score moves to ${scoreAfter.runs}/${scoreAfter.wickets}.`;
  }
  if (extras?.type === 'wide') {
    return `${overLabel} — Wide bowled by ${bowler}; ${extras.runs} extra run${extras.runs === 1 ? '' : 's'} added to the total.`;
  }
  if (extras?.type === 'noball') {
    return runs > 0
      ? `${overLabel} — No-ball from ${bowler}! ${batter} takes ${runs} off the bat (${ball.totalRuns} total).`
      : `${overLabel} — No-ball from ${bowler}. Extra run added; free ball coming up.`;
  }
  if (extras?.type === 'bye') {
    return `${overLabel} — ${extras.runs} bye${extras.runs === 1 ? '' : 's'} taken off ${bowler}'s delivery.`;
  }
  if (extras?.type === 'legbye') {
    return `${overLabel} — ${extras.runs} leg-bye${extras.runs === 1 ? '' : 's'} off ${batter}'s pads from ${bowler}.`;
  }
  if (runs === 6) {
    return `${overLabel} — SIX! ${batter} clears the ropes${shot} off ${bowler}.`;
  }
  if (runs === 4) {
    return `${overLabel} — FOUR! ${batter} sends it to the boundary${shot} off ${bowler}.`;
  }
  if (runs === 0) {
    return `${overLabel} — Dot ball. ${bowler} keeps ${batter} quiet${shot}.`;
  }
  return `${overLabel} — ${runs} run${runs === 1 ? '' : 's'} taken by ${batter} off ${bowler}${shot}.`;
}

/**
 * Generate one concise AI commentary line strictly from factual ball data.
 * Never throws; returns { text, source: 'ai' | 'template' }.
 */
async function generateBallCommentary(ball) {
  const model = getModel(
    'You are a crisp live cricket commentator. Write exactly ONE short, energetic sentence (max 24 words) describing ONLY the delivery JSON provided. NEVER invent player career stats, history, weather, crowd details, or future events. Do not wrap in quotes.'
  );

  if (!model) {
    return { text: buildTemplateCommentary(ball), source: 'template' };
  }

  const factPayload = {
    over: ball.overLabel,
    batter: ball.batter,
    bowler: ball.bowler,
    runsOffBat: ball.runs,
    extras: ball.extras,
    totalRunsOnBall: ball.totalRuns,
    isWicket: ball.isWicket,
    wicket: ball.isWicket ? ball.wicket : null,
    shotType: ball.shotType || null,
    scoreAfter: `${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}`,
  };

  try {
    const result = await withTimeout(
      model.generateContent(`Describe this single cricket delivery:\n${JSON.stringify(factPayload)}`),
      7000,
      'Groq commentary'
    );
    const text = (result?.response?.text?.() || '').replace(/\s+/g, ' ').trim();
    if (!text) {
      return { text: buildTemplateCommentary(ball), source: 'template' };
    }
    return { text: text.slice(0, 260), source: 'ai' };
  } catch (err) {
    console.warn('[ai] Commentary fallback activated:', err.message);
    return { text: buildTemplateCommentary(ball), source: 'template' };
  }
}

/**
 * Moderate fan chat messages.
 * FAIL-SAFE CONTRACT:
 * - Returns { allowed: false, reason, source: 'policy' | 'gemini' } for abusive messages (HTTP 422).
 * - Throws { serviceUnavailable: true } if Gemini is missing or fails (HTTP 503),
 *   so potentially abusive messages are NEVER silently allowed.
 */
async function moderateChatMessage(text) {
  for (const pattern of SEVERE_BLOCK_PATTERNS) {
    if (pattern.test(text)) {
      return {
        allowed: false,
        reason: 'Message violates community guidelines (abusive or threatening language).',
        source: 'policy',
      };
    }
  }

  const model = getModel(
    'You are a strict chat moderator for a public live cricket match centre. Classify whether the user message is safe to publish. Block hate speech, slurs, profanity, harassment, personal attacks, threats, sexually explicit content, self-harm, scams, or spam. Allow normal sports banter, cheers, predictions, and respectful criticism of play. Respond with ONLY compact JSON: {"allowed":true,"reason":""} or {"allowed":false,"reason":"short reason"}.',
    'openai/gpt-oss-safeguard-20b'
  );

  if (!model) {
    const err = new Error('AI moderation service is unavailable (GROQ_API_KEY not configured).');
    err.serviceUnavailable = true;
    throw err;
  }

  try {
    const result = await withTimeout(
      model.generateContent(`Classify this fan chat message:\n${JSON.stringify({ text })}`),
      6500,
      'Groq moderation'
    );
    const raw = (result?.response?.text?.() || '').trim();
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('Malformed moderation JSON response.');
    }
    const parsed = JSON.parse(jsonMatch[0]);
    if (typeof parsed.allowed !== 'boolean') {
      throw new Error('Moderation response missing boolean allowed field.');
    }
    return {
      allowed: parsed.allowed,
      reason: parsed.allowed
        ? ''
        : String(parsed.reason || 'Message flagged as inappropriate.').slice(0, 180),
      source: config.groqApiKey ? 'groq' : 'gemini',
    };
  } catch (err) {
    console.error('[ai] Moderation failed closed:', err.message);
    const safeErr = new Error('Chat moderation service is temporarily unavailable. Please try again shortly.');
    safeErr.serviceUnavailable = true;
    throw safeErr;
  }
}

/**
 * Format a verified Ask-the-Match answer via Gemini using ONLY backend-computed facts.
 * Falls back cleanly to the deterministic verified answer if Gemini is unavailable.
 */
async function answerWithVerifiedData({ question, verifiedData, deterministicAnswer, supported }) {
  if (!supported) {
    return { answer: REFUSAL_MESSAGE, source: 'grounded-refusal' };
  }

  const model = getModel(
    `You are "Ask the Match", a strictly grounded cricket match assistant.
Answer the user's question in 1-3 clear sentences using ONLY the exact numbers, names, and facts in VERIFIED_MATCH_DATA.
Rules:
1. NEVER invent, guess, extrapolate, or recall outside statistics.
2. Quote runs, wickets, overs, strike rates, boundaries, and names verbatim from VERIFIED_MATCH_DATA.
3. If the question cannot be fully answered from VERIFIED_MATCH_DATA, reply verbatim: "${REFUSAL_MESSAGE}"`
  );

  if (!model) {
    return { answer: deterministicAnswer, source: 'verified-stats' };
  }

  try {
    const prompt = `QUESTION: ${question}\n\nVERIFIED_MATCH_DATA:\n${JSON.stringify(verifiedData)}`;
    const result = await withTimeout(
      model.generateContent(prompt),
      8000,
      'Groq ask-the-match'
    );
    const text = (result?.response?.text?.() || '').trim();
    if (!text) {
      return { answer: deterministicAnswer, source: 'verified-stats' };
    }
    return { answer: text.slice(0, 900), source: 'ai-grounded' };
  } catch (err) {
    console.warn('[ai] Ask-the-Match falling back to verified deterministic answer:', err.message);
    return { answer: deterministicAnswer, source: 'verified-stats' };
  }
}

module.exports = {
  REFUSAL_MESSAGE,
  setCustomProvider,
  isGeminiConfigured,
  buildTemplateCommentary,
  generateBallCommentary,
  moderateChatMessage,
  answerWithVerifiedData,
};
