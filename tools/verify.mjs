// verify.mjs — solver gate for TILTKEEP. For every vault (8 named + 2
// endless) across 25 seeds each, prove with BFS that:
//   1. start -> 3 shards -> exit is solvable by plain steps alone,
//   2. zero cells are isolated,
//   3. spikes/pits never sit on the best route (always avoidable),
//   4. a gravity slide from ANY cell in ANY orientation lands on a cell
//      that can still reach every shard and the exit (no soft-lock),
//   5. the same seed rebuilds the identical vault (determinism).
// Run: node tools/verify.mjs   (exit 1 on any failure)
import { vaultForLevel } from '../game/src/vaults.js';
import { generateVault, vaultFingerprint } from '../game/src/maze-gen.js';
import { solveRoute, countIsolated, bfsDistances, cellKey } from '../game/src/solver.js';
import { slideLanding } from '../game/src/gravity.js';

const SEEDS = Array.from({ length: 25 }, (_, i) => 20261213 + i * 7919);
const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 12];
let failures = 0;
let vaultsChecked = 0;
let slidesChecked = 0;
let routeStepsTotal = 0;

function check(ok, label) {
  if (!ok) { failures++; console.log('FAIL ' + label); }
}

for (const level of LEVELS) {
  const def = vaultForLevel(level);
  let levelRoutes = 0;
  for (const seed of SEEDS) {
    const vault = generateVault(def, seed);
    vaultsChecked++;
    const tag = 'vault ' + level + ' (' + def.w + 'x' + def.h + ') seed ' + seed;

    const route = solveRoute(vault, vault.start, vault.shards, vault.exit);
    check(route !== null, tag + ': start->3 shards->exit solvable');
    if (route) { levelRoutes += route.steps; routeStepsTotal += route.steps; }

    check(countIsolated(vault, vault.start) === 0, tag + ': 0 isolated cells');
    check(vault.shards.length === 3, tag + ': exactly 3 shards');

    if (route) {
      const onRoute = new Set(route.path.map((c) => cellKey(c.x, c.y)));
      for (const hz of [...vault.spikes, ...vault.pits]) {
        check(!onRoute.has(cellKey(hz.x, hz.y)), tag + ': hazard off best route at ' + hz.x + ',' + hz.y);
      }
    }

    // No soft-lock: every slide landing can still reach shards + exit.
    const targets = [...vault.shards, vault.exit];
    const targetDists = targets.map((t) => bfsDistances(vault, t.x, t.y));
    for (let y = 0; y < vault.h; y++) {
      for (let x = 0; x < vault.w; x++) {
        for (let rot = 0; rot < 4; rot++) {
          const land = slideLanding(vault, x, y, rot);
          slidesChecked++;
          for (const dist of targetDists) {
            if (dist[land.y][land.x] === -1) {
              check(false, tag + ': slide from ' + x + ',' + y + ' rot ' + rot + ' soft-locks');
            }
          }
        }
      }
    }

    const again = generateVault(def, seed);
    check(vaultFingerprint(vault) === vaultFingerprint(again), tag + ': deterministic rebuild');
  }
  console.log('vault ' + level + ' ' + def.name + ' ' + def.w + 'x' + def.h
    + ': ' + SEEDS.length + ' seeds OK, avg best route '
    + (levelRoutes / SEEDS.length).toFixed(1) + ' steps');
}

console.log('---');
console.log('vaults checked: ' + vaultsChecked + ' (' + LEVELS.length + ' levels x ' + SEEDS.length + ' seeds)');
console.log('gravity slides checked: ' + slidesChecked);
console.log('avg best route: ' + (routeStepsTotal / vaultsChecked).toFixed(1) + ' steps');
console.log(failures === 0 ? 'VERIFY PASS (0 failures)' : 'VERIFY FAIL (' + failures + ' failures)');
process.exit(failures === 0 ? 0 : 1);
