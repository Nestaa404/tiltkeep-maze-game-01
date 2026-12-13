// vaults.js — the eight named vaults of TILTKEEP, then endless deeper vaults.
// Each vault is bigger and meaner for a reason: more sentries, more traps,
// tighter par. Tools are granted between vaults so the route keeps changing.
export const VAULTS = [
  { name: 'First Tilt',      w: 13, h: 9,  braid: 0.10, drones: 0, spikes: 2,  pits: 0, droneMs: 700, grant: 'magnet' },
  { name: 'Brass Hinge',     w: 15, h: 11, braid: 0.10, drones: 1, spikes: 3,  pits: 0, droneMs: 680, grant: 'shield' },
  { name: 'Prism Shaft',     w: 17, h: 13, braid: 0.12, drones: 1, spikes: 4,  pits: 2, droneMs: 640, grant: 'freeze' },
  { name: 'The Counterweight', w: 19, h: 13, braid: 0.12, drones: 2, spikes: 5, pits: 3, droneMs: 620, grant: 'magnet' },
  { name: 'Ember Gyre',      w: 21, h: 15, braid: 0.14, drones: 2, spikes: 6,  pits: 4, droneMs: 590, grant: 'shield' },
  { name: 'Violet Fulcrum',  w: 23, h: 15, braid: 0.14, drones: 3, spikes: 7,  pits: 5, droneMs: 560, grant: 'freeze' },
  { name: 'The Long Fall',   w: 25, h: 17, braid: 0.16, drones: 3, spikes: 8,  pits: 6, droneMs: 530, grant: 'magnet' },
  { name: 'Heart of the Keep', w: 29, h: 19, braid: 0.16, drones: 4, spikes: 10, pits: 8, droneMs: 500, grant: 'shield' },
];

export const ENDLESS_NAMES = [
  'Deeper Tilt', 'The Ninth Hinge', 'Gravity Garden', 'The Slow Spin',
  'Undertow Vault', 'The Last Counterweight', 'Pendulum Deep', 'Axis Eternal',
];

// Vault definition for any level number (1-based); past 8 it scales forever.
export function vaultForLevel(level) {
  if (level <= VAULTS.length) return { ...VAULTS[level - 1], level, endless: false };
  const over = level - VAULTS.length;
  const w = Math.min(35, 29 + over * 2);
  const h = Math.min(23, 19 + over);
  return {
    name: ENDLESS_NAMES[(over - 1) % ENDLESS_NAMES.length],
    w, h: h % 2 === 0 ? h + 1 : h,
    braid: 0.18,
    drones: Math.min(7, 4 + Math.floor(over / 2)),
    spikes: 10 + over, pits: 8 + over,
    droneMs: Math.max(380, 500 - over * 18),
    grant: ['magnet', 'shield', 'freeze'][over % 3],
    level, endless: true,
  };
}

export const TOOL_INFO = {
  magnet: { key: '1', label: 'MAGNET', blurb: 'pulls nearby ★ shards to you' },
  shield: { key: '2', label: 'SHIELD', blurb: 'one trap or sentry touch, free' },
  freeze: { key: '3', label: 'FREEZE', blurb: 'sentries stop for 5 seconds' },
};

export const SHARDS_PER_VAULT = 3;
export const HAZARD_PENALTY_SECONDS = 10;
export const HINT_COST = 25;
