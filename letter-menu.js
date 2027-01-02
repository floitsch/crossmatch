// Copyright (C) 2027 Florian Loitsch.

const HOLD_MS = 420;
const MOVE_TOLERANCE = 12;
const RADIUS = 59;

export function createLetterMenu(board, menu, { select, write }) {
  let press;
  let target;

  function cancelPress() {
    if (!press) return;
    clearTimeout(press.timeout);
    press = undefined;
  }

  function close(restoreFocus = false) {
    cancelPress();
    menu.hidden = true;
    if (restoreFocus) target?.focus({ preventScroll: true });
    target = undefined;
  }

  function choose(letter) {
    const tile = target;
    close();
    if (tile) write(Number(tile.dataset.cell), letter);
  }

  menu.querySelector('.letter-menu-close').addEventListener('click', () => close(true));

  function setAlphabet(alphabet) {
    close();
    const keys = [...alphabet, ''];
    menu.querySelector('.letter-menu-keys').replaceChildren(...keys.map((letter, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'letter-menu-key';
      button.dataset.letter = letter;
      button.textContent = letter || '⌫';
      button.setAttribute('aria-label', letter || 'Erase letter');
      const heading = 2 * Math.PI * index / keys.length - Math.PI / 2;
      button.style.setProperty('--key-x', RADIUS * Math.cos(heading) + 'px');
      button.style.setProperty('--key-y', RADIUS * Math.sin(heading) + 'px');
      button.addEventListener('click', () => choose(letter));
      return button;
    }));
  }

  function open(held) {
    target = held.tile;
    select(Number(target.dataset.cell));
    menu.hidden = false;
    const viewport = window.visualViewport;
    const half = menu.offsetWidth / 2 + 4;
    const left = viewport?.offsetLeft ?? 0;
    const top = viewport?.offsetTop ?? 0;
    const right = left + (viewport?.width ?? window.innerWidth);
    const bottom = top + (viewport?.height ?? window.innerHeight);
    const fit = (position, min, max) => Math.min(max - half, Math.max(min + half, position));
    menu.style.left = fit(held.x, left, right) + 'px';
    menu.style.top = fit(held.y, top, bottom) + 'px';
    menu.querySelector('.letter-menu-close').focus({ preventScroll: true });
  }

  board.addEventListener('pointerdown', event => {
    const tile = event.target.closest('.hex');
    if (!tile || !event.isPrimary || event.button !== 0
        || !['touch', 'pen'].includes(event.pointerType)) return;
    cancelPress();
    const hold = {
      tile, pointerId: event.pointerId, x: event.clientX, y: event.clientY,
    };
    hold.timeout = setTimeout(() => {
      if (press === hold) open(hold);
    }, HOLD_MS);
    press = hold;
  });
  document.addEventListener('pointermove', event => {
    if (press?.pointerId !== event.pointerId || !menu.hidden) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > MOVE_TOLERANCE) cancelPress();
  });
  document.addEventListener('pointerup', event => {
    if (press?.pointerId !== event.pointerId) return;
    const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y) > MOVE_TOLERANCE;
    cancelPress();
    if (menu.hidden || !moved) return;
    const key = document.elementFromPoint(event.clientX, event.clientY)?.closest('.letter-menu-key');
    if (key) choose(key.dataset.letter);
  });
  document.addEventListener('pointercancel', event => {
    if (press?.pointerId === event.pointerId) close();
  });
  document.addEventListener('pointerdown', event => {
    if (!menu.hidden && !menu.contains(event.target)) close();
  }, true);
  board.addEventListener('contextmenu', event => {
    if (event.target.closest('.hex') && (press || !menu.hidden)) event.preventDefault();
  });
  document.addEventListener('keydown', event => {
    if (menu.hidden || event.key !== 'Escape') return;
    event.preventDefault();
    close(true);
  });
  document.addEventListener('scroll', () => close(), { capture: true, passive: true });
  window.addEventListener('resize', () => close());

  return { setAlphabet };
}
