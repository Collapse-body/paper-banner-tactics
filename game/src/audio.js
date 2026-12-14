// Tiny WebAudio synth — no audio files. Sounds are short envelopes.
let ctx = null, muted = false;

export function setMuted(m) { muted = m; }
export function isMuted() { return muted; }

function ac() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, type = 'sine', vol = 0.12, slide = 0, delay = 0) {
  if (muted) return;
  const c = ac(); if (!c) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t); o.stop(t + dur + 0.02);
}

export const sfx = {
  select: () => tone(660, 0.07, 'triangle', 0.06),
  move:   () => { tone(220, 0.09, 'triangle', 0.05); tone(294, 0.09, 'triangle', 0.05, 0, 0.08); },
  hit:    () => tone(160, 0.16, 'sawtooth', 0.10, -90),
  crit:   () => { tone(880, 0.12, 'square', 0.07, 440); tone(140, 0.2, 'sawtooth', 0.11, -80, 0.03); },
  miss:   () => tone(520, 0.14, 'sine', 0.06, -260),
  heal:   () => { tone(523, 0.16, 'sine', 0.07); tone(784, 0.22, 'sine', 0.07, 0, 0.1); },
  death:  () => tone(330, 0.4, 'triangle', 0.10, -220),
  level:  () => [523, 659, 784].forEach((f, i) => tone(f, 0.18, 'triangle', 0.08, 0, i * 0.09)),
  win:    () => [392, 523, 659, 784].forEach((f, i) => tone(f, 0.3, 'triangle', 0.09, 0, i * 0.13)),
  lose:   () => [392, 330, 262].forEach((f, i) => tone(f, 0.35, 'triangle', 0.09, 0, i * 0.16)),
  turn:   () => tone(440, 0.08, 'triangle', 0.05),
};
