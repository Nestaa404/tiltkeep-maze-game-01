// maze-gen.js — seeded vault generation: a backtracker maze, braided so
// loops give the gravity slide somewhere interesting to land, then BFS
// placement so shards demand a detour and hazards never block the only route.
import { makeRng, shuffle, rngInt } from './rng.js';
import { bfsDistances, solveRoute, openNeighbors, cellKey } from './solver.js';
import { SHARDS_PER_VAULT } from './vaults.js';

// Build one vault. Same (levelDef, seed) always builds the same vault.
export function generateVault(def, seed) {
  const rng = makeRng(seed * 1000003 + def.level * 9176 + def.w * 131 + def.h);
  const { w, h } = def;
  const wallR = Array.from({ length: h }, () => new Array(w).fill(true));
  const wallD = Array.from({ length: h }, () => new Array(w).fill(true));
  carveBacktracker(rng, w, h, wallR, wallD);
  braidLoops(rng, def, wallR, wallD);

  const vault = { w, h, wallR, wallD, def, seed };
  const start = { x: 0, y: h - 1 };
  const distStart = bfsDistances(vault, start.x, start.y);
  const exit = farthestCell(distStart, w, h);
  const shards = placeShards(rng, vault, start, exit, distStart);
  const route = solveRoute(vault, start, shards, exit);
  const onRoute = new Set((route ? route.path : []).map((c) => cellKey(c.x, c.y)));
  const reserved = new Set([cellKey(start.x, start.y), cellKey(exit.x, exit.y),
    ...shards.map((s) => cellKey(s.x, s.y))]);
  const spikes = placeHazards(rng, vault, def.spikes, distStart, onRoute, reserved);
  for (const s of spikes) reserved.add(cellKey(s.x, s.y));
  const pits = placeHazards(rng, vault, def.pits, distStart, onRoute, reserved);
  for (const p of pits) reserved.add(cellKey(p.x, p.y));
  const drones = placeDrones(rng, vault, def.drones, distStart, reserved);

  const parSteps = route ? Math.ceil(route.steps * 1.45) + 6 : w * h;
  const parSeconds = Math.ceil(parSteps * 0.85) + 20;
  return {
    ...vault, start, exit, shards, spikes, pits, drones,
    routeSteps: route ? route.steps : -1, parSteps, parSeconds,
  };
}

// Iterative recursive-backtracker over the cell graph.
function carveBacktracker(rng, w, h, wallR, wallD) {
  const seen = Array.from({ length: h }, () => new Array(w).fill(false));
  const stack = [{ x: 0, y: h - 1 }];
  seen[h - 1][0] = true;
  const steps = [{ dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 0, dy: -1 }];
  while (stack.length) {
    const c = stack[stack.length - 1];
    const options = shuffle(rng, steps).filter((s) => {
      const nx = c.x + s.dx, ny = c.y + s.dy;
      return nx >= 0 && ny >= 0 && nx < w && ny < h && !seen[ny][nx];
    });
    if (!options.length) { stack.pop(); continue; }
    const s = options[0];
    const nx = c.x + s.dx, ny = c.y + s.dy;
    if (s.dx === 1) wallR[c.y][c.x] = false;
    if (s.dx === -1) wallR[c.y][nx] = false;
    if (s.dy === 1) wallD[c.y][c.x] = false;
    if (s.dy === -1) wallD[ny][c.x] = false;
    seen[ny][nx] = true;
    stack.push({ x: nx, y: ny });
  }
}

// Knock out extra walls at dead ends so the vault has loops, not one thread.
function braidLoops(rng, def, wallR, wallD) {
  const { w, h } = def;
  const vault = { w, h, wallR, wallD };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (openNeighbors(vault, x, y).length !== 1) continue;
      if (rng() > Math.min(0.85, def.braid * 5)) continue;
      const closed = [];
      if (x + 1 < w && wallR[y][x]) closed.push(() => { wallR[y][x] = false; });
      if (x > 0 && wallR[y][x - 1]) closed.push(() => { wallR[y][x - 1] = false; });
      if (y + 1 < h && wallD[y][x]) closed.push(() => { wallD[y][x] = false; });
      if (y > 0 && wallD[y - 1][x]) closed.push(() => { wallD[y - 1][x] = false; });
      if (closed.length) closed[rngInt(rng, closed.length)]();
    }
  }
  // A second pass opens random internal walls: loops make gravity slides
  // long and give the player real route choices instead of one thread.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x + 1 < w && wallR[y][x] && rng() < def.braid) wallR[y][x] = false;
      if (y + 1 < h && wallD[y][x] && rng() < def.braid) wallD[y][x] = false;
    }
  }
}

function farthestCell(dist, w, h) {
  let best = { x: w - 1, y: 0 }, bestD = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (dist[y][x] > bestD) { bestD = dist[y][x]; best = { x, y }; }
  return best;
}

// Shards by farthest-point sampling over BFS distance: spread wide, far
// from start and exit, so collecting all three is a real detour.
function placeShards(rng, vault, start, exit, distStart) {
  const distExit = bfsDistances(vault, exit.x, exit.y);
  const minFromStart = Math.floor((vault.w + vault.h) * 0.45);
  let candidates = [];
  for (let y = 0; y < vault.h; y++)
    for (let x = 0; x < vault.w; x++)
      if (distStart[y][x] >= minFromStart && distExit[y][x] >= 4)
        candidates.push({ x, y });
  if (candidates.length < SHARDS_PER_VAULT) {
    candidates = [];
    for (let y = 0; y < vault.h; y++)
      for (let x = 0; x < vault.w; x++)
        if (distStart[y][x] >= 5 && !(x === exit.x && y === exit.y))
          candidates.push({ x, y });
  }
  candidates = shuffle(rng, candidates);
  const chosen = [];
  // One BFS field per anchor, cached: scoring stays O(candidates).
  const anchorFields = [distStart, distExit];
  while (chosen.length < SHARDS_PER_VAULT && candidates.length) {
    let bestIdx = 0, bestScore = -1;
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      let nearest = Infinity;
      for (const field of anchorFields) {
        const d = field[c.y][c.x];
        if (d >= 0 && d < nearest) nearest = d;
      }
      const score = nearest + rng() * 2;
      if (score > bestScore) { bestScore = score; bestIdx = i; }
    }
    const picked = candidates.splice(bestIdx, 1)[0];
    chosen.push(picked);
    anchorFields.push(bfsDistances(vault, picked.x, picked.y));
  }
  return chosen;
}

// Spikes and pits sit off the solver's best route (dead ends first), so a
// careful player can always avoid them and a careless slide pays for it.
function placeHazards(rng, vault, count, distStart, onRoute, reserved) {
  if (count <= 0) return [];
  const spots = [];
  for (let y = 0; y < vault.h; y++) {
    for (let x = 0; x < vault.w; x++) {
      const k = cellKey(x, y);
      if (reserved.has(k) || onRoute.has(k)) continue;
      if (distStart[y][x] < 5) continue;
      const degree = openNeighbors(vault, x, y).length;
      spots.push({ x, y, dead: degree === 1 ? 0 : 1, jitter: rng() });
    }
  }
  spots.sort((a, b) => a.dead - b.dead || a.jitter - b.jitter);
  const placed = [];
  for (const s of spots) {
    if (placed.length >= count) break;
    if (placed.some((p) => Math.abs(p.x - s.x) + Math.abs(p.y - s.y) < 3)) continue;
    placed.push({ x: s.x, y: s.y });
  }
  return placed;
}

// Sentries spawn far from the start so the opening moves are safe.
function placeDrones(rng, vault, count, distStart, reserved) {
  if (count <= 0) return [];
  const spots = [];
  for (let y = 0; y < vault.h; y++)
    for (let x = 0; x < vault.w; x++)
      if (!reserved.has(cellKey(x, y)) && distStart[y][x] >= Math.floor(vault.w * 0.7))
        spots.push({ x, y, jitter: rng() });
  spots.sort((a, b) => b.jitter - a.jitter);
  const placed = [];
  for (const s of spots) {
    if (placed.length >= count) break;
    if (placed.some((p) => Math.abs(p.x - s.x) + Math.abs(p.y - s.y) < 5)) continue;
    placed.push({ x: s.x, y: s.y, homeX: s.x, homeY: s.y });
  }
  return placed;
}

// Stable fingerprint of a generated vault, for determinism checks.
export function vaultFingerprint(vault) {
  let bits = '';
  for (let y = 0; y < vault.h; y++)
    for (let x = 0; x < vault.w; x++)
      bits += (vault.wallR[y][x] ? '1' : '0') + (vault.wallD[y][x] ? '1' : '0');
  const marks = [vault.exit, ...vault.shards, ...vault.spikes, ...vault.pits, ...vault.drones]
    .map((c) => c.x + ',' + c.y).join(';');
  return bits + '|' + marks;
}
