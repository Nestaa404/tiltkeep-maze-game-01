// render.js — drawing the vault itself: thick neon walls, a big gold hero,
// star shards, sentry drones, traps, the EXIT portal, and the title,
// summary and victory screens. Bold shapes first: it must read at 300px.
import { BOARD, COLORS, formatTime, roundRect } from './hud.js';
import { toDisplay, displayDims, logicalDirToScreen } from './gravity.js';

// Pixel geometry of the board under the current orientation.
export function boardGeometry(vault, rot) {
  const dims = displayDims(vault, rot);
  const cell = Math.min(BOARD.w / dims.w, BOARD.h / dims.h);
  return {
    cell, dims,
    ox: BOARD.x + (BOARD.w - cell * dims.w) / 2,
    oy: BOARD.y + (BOARD.h - cell * dims.h) / 2,
  };
}

export function cellCenter(geo, vault, rot, x, y) {
  const d = toDisplay(vault, x, y, rot);
  return { px: geo.ox + (d.x + 0.5) * geo.cell, py: geo.oy + (d.y + 0.5) * geo.cell, d };
}

export function drawBackdrop(ctx) {
  const grad = ctx.createRadialGradient(450, 360, 80, 450, 360, 900);
  grad.addColorStop(0, '#141d4d');
  grad.addColorStop(0.6, '#0a1030');
  grad.addColorStop(1, COLORS.bg);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1280, 720);
}

// The full play screen: board, entities, hint trail, gravity arrows.
export function drawBoard(ctx, state, now) {
  const { vault, rot } = state;
  const geo = boardGeometry(vault, rot);
  const { cell } = geo;

  ctx.save();
  if (state.spin) {
    const cx = BOARD.x + BOARD.w / 2, cy = BOARD.y + BOARD.h / 2;
    ctx.translate(cx, cy);
    ctx.rotate(state.spin.angle);
    ctx.translate(-cx, -cy);
  }

  // Frame + floor.
  ctx.fillStyle = '#05081a';
  roundRect(ctx, geo.ox - 10, geo.oy - 10, cell * geo.dims.w + 20, cell * geo.dims.h + 20, 16);
  ctx.fill();
  ctx.strokeStyle = COLORS.violet; ctx.lineWidth = 4; ctx.stroke();
  for (let y = 0; y < vault.h; y++) {
    for (let x = 0; x < vault.w; x++) {
      const d = toDisplay(vault, x, y, rot);
      const px = geo.ox + d.x * cell, py = geo.oy + d.y * cell;
      const explored = state.explored.has(x + ',' + y);
      ctx.fillStyle = explored
        ? ((x + y) % 2 ? '#1d3a75' : '#22427f')
        : ((x + y) % 2 ? '#101a42' : '#131f4c');
      ctx.fillRect(px, py, cell, cell);
    }
  }

  drawStartPad(ctx, state, geo);
  for (const p of vault.pits) drawPit(ctx, state, geo, p, now);
  for (const s of vault.spikes) drawSpikes(ctx, state, geo, s);
  if (state.hintPath && now < state.hintUntil) drawHintTrail(ctx, state, geo, now);
  drawWalls(ctx, state, geo);
  drawExitPortal(ctx, state, geo, now);
  for (const s of state.shardsLeft) drawShard(ctx, state, geo, s, now);
  for (const d of state.drones) drawDrone(ctx, state, geo, d, now);
  drawHero(ctx, state, geo, now);
  ctx.restore();

  drawGravityArrows(ctx, state, geo, now);
  if (state.flash && now < state.flash.until) {
    ctx.fillStyle = state.flash.color;
    ctx.fillRect(BOARD.x, BOARD.y, BOARD.w, BOARD.h);
  }
}

// Thick bright walls, drawn in display space so rotation just works.
function drawWalls(ctx, state, geo) {
  const { vault, rot } = state;
  const { cell } = geo;
  ctx.strokeStyle = '#aee9ff';
  ctx.lineWidth = Math.max(4, cell * 0.17);
  ctx.lineCap = 'round';
  ctx.shadowColor = COLORS.cyan;
  ctx.shadowBlur = 7;
  ctx.beginPath();
  const seg = (x1, y1, x2, y2) => { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); };
  for (let y = 0; y < vault.h; y++) {
    for (let x = 0; x < vault.w; x++) {
      const d = toDisplay(vault, x, y, rot);
      const px = geo.ox + d.x * cell, py = geo.oy + d.y * cell;
      // Each logical wall maps to one display edge of this cell.
      const edges = [
        { wall: vault.wallR[y][x], dir: logicalDirToScreen(1, 0, rot) },
        { wall: vault.wallD[y][x], dir: logicalDirToScreen(0, 1, rot) },
        { wall: x === 0, dir: logicalDirToScreen(-1, 0, rot) },
        { wall: y === 0, dir: logicalDirToScreen(0, -1, rot) },
      ];
      for (const e of edges) {
        if (!e.wall) continue;
        if (e.dir.dx === 1) seg(px + cell, py, px + cell, py + cell);
        else if (e.dir.dx === -1) seg(px, py, px, py + cell);
        else if (e.dir.dy === 1) seg(px, py + cell, px + cell, py + cell);
        else seg(px, py, px + cell, py);
      }
    }
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
}

function drawStartPad(ctx, state, geo) {
  const c = cellCenter(geo, state.vault, state.rot, state.vault.start.x, state.vault.start.y);
  ctx.fillStyle = 'rgba(61,255,142,0.25)';
  ctx.beginPath(); ctx.arc(c.px, c.py, geo.cell * 0.42, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = COLORS.green; ctx.lineWidth = 3; ctx.stroke();
  if (geo.cell >= 30) {
    ctx.fillStyle = COLORS.green;
    ctx.font = '900 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const labelY = c.py + geo.cell * 0.62 > BOARD.y + BOARD.h - 4
      ? c.py - geo.cell * 0.55 : c.py + geo.cell * 0.62;
    ctx.fillText('START', c.px, labelY);
  }
}

// The way out: a huge magenta portal, labelled, locked until 3 shards.
function drawExitPortal(ctx, state, geo, now) {
  const { vault } = state;
  const c = cellCenter(geo, vault, state.rot, vault.exit.x, vault.exit.y);
  const open = state.shardsHeld >= 3;
  const pulse = 1 + Math.sin(now / 240) * 0.07;
  const r = geo.cell * 0.46 * pulse;
  ctx.save();
  ctx.shadowColor = open ? COLORS.green : COLORS.magenta;
  ctx.shadowBlur = 22;
  const grad = ctx.createRadialGradient(c.px, c.py, 2, c.px, c.py, r);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.45, open ? '#3dff8e' : '#ff7ac2');
  grad.addColorStop(1, open ? '#0a8a4a' : '#a1125f');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(c.px, c.py, r, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(c.px, c.py, r, 0, Math.PI * 2); ctx.stroke();
  // Label pill so EXIT reads even when the cell is small.
  const label = open ? 'EXIT OPEN!' : 'EXIT 🔒 ' + state.shardsHeld + '/3';
  ctx.font = '900 21px system-ui, sans-serif';
  const w = ctx.measureText(label).width + 22;
  const lx = Math.min(Math.max(c.px - w / 2, BOARD.x + 4), BOARD.x + BOARD.w - w - 4);
  const ly = c.py - geo.cell * 0.5 - 34 < BOARD.y + 4 ? c.py + geo.cell * 0.5 + 6 : c.py - geo.cell * 0.5 - 34;
  ctx.fillStyle = open ? '#0a8a4a' : '#a1125f';
  roundRect(ctx, lx, ly, w, 30, 9); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.fillText(label, lx + w / 2, ly + 22);
}

function drawShard(ctx, state, geo, shard, now) {
  const c = cellCenter(geo, state.vault, state.rot, shard.x, shard.y);
  const bob = Math.sin(now / 300 + shard.x) * geo.cell * 0.05;
  ctx.save();
  ctx.shadowColor = COLORS.gold; ctx.shadowBlur = 18;
  ctx.fillStyle = COLORS.gold;
  ctx.font = '900 ' + Math.round(geo.cell * 0.95) + 'px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('★', c.px, c.py + geo.cell * 0.34 + bob);
  ctx.restore();
  if (geo.cell >= 34) {
    ctx.fillStyle = '#ffe98a';
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.fillText('SHARD', c.px, c.py + geo.cell * 0.62);
  }
}

// Sentry drone: red orb, angry eye, warning mark. Frozen = icy and still.
function drawDrone(ctx, state, geo, drone, now) {
  const c = cellCenter(geo, state.vault, state.rot, drone.x, drone.y);
  const frozen = state.freezeLeft > 0;
  const r = geo.cell * 0.4;
  ctx.save();
  ctx.shadowColor = frozen ? COLORS.cyan : COLORS.red;
  ctx.shadowBlur = 16;
  ctx.fillStyle = frozen ? '#1fb6e8' : COLORS.red;
  ctx.beginPath(); ctx.arc(c.px, c.py, r, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(c.px, c.py, r, 0, Math.PI * 2); ctx.stroke();
  // Rotor ticks.
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3;
  const spin = frozen ? 0.6 : now / 60;
  for (let i = 0; i < 3; i++) {
    const a = spin + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.moveTo(c.px + Math.cos(a) * r * 0.75, c.py - r * 0.95 + Math.sin(a) * 3);
    ctx.lineTo(c.px + Math.cos(a) * r * 1.25, c.py - r * 0.95 + Math.sin(a) * 3);
    ctx.stroke();
  }
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(c.px, c.py, r * 0.42, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = frozen ? '#155e7a' : '#7a0d18';
  ctx.beginPath(); ctx.arc(c.px, c.py, r * 0.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '900 ' + Math.round(Math.max(15, geo.cell * 0.5)) + 'px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(frozen ? '❄' : '!', c.px + r * 0.95, c.py - r * 0.7);
  if (geo.cell >= 34) {
    ctx.fillStyle = frozen ? '#bdefff' : '#ffb3ba';
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.fillText(frozen ? 'FROZEN' : 'SENTRY', c.px, c.py + geo.cell * 0.64);
  }
}

function drawSpikes(ctx, state, geo, spike) {
  const c = cellCenter(geo, state.vault, state.rot, spike.x, spike.y);
  const s = geo.cell;
  ctx.fillStyle = 'rgba(255,70,85,0.18)';
  ctx.fillRect(c.px - s / 2 + 3, c.py - s / 2 + 3, s - 6, s - 6);
  ctx.fillStyle = '#e8ecff';
  ctx.strokeStyle = '#8b93b8'; ctx.lineWidth = 1.5;
  for (let i = -1; i <= 1; i++) {
    const bx = c.px + i * s * 0.28;
    ctx.beginPath();
    ctx.moveTo(bx - s * 0.13, c.py + s * 0.3);
    ctx.lineTo(bx, c.py - s * 0.32);
    ctx.lineTo(bx + s * 0.13, c.py + s * 0.3);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }
}

function drawPit(ctx, state, geo, pit, now) {
  const c = cellCenter(geo, state.vault, state.rot, pit.x, pit.y);
  const r = geo.cell * 0.44;
  const grad = ctx.createRadialGradient(c.px, c.py, 2, c.px, c.py, r);
  grad.addColorStop(0, '#000');
  grad.addColorStop(0.7, '#2a0a00');
  grad.addColorStop(1, '#ff7a1a');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(c.px, c.py, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ffb03a'; ctx.lineWidth = 3;
  ctx.setLineDash([6, 5]);
  ctx.lineDashOffset = -now / 60;
  ctx.beginPath(); ctx.arc(c.px, c.py, r, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
}

// Golden hero ball with a face that looks where it last moved.
function drawHero(ctx, state, geo, now) {
  const { vault, rot } = state;
  const hx = state.heroPx !== undefined ? state.heroPx : null;
  let px, py;
  if (hx) { px = hx.px; py = hx.py; }
  else { const c = cellCenter(geo, vault, rot, state.hero.x, state.hero.y); px = c.px; py = c.py; }
  const r = geo.cell * 0.42;
  if (state.shieldActive) {
    ctx.strokeStyle = COLORS.cyan; ctx.lineWidth = 4;
    ctx.shadowColor = COLORS.cyan; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.arc(px, py, r * 1.22, 0, Math.PI * 2); ctx.stroke();
    ctx.shadowBlur = 0;
  }
  ctx.save();
  ctx.shadowColor = COLORS.gold; ctx.shadowBlur = 18;
  const grad = ctx.createRadialGradient(px - r * 0.35, py - r * 0.4, r * 0.15, px, py, r);
  grad.addColorStop(0, '#fff3b0');
  grad.addColorStop(0.55, COLORS.gold);
  grad.addColorStop(1, '#e08a00');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#7a5200'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.stroke();
  const look = state.facing || { dx: 1, dy: 0 };
  const ex = look.dx * r * 0.22, ey = look.dy * r * 0.22;
  ctx.fillStyle = '#3a2a00';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(px + side * r * 0.34 + ex, py - r * 0.14 + ey, r * 0.11, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = '#3a2a00'; ctx.lineWidth = Math.max(2, r * 0.09);
  ctx.beginPath();
  ctx.arc(px + ex, py + r * 0.12 + ey, r * 0.36, Math.PI * 0.15, Math.PI * 0.85);
  ctx.stroke();
  // Crown notch so the hero reads as a character, not a coin.
  ctx.fillStyle = COLORS.magenta;
  ctx.beginPath();
  ctx.moveTo(px - r * 0.3, py - r * 0.92);
  ctx.lineTo(px, py - r * 1.3);
  ctx.lineTo(px + r * 0.3, py - r * 0.92);
  ctx.closePath(); ctx.fill();
}

function drawHintTrail(ctx, state, geo, now) {
  ctx.save();
  ctx.strokeStyle = COLORS.green;
  ctx.lineWidth = Math.max(4, geo.cell * 0.16);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.setLineDash([geo.cell * 0.4, geo.cell * 0.28]);
  ctx.lineDashOffset = -now / 40;
  ctx.shadowColor = COLORS.green; ctx.shadowBlur = 10;
  ctx.beginPath();
  state.hintPath.forEach((c, i) => {
    const p = cellCenter(geo, state.vault, state.rot, c.x, c.y);
    if (i === 0) ctx.moveTo(p.px, p.py); else ctx.lineTo(p.px, p.py);
  });
  ctx.stroke();
  ctx.restore();
}

// Big gravity arrows under the board: down is where a rotation throws you.
function drawGravityArrows(ctx, state, geo, now) {
  const bob = Math.sin(now / 280) * 4;
  ctx.fillStyle = COLORS.violet;
  ctx.font = '900 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (let i = 0; i < 5; i++) {
    ctx.fillText('▼', BOARD.x + 120 + i * 160, BOARD.y + BOARD.h + 26 + bob);
  }
  ctx.fillStyle = COLORS.dim;
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('GRAVITY', BOARD.x + 2, BOARD.y + BOARD.h + 24 + bob);
  ctx.textAlign = 'center';
}

// ---------- screens ----------
export function drawTitle(ctx, state, now) {
  drawBackdrop(ctx);
  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.gold;
  ctx.shadowColor = COLORS.gold; ctx.shadowBlur = 26;
  ctx.font = '900 118px system-ui, sans-serif';
  ctx.fillText('TILTKEEP', 640, 150);
  ctx.shadowBlur = 0;
  ctx.fillStyle = COLORS.cyan;
  ctx.font = '900 34px system-ui, sans-serif';
  ctx.fillText('THE ROTATING VAULT', 640, 196);
  ctx.fillStyle = COLORS.ink;
  ctx.font = '700 25px system-ui, sans-serif';
  ctx.fillText('Rotate the whole maze. Gravity slides you. Grab 3 ★ shards, reach the EXIT.', 640, 240);

  const cards = [
    { icon: '⟳', title: 'ROTATE Q / E', body: 'the vault turns 90°\nand you slide ▼' },
    { icon: '★', title: '3 STAR SHARDS', body: 'collect all three\nto unlock the EXIT' },
    { icon: '!', title: 'SENTRIES + TRAPS', body: 'a touch sends you to\nSTART, +10 seconds' },
    { icon: '🧲', title: 'ROUTE TOOLS', body: 'magnet · shield · freeze\nkeys 1 · 2 · 3' },
  ];
  cards.forEach((card, i) => {
    const x = 92 + i * 282, y = 278;
    ctx.fillStyle = COLORS.panel;
    roundRect(ctx, x, y, 262, 168, 16); ctx.fill();
    ctx.strokeStyle = COLORS.panelEdge; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = i === 1 ? COLORS.gold : i === 2 ? COLORS.red : COLORS.cyan;
    ctx.font = '900 54px system-ui, sans-serif';
    ctx.fillText(card.icon, x + 131, y + 62);
    ctx.fillStyle = COLORS.ink;
    ctx.font = '900 23px system-ui, sans-serif';
    ctx.fillText(card.title, x + 131, y + 100);
    ctx.fillStyle = COLORS.dim;
    ctx.font = '600 19px system-ui, sans-serif';
    card.body.split('\n').forEach((ln, j) => ctx.fillText(ln, x + 131, y + 128 + j * 24));
  });

  ctx.fillStyle = COLORS.dim;
  ctx.font = '700 21px system-ui, sans-serif';
  ctx.fillText('8 vaults, each bigger · map fills as you explore · timed + counted · then endless', 640, 492);

  const pulse = 1 + Math.sin(now / 300) * 0.02;
  ctx.save();
  ctx.translate(640, 562); ctx.scale(pulse, pulse);
  const grad = ctx.createLinearGradient(-190, -38, 190, 38);
  grad.addColorStop(0, '#7b2ff7'); grad.addColorStop(1, COLORS.magenta);
  ctx.fillStyle = grad;
  roundRect(ctx, -200, -40, 400, 80, 18); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = '900 36px system-ui, sans-serif';
  ctx.fillText('▶  START — VAULT 1', 0, 13);
  ctx.restore();

  ctx.fillStyle = COLORS.dim;
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillText('Move WASD / arrows / click · H hint · P pause · R restart · M mute', 640, 648);
  ctx.fillStyle = COLORS.gold;
  ctx.font = '800 20px system-ui, sans-serif';
  const seedLine = 'SEED ' + state.seed + (state.bestScore ? '   ·   BEST SCORE ' + state.bestScore : '')
    + '   ·   type digits to change seed';
  ctx.fillText(seedLine, 640, 684);
  ctx.textAlign = 'left';
}

export function drawSummary(ctx, state) {
  drawBackdrop(ctx);
  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.green;
  ctx.font = '900 64px system-ui, sans-serif';
  ctx.fillText('VAULT CLEARED!', 640, 140);
  ctx.fillStyle = COLORS.cyan;
  ctx.font = '900 30px system-ui, sans-serif';
  ctx.fillText('VAULT ' + state.level + ' — ' + state.vaultName.toUpperCase(), 640, 186);
  for (let i = 0; i < 3; i++) {
    ctx.font = '900 110px system-ui, sans-serif';
    ctx.fillStyle = i < state.lastStars ? COLORS.gold : '#2c3766';
    ctx.shadowColor = i < state.lastStars ? COLORS.gold : 'transparent';
    ctx.shadowBlur = i < state.lastStars ? 24 : 0;
    ctx.fillText('★', 640 + (i - 1) * 130, 312);
  }
  ctx.shadowBlur = 0;
  const rows = [
    ['TIME', formatTime(state.lastTime) + '  (par ' + formatTime(state.parSeconds) + ')'],
    ['STEPS', state.lastSteps + '  (par ' + state.parSteps + ')'],
    ['VAULT SCORE', '+' + state.lastVaultScore],
    ['TOTAL SCORE', String(state.score)],
    ['TOOL EARNED', state.lastGrant ? state.lastGrant.toUpperCase() + ' +1' : '—'],
  ];
  rows.forEach((row, i) => {
    const y = 372 + i * 46;
    ctx.fillStyle = COLORS.dim;
    ctx.font = '800 22px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(row[0], 610, y);
    ctx.fillStyle = COLORS.ink;
    ctx.textAlign = 'left';
    ctx.fillText(row[1], 640, y);
  });
  ctx.textAlign = 'center';
  const grad = ctx.createLinearGradient(440, 0, 840, 0);
  grad.addColorStop(0, '#7b2ff7'); grad.addColorStop(1, COLORS.magenta);
  ctx.fillStyle = grad;
  roundRect(ctx, 440, 606, 400, 72, 16); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = '900 30px system-ui, sans-serif';
  ctx.fillText('▶ NEXT VAULT ' + (state.level + 1), 640, 652);
  ctx.textAlign = 'left';
}

export function drawWin(ctx, state) {
  drawBackdrop(ctx);
  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.gold;
  ctx.shadowColor = COLORS.gold; ctx.shadowBlur = 26;
  ctx.font = '900 84px system-ui, sans-serif';
  ctx.fillText('🏆 KEEP CONQUERED!', 640, 118);
  ctx.shadowBlur = 0;
  ctx.fillStyle = COLORS.ink;
  ctx.font = '800 28px system-ui, sans-serif';
  ctx.fillText('All 8 vaults cleared — the vault stops spinning for you.', 640, 162);
  const totalStars = state.starsByLevel.reduce((a, b) => a + b, 0);
  ctx.fillStyle = COLORS.gold;
  ctx.font = '900 44px system-ui, sans-serif';
  ctx.fillText('★ ' + totalStars + ' / 24 STARS', 640, 222);
  state.starsByLevel.forEach((stars, i) => {
    const x = 240 + (i % 4) * 210, y = 268 + Math.floor(i / 4) * 92;
    ctx.fillStyle = COLORS.panel;
    roundRect(ctx, x, y, 190, 78, 12); ctx.fill();
    ctx.strokeStyle = COLORS.panelEdge; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = COLORS.dim;
    ctx.font = '800 17px system-ui, sans-serif';
    ctx.fillText('VAULT ' + (i + 1), x + 95, y + 28);
    ctx.font = '900 34px system-ui, sans-serif';
    for (let s = 0; s < 3; s++) {
      ctx.fillStyle = s < stars ? COLORS.gold : '#2c3766';
      ctx.fillText('★', x + 55 + s * 40, y + 64);
    }
  });
  ctx.fillStyle = COLORS.ink;
  ctx.font = '900 34px system-ui, sans-serif';
  ctx.fillText('SCORE ' + state.score + '   ·   TIME ' + formatTime(state.totalTime)
    + '   ·   STEPS ' + state.totalSteps, 640, 500);
  if (state.bestScore) {
    ctx.fillStyle = COLORS.dim;
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText('BEST SCORE ' + state.bestScore, 640, 538);
  }
  const grad = ctx.createLinearGradient(240, 0, 1040, 0);
  grad.addColorStop(0, '#7b2ff7'); grad.addColorStop(1, COLORS.magenta);
  ctx.fillStyle = grad;
  roundRect(ctx, 250, 574, 370, 76, 16); ctx.fill();
  roundRect(ctx, 660, 574, 370, 76, 16); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
  roundRect(ctx, 250, 574, 370, 76, 16); ctx.stroke();
  roundRect(ctx, 660, 574, 370, 76, 16); ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = '900 28px system-ui, sans-serif';
  ctx.fillText('∞ ENDLESS VAULTS (E)', 435, 622);
  ctx.fillText('↻ PLAY AGAIN (ENTER)', 845, 622);
  ctx.textAlign = 'left';
}

export function drawPause(ctx) {
  ctx.fillStyle = 'rgba(4,6,20,0.72)';
  ctx.fillRect(0, 0, 1280, 720);
  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.ink;
  ctx.font = '900 72px system-ui, sans-serif';
  ctx.fillText('⏸ PAUSED', 640, 340);
  ctx.fillStyle = COLORS.dim;
  ctx.font = '700 26px system-ui, sans-serif';
  ctx.fillText('P or ESC to resume · R restart vault · M mute', 640, 396);
  ctx.textAlign = 'left';
}
