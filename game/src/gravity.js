// gravity.js — the rotating vault: orientation math and the gravity slide.
// The board turns in 90° steps; gravity always pulls toward the bottom of
// the screen, so a rotation sends the hero sliding until a wall stops them.
import { canStep } from './solver.js';

// Rotate a direction vector by `turns` quarter-turns clockwise (screen space).
export function rotateVector(dx, dy, turns) {
  let x = dx, y = dy;
  const t = ((turns % 4) + 4) % 4;
  for (let i = 0; i < t; i++) { const nx = -y, ny = x; x = nx; y = ny; }
  return { dx: x, dy: y };
}

// Logical cell -> display cell under the board's current orientation.
export function toDisplay(vault, x, y, rot) {
  if (rot === 0) return { x, y };
  if (rot === 1) return { x: vault.h - 1 - y, y: x };
  if (rot === 2) return { x: vault.w - 1 - x, y: vault.h - 1 - y };
  return { x: y, y: vault.w - 1 - x };
}

export function displayDims(vault, rot) {
  return rot % 2 === 0 ? { w: vault.w, h: vault.h } : { w: vault.h, h: vault.w };
}

// A screen-space direction (what the player pressed) in logical board space.
export function screenDirToLogical(dx, dy, rot) {
  return rotateVector(dx, dy, -rot);
}

// A logical direction as it appears on screen.
export function logicalDirToScreen(dx, dy, rot) {
  return rotateVector(dx, dy, rot);
}

// Gravity pulls screen-down; in logical space that is this direction.
export function gravityDir(rot) {
  return screenDirToLogical(0, 1, rot);
}

export function dirName(dx, dy) {
  if (dx === 1) return 'right';
  if (dx === -1) return 'left';
  if (dy === 1) return 'down';
  return 'up';
}

// Slide from (x,y) along dir until a wall: every cell entered, in order.
// The slide can never trap the hero — normal steps always remain available,
// and the solver proves the whole vault reachable from any landing cell.
export function slidePath(vault, x, y, dir) {
  const cells = [];
  let cx = x, cy = y;
  const step = { dx: dir.dx, dy: dir.dy };
  while (canStep(vault, cx, cy, step)) {
    cx += step.dx; cy += step.dy;
    cells.push({ x: cx, y: cy });
  }
  return cells;
}

// Where a gravity slide ends after rotating to orientation `rot`.
export function slideLanding(vault, x, y, rot) {
  const cells = slidePath(vault, x, y, gravityDir(rot));
  return cells.length ? cells[cells.length - 1] : { x, y };
}
