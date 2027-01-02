// Copyright (C) 2026 Florian Loitsch.

import { createGrid, createSolver, DIFFICULTIES, DIRECTIONS, SIZES } from './engine.js?v=5';
import { dailyPuzzle, generatePuzzle, localDate } from './generator.js?v=8';
import { describeClue, fixedClueParts } from './regex.js?v=8';
import { formatTime, formatSolveResult, validElapsed, validHintCount } from './score-time.js?v=11';
import { createScoreUI } from './score-ui.js?v=11';
import { createPuzzleClock } from './puzzle-clock.js';
import { createLetterMenu } from './letter-menu.js?v=11';

const byId = id => document.getElementById(id);
const boardPanel = byId('board-panel');
const board = byId('board');
const boardStage = byId('board-stage');
const boardFrame = byId('board-frame');
const zoomButton = byId('board-zoom');
const keyboard = byId('keyboard');
const dateField = byId('date');
const sizeField = byId('size');
const notice = byId('notice');
const feedback = byId('feedback');
const placeButton = byId('place');
const undoButton = byId('undo');
const pencilToggle = byId('pencil-toggle');
const pencilTools = byId('pencil-tools');
const pencilParts = byId('pencil-parts');
const clearPencil = byId('clear-pencil');
const modes = [...document.querySelectorAll('[data-mode]')];
const levels = [...document.querySelectorAll('[data-difficulty]')];
const scoreUI = createScoreUI();
const timerControls = byId('timer-controls');
const timer = byId('timer');
const startTimer = byId('start-timer');
const sharedTime = byId('shared-time');
const letterMenu = createLetterMenu(board, byId('letter-menu'), {
  select(cell) {
    engageTiming();
    selectCell(cell);
  },
  write(cell, letter) {
    selected = cell;
    writeLetter(letter, true);
  },
});

let mode = 'daily';
let difficulty = 'normal';
let date = localDate();
let practiceSize = 4;
let practiceSeed;
let puzzle;
let grid;
let solver;
let entries;
let undoStack;
let timing;
let hintsUsed;
let descriptions;
let pencilMarks;
let pencilLine;
let buttons;
let clueButtons;
let boardBounds;
let zoomPreference;
let boardView;
let previewLine;
let selected;
let activeAxis;
let hint;
let conflicts;

function freshSeed() {
  const values = crypto.getRandomValues(new Uint32Array(2));
  return [...values].map(value => value.toString(36)).join('-');
}

function openPuzzle() {
  puzzle = mode === 'daily' ? dailyPuzzle(difficulty, date)
    : generatePuzzle({ size: practiceSize, difficulty, seed: practiceSeed ??= freshSeed() });
}

function puzzleURL() {
  const query = new URLSearchParams({ difficulty });
  if (mode === 'daily') {
    query.set('date', date);
  } else {
    query.set('size', practiceSize);
    query.set('seed', practiceSeed);
  }
  return new URL('?' + query, location.href);
}

function updateLink() {
  history.replaceState(null, '', puzzleURL());
  sharedTime.hidden = true;
}

function showNotice(message = '') {
  notice.textContent = message;
  notice.hidden = !message;
}

function readLink() {
  const query = new URLSearchParams(location.search);
  const requestedDifficulty = query.get('difficulty');
  if (DIFFICULTIES.includes(requestedDifficulty)) difficulty = requestedDifficulty;
  if (query.has('seed') && !query.has('date')) {
    mode = 'practice';
    const size = Number(query.get('size'));
    if (SIZES.includes(size)) practiceSize = size;
    practiceSeed = query.get('seed');
  } else {
    date = query.get('date') ?? localDate();
  }

  try {
    openPuzzle();
    const elapsed = Number(query.get('time'));
    if ((query.has('date') || query.has('seed')) && validElapsed(elapsed)) {
      const hints = query.get('hints');
      sharedTime.textContent = 'Shared solve time · ' + formatSolveResult(
        elapsed, /^\d+$/.test(hints ?? '') ? Number(hints) : null,
      );
      sharedTime.hidden = false;
    }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    showNotice(error.message + '. Opened today’s daily crossword.');
    mode = 'daily';
    date = localDate();
    practiceSeed = undefined;
    openPuzzle();
    updateLink();
  }
}

function loadProgress() {
  let saved;
  let savedTiming;
  try {
    saved = JSON.parse(localStorage.getItem('crossmatch:' + puzzle.id));
    savedTiming = JSON.parse(localStorage.getItem('crossmatch:clock:' + puzzle.id));
  } catch {
    // The puzzle remains playable if browser storage is unavailable.
  }
  const savedEntries = Array.isArray(saved) ? saved : saved?.entries;
  const validLetter = letter => letter === ''
    || (typeof letter === 'string' && letter.length === 1 && puzzle.alphabet.includes(letter));
  entries = grid.cells.map((_, cell) => validLetter(savedEntries?.[cell]) ? savedEntries[cell] : '');
  undoStack = Array.isArray(saved?.undoStack) ? saved.undoStack.filter(move =>
    Number.isInteger(move?.cell) && move.cell >= 0 && move.cell < entries.length
      && validLetter(move.before),
  ) : [];
  pencilMarks = grid.lines.map(({ cells }, line) => {
    const savedMarks = saved?.pencilMarks?.[line];
    return Array.isArray(savedMarks) ? savedMarks.filter(mark =>
      Number.isInteger(mark?.part) && descriptions[line].movable[mark.part]
        && Number.isInteger(mark.position) && mark.position >= 0 && mark.position < cells.length,
    ) : [];
  });
  const priorPlay = entries.some(Boolean) || undoStack.length > 0
    || pencilMarks.some(marks => marks.length) || savedTiming?.activeMs > 0
    || validElapsed(saved?.timing?.elapsedMs);
  hintsUsed = savedTiming?.hintsUsed;
  if (!validHintCount(hintsUsed)) hintsUsed = hintsUsed === null || priorPlay ? null : 0;
  timing = createPuzzleClock(savedTiming ?? saved?.timing);
  if (timing.state().finished) {
    if (!savedTiming) saveTiming();
  } else if (solver.check(entries).every(state => state === 'match')) {
    timing = null;
  }
}

function saveProgress() {
  try {
    localStorage.setItem('crossmatch:' + puzzle.id, JSON.stringify({ entries, undoStack, pencilMarks }));
  } catch {
    // Browser storage is optional.
  }
  saveTiming();
}

function saveTiming() {
  if (!timing) return;
  try {
    const key = 'crossmatch:clock:' + puzzle.id;
    const current = { ...timing.snapshot(), hintsUsed };
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved?.finished || (!current.finished && saved?.activeMs > current.activeMs)) return;
    localStorage.setItem(key, JSON.stringify(current));
  } catch {
    // The timer continues in this tab when storage is unavailable.
  }
}

function updateTimer() {
  if (timing?.pauseIfIdle()) saveTiming();
  const state = timing?.state();
  timerControls.hidden = !state;
  timer.hidden = !state || (!state.running && !state.finished);
  startTimer.hidden = !state || state.running || state.finished;
  if (!state) return;
  const elapsed = formatTime(state.activeMs);
  timer.textContent = elapsed;
  startTimer.textContent = state.activeMs ? 'Resume · ' + elapsed : 'Start timer';
  return state;
}

function engageTiming() {
  if (!timing || document.hidden) return;
  if (timing.engage()) saveTiming();
  updateTimer();
}

function pauseTiming() {
  if (!timing) return;
  if (timing.pause()) saveTiming();
  updateTimer();
}

function syncDateLimit() {
  dateField.max = localDate();
  byId('today').disabled = date === dateField.max;
}

function showFeedback(message = '', tone = '') {
  feedback.textContent = message;
  feedback.dataset.tone = tone;
  feedback.hidden = !message;
}

function clearFeedback() {
  hint = undefined;
  conflicts = [];
  placeButton.hidden = true;
  showFeedback();
}

function makeBoard() {
  buttons = grid.cells.map((_, cell) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'hex';
    button.dataset.cell = cell;
    button.addEventListener('click', () => selectCell(cell, true));
    button.addEventListener('focus', () => {
      if (cell !== selected) selectCell(cell);
    });
    return button;
  });
  clueButtons = grid.lines.map(({ axis, index, cells }, line) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'clue';
    button.dataset.axis = axis;
    const number = document.createElement('span');
    number.className = 'clue-number';
    number.textContent = index + 1;
    const code = document.createElement('code');
    const parts = descriptions[line].parts.map(text => {
      const span = document.createElement('span');
      span.className = 'clue-part';
      span.textContent = text;
      return span;
    });
    code.append(...parts);
    const state = document.createElement('span');
    state.className = 'clue-state';
    button.append(number, code, state);
    button.addEventListener('click', () => {
      activeAxis = axis;
      previewLine = undefined;
      selectCell(cells.includes(selected) ? selected : cells[0], true);
    });
    button.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'mouse' || selected === null) return;
      previewLine = line;
      render();
    });
    button.addEventListener('pointerleave', () => {
      if (previewLine !== line) return;
      previewLine = undefined;
      render();
    });
    const label = DIRECTIONS[axis].name + ' ' + (index + 1) + ', ' + puzzle.clues[line];
    return { button, state, label, parts };
  });
  board.replaceChildren(...buttons, ...clueButtons.map(({ button }) => button));
  positionBoard();
}

function positionBoard() {
  const sqrt3 = Math.sqrt(3);
  const gap = 7;
  const margin = 8;
  const measurements = clueButtons.map(({ button }) => ({
    width: button.offsetWidth,
    height: button.offsetHeight,
  }));
  // Parallel lines are spaced 1.5 radii apart, including the rotated clues.
  const tile = Math.max(23, (Math.max(...measurements.map(({ height }) => height)) + 5) / 1.5);
  const radius = puzzle.size - 1;
  const halfWidth = sqrt3 * (radius + .5) * tile;
  const halfHeight = (1.5 * radius + 1) * tile;
  let left = -halfWidth;
  let right = halfWidth;
  let top = -halfHeight;
  let bottom = halfHeight;

  const centers = grid.cells.map(({ q, r }) => ({ x: sqrt3 * (q + r / 2) * tile, y: 1.5 * r * tile }));
  const anchors = grid.lines.map(({ axis, cells }, line) => {
    const start = centers[cells[0]];
    const end = centers[cells.at(-1)];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    // Across clues go on the west edge and diagonal clues on the east
    // edges, regardless of which end of the line is read first.
    const atEnd = axis === 0 ? dx < 0 : dx > 0;
    const length = Math.hypot(dx, dy);
    const outward = atEnd ? 1 : -1;
    const alongX = outward * dx / length;
    const alongY = outward * dy / length;
    const { x, y } = atEnd ? end : start;
    const { button } = clueButtons[line];
    button.dataset.endpoint = atEnd ? 'end' : 'start';
    button.style.setProperty('--angle', Math.atan2(dy, dx) + 'rad');
    const distance = sqrt3 * tile / 2 + gap;
    const anchorX = x + alongX * distance;
    const anchorY = y + alongY * distance;
    const { width, height } = measurements[line];
    const endX = anchorX + alongX * width;
    const endY = anchorY + alongY * width;
    const halfX = Math.abs(alongY) * height / 2;
    const halfY = Math.abs(alongX) * height / 2;
    left = Math.min(left, Math.min(anchorX, endX) - halfX);
    right = Math.max(right, Math.max(anchorX, endX) + halfX);
    top = Math.min(top, Math.min(anchorY, endY) - halfY);
    bottom = Math.max(bottom, Math.max(anchorY, endY) + halfY);
    return { x: anchorX, y: anchorY };
  });

  function position(button, { x, y }) {
    button.style.left = (x - left + margin) + 'px';
    button.style.top = (y - top + margin) + 'px';
  }

  buttons.forEach((button, cell) => position(button, centers[cell]));
  clueButtons.forEach(({ button }, line) => position(button, anchors[line]));
  boardBounds = { width: right - left + 2 * margin, height: bottom - top + 2 * margin };
  board.style.width = boardBounds.width + 'px';
  board.style.height = boardBounds.height + 'px';
  board.style.setProperty('--hex-width', (sqrt3 * .955 * tile) + 'px');
  board.style.setProperty('--hex-height', (1.91 * tile) + 'px');
  fitBoard();
}

function fitBoard() {
  if (!boardBounds) return;
  const { width, height } = boardBounds;
  const stageWidth = boardStage.offsetWidth;
  const widthFit = Math.min(1, stageWidth / width);
  const fit = Math.min(widthFit, Math.max(510, window.innerHeight - 190) / height);
  const largeDesktopBoard = puzzle.size === 6 && stageWidth >= 800;
  const enlarged = fit < .98 && (zoomPreference ?? largeDesktopBoard);
  boardView = enlarged ? (largeDesktopBoard ? 'large' : 'zoomed') : 'fit';
  const scale = enlarged ? (largeDesktopBoard ? widthFit : 1) : fit;
  boardPanel.classList.toggle('large-board', boardView === 'large');
  boardStage.classList.toggle('zoomed', boardView === 'zoomed');
  boardFrame.style.width = Math.floor(width * scale) + 'px';
  boardFrame.style.height = Math.ceil(height * scale) + 'px';
  board.style.transform = 'scale(' + scale + ')';
  zoomButton.hidden = fit >= .98;
  zoomButton.textContent = enlarged ? 'Fit board' : 'Zoom in';
}

function keepCellInView(center = false) {
  if (boardView === 'fit' || selected === null) return;
  const button = buttons[selected];
  if (boardView === 'large') {
    if (!center) button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return;
  }
  const cell = button.getBoundingClientRect();
  const view = boardStage.getBoundingClientRect();
  boardStage.scrollBy({
    left: center ? (cell.left + cell.right - view.left - view.right) / 2
      : Math.min(0, cell.left - view.left) + Math.max(0, cell.right - view.right),
    top: center ? (cell.top + cell.bottom - view.top - view.bottom) / 2
      : Math.min(0, cell.top - view.top) + Math.max(0, cell.bottom - view.bottom),
  });
}

function markCluePart(line, part) {
  const position = grid.lines[line].cells.indexOf(selected);
  const existing = pencilMarks[line];
  const erase = existing.some(mark => mark.part === part && mark.position === position);
  const marks = existing.filter(mark => mark.part !== part && mark.position !== position);
  if (!erase) marks.push({ part, position });
  pencilMarks[line] = marks;
  saveProgress();
  render();
}

function setPencilToolsOpen(open) {
  pencilTools.hidden = !open;
  pencilToggle.setAttribute('aria-expanded', String(open));
}

function renderPencilTools(line) {
  if (pencilTools.hidden) return;
  const { axis, index, cells } = grid.lines[line];
  const position = cells.indexOf(selected);
  const { parts, movable } = descriptions[line];
  const marks = pencilMarks[line];
  if (pencilLine !== line) {
    pencilLine = line;
    pencilParts.replaceChildren(...parts.map((text, part) => {
      const element = document.createElement(movable[part] ? 'button' : 'span');
      element.className = 'pencil-part';
      element.textContent = text;
      if (movable[part]) {
        element.type = 'button';
        element.addEventListener('click', () => markCluePart(line, part));
      }
      return element;
    }));
  }
  byId('pencil-context').textContent = DIRECTIONS[axis].name + ' ' + (index + 1) + ' · Hex ' + (position + 1);
  byId('pencil-instructions').textContent = movable.some(Boolean)
    ? 'Select a hex and a clue part to place or move its mark. Select the same pair again to erase it.'
    : 'This clue’s parts have fixed positions.';
  clearPencil.disabled = marks.length === 0;
  [...pencilParts.children].forEach((element, part) => {
    if (!movable[part]) return;
    const mark = marks.find(value => value.part === part);
    const pressed = mark?.position === position;
    element.setAttribute('aria-pressed', String(pressed));
    element.setAttribute('aria-label', parts[part] + ', part ' + (part + 1)
      + (mark ? ', marked at hex ' + (mark.position + 1) : ''));
    if (mark) element.dataset.pencilTone = part % 3;
    else delete element.dataset.pencilTone;
  });
}

function render() {
  const results = solver.check(entries);
  const crossings = grid.cells[selected]?.crossings ?? [];
  const lane = crossings.map(index => grid.lines[index].cells);
  const activeLine = crossings[activeAxis];
  const displayedLine = previewLine ?? activeLine;
  const active = grid.lines[displayedLine]?.cells ?? [];
  const description = descriptions[displayedLine];
  const marks = pencilMarks[displayedLine] ?? [];
  const markedParts = new Map(marks.map(({ position, part }) => [position, part]));
  const alignment = marks.length ? fixedClueParts(description.layouts.filter(path =>
    marks.every(({ position, part }) => path[position] === part),
  ), active.length) : [];
  const pencilled = new Map();
  active.forEach((cell, position) => {
    const anchor = markedParts.get(position);
    const part = anchor ?? alignment[position];
    if (part != null && (anchor !== undefined || description.fixed[position] !== part)) {
      pencilled.set(cell, { part, anchor: anchor !== undefined });
    }
  });
  const noteParts = new Set([...pencilled.values()].map(({ part }) => part));
  for (let cell = 0; cell < buttons.length; cell++) {
    const button = buttons[cell];
    const { r, crossings: cellLines } = grid.cells[cell];
    const position = grid.lines[cellLines[0]].cells.indexOf(cell);
    button.dataset.entry = entries[cell];
    button.tabIndex = cell === (selected ?? 0) ? 0 : -1;
    button.classList.toggle('crossing', lane.some(line => line.includes(cell)));
    button.classList.toggle('lane', active.includes(cell));
    button.classList.toggle('start', active[0] === cell);
    button.classList.toggle('selected', cell === selected);
    button.classList.toggle('hinted', hint?.cell === cell);
    const note = pencilled.get(cell);
    button.classList.toggle('pencil-anchor', note?.anchor === true);
    if (note) button.dataset.pencilTone = note.part % 3;
    else delete button.dataset.pencilTone;
    button.setAttribute('aria-label',
      'Row ' + (r + puzzle.size) + ', cell ' + (position + 1) + ', ' + (entries[cell] || 'empty')
      + (active[0] === cell ? ', start of active clue' : '')
      + (note?.anchor ? ', pencil mark' : ''),
    );
  }
  clueButtons.forEach(({ button, state, label, parts }, line) => {
    const result = conflicts.includes(line) ? 'conflict' : results[line];
    button.classList.toggle('crossing', crossings.includes(line));
    button.classList.toggle('preview', line === previewLine);
    button.setAttribute('aria-pressed', String(line === activeLine));
    button.dataset.state = result;
    state.textContent = { open: '', match: '✓', conflict: '×' }[result];
    const position = grid.lines[line].cells.indexOf(selected);
    const fixed = descriptions[line].fixed[position];
    const pencil = line === displayedLine ? pencilled.get(selected)?.part : undefined;
    parts.forEach((element, part) => {
      element.classList.toggle('clue-fixed', fixed === part);
      element.classList.toggle('clue-pencil-selected', pencil === part);
      if (line === displayedLine && noteParts.has(part)) element.dataset.pencilTone = part % 3;
      else delete element.dataset.pencilTone;
    });
    button.setAttribute('aria-label', label
      + (fixed != null ? ', selected hex maps to ' + descriptions[line].parts[fixed] : '')
      + { open: '', match: ', matches', conflict: ', conflict' }[result]);
  });
  const filled = entries.filter(Boolean).length;
  const solved = results.every(state => state === 'match');
  if (solved && timing?.finish()) saveTiming();
  const clock = updateTimer();
  scoreUI.setResult({
    solved,
    elapsedMs: solved && clock?.finished ? clock.activeMs : null,
    hintsUsed,
    solution: solved ? entries.join('') : '',
  });
  byId('progress').textContent = solved ? 'Solved ✓' : filled + ' / ' + entries.length + ' filled';
  undoButton.disabled = undoStack.length === 0;
  pencilToggle.disabled = selected === null;
  for (const key of keyboard.children) key.disabled = selected === null;
  renderPencilTools(activeLine);
}

function selectCell(cell, focus = false) {
  selected = cell;
  render();
  if (focus) {
    buttons[cell].focus({ preventScroll: true });
    keepCellInView();
  }
}

function loadBoard() {
  grid = createGrid(puzzle.size);
  solver = createSolver(puzzle);
  descriptions = grid.lines.map(({ cells }, line) =>
    describeClue(puzzle.clues[line], puzzle.alphabet, cells.length),
  );
  pencilLine = undefined;
  loadProgress();
  selected = Math.max(0, entries.indexOf(''));
  activeAxis = 0;
  previewLine = undefined;
  zoomPreference = undefined;
  clearFeedback();

  byId('title').textContent = mode === 'daily' ? 'Daily crossword' : 'Practice crossword';
  byId('date-controls').hidden = mode !== 'daily';
  byId('practice-controls').hidden = mode !== 'practice';
  byId('board-size').textContent = 'Side ' + puzzle.size + ' · ' + grid.cells.length + ' hexes';
  dateField.value = date;
  sizeField.value = practiceSize;
  const level = difficulty === 'normal' ? 'Normal' : 'Difficult';
  scoreUI.setPuzzle({
    id: puzzle.id,
    clues: puzzle.clues,
    url: puzzleURL(),
    label: mode === 'daily' ? level + ' · ' + date : level + ' · Side ' + puzzle.size + ' practice',
  });
  syncDateLimit();
  modes.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
  levels.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.difficulty === difficulty)));

  makeBoard();
  letterMenu.setAlphabet(puzzle.alphabet);
  const keys = [...puzzle.alphabet, ''];
  keyboard.replaceChildren(...keys.map(letter => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = letter || '⌫';
    button.setAttribute('aria-label', letter || 'Erase letter');
    button.addEventListener('click', () => writeLetter(letter));
    return button;
  }));
  render();
}

function switchPuzzle() {
  pauseTiming();
  if (mode === 'daily' && date > localDate()) {
    date = localDate();
    showNotice('That daily challenge has not opened yet. Opened today’s daily crossword.');
  }
  openPuzzle();
  loadBoard();
  updateLink();
}

function writeLetter(letter, focus = false) {
  if (selected === null || entries[selected] === letter) return;
  engageTiming();
  undoStack.push({ cell: selected, before: entries[selected] });
  entries[selected] = letter;
  clearFeedback();
  saveProgress();
  selectCell(selected, focus);
  if (solver.check(entries).every(state => state === 'match')) {
    showFeedback('Solved! Every line matches its clue.');
  }
}

function undoMove() {
  const move = undoStack.pop();
  if (!move) return;
  engageTiming();
  entries[move.cell] = move.before;
  clearFeedback();
  saveProgress();
  selectCell(move.cell, true);
}

function handleBoardKey(event) {
  if (selected === null || !event.target.classList.contains('hex') || event.ctrlKey || event.metaKey
      || event.altKey || event.isComposing) return;
  const letter = event.key.toUpperCase();
  if (letter.length === 1 && puzzle.alphabet.includes(letter)) {
    event.preventDefault();
    writeLetter(letter, true);
    return;
  }
  if (event.key === 'Backspace' || event.key === 'Delete') {
    event.preventDefault();
    writeLetter('', true);
    return;
  }
  const { q, r } = grid.cells[selected];
  let next = -1;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    next = grid.cells.findIndex(cell => cell.r === r && cell.q === q + (event.key === 'ArrowLeft' ? -1 : 1));
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const dr = event.key === 'ArrowDown' ? 1 : -1;
    const targets = grid.cells.map((cell, index) => ({ ...cell, index }))
      .filter(cell => cell.r === r + dr && Math.abs(cell.q + dr / 2 - q) <= .5);
    next = (targets.find(cell => cell.q === q) ?? targets[0])?.index ?? -1;
  } else {
    return;
  }
  event.preventDefault();
  if (next !== -1) {
    engageTiming();
    selectCell(next, true);
  }
}

function analyzeEntries() {
  const proof = solver.analyze(entries);
  if (proof.status === 'contradiction') {
    conflicts = proof.conflicts;
    showFeedback(conflicts.length === 1
      ? 'The highlighted clue can’t match the current entries.'
      : 'The highlighted clues can’t all match with the current entries.', 'error');
    if (buttons[selected] === document.activeElement) document.activeElement.blur();
    previewLine = undefined;
    setPencilToolsOpen(false);
    selectCell(null);
  }
  return proof;
}

function revealHint() {
  clearFeedback();
  const proof = analyzeEntries();
  if (proof.status === 'contradiction') return;
  hint = proof.forced[0];
  if (!hint) {
    showFeedback(entries.every(Boolean) ? 'Solved! Every line matches its clue.'
      : 'No forced letter follows from the current entries.');
    render();
    return;
  }
  if (hintsUsed !== null && timing && !timing.state().finished) {
    hintsUsed++;
    saveTiming();
  }
  const reasons = hint.reasons.map(({ line, mask }) => {
    const { axis, index } = grid.lines[line];
    return DIRECTIONS[axis].arrow + ' ' + (index + 1) + ' allows ' + solver.letters(mask).split('').join(', ');
  });
  const after = hint.round > 1 ? 'After narrowing the crossing lines, ' : '';
  const position = grid.lines[grid.cells[hint.cell].crossings[0]].cells.indexOf(hint.cell) + 1;
  showFeedback(after + reasons.join(' and ') + '. Hex ' + position + ' on across line '
    + (grid.cells[hint.cell].r + puzzle.size) + ' must be ' + hint.letter + '.');
  placeButton.textContent = 'Place ' + hint.letter;
  placeButton.hidden = false;
  activeAxis = grid.lines[hint.reasons[0].line].axis;
  selectCell(hint.cell);
  keepCellInView();
}

board.addEventListener('keydown', handleBoardKey);
boardPanel.addEventListener('click', event => {
  if (event.target.closest('#show-scores, #show-share')) {
    pauseTiming();
  } else if (event.target.closest('.hex, .clue, #check, #hint, #pencil-toggle, .pencil-part, #clear-pencil, #board-zoom')) {
    engageTiming();
  }
}, true);
startTimer.addEventListener('click', () => {
  const focused = document.activeElement === startTimer;
  engageTiming();
  if (focused && selected !== null) buttons[selected].focus({ preventScroll: true });
});
undoButton.addEventListener('click', undoMove);
pencilToggle.addEventListener('click', () => {
  setPencilToolsOpen(pencilTools.hidden);
  render();
});
clearPencil.addEventListener('click', () => {
  pencilMarks[pencilLine] = [];
  saveProgress();
  render();
});
document.addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing
      || event.key.toLowerCase() !== 'z'
      || event.target.closest('input, select, textarea, [contenteditable], dialog')) return;
  if (!undoStack.length) return;
  event.preventDefault();
  undoMove();
});
dateField.addEventListener('focus', syncDateLimit);
window.addEventListener('focus', syncDateLimit);
window.addEventListener('blur', pauseTiming);
window.addEventListener('pagehide', pauseTiming);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseTiming();
});
window.setInterval(syncDateLimit, 30_000);
window.setInterval(updateTimer, 1_000);
window.setInterval(() => {
  if (timing?.state().running) saveTiming();
}, 15_000);
dateField.addEventListener('change', () => {
  syncDateLimit();
  try {
    if (!dateField.value || dateField.value > dateField.max) {
      throw new RangeError('Choose an existing date through today');
    }
    const next = dailyPuzzle(difficulty, dateField.value);
    pauseTiming();
    showNotice();
    date = dateField.value;
    puzzle = next;
    loadBoard();
    updateLink();
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    dateField.value = date;
    showNotice(error.message + '.');
  }
});
byId('today').addEventListener('click', () => {
  showNotice();
  date = localDate();
  switchPuzzle();
});
for (const button of modes) {
  button.addEventListener('click', () => {
    if (mode === button.dataset.mode) return;
    showNotice();
    mode = button.dataset.mode;
    switchPuzzle();
  });
}
for (const button of levels) {
  button.addEventListener('click', () => {
    if (difficulty === button.dataset.difficulty) return;
    showNotice();
    difficulty = button.dataset.difficulty;
    switchPuzzle();
  });
}
sizeField.addEventListener('change', () => {
  practiceSize = Number(sizeField.value);
  switchPuzzle();
});
byId('new').addEventListener('click', () => {
  practiceSeed = freshSeed();
  switchPuzzle();
});
byId('hint').addEventListener('click', revealHint);
placeButton.addEventListener('click', () => {
  if (!hint) return;
  selected = hint.cell;
  writeLetter(hint.letter, true);
});
byId('check').addEventListener('click', () => {
  clearFeedback();
  const proof = analyzeEntries();
  if (proof.status === 'contradiction') return;
  showFeedback(entries.every(Boolean) ? 'Solved! Every line matches its clue.'
    : 'Your entries are consistent with the clues so far.');
  render();
});
byId('help').addEventListener('click', () => {
  pauseTiming();
  byId('help-dialog').showModal();
});
byId('install-app').addEventListener('click', pauseTiming);
zoomButton.addEventListener('click', () => {
  zoomPreference = boardView === 'fit';
  fitBoard();
  keepCellInView(true);
});
new ResizeObserver(fitBoard).observe(boardStage, { box: 'border-box' });
window.addEventListener('resize', fitBoard);

readLink();
loadBoard();
