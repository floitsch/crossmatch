// Copyright (C) 2026 Florian Loitsch.

import { compileClue, projectClue } from './regex.js';

export const SIZES = [3, 4, 5, 6];
export const DIFFICULTIES = ['normal', 'difficult'];
export const DIRECTIONS = [
  { name: 'Across', arrow: '→' },
  { name: 'Down right', arrow: '↘' },
  { name: 'Up right', arrow: '↗' },
];

export function createGrid(size) {
  if (!SIZES.includes(size)) throw new RangeError('Choose a side length from 3 to 6');
  const radius = size - 1;
  const cells = [];
  const lines = DIRECTIONS.flatMap((_, axis) =>
    Array.from({ length: 2 * size - 1 }, (_, index) => ({ axis, index, cells: [] })),
  );
  for (let r = -radius; r <= radius; r++) {
    for (let q = Math.max(-radius, -r - radius); q <= Math.min(radius, -r + radius); q++) {
      const crossings = [r, q, -q - r].map((coordinate, axis) =>
        axis * (2 * size - 1) + coordinate + radius,
      );
      for (const line of crossings) lines[line].cells.push(cells.length);
      cells.push({ q, r, crossings });
    }
  }
  for (const line of lines) {
    if (line.axis === 2) line.cells.reverse();
  }
  return { cells, lines };
}

export function createSolver(puzzle, clueCache = new Map()) {
  const { alphabet, size, clues } = puzzle;
  if (!/^[A-Z]{2,26}$/.test(alphabet) || new Set(alphabet).size !== alphabet.length) {
    throw new RangeError('Use an alphabet of distinct uppercase letters');
  }
  const { cells, lines } = createGrid(size);
  if (!Array.isArray(clues) || clues.length !== lines.length) {
    throw new RangeError('Supply one clue per line in grid order');
  }
  const compiled = lines.map((line, index) => {
    const source = clues[index];
    const length = line.cells.length;
    const key = alphabet + ':' + length + ':' + source;
    if (!clueCache.has(key)) clueCache.set(key, compileClue(source, alphabet, length));
    return clueCache.get(key);
  });
  const patterns = clues.map(clue => new RegExp('^(?:' + clue + ')$'));
  const all = (1 << alphabet.length) - 1;

  function letters(mask) {
    return [...alphabet].filter((_, bit) => mask & (1 << bit)).join('');
  }

  function analyze(entries = []) {
    const domains = cells.map((_, cell) => {
      if (!entries[cell]) return all;
      const bit = alphabet.indexOf(entries[cell]);
      if (bit === -1 || entries[cell].length !== 1) throw new RangeError('Invalid entry');
      return 1 << bit;
    });
    const rounds = [];
    const forced = [];

    // Each pass reads the previous pass's domains. This makes the proof
    // independent of clue ordering instead of propagating mid-pass.
    while (true) {
      const narrowed = domains.slice();
      const contributions = cells.map(() => []);
      const conflicts = [];
      lines.forEach((line, index) => {
        const allowed = projectClue(compiled[index], line.cells.map(cell => domains[cell]));
        if (!allowed) {
          conflicts.push(index);
          return;
        }
        line.cells.forEach((cell, pos) => {
          if (allowed[pos] === domains[cell]) return;
          narrowed[cell] &= allowed[pos];
          contributions[cell].push({ line: index, mask: allowed[pos] });
        });
      });
      if (conflicts.length) {
        return { status: 'contradiction', domains, rounds, forced, conflicts };
      }
      const changes = [];
      for (let cell = 0; cell < cells.length; cell++) {
        const mask = narrowed[cell];
        if (mask === domains[cell]) continue;
        if (!mask) conflicts.push(...contributions[cell].map(({ line }) => line));
        changes.push({ cell, mask, previous: domains[cell], reasons: contributions[cell] });
      }
      if (conflicts.length) {
        return {
          status: 'contradiction', domains, rounds, forced, conflicts: [...new Set(conflicts)],
        };
      }
      if (!changes.length) break;
      rounds.push(changes);
      for (const change of changes) {
        domains[change.cell] = change.mask;
        if ((change.mask & (change.mask - 1)) === 0) {
          forced.push({ ...change, letter: letters(change.mask), round: rounds.length });
        }
      }
    }
    const solved = domains.every(mask => (mask & (mask - 1)) === 0);
    return { status: solved ? 'solved' : 'stalled', domains, rounds, forced, conflicts: [] };
  }

  function check(entries) {
    return lines.map(({ cells: indices }, index) => {
      const values = indices.map(cell => entries[cell]);
      if (!values.every(Boolean)) return 'open';
      return values.every(value => value.length === 1 && alphabet.includes(value))
          && patterns[index].test(values.join('')) ? 'match' : 'conflict';
    });
  }

  return { analyze, check, letters };
}
