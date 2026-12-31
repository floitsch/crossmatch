// Copyright (C) 2026 Florian Loitsch.

import { createGrid, createSolver, DIFFICULTIES } from './engine.js?v=5';

export const PUZZLE_VERSION = 'v2';
export const DAILY_SIZE = 3;
export const PUZZLE_ALPHABETS = { normal: 'ABCDEF', difficult: 'ABCDEFG' };
const MAX_ATTEMPTS = 12;

function randomFor(seed) {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  }
  return limit => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) % limit;
  };
}

function atom(mask, alphabet) {
  const yes = [...alphabet].filter((_, bit) => mask & (1 << bit)).join('');
  if (yes.length === 1) return yes;
  if (yes.length === alphabet.length) return '.';
  const no = [...alphabet].filter(letter => !yes.includes(letter)).join('');
  return no.length + 1 < yes.length ? '[^' + no + ']' : '[' + yes + ']';
}

function join(tokens) {
  let source = '';
  for (let start = 0; start < tokens.length;) {
    let end = start + 1;
    while (end < tokens.length && tokens[start] === tokens[end]) end++;
    const token = tokens[start];
    const count = end - start;
    const repeated = count > 1 && /^(?:[A-Z.]|\[[^\]]+\])$/.test(token)
      && token.length * (count - 1) > String(count).length + 2;
    source += repeated
      ? token + '{' + count + '}'
      : token.repeat(count);
    start = end;
  }
  return source;
}

function clueFor(word, alphabet, random, style, width, difficult) {
  const masks = word.map(letter => {
    let mask = 1 << alphabet.indexOf(letter);
    let count = width + random(3) - 1;
    if (random(11) === 0) count = alphabet.length;
    for (let present = 1; present < count; present++) {
      let bit;
      do { bit = 1 << random(alphabet.length); } while (mask & bit);
      mask |= bit;
    }
    return mask;
  });
  const length = word.length;
  const fixed = Array(length).fill(null);

  function render() {
    return join(masks.map((mask, pos) => {
      if (fixed[pos] === 'capture') return '(' + (difficult ? '.' : atom(mask, alphabet)) + ')';
      return fixed[pos] ?? atom(mask, alphabet);
    }));
  }

  const model = { masks, fixed, render };
  if (style === 0) return model;

  if (style === 1) {
    const pairs = [];
    for (let left = 0; left < length - 1; left++) {
      for (let right = left + 1; right < length; right++) {
        if (word[left] === word[right]) pairs.push([left, right]);
      }
    }
    if (pairs.length) {
      const [left, right] = pairs[random(pairs.length)];
      fixed[left] = 'capture';
      fixed[right] = '\\1';
      return model;
    }
  }

  if (style === 2 || style === 4) {
    const span = 3 + random(Math.min(length - 2, difficult ? 4 : 2));
    const start = random(length - span + 1);
    const segment = word.slice(start, start + span);
    fixed.fill('', start, start + span);
    if (style === 2) {
      const distinct = [...new Set(segment)];
      const letter = distinct[random(distinct.length)];
      const others = '[^' + letter + ']*';
      const count = segment.filter(value => value === letter).length;
      fixed[start] = others + (letter + others).repeat(count);
    } else {
      const offset = random(span - 1);
      const pair = segment.slice(offset, offset + 2).join('');
      const before = offset <= 1 && random(2) === 0 ? '.?' : '.*';
      fixed[start] = before + pair + '.*';
    }
    return model;
  }

  const pairs = [];
  for (let pos = 0; pos < length - 1; pos++) {
    if (word[pos] !== word[pos + 1]) pairs.push(pos);
  }
  if (pairs.length) {
    const start = pairs[random(pairs.length)];
    const [a, b] = word.slice(start, start + 2);
    const choices = random(2) === 0 ? a + b + '|' + b + a : b + a + '|' + a + b;
    fixed[start] = '(?:' + choices + ')';
    fixed[start + 1] = '';
  }
  return model;
}

function generate({ size, difficulty, seed }) {
  if (!DIFFICULTIES.includes(difficulty)) throw new RangeError('Unknown difficulty');
  if (typeof seed !== 'string' || !seed.length || seed.length > 100) {
    throw new RangeError('Supply a seed of 1 to 100 characters');
  }
  const { cells, lines } = createGrid(size);
  const position = cells.map(({ crossings }, cell) => crossings.map(line => lines[line].cells.indexOf(cell)));
  const difficult = difficulty === 'difficult';
  const alphabet = PUZZLE_ALPHABETS[difficulty];
  const random = randomFor([PUZZLE_VERSION, size, difficulty, seed].join(':'));
  const base = {
    version: PUZZLE_VERSION, id: [PUZZLE_VERSION, difficulty, size, seed].join(':'),
    size, difficulty, seed, alphabet,
  };
  const earlyLimit = { 3: 0.24, 4: 0.36, 5: 0.50, 6: 0.56 }[size];
  let best;
  let bestScore = -Infinity;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const target = cells.map(() => alphabet[random(alphabet.length)]);
    const models = lines.map(line => {
      const word = line.cells.map(cell => target[cell]);
      const style = difficult ? random(5) : [0, 0, 1, 2, 3, 4][random(6)];
      const width = difficult ? 4 + random(2) : 3 + random(2);
      return clueFor(word, alphabet, random, style, width, difficult);
    });
    const clueCache = new Map();
    let puzzle;
    let proof;
    while (true) {
      puzzle = { ...base, clues: models.map(model => model.render()) };
      const solver = createSolver(puzzle, clueCache);
      proof = solver.analyze();
      if (proof.status === 'solved') {
        if (solver.check(target).some(state => state !== 'match')) {
          throw new Error('Generated clues did not match their target');
        }
        break;
      }
      if (proof.status !== 'stalled') throw new Error('Generated clues excluded their target');

      // Strengthen only stalled positions. Keep a second letter in the
      // edited clue when a crossing clue already rules that letter out.
      const unresolved = cells.flatMap((_, cell) =>
        (proof.domains[cell] & (proof.domains[cell] - 1)) !== 0 ? [cell] : [],
      );
      const count = difficult ? Math.ceil(unresolved.length / 5) : Math.ceil(unresolved.length / 2);
      for (let i = 0; i < count; i++) {
        const cell = unresolved.splice(random(unresolved.length), 1)[0];
        const editable = cells[cell].crossings.map((line, axis) => ({
          model: models[line], pos: position[cell][axis],
        }));
        const plain = editable.filter(({ model, pos }) => model.fixed[pos] === null);
        const pool = plain.length ? plain : editable;
        const { model, pos } = pool[random(pool.length)];
        if (!plain.length) model.fixed.fill(null);
        const targetBit = 1 << alphabet.indexOf(target[cell]);
        const safe = model.masks[pos] & ~proof.domains[cell];
        model.masks[pos] = targetBit | (safe & -safe);
      }
    }
    const first = proof.forced.filter(step => step.round === 1).length / cells.length;
    const rounds = proof.rounds.length;
    const score = difficult ? Math.min(rounds, 8) * 0.1 - first : first - rounds * 0.025;
    if (score > bestScore) {
      best = puzzle;
      bestScore = score;
    }
    if (difficult ? rounds >= 5 && first <= earlyLimit : first >= 0.36 && rounds <= 5) return puzzle;
  }
  return best;
}

export function generatePuzzle({ size = 4, difficulty = 'normal', seed } = {}) {
  if (typeof seed === 'string' && seed.startsWith('daily-')) {
    throw new RangeError('Use dailyPuzzle for daily challenges');
  }
  return generate({ size, difficulty, seed });
}

export function localDate(now = new Date()) {
  const year = String(now.getFullYear()).padStart(4, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return year + '-' + month + '-' + day;
}

export function validateDailyDate(date, today = localDate()) {
  if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date)) {
    throw new RangeError('Expected a local date in YYYY-MM-DD format');
  }
  // Check that the calendar date exists independently of local DST changes.
  const day = new Date(date + 'T12:00:00Z');
  if (date < '0001-01-01' || !Number.isFinite(+day) || day.toISOString().slice(0, 10) !== date) {
    throw new RangeError('Invalid calendar date');
  }
  if (date > today) throw new RangeError('This daily challenge has not opened yet');
}

export function dailyPuzzle(difficulty = 'normal', date = localDate(), today = localDate()) {
  validateDailyDate(date, today);
  return generate({ size: DAILY_SIZE, difficulty, seed: 'daily-' + date });
}
