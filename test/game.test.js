// Copyright (C) 2026 Florian Loitsch.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { createGrid, createSolver, DIFFICULTIES, SIZES } from '../engine.js';
import { dailyPuzzle, generatePuzzle, localDate } from '../generator.js';
import { compileClue, describeClue, fixedClueParts, projectClue } from '../regex.js';

test('each hex has three lines in reading order', () => {
  for (const size of SIZES) {
    const { cells, lines } = createGrid(size);
    assert.equal(cells.length, 3 * size * (size - 1) + 1);
    assert.equal(lines.length, 3 * (2 * size - 1));
    cells.forEach(({ crossings }, cell) => {
      assert.equal(crossings.length, 3);
      crossings.forEach((line, axis) => {
        assert.equal(lines[line].axis, axis);
        assert.ok(lines[line].cells.includes(cell));
      });
    });
    for (const { axis, cells: indices } of lines) {
      for (let i = 1; i < indices.length; i++) {
        const a = cells[indices[i - 1]];
        const b = cells[indices[i]];
        assert.deepEqual([b.q - a.q, b.r - a.r], [[1, 0], [0, 1], [1, -1]][axis]);
      }
    }
  }
});

test('symbolic clues project the same letter sets as native full matches', () => {
  const alphabet = 'ABC';
  const cases = [
    '[A-C]{2}[^B]?', 'A{1,2}B{0,}.+', 'A*B[^B]*', '(.)A?\\1',
    '(?:AB|BA)(?:C|[BC]).?', '(?:(.)|B)\\1C', '([AB])([BC])\\2\\1',
    '(?:A|(?:B|C))..', 'A{0,0}.*',
  ];
  for (const source of cases) {
    for (const length of [2, 3, 4]) {
      const match = new RegExp('^(?:' + source + ')$');
      const alternatives = compileClue(source, alphabet, length);
      const domainSets = [
        Array(length).fill(7),
        Array.from({ length }, (_, i) => [5, 6, 3][i % 3]),
        Array.from({ length }, (_, i) => [1, 2, 4][i % 3]),
      ];
      for (const domains of domainSets) {
        const expected = domains.map(() => 0);
        const enumerate = (word, bits) => {
          if (bits.length === length) {
            if (match.test(word)) bits.forEach((bit, i) => { expected[i] |= bit; });
            return;
          }
          [...alphabet].forEach((letter, i) => {
            if (domains[bits.length] & (1 << i)) enumerate(word + letter, [...bits, 1 << i]);
          });
        };
        enumerate('', []);
        assert.deepEqual(projectClue(alternatives, domains), expected[0] ? expected : null, source);
      }
    }
  }
});

test('clue highlights map whole parts and pencil marks resolve variable spans by position', () => {
  const alphabet = 'ABCDE';
  const fixed = describeClue('[AB][CD]E', alphabet, 3);
  assert.deepEqual(fixed.parts, ['[AB]', '[CD]', 'E']);
  assert.deepEqual(fixed.fixed, [0, 1, 2]);
  assert.deepEqual(fixed.movable, [false, false, false]);

  const groups = describeClue('(?:AB|BA)(.)\\1C{2}', alphabet, 6);
  assert.deepEqual(groups.parts, ['(?:AB|BA)', '(.)', '\\1', 'C{2}']);
  assert.deepEqual(groups.fixed, [0, 0, 1, 2, 3, 3]);

  const variable = describeClue('B.*A.*C', alphabet, 5);
  assert.deepEqual(variable.fixed, [0, null, null, null, 4]);
  assert.deepEqual(variable.movable, [false, true, true, true, false]);
  assert.deepEqual(fixedClueParts(variable.layouts.filter(path => path[2] === 2), 5), [0, 1, 2, 3, 4]);
  assert.deepEqual(fixedClueParts(variable.layouts.filter(path => path[1] === 2), 5), [0, 2, 3, 3, 4]);
  assert.deepEqual(fixedClueParts([], 5), Array(5).fill(null));
});

test('seeded puzzles of every size and difficulty solve without guesses', () => {
  for (const size of SIZES) {
    for (const difficulty of DIFFICULTIES) {
      for (const seed of ['first', 'second', 'third', 'fourth', 'fifth', 'sixth']) {
        const puzzle = generatePuzzle({ size, difficulty, seed });
        const solver = createSolver(puzzle);
        const proof = solver.analyze();
        assert.equal(proof.status, 'solved', puzzle.id);
        assert.equal(proof.forced.length, proof.domains.length, puzzle.id);
        assert.ok(proof.forced.every(move => move.reasons.length), puzzle.id);
        assert.ok(solver.check(proof.domains.map(solver.letters)).every(status => status === 'match'), puzzle.id);
      }
    }
  }
  assert.deepEqual(generatePuzzle({ seed: 'repeat' }), generatePuzzle({ seed: 'repeat' }));
  assert.notDeepEqual(generatePuzzle({ seed: 'repeat' }).clues, generatePuzzle({ seed: 'other' }).clues);
});

test('a crossing conflict reports the clues that constrain the crossing', () => {
  const { cells, lines } = createGrid(3);
  const center = cells.findIndex(({ q, r }) => q === 0 && r === 0);
  const [across, downRight] = cells[center].crossings;
  const clues = lines.map(({ cells: indices }) => '.'.repeat(indices.length));
  for (const [line, letter] of [[across, 'A'], [downRight, 'B']]) {
    const pos = lines[line].cells.indexOf(center);
    clues[line] = clues[line].slice(0, pos) + letter + clues[line].slice(pos + 1);
  }
  const proof = createSolver({ alphabet: 'ABC', size: 3, clues }).analyze();
  assert.equal(proof.status, 'contradiction');
  assert.deepEqual(proof.conflicts, [across, downRight]);
});

test('following one forced character at a time completes a difficult daily board', () => {
  const puzzle = dailyPuzzle('difficult', '2026-01-01');
  const solver = createSolver(puzzle);
  const proof = solver.analyze();
  const entries = Array(proof.domains.length).fill('');
  for (let move = 0; move < entries.length; move++) {
    const hint = solver.analyze(entries).forced[0];
    assert.ok(hint);
    assert.equal(entries[hint.cell], '');
    entries[hint.cell] = hint.letter;
  }
  assert.ok(solver.check(entries).every(state => state === 'match'));
  const correct = entries[0];
  entries[0] = [...puzzle.alphabet].find(letter => letter !== correct);
  assert.equal(solver.analyze(entries).status, 'contradiction');
});

test('daily challenges follow the local calendar and close off future dates', () => {
  const script = [
    "import assert from 'node:assert/strict';",
    "import { dailyPuzzle, generatePuzzle, localDate } from './generator.js';",
    "const OriginalDate = Date;",
    "globalThis.Date = class extends OriginalDate { constructor(...args) {",
    "  super(...(args.length ? args : ['2026-12-29T02:00:00Z']));",
    "} };",
    "const [today, tomorrow] = process.argv.slice(1);",
    "assert.equal(localDate(), today);",
    "const normal = dailyPuzzle();",
    "const difficult = dailyPuzzle('difficult', today);",
    "assert.deepEqual(normal, dailyPuzzle('normal', today));",
    "assert.equal(normal.size, 3);",
    "assert.equal(difficult.size, 3);",
    "assert.notDeepEqual(normal.clues, difficult.clues);",
    "assert.throws(() => dailyPuzzle('normal', tomorrow), /not opened/);",
    "assert.throws(() => dailyPuzzle('normal', '2026-02-29'), /Invalid calendar date/);",
    "assert.throws(() => generatePuzzle({ seed: 'daily-' + tomorrow }), /dailyPuzzle/);",
    "console.log(JSON.stringify(dailyPuzzle('normal', '2026-12-28')));",
  ].join('\n');

  function run(TZ, today, tomorrow) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script, today, tomorrow], {
      env: { ...process.env, TZ }, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }

  assert.equal(
    run('America/Los_Angeles', '2026-12-28', '2026-12-29'),
    run('Europe/Copenhagen', '2026-12-29', '2026-12-30'),
  );
});
