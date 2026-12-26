/** Short synthesised sounds, plus one recording: the family's own Fahhh. */
import { store } from './dom.js';

let ctx;
let fahh = null; // the decoded recording
let loading = false;
const FAHH_SECONDS = 1.47; // used for the text when the sound is off or not loaded
let enabled = store.get('sound') !== 'off';

export const soundOn = () => enabled;
export function setSound(on) {
  enabled = on;
  store.set('sound', on ? 'on' : 'off');
  if (on) play('bid');
}

/** Phones only allow sound after a touch. */
export function unlockSound() {
  if (!enabled) return;
  const Ctx = window.AudioContext ?? window.webkitAudioContext;
  if (!Ctx) return;
  ctx ??= new Ctx();
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  loadFahh();
}

async function loadFahh() {
  if (fahh || loading) return;
  loading = true;
  try {
    const data = await (await fetch('/sounds/fahh.mp3')).arrayBuffer();
    fahh = await ctx.decodeAudioData(data);
  } catch { /* tried again at the next touch */ }
  loading = false;
}

/** Plays the recording if possible. Returns its length in seconds, for the text on screen. */
export function playFahh() {
  if (fahh && enabled && ctx.state === 'running' && !document.hidden) {
    const source = ctx.createBufferSource();
    source.buffer = fahh;
    source.connect(ctx.destination);
    source.start();
  }
  return fahh?.duration ?? FAHH_SECONDS;
}

function bell(freq, at = 0, length = 0.5, volume = 0.12) {
  const start = ctx.currentTime + at;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  gain.connect(ctx.destination);
  for (const [ratio, part] of [[1, 1], [2.76, 0.25]]) {
    const osc = ctx.createOscillator();
    const level = ctx.createGain();
    level.gain.value = part;
    osc.frequency.value = freq * ratio;
    osc.connect(level).connect(gain);
    osc.start(start);
    osc.stop(start + length);
  }
}

function flick(at = 0) {
  const start = ctx.currentTime + at;
  const length = 0.07;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 2400;
  const gain = ctx.createGain();
  gain.gain.value = 0.3;
  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start(start);
}

const SOUNDS = {
  card: () => flick(),
  deal: () => [0, 0.07, 0.14, 0.21].forEach(flick),
  bid: () => bell(660, 0, 0.3, 0.08),
  turn: () => { bell(784, 0, 0.5); bell(1047, 0.13, 0.7); },
  reveal: () => [523, 659, 784, 1047].forEach((f, i) => bell(f, i * 0.09, 0.9, 0.09)),
  trick: () => { bell(880, 0, 0.6, 0.09); bell(1319, 0.08, 0.7, 0.07); },
  win: () => [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => bell(f, i * 0.14, 1.4, 0.1)),
};

export function play(name) {
  if (!enabled || !ctx || ctx.state !== 'running' || document.hidden) return;
  SOUNDS[name]();
}
