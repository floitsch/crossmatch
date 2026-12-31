// Copyright (C) 2026 Florian Loitsch.

// Compile the clue grammar to fixed-length alternatives. Each slot is a
// letter set. A backreference reuses a slot, so both cells must agree.
export function compileClue(source, alphabet, length, budget) {
  return buildClue(source, alphabet, length, false, budget);
}

export function describeClue(source, alphabet, length) {
  return buildClue(source, alphabet, length, true);
}

export function fixedClueParts(placements, length) {
  return Array.from({ length }, (_, position) => {
    const part = placements[0]?.[position];
    return part !== undefined && placements.every(path => path[position] === part) ? part : null;
  });
}

function buildClue(source, alphabet, length, describe, budget) {
  const full = (1 << alphabet.length) - 1;
  let index = 0;
  let groups = 0;

  function fail() {
    throw new SyntaxError('Unsupported clue syntax at position ' + (index + 1) + ' in ' + source);
  }

  function characterSet() {
    const token = source[index++];
    if (token === '.') return full;
    if (token === '[') {
      const negate = source[index] === '^';
      if (negate) index++;
      let mask = 0;
      while (/^[A-Z]$/.test(source[index] ?? '')) {
        const first = source.charCodeAt(index++);
        let last = first;
        if (source[index] === '-') {
          index++;
          if (!/^[A-Z]$/.test(source[index] ?? '')) fail();
          last = source.charCodeAt(index++);
          if (last < first) fail();
        }
        for (let code = first; code <= last; code++) {
          const bit = alphabet.indexOf(String.fromCharCode(code));
          if (bit !== -1) mask |= 1 << bit;
        }
      }
      if (source[index++] !== ']') fail();
      return negate ? full ^ mask : mask;
    }
    if (!/^[A-Z]$/.test(token ?? '')) fail();
    const bit = alphabet.indexOf(token);
    return bit === -1 ? 0 : 1 << bit;
  }

  function expression() {
    const branches = [];
    do {
      const sequence = [];
      while (index < source.length && source[index] !== '|' && source[index] !== ')') {
        const start = index;
        const item = piece();
        if (describe) item.text = source.slice(start, index);
        sequence.push(item);
      }
      branches.push(sequence);
      if (source[index] !== '|') break;
      index++;
    } while (true);
    return branches;
  }

  function piece() {
    if (source.startsWith('(?:', index)) {
      index += 3;
      const branches = expression();
      if (source[index++] !== ')') fail();
      return { branches };
    }
    if (source[index] === '(') {
      index++;
      if (++groups > 9) fail();
      const mask = characterSet();
      if (source[index++] !== ')') fail();
      return { mask, group: groups };
    }
    if (source[index] === '\\') {
      index++;
      const group = Number(source[index++]);
      if (!(group >= 1 && group <= groups) || /^\d$/.test(source[index] ?? '')) fail();
      return { reference: group };
    }
    const mask = characterSet();
    const suffix = source[index];
    if (suffix === '?') {
      index++;
      return { mask, min: 0, max: 1 };
    }
    if (suffix === '*' || suffix === '+') {
      index++;
      return { mask, min: suffix === '+' ? 1 : 0, max: length };
    }
    if (suffix === '{') {
      const match = /^\{(\d+)(?:,(\d*))?\}/.exec(source.slice(index));
      if (!match) fail();
      index += match[0].length;
      const min = Number(match[1]);
      const max = match[2] === '' ? length : Number(match[2] ?? match[1]);
      if (match[2] !== '' && max < min) fail();
      return { mask, min, max: Math.min(max, length) };
    }
    return { mask, min: 1, max: 1 };
  }

  function* expand(branches, path) {
    for (const sequence of branches) yield* follow(sequence, 0, path);
  }

  function* follow(sequence, offset, path) {
    if (budget && --budget.remaining < 0) throw new RangeError('Clues are too complex');
    if (offset === sequence.length) {
      yield path;
      return;
    }
    const item = sequence[offset];
    for (const next of advance(item, path)) {
      if (item.part === undefined) {
        yield* follow(sequence, offset + 1, next);
      } else {
        const covered = Array(next.slots.length - path.slots.length).fill(item.part);
        yield* follow(sequence, offset + 1, { ...next, parts: [...path.parts, ...covered] });
      }
    }
  }

  function* advance(item, path) {
    const remaining = length - path.slots.length;
    if (item.branches) {
      yield* expand(item.branches, path);
    } else if (item.reference) {
      const slot = path.captures[item.reference];
      if (slot === undefined) {
        yield path;
      } else if (remaining > 0) {
        yield { ...path, slots: [...path.slots, slot] };
      }
    } else if (item.group) {
      if (remaining > 0 && item.mask) {
        const captures = path.captures.slice();
        captures[item.group] = path.masks.length;
        yield {
          ...path,
          slots: [...path.slots, path.masks.length],
          masks: [...path.masks, item.mask],
          captures,
        };
      }
    } else {
      const slots = path.slots.slice();
      const masks = path.masks.slice();
      const max = item.mask ? Math.min(remaining, item.max) : 0;
      for (let count = 0; count <= max; count++) {
        if (count >= item.min) {
          yield { ...path, slots, masks };
        }
        slots.push(masks.length);
        masks.push(item.mask);
      }
    }
  }

  let branches = expression();
  if (index !== source.length) fail();

  // Validate against the same regular expression syntax used to check a board.
  new RegExp('^(?:' + source + ')$');
  if (describe) {
    // Keep an alternative group together. Its branches can match the same
    // cells without establishing which branch the player should choose.
    if (branches.length > 1) branches = [[{ branches, text: source }]];
    const parts = branches[0].map((item, part) => {
      item.part = part;
      return item.text;
    });
    const placements = new Map();
    for (const path of expand(branches, { slots: [], masks: [], captures: [], parts: [] })) {
      if (path.slots.length === length) placements.set(path.parts.join(','), path.parts);
    }
    const layouts = [...placements.values()];
    const fixed = fixedClueParts(layouts, length);
    const movable = parts.map((_, part) =>
      layouts.some(path => path.some((used, position) => used === part && fixed[position] !== part)),
    );
    return { parts, layouts, fixed, movable };
  }
  const alternatives = [];
  for (const path of expand(branches, { slots: [], masks: [], captures: [] })) {
    if (path.slots.length === length) {
      alternatives.push({ slots: path.slots.slice(), masks: path.masks.slice() });
    }
  }
  return alternatives;
}

export function projectClue(alternatives, domains) {
  const allowed = domains.map(() => 0);
  let viable = false;
  for (const { masks, slots } of alternatives) {
    const supported = masks.slice();
    for (let pos = 0; pos < slots.length; pos++) supported[slots[pos]] &= domains[pos];
    if (supported.includes(0)) continue;
    viable = true;
    for (let pos = 0; pos < slots.length; pos++) allowed[pos] |= supported[slots[pos]];
  }
  return viable ? allowed : null;
}
