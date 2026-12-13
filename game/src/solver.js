// solver.js — breadth-first search over the vault graph: distances, paths,
// the best shard-collecting route, and proof that no cell is cut off.
export const DIRS = [
  { name: 'up', dx: 0, dy: -1 },
  { name: 'right', dx: 1, dy: 0 },
  { name: 'down', dx: 0, dy: 1 },
  { name: 'left', dx: -1, dy: 0 },
];

export function cellKey(x, y) { return x + ',' + y; }

// Can the hero step from (x,y) in direction dir? Walls live on right/down edges.
export function canStep(vault, x, y, dir) {
  const nx = x + dir.dx, ny = y + dir.dy;
  if (nx < 0 || ny < 0 || nx >= vault.w || ny >= vault.h) return false;
  if (dir.dx === 1) return !vault.wallR[y][x];
  if (dir.dx === -1) return !vault.wallR[y][nx];
  if (dir.dy === 1) return !vault.wallD[y][x];
  return !vault.wallD[ny][x];
}

export function openNeighbors(vault, x, y) {
  const out = [];
  for (const dir of DIRS) {
    if (canStep(vault, x, y, dir)) out.push({ x: x + dir.dx, y: y + dir.dy, dir });
  }
  return out;
}

// BFS distance field from one cell; -1 means unreachable.
export function bfsDistances(vault, sx, sy) {
  const dist = Array.from({ length: vault.h }, () => new Array(vault.w).fill(-1));
  const queue = [{ x: sx, y: sy }];
  dist[sy][sx] = 0;
  for (let head = 0; head < queue.length; head++) {
    const c = queue[head];
    for (const n of openNeighbors(vault, c.x, c.y)) {
      if (dist[n.y][n.x] === -1) {
        dist[n.y][n.x] = dist[c.y][c.x] + 1;
        queue.push(n);
      }
    }
  }
  return dist;
}

// Shortest path as a list of cells including both ends, or null.
export function bfsPath(vault, sx, sy, tx, ty) {
  if (sx === tx && sy === ty) return [{ x: sx, y: sy }];
  const prev = new Map();
  const seen = new Set([cellKey(sx, sy)]);
  const queue = [{ x: sx, y: sy }];
  for (let head = 0; head < queue.length; head++) {
    const c = queue[head];
    for (const n of openNeighbors(vault, c.x, c.y)) {
      const k = cellKey(n.x, n.y);
      if (seen.has(k)) continue;
      seen.add(k);
      prev.set(k, c);
      if (n.x === tx && n.y === ty) {
        const path = [{ x: tx, y: ty }];
        let cur = c;
        while (cur) { path.push(cur); cur = prev.get(cellKey(cur.x, cur.y)); }
        return path.reverse();
      }
      queue.push(n);
    }
  }
  return null;
}

// Best order to visit every shard then the exit, by total BFS steps.
// Returns { order, path, steps } or null when any leg is unreachable.
export function solveRoute(vault, start, shards, exit) {
  const orders = permutations(shards.map((_, i) => i));
  let best = null;
  for (const order of orders) {
    let from = start, path = [], ok = true;
    for (const idx of order) {
      const leg = bfsPath(vault, from.x, from.y, shards[idx].x, shards[idx].y);
      if (!leg) { ok = false; break; }
      path = path.concat(path.length ? leg.slice(1) : leg);
      from = shards[idx];
    }
    if (!ok) continue;
    const last = bfsPath(vault, from.x, from.y, exit.x, exit.y);
    if (!last) continue;
    path = path.concat(last.slice(1));
    if (!best || path.length < best.path.length) {
      best = { order, path, steps: path.length - 1 };
    }
  }
  return best;
}

export function permutations(list) {
  if (list.length <= 1) return [list.slice()];
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const rest = list.slice(0, i).concat(list.slice(i + 1));
    for (const tail of permutations(rest)) out.push([list[i]].concat(tail));
  }
  return out;
}

// How many cells cannot be reached from start at all (must be 0).
export function countIsolated(vault, start) {
  const dist = bfsDistances(vault, start.x, start.y);
  let isolated = 0;
  for (let y = 0; y < vault.h; y++)
    for (let x = 0; x < vault.w; x++)
      if (dist[y][x] === -1) isolated++;
  return isolated;
}

// Shortest path that never enters a blocked cell (traps, pits), or null.
export function bfsPathAvoiding(vault, sx, sy, tx, ty, blocked) {
  if (sx === tx && sy === ty) return [{ x: sx, y: sy }];
  const prev = new Map();
  const seen = new Set([cellKey(sx, sy)]);
  const queue = [{ x: sx, y: sy }];
  for (let head = 0; head < queue.length; head++) {
    const c = queue[head];
    for (const n of openNeighbors(vault, c.x, c.y)) {
      const k = cellKey(n.x, n.y);
      if (seen.has(k)) continue;
      if (blocked.has(k) && !(n.x === tx && n.y === ty)) continue;
      seen.add(k);
      prev.set(k, c);
      if (n.x === tx && n.y === ty) {
        const path = [{ x: tx, y: ty }];
        let cur = c;
        while (cur) { path.push(cur); cur = prev.get(cellKey(cur.x, cur.y)); }
        return path.reverse();
      }
      queue.push(n);
    }
  }
  return null;
}

// Route to the nearest uncollected shard, else the exit, steering around
// traps and pits when a safe way exists.
export function hintPath(vault, hero, shardsLeft, exit, blocked = new Set()) {
  let best = null;
  for (const s of shardsLeft) {
    const p = bfsPathAvoiding(vault, hero.x, hero.y, s.x, s.y, blocked)
      || bfsPath(vault, hero.x, hero.y, s.x, s.y);
    if (p && (!best || p.length < best.length)) best = p;
  }
  if (best) return best;
  return bfsPathAvoiding(vault, hero.x, hero.y, exit.x, exit.y, blocked)
    || bfsPath(vault, hero.x, hero.y, exit.x, exit.y);
}
