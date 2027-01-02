// Copyright (C) 2026 Florian Loitsch.

import { createGrid, DIFFICULTIES, SIZES } from '../engine.js?v=5';
import { DAILY_SIZE, PUZZLE_ALPHABETS, PUZZLE_VERSION, validateDailyDate } from '../generator.js';
import { compileClue, projectClue } from '../regex.js';
import { clueFingerprint, validElapsed, validHintCount } from '../score-time.js';

const SCORE_LIMIT = 25;
const BODY_LIMIT = 4096;
const NO_CACHE = { 'Cache-Control': 'no-store' };

function json(body, status = 200) {
  return Response.json(body, { status, headers: NO_CACHE });
}

function todayInZone(zone) {
  if (zone.length > 64) throw new RangeError('Invalid time zone');
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return date.year + '-' + date.month + '-' + date.day;
}

function readPuzzle(id, zone) {
  if (typeof id !== 'string' || id.length > 125) throw new RangeError('Invalid puzzle');
  const match = /^([^:]+):([^:]+):([3-6]):(.+)$/s.exec(id);
  if (!match) throw new RangeError('Invalid puzzle');
  const [, version, difficulty, rawSize, seed] = match;
  const size = Number(rawSize);
  if (version !== PUZZLE_VERSION || !DIFFICULTIES.includes(difficulty)
      || !SIZES.includes(size) || seed.length > 100) throw new RangeError('Invalid puzzle');

  if (seed.startsWith('daily-')) {
    if (size !== DAILY_SIZE) throw new RangeError('Invalid daily puzzle');
    const date = seed.slice('daily-'.length);
    const today = todayInZone(zone);
    validateDailyDate(date, today);
  }
  return { size, alphabet: PUZZLE_ALPHABETS[difficulty] };
}

async function readJson(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Empty request');
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return JSON.parse(body + decoder.decode());
    bytes += value.byteLength;
    if (bytes > BODY_LIMIT) {
      await reader.cancel();
      throw new Error('Request too large');
    }
    body += decoder.decode(value, { stream: true });
  }
}

function cleanName(value) {
  if (typeof value !== 'string' || value.length > 24 || /[\p{Cc}\p{Cf}]/u.test(value)) return null;
  return value.trim().replace(/\s+/g, ' ') || 'Guest';
}

function matchesGrid({ size, alphabet }, clues, solution) {
  const { lines } = createGrid(size);
  const domains = [...solution].map(letter => {
    const bit = alphabet.indexOf(letter);
    return bit === -1 ? 0 : 1 << bit;
  });
  const budget = { remaining: 30_000 };
  return lines.every(({ cells }, index) => {
    const alternatives = compileClue(clues[index], alphabet, cells.length, budget);
    return projectClue(alternatives, cells.map(cell => domains[cell])) !== null;
  });
}

async function leaderboard(db, puzzleId) {
  const { results } = await db.prepare(
    'SELECT name, elapsed_ms AS elapsedMs, hints_used AS hintsUsed FROM scores WHERE puzzle_id = ? '
      + 'ORDER BY elapsed_ms, submitted_at, player_id LIMIT ?',
  ).bind(puzzleId, SCORE_LIMIT).all();
  return results;
}

async function saveScore(db, puzzleId, playerId, name, elapsedMs, hintsUsed) {
  const score = await db.prepare(
    'INSERT INTO scores (puzzle_id, player_id, name, elapsed_ms, hints_used, submitted_at) VALUES (?, ?, ?, ?, ?, ?) '
      + 'ON CONFLICT(puzzle_id, player_id) DO UPDATE SET '
      + 'name = excluded.name, elapsed_ms = excluded.elapsed_ms, hints_used = '
      + 'CASE WHEN excluded.elapsed_ms = scores.elapsed_ms THEN COALESCE(excluded.hints_used, scores.hints_used) '
      + 'ELSE excluded.hints_used END, submitted_at = '
      + 'CASE WHEN excluded.elapsed_ms < scores.elapsed_ms THEN excluded.submitted_at ELSE scores.submitted_at END '
      + 'WHERE excluded.elapsed_ms <= scores.elapsed_ms RETURNING name, elapsed_ms AS elapsedMs, hints_used AS hintsUsed, submitted_at',
  ).bind(puzzleId, playerId, name, elapsedMs, hintsUsed, Date.now()).first();
  const best = score ?? await db.prepare(
    'SELECT name, elapsed_ms AS elapsedMs, hints_used AS hintsUsed, submitted_at '
      + 'FROM scores WHERE puzzle_id = ? AND player_id = ?',
  ).bind(puzzleId, playerId).first();
  const rank = await db.prepare(
    'SELECT COUNT(*) + 1 AS rank FROM scores WHERE puzzle_id = ? '
      + 'AND (elapsed_ms, submitted_at, player_id) < (?, ?, ?)',
  ).bind(puzzleId, best.elapsedMs, best.submitted_at, playerId).first();
  return { name: best.name, elapsedMs: best.elapsedMs, hintsUsed: best.hintsUsed, rank: rank.rank };
}

async function handleScores(request, db, url) {
  if (!['GET', 'POST'].includes(request.method)) {
    return Response.json({ error: 'Method not allowed' }, { status: 405, headers: { ...NO_CACHE, Allow: 'GET, POST' } });
  }
  const id = url.searchParams.get('puzzle');
  const fingerprint = url.searchParams.get('board');
  if (!/^[a-f0-9]{64}$/.test(fingerprint ?? '')) return json({ error: 'Invalid clue fingerprint' }, 400);
  const puzzleKey = id + ':' + fingerprint;
  let spec;
  try {
    spec = readPuzzle(id, url.searchParams.get('tz') ?? 'UTC');
  } catch (error) {
    if (error instanceof RangeError) return json({ error: error.message }, 400);
    throw error;
  }
  if (request.method === 'GET') return json({ scores: await leaderboard(db, puzzleKey) });

  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') {
    return json({ error: 'Expected JSON' }, 415);
  }
  let body;
  try {
    body = await readJson(request);
  } catch {
    return json({ error: 'Invalid score submission' }, 400);
  }
  const { playerId, elapsedMs, hintsUsed = null, solution, clues } = body ?? {};
  const name = cleanName(body?.name);
  const length = 3 * spec.size * (spec.size - 1) + 1;
  if (typeof playerId !== 'string' || !/^[a-f0-9]{32}$/.test(playerId) || name === null
      || !validElapsed(elapsedMs) || (hintsUsed !== null && !validHintCount(hintsUsed))
      || typeof solution !== 'string' || solution.length !== length
      || !/^[A-G]+$/.test(solution) || !Array.isArray(clues) || clues.length !== 3 * (2 * spec.size - 1)
      || clues.some(clue => typeof clue !== 'string' || clue.length > 100)) {
    return json({ error: 'Invalid score submission' }, 400);
  }

  // The client looks up the board by the fingerprint of its generated
  // clues. A different set of clues belongs to a different scoreboard.
  if (await clueFingerprint(clues) !== fingerprint) return json({ error: 'The clues do not match this board' }, 422);
  try {
    if (!matchesGrid(spec, clues, solution)) return json({ error: 'The grid does not match the clues' }, 422);
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof RangeError) return json({ error: 'Invalid clues' }, 400);
    throw error;
  }
  const score = await saveScore(db, puzzleKey, playerId, name, elapsedMs, hintsUsed);
  return json({ score, scores: await leaderboard(db, puzzleKey) });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/scores') {
      return url.pathname.startsWith('/api/') ? json({ error: 'Not found' }, 404) : env.ASSETS.fetch(request);
    }
    try {
      return await handleScores(request, env.DB, url);
    } catch (error) {
      console.error('Crossmatch scores:', error);
      return json({ error: 'Scores are temporarily unavailable' }, 503);
    }
  },
};
