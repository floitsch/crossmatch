// Copyright (C) 2027 Florian Loitsch.

import { validElapsed } from './score-time.js';

export const IDLE_MS = 3 * 60_000;

export function createPuzzleClock(saved, now = () => performance.now()) {
  const priorFinish = validElapsed(saved?.elapsedMs) ? saved.elapsedMs : 0;
  let activeMs = validElapsed(saved?.activeMs) ? saved.activeMs : priorFinish;
  let finished = activeMs > 0 && (saved?.finished === true || priorFinish > 0);
  let startedAt;
  let idleAt;

  function segmentAt(timestamp) {
    return startedAt === undefined ? 0
      : Math.max(0, Math.floor(Math.min(timestamp, idleAt) - startedAt));
  }

  function pauseAt(timestamp) {
    if (startedAt === undefined) return false;
    activeMs += segmentAt(timestamp);
    startedAt = undefined;
    return true;
  }

  function expireAt(timestamp) {
    return startedAt !== undefined && timestamp >= idleAt && pauseAt(timestamp);
  }

  function state() {
    const timestamp = now();
    return {
      activeMs: activeMs + segmentAt(timestamp),
      running: startedAt !== undefined && timestamp < idleAt,
      finished,
    };
  }

  return {
    state,
    engage() {
      if (finished) return false;
      const timestamp = now();
      expireAt(timestamp);
      const resumed = startedAt === undefined;
      startedAt ??= timestamp;
      idleAt = timestamp + IDLE_MS;
      return resumed;
    },
    pause() {
      return pauseAt(now());
    },
    pauseIfIdle() {
      return expireAt(now());
    },
    finish() {
      if (finished || (startedAt === undefined && activeMs === 0)) return false;
      pauseAt(now());
      activeMs = Math.max(1, activeMs);
      finished = true;
      return true;
    },
    snapshot() {
      const current = state();
      return { activeMs: current.activeMs, finished: current.finished };
    },
  };
}
