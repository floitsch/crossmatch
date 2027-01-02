// Copyright (C) 2026 Florian Loitsch.

import { clueFingerprint, formatHintCount, formatSolveResult, formatTime, validHintCount } from './score-time.js?v=11';

export function createScoreUI() {
  const byId = id => document.getElementById(id);
  const scoresDialog = byId('scores-dialog');
  const scoreList = byId('score-list');
  const scoreStatus = byId('score-status');
  const scoreForm = byId('score-form');
  const scoreName = byId('score-name');
  const scoreSubmit = byId('score-submit');
  const shareDialog = byId('share-dialog');
  const shareField = byId('share-url');
  const shareTime = byId('share-time');
  const shareTimeOption = byId('share-time-option');
  const shareStatus = byId('share-status');

  let puzzle;
  let result;
  let playerId;
  let scoreRequest = 0;
  let nickname = '';
  try {
    const savedId = localStorage.getItem('crossmatch:player');
    if (/^[0-9a-f]{32}$/.test(savedId ?? '')) playerId = savedId;
    nickname = (localStorage.getItem('crossmatch:nickname') ?? '').slice(0, 24);
  } catch {
    // The game can still use a player ID for this tab.
  }

  function identifyPlayer() {
    playerId ??= [...crypto.getRandomValues(new Uint8Array(16))]
      .map(value => value.toString(16).padStart(2, '0')).join('');
    try {
      localStorage.setItem('crossmatch:player', playerId);
    } catch {
      // The in-memory ID still works for this tab.
    }
    return playerId;
  }

  async function scoresURL(current) {
    const url = new URL('/api/scores', location.href);
    url.searchParams.set('puzzle', current.id);
    current.fingerprint ??= clueFingerprint(current.clues);
    url.searchParams.set('board', await current.fingerprint);
    url.searchParams.set('tz', Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
    return url;
  }

  async function fetchScores(current, body) {
    const options = body ? {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    } : undefined;
    const url = await scoresURL(current);
    let response;
    try {
      response = await fetch(url, options);
    } catch {
      throw new Error('Connect to the internet to view or post scores.');
    }
    if (!response.ok) {
      const problem = await response.json().catch(() => null);
      throw new Error(problem?.error || 'Online scores are unavailable.');
    }
    return response.json();
  }

  function displayScores(scores) {
    scoreList.replaceChildren(...scores.map(score => {
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = score.name;
      const stats = document.createElement('span');
      stats.className = 'score-stats';
      const time = document.createElement('time');
      time.textContent = formatTime(score.elapsedMs);
      const hints = document.createElement('span');
      hints.className = 'score-hints';
      hints.textContent = validHintCount(score.hintsUsed) ? formatHintCount(score.hintsUsed) : 'Hints unknown';
      stats.append(time, hints);
      row.append(name, stats);
      return row;
    }));
    scoreList.hidden = scores.length === 0;
  }

  function refreshScoreForm() {
    const canSubmit = result?.elapsedMs != null;
    scoreForm.hidden = !canSubmit;
    byId('score-prompt').hidden = canSubmit;
    byId('score-prompt').textContent = result?.solved
      ? 'This solve has no recorded time.' : 'Solve the puzzle to post your time.';
    if (canSubmit) {
      byId('score-your-time').textContent = 'Your time · ' + formatSolveResult(result.elapsedMs, result.hintsUsed);
    }
  }

  byId('show-scores').addEventListener('click', async () => {
    const current = puzzle;
    const request = ++scoreRequest;
    byId('score-puzzle').textContent = current.label;
    scoreName.value = nickname;
    scoreStatus.textContent = 'Loading times…';
    displayScores([]);
    refreshScoreForm();
    scoresDialog.showModal();
    try {
      const { scores } = await fetchScores(current);
      if (request !== scoreRequest || !scoresDialog.open) return;
      displayScores(scores);
      scoreStatus.textContent = scores.length ? '' : 'No times posted yet.';
    } catch (error) {
      if (request === scoreRequest && scoresDialog.open) scoreStatus.textContent = error.message;
    }
  });

  scoreForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (scoreSubmit.disabled || result?.elapsedMs == null) return;
    const current = puzzle;
    ++scoreRequest;
    scoreSubmit.disabled = true;
    scoreStatus.textContent = 'Saving time…';
    try {
      const { score, scores } = await fetchScores(current, {
        playerId: identifyPlayer(), name: scoreName.value,
        solution: result.solution, elapsedMs: result.elapsedMs,
        hintsUsed: result.hintsUsed, clues: current.clues,
      });
      nickname = scoreName.value.trim();
      try {
        localStorage.setItem('crossmatch:nickname', nickname);
      } catch {
        // The name is still remembered for this tab.
      }
      if (puzzle === current) {
        displayScores(scores);
        scoreStatus.textContent = 'Your best time is ' + formatSolveResult(score.elapsedMs, score.hintsUsed)
          + ' · Rank ' + score.rank + '.';
      }
    } catch (error) {
      if (puzzle === current) scoreStatus.textContent = error.message;
    } finally {
      scoreSubmit.disabled = false;
    }
  });

  function updateShareURL() {
    const url = new URL(puzzle.url);
    if (shareTime.checked && result?.elapsedMs != null) {
      url.searchParams.set('time', result.elapsedMs);
      if (validHintCount(result.hintsUsed)) url.searchParams.set('hints', result.hintsUsed);
    }
    shareField.value = url.href;
    shareStatus.textContent = '';
  }

  byId('show-share').addEventListener('click', () => {
    shareTimeOption.hidden = result?.elapsedMs == null;
    shareTime.checked = !shareTimeOption.hidden;
    byId('share-result-label').textContent = validHintCount(result?.hintsUsed)
      ? 'Include my solve time and hints' : 'Include my solve time';
    updateShareURL();
    shareDialog.showModal();
  });
  shareTime.addEventListener('change', updateShareURL);
  shareField.addEventListener('click', () => shareField.select());
  byId('copy-share').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(shareField.value);
      shareStatus.textContent = 'Link copied.';
    } catch {
      shareField.focus();
      shareField.select();
      shareStatus.textContent = 'Link selected. Copy it using your browser.';
    }
  });

  return {
    setPuzzle(value) {
      puzzle = value;
      ++scoreRequest;
      result = null;
      if (scoresDialog.open) scoresDialog.close();
      if (shareDialog.open) shareDialog.close();
    },
    setResult(value) {
      result = value;
    },
  };
}
