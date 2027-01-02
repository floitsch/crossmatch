// Copyright (C) 2026 Florian Loitsch.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createSolver } from '../engine.js';
import { dailyPuzzle, generatePuzzle } from '../generator.js';
import { clueFingerprint } from '../score-time.js';
import worker from '../worker/index.js';

function setup() {
  const sqlite = new DatabaseSync(':memory:');
  const migrations = new URL('../migrations/', import.meta.url);
  for (const migration of readdirSync(migrations).sort()) {
    sqlite.exec(readFileSync(new URL(migration, migrations), 'utf8'));
  }
  const DB = {
    prepare(sql) {
      return {
        bind(...args) {
          const statement = sqlite.prepare(sql);
          return {
            async first() { return statement.get(...args) ?? null; },
            async all() { return { results: statement.all(...args) }; },
          };
        },
      };
    },
  };
  return async function scores(puzzle, body, tz = 'Europe/Copenhagen') {
    const url = new URL('https://crossmatch.test/api/scores');
    url.searchParams.set('puzzle', typeof puzzle === 'string' ? puzzle : puzzle.id);
    url.searchParams.set('board', puzzle.clues ? await clueFingerprint(puzzle.clues) : '0'.repeat(64));
    url.searchParams.set('tz', tz);
    const options = body === undefined ? undefined : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clues: puzzle.clues, ...body }),
    };
    return worker.fetch(new Request(url, options), { DB });
  };
}

function answerFor(puzzle) {
  const solver = createSolver(puzzle);
  return solver.analyze().domains.map(solver.letters).join('');
}

test('score submission verifies a solution, keeps personal best, and ranks by puzzle', async () => {
  const scores = setup();
  const puzzle = dailyPuzzle('normal', '2026-01-01');
  const difficult = dailyPuzzle('difficult', '2026-01-01');
  const practice = generatePuzzle({ size: 3, seed: 'scores-test' });
  const result = {
    playerId: '1'.repeat(32), name: '  Ada  ', solution: answerFor(puzzle), elapsedMs: 65_000, hintsUsed: 0,
  };
  assert.deepEqual(await (await scores(puzzle)).json(), { scores: [] });
  const first = await scores(puzzle, result);
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), {
    score: { rank: 1, elapsedMs: 65_000, hintsUsed: 0, name: 'Ada' },
    scores: [{ elapsedMs: 65_000, hintsUsed: 0, name: 'Ada' }],
  });

  const other = { ...result, playerId: '2'.repeat(32), elapsedMs: 45_000, hintsUsed: undefined, name: '' };
  assert.equal((await scores(puzzle, other)).status, 200);
  const retry = await (await scores(puzzle, { ...result, elapsedMs: 70_000, hintsUsed: 1 })).json();
  assert.deepEqual(retry.score, { rank: 2, elapsedMs: 65_000, hintsUsed: 0, name: 'Ada' });
  assert.deepEqual(retry.scores, [
    { elapsedMs: 45_000, hintsUsed: null, name: 'Guest' },
    { elapsedMs: 65_000, hintsUsed: 0, name: 'Ada' },
  ]);
  const better = await (await scores(puzzle, { ...result, elapsedMs: 35_000, hintsUsed: 2 })).json();
  assert.deepEqual(better.score, { rank: 1, elapsedMs: 35_000, hintsUsed: 2, name: 'Ada' });
  const sameTime = await (await scores(puzzle, { ...result, elapsedMs: 35_000, hintsUsed: null })).json();
  assert.deepEqual(sameTime.score, better.score);

  assert.deepEqual(await (await scores(difficult)).json(), { scores: [] });
  assert.equal((await scores(practice, { ...result, solution: answerFor(practice) })).status, 200);
  assert.equal((await (await scores(practice)).json()).scores.length, 1);
});

test('scores rejects invalid solutions, malformed requests and unopened daily puzzles', async () => {
  const scores = setup();
  const puzzle = dailyPuzzle('normal', '2026-01-01');
  const solution = answerFor(puzzle);
  const wrongLetter = [...puzzle.alphabet].find(letter => letter !== solution[0]);
  const result = {
    playerId: 'a'.repeat(32), name: 'Tester', solution, elapsedMs: 3_000,
  };
  assert.equal((await scores(puzzle, { ...result, solution: wrongLetter + solution.slice(1) })).status, 422);
  const changedClues = ['...', ...puzzle.clues.slice(1)];
  assert.equal((await scores(puzzle, { ...result, clues: changedClues })).status, 422);
  assert.equal((await scores(puzzle, { ...result, elapsedMs: -5 })).status, 400);
  for (const hintsUsed of [-1, 0.5, '2']) {
    assert.equal((await scores(puzzle, { ...result, hintsUsed })).status, 400);
  }
  assert.equal((await scores(puzzle, { ...result, name: 'A\u0000B' })).status, 400);
  assert.equal((await scores(puzzle, { ...result, ignored: 'x'.repeat(5000) })).status, 400);
  assert.equal((await scores('v2:normal:3:daily-9999-12-31')).status, 400);
  assert.equal((await scores('v2:normal:3:daily-2026-02-29')).status, 400);
  assert.equal((await scores('v2:normal:6:daily-2026-01-01')).status, 400);
  assert.equal((await scores(puzzle, undefined, 'Elsewhere/Invalid')).status, 400);
  assert.deepEqual(await (await scores(puzzle)).json(), { scores: [] });
});
