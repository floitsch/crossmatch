// Copyright (C) 2027 Florian Loitsch.

const HOLD_MS = 420;
const DOUBLE_TAP_MS = 350;
const MOVE_TOLERANCE = 12;
const RADIUS = 59;

export function createLetterMenu(board, menu, { select, write }) {
  let press;
  let lastTap;
  let target;
  let anchor;
  let openingPointer;

  function cancelPress() {
    if (!press) return;
    clearTimeout(press.timeout);
    press = undefined;
  }

  function close(restoreFocus = false) {
    cancelPress();
    lastTap = undefined;
    menu.hidden = true;
    if (restoreFocus) target?.focus({ preventScroll: true });
    target = undefined;
    anchor = undefined;
    openingPointer = undefined;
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
      button.dataset.glyph = letter || '⌫';
      button.setAttribute('aria-label', letter || 'Erase letter');
      const heading = 2 * Math.PI * index / keys.length - Math.PI / 2;
      button.style.setProperty('--key-x', RADIUS * Math.cos(heading) + 'px');
      button.style.setProperty('--key-y', RADIUS * Math.sin(heading) + 'px');
      button.addEventListener('click', () => choose(letter));
      return button;
    }));
  }

  function positionMenu() {
    if (!anchor) return;
    const viewport = window.visualViewport;
    const half = menu.offsetWidth / 2 + 4;
    const left = viewport?.offsetLeft ?? 0;
    const top = viewport?.offsetTop ?? 0;
    const right = left + (viewport?.width ?? window.innerWidth);
    const bottom = top + (viewport?.height ?? window.innerHeight);
    const fit = (position, min, max) => Math.min(max - half, Math.max(min + half, position));
    menu.style.left = fit(anchor.x, left, right) + 'px';
    menu.style.top = fit(anchor.y, top, bottom) + 'px';
  }

  function open(held) {
    held.opened = true;
    lastTap = undefined;
    openingPointer = held.pointerId;
    target = held.tile;
    anchor = { x: held.x, y: held.y };
    const selection = window.getSelection();
    if (selection?.anchorNode && (target.contains(selection.anchorNode) || menu.contains(selection.anchorNode))) {
      selection.removeAllRanges();
    }
    select(Number(target.dataset.cell));
    menu.hidden = false;
    positionMenu();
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
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > MOVE_TOLERANCE) {
      cancelPress();
      lastTap = undefined;
    }
  });
  document.addEventListener('pointerup', event => {
    if (press?.pointerId !== event.pointerId) return;
    const held = press;
    cancelPress();
    if (held.opened) return;
    if (lastTap?.tile === held.tile && event.timeStamp - lastTap.at <= DOUBLE_TAP_MS) {
      open(held);
    } else {
      lastTap = { tile: held.tile, at: event.timeStamp };
    }
  });
  document.addEventListener('pointercancel', event => {
    if (press?.pointerId !== event.pointerId) return;
    cancelPress();
    lastTap = undefined;
  });
  document.addEventListener('pointerdown', event => {
    openingPointer = undefined;
    if (!menu.hidden && !menu.contains(event.target)) close();
  }, true);
  document.addEventListener('click', event => {
    // The opening gesture's compatibility click can hit a button that
    // appeared underneath the finger when the menu opened.
    if (openingPointer === undefined || (event.pointerId !== openingPointer && event.detail === 0)) return;
    if (!menu.contains(event.target) && event.target.closest('.hex') !== target) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  function suppressNativeSelection(event) {
    const element = event.target instanceof Element && event.target;
    if (press || !menu.hidden || (element && element.closest('.hex, .letter-menu'))) event.preventDefault();
  }
  document.addEventListener('contextmenu', suppressNativeSelection, true);
  document.addEventListener('selectstart', suppressNativeSelection, true);
  document.addEventListener('keydown', event => {
    if (menu.hidden || event.key !== 'Escape') return;
    event.preventDefault();
    close(true);
  });
  document.addEventListener('scroll', cancelPress, { capture: true, passive: true });
  window.addEventListener('resize', positionMenu);
  window.visualViewport?.addEventListener('resize', positionMenu);

  return { setAlphabet };
}
