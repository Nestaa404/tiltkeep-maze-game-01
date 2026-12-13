// input.js — keyboard, mouse and touch, translated into game actions.
// Screen directions stay screen directions: main.js maps them through the
// vault's rotation, so "up" always means up on screen, however it is tilted.
const KEY_ACTIONS = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowRight: 'right', KeyD: 'right',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  KeyQ: 'rotateLeft', KeyE: 'rotateRight',
  Digit1: 'toolMagnet', Digit2: 'toolShield', Digit3: 'toolFreeze',
  KeyH: 'hint', KeyP: 'pause', Escape: 'pause',
  KeyR: 'restart', KeyM: 'mute',
  Enter: 'confirm', Space: 'confirm', Backspace: 'backspace',
};

export const SCREEN_DIRS = {
  up: { dx: 0, dy: -1 },
  right: { dx: 1, dy: 0 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
};

// Wire DOM events to onAction(action, detail). Returns an unbind function.
export function bindInput(canvas, onAction) {
  function onKey(event) {
    if (event.code.startsWith('Digit') && onAction('digit', event.code.slice(5))) {
      event.preventDefault();
      return;
    }
    const action = KEY_ACTIONS[event.code];
    if (!action) return;
    event.preventDefault();
    if (!event.repeat || SCREEN_DIRS[action]) onAction(action);
  }

  function toLogical(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * 1280,
      y: ((event.clientY - rect.top) / rect.height) * 720,
    };
  }

  let pressStart = null;
  function onPointerDown(event) {
    pressStart = { ...toLogical(event), t: performance.now() };
  }
  function onPointerUp(event) {
    if (!pressStart) return;
    const end = toLogical(event);
    const dx = end.x - pressStart.x, dy = end.y - pressStart.y;
    pressStart = null;
    if (Math.hypot(dx, dy) > 42) {
      // Swipe: move in the dominant screen direction.
      onAction(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
    } else {
      onAction('click', end);
    }
  }

  window.addEventListener('keydown', onKey);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);
  return () => {
    window.removeEventListener('keydown', onKey);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointerup', onPointerUp);
  };
}

export function pointInBox(point, box) {
  return point.x >= box.x && point.x <= box.x + box.w
    && point.y >= box.y && point.y <= box.y + box.h;
}
