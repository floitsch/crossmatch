// Copyright (C) 2026 Florian Loitsch.

export function validElapsed(ms) {
  return Number.isSafeInteger(ms) && ms > 0;
}

export function formatTime(ms) {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes + ':' + String(seconds % 60).padStart(2, '0');
}

export function validHintCount(count) {
  return Number.isSafeInteger(count) && count >= 0;
}

export function formatHintCount(count) {
  return count + (count === 1 ? ' hint' : ' hints');
}

export function formatSolveResult(ms, hintsUsed) {
  return formatTime(ms) + (validHintCount(hintsUsed) ? ' · ' + formatHintCount(hintsUsed) : '');
}

export async function clueFingerprint(clues) {
  const source = new TextEncoder().encode(JSON.stringify(clues));
  const hash = await crypto.subtle.digest('SHA-256', source);
  return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
