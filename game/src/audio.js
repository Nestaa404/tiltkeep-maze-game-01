// audio.js — tiny procedural sound effects, no audio files, mute-safe.
// The context is created on the first user gesture; every call is guarded
// so the game is silent rather than broken where audio is unavailable.
let ctx = null;
let muted = false;

export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }

function ensureContext() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return ctx; }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  } catch { return null; }
  return ctx;
}

function tone(freq, seconds, type, gain, slideTo) {
  if (muted) return;
  const ac = ensureContext();
  if (!ac) return;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  const t = ac.currentTime;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + seconds);
  amp.gain.setValueAtTime(gain, t);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  osc.connect(amp).connect(ac.destination);
  osc.start(t);
  osc.stop(t + seconds + 0.02);
}

export const sfx = {
  step() { tone(220, 0.05, 'triangle', 0.03); },
  bump() { tone(90, 0.09, 'square', 0.05, 60); },
  rotate() { tone(160, 0.32, 'sawtooth', 0.045, 520); },
  slide() { tone(520, 0.22, 'sine', 0.05, 180); },
  shard() { tone(880, 0.12, 'sine', 0.09); setTimeout(() => tone(1318, 0.16, 'sine', 0.09), 70); },
  unlock() { [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.18, 'triangle', 0.09), i * 90)); },
  hazard() { tone(300, 0.3, 'square', 0.08, 70); },
  shield() { tone(660, 0.2, 'sine', 0.08, 990); },
  freeze() { tone(1200, 0.35, 'sine', 0.06, 500); },
  magnet() { tone(440, 0.25, 'triangle', 0.08, 880); },
  clear() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.28, 'triangle', 0.1), i * 120)); },
  win() { [392, 523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => tone(f, 0.4, 'triangle', 0.1), i * 150)); },
};
