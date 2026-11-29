// Christmas Tree's sounds, made with Web Audio: bells for the baubles, sleigh bells, a wooden
// knock, a whoosh, and the opening of Jingle Bells (James Lord Pierpont, 1857: public domain). Santa's "Ho! Ho! Ho!"
// is a recording (sounds/). Nothing plays unless sound is on (christmas_tree_settings.js), and every sound follows
// something the member clicked, so browsers allow it.
// Each function takes `at`, seconds from now, so a sound can be lined up with an animation.
import { soundOn } from "./christmas_tree_settings";

let context = null;
let master = null;
let noise = null;

/** The audio context, made on first use, or null where there's no Web Audio. */
function audio() {
  if (!soundOn()) return null;
  if (!context) {
    const AudioContextClass = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
    if (!AudioContextClass) return null;
    try {
      context = new AudioContextClass();
    } catch (error) {
      return null;
    }
    const compressor = context.createDynamicsCompressor();
    master = context.createGain();
    master.gain.value = 0.32;
    master.connect(compressor);
    compressor.connect(context.destination);
    noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }
  if (context.state === "suspended") context.resume().catch(() => {});
  return context;
}

/** A gain node that rises fast and dies away over `decay` seconds from time t. */
function envelope(ac, t, peak, decay, attack = 0.004) {
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(peak, t + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  return gain;
}

function tone(ac, t, frequency, peak, decay, type = "sine", destination = master) {
  const osc = ac.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, t);
  const gain = envelope(ac, t, peak, decay);
  osc.connect(gain).connect(destination);
  osc.start(t);
  osc.stop(t + decay + 0.05);
  return osc;
}

function noiseBurst(ac, t, { peak = 0.2, decay = 0.08, filter = "highpass", frequency = 6000, q = 0.7 } = {}) {
  const source = ac.createBufferSource();
  source.buffer = noise;
  const shape = ac.createBiquadFilter();
  shape.type = filter;
  shape.frequency.setValueAtTime(frequency, t);
  shape.Q.value = q;
  const gain = envelope(ac, t, peak, decay, 0.002);
  source.connect(shape).connect(gain).connect(master);
  source.start(t, Math.random() * 0.5);
  source.stop(t + decay + 0.05);
  return { source, shape };
}

// A glockenspiel bar's partials: the note, then inharmonic overtones that die away faster
const BELL_PARTIALS = [
  [1, 1, 1],
  [2.76, 0.3, 0.32],
  [5.4, 0.14, 0.16],
  [8.93, 0.06, 0.08],
];

/** One bell note. `bright` (0 to 1) is how much of the overtones ring. */
export function bell(frequency, at = 0, { gain = 0.28, decay = 1.3, bright = 1 } = {}) {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime + at;
  for (const [ratio, level, length] of BELL_PARTIALS) {
    const level2 = ratio === 1 ? level : level * bright;
    if (level2 > 0 && frequency * ratio < 16000) tone(ac, t, frequency * ratio, gain * level2, decay * length);
  }
}

/** A shake of sleigh bells: a few tiny bells and a hiss, close together. */
export function sleighBells(at = 0, { shakes = 1, gain = 0.5, gap = 0.12 } = {}) {
  const ac = audio();
  if (!ac) return;
  for (let s = 0; s < shakes; s++) {
    const t = ac.currentTime + at + s * gap;
    for (let i = 0; i < 6; i++) {
      const when = t + Math.random() * 0.035;
      const frequency = 3200 + Math.random() * 3600;
      tone(ac, when, frequency, gain * 0.07, 0.07 + Math.random() * 0.12);
    }
    noiseBurst(ac, t, { peak: gain * 0.12, decay: 0.07, frequency: 7000 });
  }
}

/** A soft wooden knock, pitched lower for a lower `frequency`: an unlit bauble, a locked door. */
export function knock(at = 0, { frequency = 200, gain = 0.4 } = {}) {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime + at;
  const osc = ac.createOscillator();
  osc.frequency.setValueAtTime(frequency * 1.6, t);
  osc.frequency.exponentialRampToValueAtTime(frequency, t + 0.05);
  const gain2 = envelope(ac, t, gain, 0.13, 0.002);
  osc.connect(gain2).connect(master);
  osc.start(t);
  osc.stop(t + 0.2);
  noiseBurst(ac, t, { peak: gain * 0.25, decay: 0.03, filter: "bandpass", frequency: frequency * 6, q: 2 });
}

/** A whoosh of air, `length` seconds long: a door swinging open, a light flying. */
export function whoosh(at = 0, { length = 0.45, gain = 0.25, from = 500, to = 2600 } = {}) {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime + at;
  const source = ac.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const shape = ac.createBiquadFilter();
  shape.type = "bandpass";
  shape.Q.value = 1.4;
  shape.frequency.setValueAtTime(from, t);
  shape.frequency.exponentialRampToValueAtTime(to, t + length * 0.7);
  const gain2 = ac.createGain();
  gain2.gain.setValueAtTime(0.0001, t);
  gain2.gain.linearRampToValueAtTime(gain, t + length * 0.4);
  gain2.gain.exponentialRampToValueAtTime(0.0001, t + length);
  source.connect(shape).connect(gain2).connect(master);
  source.start(t);
  source.stop(t + length + 0.05);
}

// A major pentatonic scale from G4, so any run of baubles sounds sweet
const PENTATONIC = [0, 2, 4, 7, 9];
const BASE = 392;

/** The frequency of step `n` of the pentatonic scale (0 = G4, 5 = G5, …). */
export function scaleNote(n) {
  const octave = Math.floor(n / PENTATONIC.length);
  const degree = ((n % PENTATONIC.length) + PENTATONIC.length) % PENTATONIC.length;
  return BASE * Math.pow(2, octave + PENTATONIC[degree] / 12);
}

/**
 * The note for bauble `i` of `count` on tier `tier` of `tiers` (0 = top): left to right goes up the scale, and the
 * top of the tree is higher than the bottom, so the tree plays like a glockenspiel.
 */
export function baubleStep(tier, tiers, i) {
  const lift = tiers > 1 ? Math.round(((tiers - 1 - tier) * 9) / (tiers - 1)) : 4;
  return lift + i;
}

/** A lit bauble rings; an unlit one just knocks. */
export function baubleSound(tier, tiers, i, lit) {
  const step = baubleStep(tier, tiers, i);
  if (lit) bell(scaleNote(step), 0, { gain: 0.26 });
  else knock(0, { frequency: 140 + step * 9, gain: 0.3 });
}

/** A rising run of bells, one note every `gap` seconds: lights coming on. Returns how long it takes. */
export function run(steps, at = 0, { gap = 0.1, gain = 0.2, decay = 1.1 } = {}) {
  steps.forEach((step, i) => bell(scaleNote(step), at + i * gap, { gain, decay }));
  return steps.length * gap;
}

/** A door swings open: a whoosh and a sparkle of high bells. */
export function doorOpens(at = 0) {
  whoosh(at, { length: 0.5, gain: 0.18, from: 300, to: 1800 });
  run([10, 12, 14, 15], at + 0.18, { gap: 0.07, gain: 0.14, decay: 0.8 });
  sleighBells(at + 0.3, { gain: 0.3 });
}

/** A locked door rattles. */
export function doorRattles(at = 0) {
  for (let i = 0; i < 3; i++) knock(at + i * 0.07, { frequency: 170 + (i % 2) * 30, gain: 0.32 });
}

/** A door is reshuffled: a quick tumble of notes, like a slot machine. */
export function shuffle(at = 0) {
  for (let i = 0; i < 9; i++) bell(scaleNote(5 + ((i * 7) % 9)), at + i * 0.045, { gain: 0.09, decay: 0.3 });
  doorOpens(at + 0.45);
}

/** "Not yet": two soft notes, falling. */
export function notYet(at = 0) {
  bell(scaleNote(8), at, { gain: 0.15, decay: 0.6, bright: 0.3 });
  bell(scaleNote(6), at + 0.18, { gain: 0.15, decay: 0.8, bright: 0.3 });
}

/** A job done: up the scale, with sleigh bells. */
export function success(at = 0) {
  run([5, 7, 8, 10], at, { gap: 0.09, gain: 0.22 });
  bell(scaleNote(12), at + 0.36, { gain: 0.24, decay: 1.8 });
  bell(scaleNote(10), at + 0.36, { gain: 0.12, decay: 1.8 });
  sleighBells(at + 0.36, { shakes: 3, gain: 0.4 });
}

/** A light flies to the tree: a rising whoosh with a shimmer. */
export function lightFlies(at = 0, length = 0.8) {
  whoosh(at, { length, gain: 0.12, from: 800, to: 5000 });
  for (let i = 0; i < 5; i++) bell(scaleNote(12 + i), at + (i * length) / 6, { gain: 0.05, decay: 0.4 });
}

/** The countdown's tick, rising each time: 3, 2, 1. */
export function tick(n, at = 0) {
  knock(at, { frequency: 520 + (3 - n) * 90, gain: 0.35 });
  bell(scaleNote(5 + (3 - n) * 2), at, { gain: 0.1, decay: 0.5, bright: 0.4 });
}

// Jingle Bells: "Jingle bells, jingle bells, jingle all the way" (B B B, B B B, B D G A B) in G, an octave above G4:
// [semitones above G5, beats]
const JINGLE = [
  [4, 1],
  [4, 1],
  [4, 2],
  [4, 1],
  [4, 1],
  [4, 2],
  [4, 1],
  [7, 1],
  [0, 1.5],
  [2, 0.5],
  [4, 4],
];
const semitones = (n, from = BASE) => from * Math.pow(2, n / 12);

/** The opening of Jingle Bells on bells, with sleigh bells on the beat. Returns how long it takes. */
export function jingleBells(at = 0, { beat = 0.21 } = {}) {
  if (!audio()) return 0;
  let t = at;
  for (const [semis, beats] of JINGLE) {
    bell(semitones(semis, BASE * 2), t, { gain: 0.24, decay: Math.min(1.6, beats * beat * 2.5) });
    t += beats * beat;
  }
  // Oom-pah underneath: G3 on each bar's first beat, D4 on its third
  for (let bar = 0; bar < 4; bar++) {
    bell(semitones(-12), at + bar * 4 * beat, { gain: 0.12, decay: 0.9, bright: 0.4 });
    bell(semitones(-5), at + (bar * 4 + 2) * beat, { gain: 0.08, decay: 0.7, bright: 0.4 });
  }
  for (let b = 0; b < 16; b++) sleighBells(at + b * beat, { gain: b % 2 ? 0.16 : 0.28 });
  return t - at;
}

// --- Santa's voice: a recording (sounds/christmas_tree_ho_ho_ho.mp3), played through the same output ---------------

let voice = null; // a promise of the decoded recording, or of null if there isn't one

function voiceUrl() {
  if (typeof chrome === "undefined" || !chrome.runtime?.getURL) return null;
  return chrome.runtime.getURL("sounds/christmas_tree_ho_ho_ho.mp3");
}

function loadVoice(ac) {
  const url = voiceUrl();
  if (!url) return Promise.resolve(null);
  voice ||= fetch(url)
    .then((response) => (response.ok ? response.arrayBuffer() : null))
    .then((bytes) => (bytes ? ac.decodeAudioData(bytes) : null))
    .catch(() => null);
  return voice;
}

/** Santa says "Ho! Ho! Ho!", `at` seconds from now; nothing if sound is off or the recording isn't there. */
export function hoHoHo(at = 0) {
  const ac = audio();
  if (!ac) return;
  const wanted = ac.currentTime + at;
  const output = master;
  loadVoice(ac).then((buffer) => {
    if (!buffer || !soundOn() || output !== master) return; // hushed while it loaded
    const source = ac.createBufferSource();
    source.buffer = buffer;
    const gain = ac.createGain();
    gain.gain.value = 2.4; // the recording at about full level, after the quiet master
    source.connect(gain).connect(output);
    source.start(Math.max(wanted, ac.currentTime));
  });
}

/** Stop everything at once (the popup closing, sound switched off). */
export function hush() {
  if (!context || context.state === "closed") return;
  const old = master;
  const now = context.currentTime;
  old.gain.setValueAtTime(old.gain.value, now);
  old.gain.linearRampToValueAtTime(0, now + 0.08);
  // A fresh output for whatever plays next
  const compressor = context.createDynamicsCompressor();
  master = context.createGain();
  master.gain.value = 0.32;
  master.connect(compressor);
  compressor.connect(context.destination);
}
