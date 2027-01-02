// Copyright (C) 2027 Florian Loitsch.

import assert from 'node:assert/strict';
import test from 'node:test';
import { createPuzzleClock, IDLE_MS } from '../puzzle-clock.js';

test('waiting to engage or returning after an absence adds no solving time', () => {
  let now = 0;
  let clock = createPuzzleClock({ startedAt: 1, elapsedMs: null }, () => now);
  now = 800 * 60_000;
  assert.deepEqual(clock.state(), { activeMs: 0, running: false, finished: false });
  clock.engage();
  now += 1_500;
  clock.pause();
  const saved = clock.snapshot();
  now += 600_000;
  clock = createPuzzleClock(saved, () => now);
  assert.deepEqual(clock.state(), { activeMs: 1_500, running: false, finished: false });
  clock.engage();
  now += 2_500;
  assert.equal(clock.finish(), true);
  assert.deepEqual(clock.state(), { activeMs: 4_000, running: false, finished: true });
});

test('the idle timer follows the most recent interaction and caps invisible downtime', () => {
  let now = 0;
  const clock = createPuzzleClock(null, () => now);
  clock.engage();
  now += 30_000;
  assert.equal(clock.engage(), false);
  now += 800 * 60_000;
  assert.deepEqual(clock.state(), { activeMs: IDLE_MS + 30_000, running: false, finished: false });
  assert.equal(clock.engage(), true);
  now += 7_000;
  clock.pause();
  assert.equal(clock.snapshot().activeMs, IDLE_MS + 37_000);
});

test('finished clocks preserve their original results across sessions', () => {
  let now = 0;
  let clock = createPuzzleClock({ startedAt: 1, elapsedMs: 12_500 }, () => now);
  now += 100_000;
  assert.equal(clock.engage(), false);
  assert.equal(clock.finish(), false);
  clock = createPuzzleClock(clock.snapshot(), () => now);
  assert.deepEqual(clock.state(), { activeMs: 12_500, running: false, finished: true });

  clock = createPuzzleClock(null, () => now);
  assert.equal(clock.finish(), false);
  clock.engage();
  assert.equal(clock.finish(), true);
  assert.deepEqual(clock.snapshot(), { activeMs: 1, finished: true });
});
