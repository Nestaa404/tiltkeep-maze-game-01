// main.js — TILTKEEP game state and rules: move, rotate the vault and let
// gravity slide you, collect 3 star shards, dodge sentries and traps,
// spend route tools, and reach the EXIT across 8 vaults then endless.
import { vaultForLevel, HAZARD_PENALTY_SECONDS, HINT_COST } from './vaults.js';
import { generateVault } from './maze-gen.js';
import { canStep, bfsPath, bfsPathAvoiding, bfsDistances, hintPath, cellKey } from './solver.js';
import { screenDirToLogical, logicalDirToScreen, gravityDir, slidePath, toDisplay } from './gravity.js';
import { drawBackdrop, drawBoard, drawTitle, drawSummary, drawWin, drawPause, boardGeometry, cellCenter } from './render.js';
import { drawTopHud, drawSidePanel, BUTTONS } from './hud.js';
import { bindInput, SCREEN_DIRS, pointInBox } from './input.js';
import { sfx, setMuted, isMuted } from './audio.js';
import { makeRng } from './rng.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = 1280;
canvas.height = 720;
const statusEl = document.getElementById('status');

const params = new URLSearchParams(location.search);
const state = {
  screen: 'title',
  seed: params.get('seed') || '20261213',
  level: 1, endless: false, vaultName: '',
  vault: null, hero: { x: 0, y: 0 }, heroPx: null, facing: { dx: 1, dy: 0 },
  rot: 0, spin: null, pendingSlide: false,
  shardsLeft: [], shardsHeld: 0, drones: [],
  explored: new Set(), elapsed: 0, steps: 0, score: 0,
  tools: { magnet: 1, shield: 1, freeze: 1 },
  shieldActive: false, freezeLeft: 0,
  hintPath: null, hintUntil: 0, message: '', messageUntil: 0,
  flash: null, paused: false, droneTimer: 0, droneRng: makeRng(7),
  starsByLevel: [], totalTime: 0, totalSteps: 0,
  lastStars: 0, lastTime: 0, lastSteps: 0, lastVaultScore: 0, lastGrant: null,
  parSteps: 0, parSeconds: 0, bestScore: loadBest(), hazardsHit: 0,
};

function loadBest() {
  try { return Number(localStorage.getItem('tiltkeep-best')) || 0; } catch { return 0; }
}
function saveBest() {
  if (state.score > state.bestScore) {
    state.bestScore = state.score;
    try { localStorage.setItem('tiltkeep-best', String(state.bestScore)); } catch { /* private mode */ }
  }
}

function announce(text) { if (statusEl) statusEl.textContent = text; }
function toast(text, ms = 2600) {
  state.message = text;
  state.messageUntil = performance.now() + ms;
  announce(text);
}

// ---------- level setup ----------
function startRun(seed) {
  state.seed = String(seed);
  state.level = 1;
  state.score = 0;
  state.tools = { magnet: 1, shield: 1, freeze: 1 };
  state.starsByLevel = [];
  state.totalTime = 0;
  state.totalSteps = 0;
  state.hazardsHit = 0;
  startLevel(1);
}

function startLevel(level) {
  const def = vaultForLevel(level);
  state.level = level;
  state.endless = def.endless;
  state.vaultName = def.name;
  state.vault = generateVault(def, numericSeed(state.seed));
  state.hero = { ...state.vault.start };
  state.heroPx = null;
  state.facing = { dx: 1, dy: 0 };
  state.rot = 0;
  state.spin = null;
  state.pendingSlide = false;
  state.shardsLeft = state.vault.shards.map((s) => ({ ...s }));
  state.shardsHeld = 0;
  state.drones = state.vault.drones.map((d) => ({ ...d }));
  state.explored = new Set();
  revealAround(state.hero);
  state.elapsed = 0;
  state.steps = 0;
  state.shieldActive = false;
  state.freezeLeft = 0;
  state.hintPath = null;
  state.paused = false;
  state.droneTimer = 0;
  state.droneRng = makeRng(numericSeed(state.seed) + level * 31);
  state.parSteps = state.vault.parSteps;
  state.parSeconds = state.vault.parSeconds;
  state.screen = 'play';
  toast('Vault ' + level + ': ' + def.name + ' — collect 3 ★', 3200);
}

function numericSeed(seed) {
  const n = Number(seed);
  if (Number.isFinite(n) && n !== 0) return Math.abs(Math.floor(n));
  let h = 0;
  for (const ch of String(seed)) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return Math.abs(h) || 1;
}

// The map fills as you go: a two-cell radius around the hero is charted.
function revealAround(cell) {
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const x = cell.x + dx, y = cell.y + dy;
      if (x >= 0 && y >= 0 && x < state.vault.w && y < state.vault.h)
        state.explored.add(cellKey(x, y));
    }
}

// ---------- movement ----------
function tryMove(screenDir) {
  if (state.screen !== 'play' || state.paused || state.spin) return false;
  const dir = screenDirToLogical(screenDir.dx, screenDir.dy, state.rot);
  state.facing = screenDir;
  if (!canStep(state.vault, state.hero.x, state.hero.y, dir)) {
    sfx.bump();
    return false;
  }
  enterCell(state.hero.x + dir.dx, state.hero.y + dir.dy);
  state.steps++;
  sfx.step();
  return true;
}

// Arriving on a cell: chart it, grab shards, spring hazards, check the exit.
function enterCell(x, y) {
  state.hero = { x, y };
  revealAround(state.hero);
  const idx = state.shardsLeft.findIndex((s) => s.x === x && s.y === y);
  if (idx >= 0) collectShard(idx);
  if (state.screen !== 'play') return;
  if (isHazardCell(x, y)) { springHazard('Trap!'); return; }
  if (state.drones.some((d) => d.x === x && d.y === y)) { springHazard('Sentry caught you!'); return; }
  checkExit();
}

function collectShard(idx) {
  state.shardsLeft.splice(idx, 1);
  state.shardsHeld++;
  state.score += 150;
  if (state.shardsHeld >= 3) {
    sfx.unlock();
    toast('EXIT OPEN — reach the portal!');
  } else {
    sfx.shard();
    toast('★ Shard ' + state.shardsHeld + '/3 collected');
  }
}

function isHazardCell(x, y) {
  return state.vault.spikes.some((s) => s.x === x && s.y === y)
    || state.vault.pits.some((p) => p.x === x && p.y === y);
}

// Wrong turn cost: back to START, +10 seconds, shards kept. Shield absorbs it.
function springHazard(reason) {
  if (state.shieldActive) {
    state.shieldActive = false;
    sfx.shield();
    toast('🛡 Shield saved you — ' + reason);
    state.flash = { color: 'rgba(46,230,255,0.25)', until: performance.now() + 220 };
    return;
  }
  state.hazardsHit++;
  state.elapsed += HAZARD_PENALTY_SECONDS;
  state.hero = { ...state.vault.start };
  revealAround(state.hero);
  sfx.hazard();
  state.flash = { color: 'rgba(255,70,85,0.30)', until: performance.now() + 300 };
  toast(reason + ' Back to START, +' + HAZARD_PENALTY_SECONDS + 's (shards kept)');
}

function checkExit() {
  const { exit } = state.vault;
  if (state.hero.x !== exit.x || state.hero.y !== exit.y) return;
  if (state.shardsHeld >= 3) clearLevel();
  else toast('EXIT locked — ' + state.shardsHeld + '/3 ★ shards', 2000);
}

// ---------- rotation + gravity ----------
function rotateVault(turns) {
  if (state.screen !== 'play' || state.paused || state.spin) return false;
  state.spin = {
    from: state.rot,
    to: ((state.rot + turns) % 4 + 4) % 4,
    turns, started: performance.now(), angle: 0,
  };
  state.steps++;
  sfx.rotate();
  return true;
}

function finishRotation() {
  state.rot = state.spin.to;
  state.spin = null;
  // Gravity: slide screen-down (logical direction depends on orientation),
  // collecting and springing whatever the slide crosses, until a wall.
  const dir = gravityDir(state.rot);
  const cells = slidePath(state.vault, state.hero.x, state.hero.y, dir);
  if (cells.length) {
    sfx.slide();
    state.facing = { dx: 0, dy: 1 };
    for (const cell of cells) {
      state.steps++;
      enterCell(cell.x, cell.y);
      if (state.screen !== 'play') break;
      if (state.hero.x !== cell.x || state.hero.y !== cell.y) break; // hazard reset
    }
  } else {
    toast('Gravity: already resting on a wall ▼');
  }
}

// ---------- tools ----------
function useTool(tool) {
  if (state.screen !== 'play' || state.paused) return false;
  if (tool === 'magnet') {
    if (state.tools.magnet <= 0) { toast('No MAGNET left'); return false; }
    const dist = bfsDistances(state.vault, state.hero.x, state.hero.y);
    const near = state.shardsLeft.filter((s) => dist[s.y][s.x] >= 0 && dist[s.y][s.x] <= 4);
    if (!near.length) { toast('🧲 No shard within reach — magnet kept'); return false; }
    state.tools.magnet--;
    sfx.magnet();
    for (const s of near) {
      const idx = state.shardsLeft.indexOf(s);
      if (idx >= 0) collectShard(idx);
    }
    toast('🧲 Magnet pulled ' + near.length + ' ★ shard' + (near.length > 1 ? 's' : '') + '!');
    return true;
  }
  if (tool === 'shield') {
    if (state.shieldActive) { toast('🛡 Shield already on'); return false; }
    if (state.tools.shield <= 0) { toast('No SHIELD left'); return false; }
    state.tools.shield--;
    state.shieldActive = true;
    sfx.shield();
    toast('🛡 Shield on — one free mistake');
    return true;
  }
  if (tool === 'freeze') {
    if (state.tools.freeze <= 0) { toast('No FREEZE left'); return false; }
    if (!state.drones.length) { toast('❄ No sentries here — freeze kept'); return false; }
    state.tools.freeze--;
    state.freezeLeft = 5;
    sfx.freeze();
    toast('❄ Sentries frozen for 5s — go!');
    return true;
  }
  return false;
}

function useHint() {
  if (state.screen !== 'play' || state.paused) return;
  const blocked = new Set([...state.vault.spikes, ...state.vault.pits].map((c) => cellKey(c.x, c.y)));
  state.hintPath = hintPath(state.vault, state.hero, state.shardsLeft, state.vault.exit, blocked);
  state.hintUntil = performance.now() + 4500;
  state.score = Math.max(0, state.score - HINT_COST);
  toast('Hint route shown (−' + HINT_COST + ' score)');
}

// ---------- sentries ----------
function moveDrones() {
  if (state.freezeLeft > 0 || !state.drones.length) return;
  const distToHero = bfsDistances(state.vault, state.hero.x, state.hero.y);
  for (const drone of state.drones) {
    const d = distToHero[drone.y][drone.x];
    let next = null;
    if (d > 0 && d <= 7) {
      // Hunt: step along the shortest path toward the hero.
      const path = bfsPath(state.vault, drone.x, drone.y, state.hero.x, state.hero.y);
      if (path && path.length > 1) next = path[1];
    } else {
      // Patrol: wander to a random open neighbour.
      const options = [{ dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 0, dy: -1 }]
        .filter((dir) => canStep(state.vault, drone.x, drone.y, dir));
      if (options.length) {
        const dir = options[Math.floor(state.droneRng() * options.length)];
        next = { x: drone.x + dir.dx, y: drone.y + dir.dy };
      }
    }
    if (next) { drone.x = next.x; drone.y = next.y; }
    if (drone.x === state.hero.x && drone.y === state.hero.y) {
      springHazard('Sentry caught you!');
      return;
    }
  }
}

// ---------- level clear / scoring ----------
function clearLevel() {
  const timeBonus = Math.max(0, Math.round((state.parSeconds - state.elapsed) * 6));
  const stepBonus = Math.max(0, (state.parSteps - state.steps) * 8);
  state.lastVaultScore = 600 + timeBonus + stepBonus;
  state.score += state.lastVaultScore;
  const ratio = (state.elapsed / state.parSeconds + state.steps / state.parSteps) / 2;
  state.lastStars = ratio <= 0.72 ? 3 : ratio <= 1.05 ? 2 : 1;
  state.lastTime = state.elapsed;
  state.lastSteps = state.steps;
  state.totalTime += state.elapsed;
  state.totalSteps += state.steps;
  if (state.level <= 8) state.starsByLevel[state.level - 1] = state.lastStars;
  const grant = vaultForLevel(state.level).grant;
  state.lastGrant = grant;
  state.tools[grant]++;
  saveBest();
  if (state.level === 8) {
    state.screen = 'win';
    sfx.win();
    announce('Keep conquered! Score ' + state.score);
  } else {
    state.screen = 'summary';
    sfx.clear();
    announce('Vault ' + state.level + ' cleared, ' + state.lastStars + ' stars');
  }
}

// ---------- actions ----------
function onAction(action, detail) {
  if (action === 'digit') {
    if (state.screen !== 'title') return false;
    state.seed = (state.seed === '0' ? '' : state.seed) + detail;
    if (state.seed.length > 10) state.seed = state.seed.slice(-10);
    return true;
  }
  if (action === 'backspace' && state.screen === 'title') {
    state.seed = state.seed.slice(0, -1) || '0';
    return true;
  }
  if (action === 'mute') {
    setMuted(!isMuted());
    toast(isMuted() ? 'Sound off' : 'Sound on');
    return true;
  }
  if (state.screen === 'title') {
    if (action === 'confirm' || action === 'click') startRun(state.seed);
    return true;
  }
  if (state.screen === 'summary') {
    if (action === 'confirm' || action === 'click') startLevel(state.level + 1);
    return true;
  }
  if (state.screen === 'win') {
    if (action === 'rotateRight' || (action === 'click' && detail && detail.x < 640)) startLevel(9);
    else if (action === 'click') startRun(state.seed);
    else if (action === 'confirm') startRun(state.seed);
    return true;
  }
  // play screen
  if (action === 'pause') { state.paused = !state.paused; return true; }
  if (state.paused) return true;
  if (SCREEN_DIRS[action]) return tryMove(SCREEN_DIRS[action]);
  if (action === 'rotateLeft') return rotateVault(-1);
  if (action === 'rotateRight') return rotateVault(1);
  if (action === 'toolMagnet') return useTool('magnet');
  if (action === 'toolShield') return useTool('shield');
  if (action === 'toolFreeze') return useTool('freeze');
  if (action === 'hint') { useHint(); return true; }
  if (action === 'restart') { startLevel(state.level); toast('Vault restarted'); return true; }
  if (action === 'click') return handleClick(detail);
  return false;
}

function handleClick(point) {
  if (pointInBox(point, BUTTONS.rotateLeft)) return rotateVault(-1);
  if (pointInBox(point, BUTTONS.rotateRight)) return rotateVault(1);
  if (pointInBox(point, BUTTONS.toolMagnet)) return useTool('magnet');
  if (pointInBox(point, BUTTONS.toolShield)) return useTool('shield');
  if (pointInBox(point, BUTTONS.toolFreeze)) return useTool('freeze');
  // Click a neighbouring cell to step into it.
  const geo = boardGeometry(state.vault, state.rot);
  const dx = Math.floor((point.x - geo.ox) / geo.cell);
  const dy = Math.floor((point.y - geo.oy) / geo.cell);
  const heroD = toDisplay(state.vault, state.hero.x, state.hero.y, state.rot);
  const sx = Math.sign(dx - heroD.x), sy = Math.sign(dy - heroD.y);
  if (Math.abs(dx - heroD.x) + Math.abs(dy - heroD.y) === 1) {
    return tryMove({ dx: sx, dy: sy });
  }
  return false;
}

// ---------- main loop ----------
let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  if (state.screen === 'play' && !state.paused) {
    state.elapsed += dt;
    if (state.freezeLeft > 0) state.freezeLeft = Math.max(0, state.freezeLeft - dt);
    if (state.spin) {
      const t = (now - state.spin.started) / 380;
      if (t >= 1) finishRotation();
      else {
        const ease = 1 - Math.pow(1 - t, 3);
        state.spin.angle = state.spin.turns * (Math.PI / 2) * ease;
      }
    } else {
      state.droneTimer += dt * 1000;
      const interval = vaultForLevel(state.level).droneMs;
      if (state.droneTimer >= interval) {
        state.droneTimer = 0;
        moveDrones();
      }
    }
    // Smooth hero glide toward its logical cell.
    const geo = boardGeometry(state.vault, state.rot);
    const target = cellCenter(geo, state.vault, state.rot, state.hero.x, state.hero.y);
    if (!state.heroPx) state.heroPx = { px: target.px, py: target.py };
    const k = 1 - Math.pow(0.0001, dt);
    state.heroPx.px += (target.px - state.heroPx.px) * k;
    state.heroPx.py += (target.py - state.heroPx.py) * k;
  }
  if (state.message && now > state.messageUntil) state.message = '';

  if (state.screen === 'title') drawTitle(ctx, state, now);
  else if (state.screen === 'summary') drawSummary(ctx, state);
  else if (state.screen === 'win') drawWin(ctx, state);
  else {
    drawBackdrop(ctx);
    drawTopHud(ctx, state);
    drawBoard(ctx, state, now);
    drawSidePanel(ctx, state);
    if (state.paused) drawPause(ctx);
  }
  requestAnimationFrame(frame);
}

// ---------- staged screenshot states (real game, driven by its own rules) ----------
function driveAlong(path) {
  for (let i = 1; i < path.length; i++) {
    const dir = { dx: path[i].x - path[i - 1].x, dy: path[i].y - path[i - 1].y };
    enterCell(path[i].x, path[i].y);
    state.steps++;
    state.facing = logicalDirToScreen(dir.dx, dir.dy, state.rot);
    if (state.screen !== 'play') break;
  }
}

function stageShot(kind) {
  if (kind === 'title') { state.screen = 'title'; return; }
  if (kind === 'cover') {
    startRun(state.seed);
    startLevel(3);
    state.score = 1050;
    state.tools = { magnet: 2, shield: 1, freeze: 1 };
    // Play the real route: two shards collected, heading for the third.
    const route = [];
    let from = state.hero;
    const order = state.shardsLeft.slice();
    for (const shard of order.slice(0, 2)) {
      const leg = bfsPath(state.vault, from.x, from.y, shard.x, shard.y);
      route.push(...(route.length ? leg.slice(1) : leg));
      from = shard;
    }
    const third = bfsPath(state.vault, from.x, from.y, order[2].x, order[2].y);
    route.push(...third.slice(1, Math.max(2, Math.floor(third.length * 0.45))));
    driveAlong(route);
    state.elapsed = 83;
    state.shieldActive = true;
    return;
  }
  if (kind === 'late') {
    startRun(state.seed);
    startLevel(7);
    state.score = 4860;
    state.tools = { magnet: 2, shield: 2, freeze: 1 };
    const first = state.shardsLeft[0];
    driveAlong(bfsPath(state.vault, state.hero.x, state.hero.y, first.x, first.y));
    const onward = bfsPath(state.vault, state.hero.x, state.hero.y,
      state.shardsLeft[0].x, state.shardsLeft[0].y);
    driveAlong(onward.slice(0, Math.max(2, Math.floor(onward.length * 0.4))));
    state.elapsed = 147;
    state.freezeLeft = 4.2;
    useHint();
    state.score += HINT_COST; // staged shot: keep the displayed score round
    return;
  }
  if (kind === 'win') {
    startRun(state.seed);
    state.starsByLevel = [3, 3, 2, 3, 2, 3, 2, 3];
    state.score = 8940;
    state.totalTime = 754;
    state.totalSteps = 612;
    state.level = 8;
    state.screen = 'win';
  }
}

const shot = params.get('shot');
if (shot) stageShot(shot);
bindInput(canvas, onAction);
requestAnimationFrame(frame);

function safeRoute(target) {
  if (!state.vault || !target) return [];
  const blocked = new Set([...state.vault.spikes, ...state.vault.pits].map((c) => cellKey(c.x, c.y)));
  return bfsPathAvoiding(state.vault, state.hero.x, state.hero.y, target.x, target.y, blocked)
    || bfsPath(state.vault, state.hero.x, state.hero.y, target.x, target.y) || [];
}

// Test hook: read-only snapshot plus the same actions a player can take.
window.__tiltkeep = {
  state() {
    return {
      screen: state.screen, level: state.level, seed: state.seed,
      hero: { ...state.hero }, rot: state.rot, spinning: !!state.spin,
      shardsHeld: state.shardsHeld,
      shardsLeft: state.shardsLeft.map((s) => ({ ...s })),
      exit: state.vault ? { ...state.vault.exit } : null,
      start: state.vault ? { ...state.vault.start } : null,
      steps: state.steps, score: state.score, elapsed: state.elapsed,
      tools: { ...state.tools }, shieldActive: state.shieldActive,
      freezeLeft: state.freezeLeft, paused: state.paused,
      explored: state.explored.size,
      drones: state.drones.map((d) => ({ x: d.x, y: d.y })),
      message: state.message,
      openDirs: state.vault ? ['up', 'right', 'down', 'left'].filter((name) => {
        const dir = screenDirToLogical(SCREEN_DIRS[name].dx, SCREEN_DIRS[name].dy, state.rot);
        return canStep(state.vault, state.hero.x, state.hero.y, dir);
      }) : [],
      routeToExit: safeRoute(state.vault ? state.vault.exit : null),
      routeToShard: safeRoute(state.shardsLeft.length ? state.shardsLeft[0] : null),
    };
  },
  action: onAction,
};
announce('TILTKEEP — press Enter to start vault 1');
