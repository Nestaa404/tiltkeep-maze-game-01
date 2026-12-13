// playtest.mjs — plays TILTKEEP in headless Chrome with real key/mouse
// events over the DevTools protocol, and (with --shots) retakes the four
// screenshots as real 1280x720 JPEG renders of the game.
//   node tools/playtest.mjs           playtest, exit 1 on any failure
//   node tools/playtest.mjs --shots   capture screenshots/1-cover.jpg etc.
// Chrome is found via $CHROME_BIN, /opt/meta-chromium/chrome, or PATH.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
let gameUrl = pathToFileURL(join(root, 'game', 'index.html')).href; // replaced by local server URL
const SHOTS = [
  { name: '1-cover.jpg', query: '?shot=cover&seed=20261213' },
  { name: '2-title.jpg', query: '?shot=title&seed=20261213' },
  { name: '3-late.jpg', query: '?shot=late&seed=20261213' },
  { name: '4-win.jpg', query: '?shot=win&seed=20261213' },
];
const MAX_SHOT_BYTES = 262144;

function findChrome() {
  const home = process.env.HOME || '';
  const candidates = [process.env.CHROME_BIN,
    home + '/workspace/tmp-shot-tools/pw-browsers/chrome-linux/headless_shell',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/opt/meta-chromium/chrome'];
  for (const c of candidates) if (c && existsSync(c)) return c;
  throw new Error('no Chrome found (set CHROME_BIN)');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Minimal CDP client over the page websocket.
class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.consoleErrors = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.consoleErrors.push(msg.params.args.map((a) => a.value || a.description || '').join(' '));
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.consoleErrors.push('exception: ' + (msg.params.exceptionDetails.text || ''));
      } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        this.consoleErrors.push('log: ' + msg.params.entry.text);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error('evaluate failed: ' + result.exceptionDetails.text);
    }
    return result.result.value;
  }
  async key(code, keyName) {
    const base = { code, key: keyName || code, windowsVirtualKeyCode: 0 };
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    await sleep(45);
  }
  async click(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await sleep(120);
  }
  state() { return this.evaluate('window.__tiltkeep.state()'); }
  async waitFor(label, predicate, timeoutMs = 8000) {
    const started = Date.now();
    for (;;) {
      const s = await this.state();
      if (predicate(s)) return s;
      if (Date.now() - started > timeoutMs) throw new Error('timeout waiting for ' + label + '; state=' + JSON.stringify(s));
      await sleep(90);
    }
  }
  async navigate(url) {
    const nav = await this.send('Page.navigate', { url });
    if (nav.errorText) throw new Error('navigate failed: ' + nav.errorText);
    for (let i = 0; i < 80; i++) {
      const ready = await this.evaluate('!!window.__tiltkeep').catch((e) => {
        if (i === 0) console.log('evaluate while loading: ' + e.message);
        return false;
      });
      if (ready) { await sleep(350); return; }
      await sleep(100);
    }
    throw new Error('game did not load: ' + url);
  }
}

async function launchChrome() {
  const port = 9300 + (process.pid % 400);
  const chrome = spawn(findChrome(), [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    '--remote-debugging-port=' + port,
    '--user-data-dir=/tmp/tiltkeep-playtest-' + process.pid,
    '--window-size=1280,720', 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let list = null;
  for (let i = 0; i < 100 && !list; i++) {
    try {
      const res = await fetch('http://127.0.0.1:' + port + '/json/list');
      const targets = await res.json();
      list = targets.find((t) => t.type === 'page');
    } catch { await sleep(120); }
  }
  if (!list) { chrome.kill(); throw new Error('Chrome DevTools endpoint never came up'); }
  const ws = new WebSocket(list.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const cdp = new Cdp(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 720, deviceScaleFactor: 1, mobile: false,
  });
  return { chrome, cdp };
}

let passed = 0, failed = 0;
function check(ok, label) {
  if (ok) { passed++; console.log('PASS ' + label); }
  else { failed++; console.log('FAIL ' + label); }
}

const ARROW_FOR = {
  '0,-1': ['ArrowUp', 'ArrowUp'], '1,0': ['ArrowRight', 'ArrowRight'],
  '0,1': ['ArrowDown', 'ArrowDown'], '-1,0': ['ArrowLeft', 'ArrowLeft'],
};

// Walk one step along a route (orientation must be 0 so arrows are logical).
async function stepAlong(cdp, route) {
  if (!route || route.length < 2) return false;
  const dx = route[1].x - route[0].x, dy = route[1].y - route[0].y;
  const [code, name] = ARROW_FOR[dx + ',' + dy];
  await cdp.key(code, name);
  return true;
}

async function playtest(cdp) {
  await cdp.navigate(gameUrl + '?seed=20261213');
  let s = await cdp.state();
  check(s.screen === 'title', 'title screen shows first');

  await cdp.key('Enter', 'Enter');
  s = await cdp.waitFor('play', (v) => v.screen === 'play');
  check(s.level === 1 && s.hero.x === s.start.x && s.hero.y === s.start.y,
    'Enter starts vault 1 at START (' + s.start.x + ',' + s.start.y + ')');
  check(s.shardsLeft.length === 3, '3 star shards placed');
  const exploredAtStart = s.explored;

  // Plain step in an open direction.
  const dirName = s.openDirs[0];
  const arrow = { up: 'ArrowUp', right: 'ArrowRight', down: 'ArrowDown', left: 'ArrowLeft' }[dirName];
  await cdp.key(arrow, arrow);
  s = await cdp.state();
  check(s.steps === 1 && (s.hero.x !== s.start.x || s.hero.y !== s.start.y),
    'arrow key steps the hero (steps=1, explored ' + exploredAtStart + '->' + s.explored + ')');

  // Rotate right, gravity slide, rotate back.
  await cdp.key('KeyE', 'e');
  s = await cdp.waitFor('rotation done', (v) => !v.spinning && v.rot === 1);
  check(s.rot === 1, 'E rotates vault to orientation 1 and gravity slides (hero '
    + s.hero.x + ',' + s.hero.y + ', steps=' + s.steps + ')');
  await cdp.key('KeyQ', 'q');
  s = await cdp.waitFor('rotation back', (v) => !v.spinning && v.rot === 0);
  check(s.rot === 0, 'Q rotates back to orientation 0');

  // Hint + shield tool.
  await cdp.key('KeyH', 'h');
  s = await cdp.state();
  check(/Hint/.test(s.message), 'H shows hint route: "' + s.message + '"');
  await cdp.key('Digit2', '2');
  s = await cdp.state();
  check(s.shieldActive && s.tools.shield === 0, '2 activates shield (stock 1->0)');

  // Walk to the EXIT without shards: it must stay locked.
  let guard = 0;
  while (guard++ < 260) {
    s = await cdp.state();
    if (s.hero.x === s.exit.x && s.hero.y === s.exit.y) break;
    if (!await stepAlong(cdp, s.routeToExit)) break;
  }
  s = await cdp.state();
  check(s.hero.x === s.exit.x && s.hero.y === s.exit.y && s.screen === 'play' && s.shardsHeld < 3,
    'reached EXIT with ' + s.shardsHeld + '/3 shards and it stayed locked (screen=' + s.screen + ')');

  // Collect all shards (magnet for the first one when in range), then exit.
  let magnetUsed = false;
  guard = 0;
  while (guard++ < 420) {
    s = await cdp.state();
    if (s.shardsHeld >= 3) break;
    if (!magnetUsed && s.routeToShard.length > 1 && s.routeToShard.length <= 5) {
      const before = s.shardsHeld;
      await cdp.key('Digit1', '1');
      s = await cdp.state();
      magnetUsed = s.shardsHeld > before && s.tools.magnet === 0;
      check(magnetUsed, '1 magnet pulls a nearby shard (' + before + '->' + s.shardsHeld + '/3)');
      continue;
    }
    if (!await stepAlong(cdp, s.routeToShard)) break;
  }
  s = await cdp.state();
  check(s.shardsHeld === 3, 'all 3 shards collected (score=' + s.score + ', steps=' + s.steps + ')');

  guard = 0;
  while (guard++ < 260) {
    s = await cdp.state();
    if (s.screen !== 'play') break;
    if (!await stepAlong(cdp, s.routeToExit)) break;
  }
  s = await cdp.waitFor('summary', (v) => v.screen === 'summary');
  check(s.screen === 'summary' && s.score > 0,
    'EXIT with 3/3 clears vault 1 -> summary (score=' + s.score + ')');

  // Vault 2: freeze tool, pause/resume, restart, rotate button click.
  await cdp.key('Enter', 'Enter');
  s = await cdp.waitFor('vault 2', (v) => v.screen === 'play' && v.level === 2);
  check(s.drones.length >= 1, 'vault 2 has ' + s.drones.length + ' sentry drone(s)');
  const freezeBefore = s.tools.freeze;
  await cdp.key('Digit3', '3');
  s = await cdp.state();
  check(s.freezeLeft > 3 && s.tools.freeze === freezeBefore - 1,
    '3 freezes sentries (' + s.freezeLeft.toFixed(1) + 's left, stock ' + freezeBefore + '->' + s.tools.freeze + ')');

  await cdp.key('KeyP', 'p');
  s = await cdp.state();
  check(s.paused === true, 'P pauses');
  await cdp.key('KeyP', 'p');
  s = await cdp.state();
  check(s.paused === false, 'P resumes');

  await cdp.key('KeyR', 'r');
  s = await cdp.state();
  check(s.steps === 0 && s.hero.x === s.start.x && s.hero.y === s.start.y, 'R restarts the vault');

  await cdp.click(894 + 188 + 80, 512 + 32); // ROTATE ▶ button centre
  s = await cdp.waitFor('button rotation', (v) => !v.spinning && v.rot === 1);
  check(s.rot === 1, 'clicking ROTATE button rotates the vault');

  check(cdp.consoleErrors.length === 0,
    '0 console errors' + (cdp.consoleErrors.length ? ': ' + cdp.consoleErrors.join(' | ') : ''));
}

async function captureShots(cdp) {
  mkdirSync(join(root, 'screenshots'), { recursive: true });
  for (const shot of SHOTS) {
    await cdp.navigate(gameUrl + shot.query);
    await sleep(650);
    const s = await cdp.state();
    let quality = 86, data = null;
    for (;;) {
      const result = await cdp.send('Page.captureScreenshot', {
        format: 'jpeg', quality, captureBeyondViewport: false,
      });
      data = Buffer.from(result.data, 'base64');
      if (data.length <= MAX_SHOT_BYTES || quality <= 40) break;
      quality -= 12;
    }
    const path = join(root, 'screenshots', shot.name);
    writeFileSync(path, data);
    const bytes = statSync(path).size;
    check(bytes <= MAX_SHOT_BYTES, shot.name + ' ' + bytes + ' bytes (<= ' + MAX_SHOT_BYTES
      + '), quality ' + quality + ', screen=' + s.screen + ' level=' + s.level
      + ' shards=' + s.shardsHeld + '/3 explored=' + s.explored);
  }
  check(cdp.consoleErrors.length === 0,
    '0 console errors during shots' + (cdp.consoleErrors.length ? ': ' + cdp.consoleErrors.join(' | ') : ''));
}

// ES modules need an HTTP origin (file:// module loads are CORS-blocked),
// so serve game/ exactly as a static host would.
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  const file = join(root, 'game', path === '/' ? 'index.html' : path);
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[file.slice(file.lastIndexOf('.'))] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
gameUrl = 'http://127.0.0.1:' + server.address().port + '/index.html';

const { chrome, cdp } = await launchChrome();
try {
  if (process.argv.includes('--shots')) await captureShots(cdp);
  else await playtest(cdp);
} finally {
  chrome.kill();
  server.close();
}
console.log('---');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
