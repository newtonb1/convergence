// Event sounds, generated in the browser with the Web Audio API: filtered noise, scheduled clicks, oscillators,
// panning and gentle saturation. No audio files, no libraries. Every sound is timed by its caller from the
// motion constants, so it follows its animation; this module only knows how to make each sound.
//
// Chain: everything -> master gain -> light saturation -> on/off gain -> limiter -> speakers.
// The one clean tone skips the saturation. A generated-noise reverb feeds back into the master.

/** Every level, density and frequency, tuned by ear. Levels are linear gain (1 = full scale). */
export const SOUND = {
  MASTER: 0.55, // overall level, before the limiter: keep it quiet
  SATURATION: 1.8, // tanh drive: higher is warmer and more worn
  LIMIT_THRESHOLD_DB: -8,
  LIMIT_RATIO: 20,
  REVERB_SECONDS: 3.2, // length of the generated impulse
  REVERB_DECAY: 3.5, // how fast the impulse dies away (higher is faster)
  REVERB_RETURN: 0.5, // reverb level back into the master

  // 1. guess link: neuron crackle
  CLICK_MIN_MS: 2,
  CLICK_MAX_MS: 6,
  CLICK_LEVEL: 0.5,
  CLICK_LEVEL_JITTER: 0.6, // each click is up to this much quieter, at random
  CRACKLE_MIN_RATE: 8, // clicks per second near rg 0
  CRACKLE_MAX_RATE: 80, // clicks per second at |rg| CRACKLE_RG_FULL
  CRACKLE_RG_FULL: 0.9,
  CRACKLE_CURVE: 2.2, // > 1 keeps weak links sparse; only strong ones get dense
  CLICK_POS_FREQ_LOW: 2000, // band-pass centre for positive rg, from rg 0...
  CLICK_POS_FREQ_HIGH: 5000, // ...to rg CRACKLE_RG_FULL
  CLICK_NEG_FREQ_LOW: 600, // duller band for negative rg
  CLICK_NEG_FREQ_HIGH: 1500,
  CLICK_Q: 3.5,

  // 2. bubble pop
  POP_LEVEL: 0.09,
  POP_DECAY_MS: 420,
  POP_FREQ_FAR: 330, // a distant trait (rg about -0.2)...
  POP_FREQ_NEAR: 523, // ...up to a near one (rg 0.9)
  WOBBLE_HZ: 5, // tape-style pitch wobble
  WOBBLE_CENTS: 10,

  // 3. opening swell
  OPENING_SWELL_LEVEL: 0.035,
  OPENING_SWELL_FREQS: [55, 82.4, 110, 164.8],
  SWELL_LP_FROM: 140, // low-pass opens from here...
  SWELL_LP_TO: 900, // ...to here over the swell

  // 4. typed miss: paper scratch
  SCRATCH_MS: 200,
  SCRATCH_LEVEL: 0.12,
  SCRATCH_FREQ: 1800, // band centre, so most energy sits around 1 to 3 kHz
  SCRATCH_Q: 1,
  SCRATCH_FLUTTER_MS: [5, 14] as [number, number], // gaps between uneven level changes

  // 5. hints
  SHIMMER_GLINTS: [3, 5] as [number, number],
  SHIMMER_SPAN_MS: 500,
  GLINT_MIN_HZ: 3000,
  GLINT_MAX_HZ: 8000,
  GLINT_MIN_MS: 30,
  GLINT_MAX_MS: 80,
  GLINT_LEVEL: 0.05,
  GLINT_DRY: 0.35, // a glint's direct level; the rest of it lives in the reverb
  GLINT_WET: 1,
  PENCIL_MS: 380,
  PENCIL_LEVEL: 0.06,
  PENCIL_FREQ: 1300,
  PENCIL_FLUTTER_MS: [14, 34] as [number, number],

  // 6. win sequence
  CONDUCTION_LEVEL: 0.8, // step 1's crackles, relative to a guess's
  RIPPLE_GLINTS: 14, // glints across the stereo field as the bands light up
  RIPPLE_LEVEL: 0.035,
  CLEAN_TONE_HZ: 880,
  CLEAN_TONE_LEVEL: 0.07,
  CLEAN_TONE_MS: 1800,
  STAR_LEVEL: 0.03, // step 3: one faint glint per network link
  STAR_DISTANCE: 2, // how far round the listener the stars sit
  STAR_ROTATE_DEG_PER_S: 9, // the whole field slowly turns
  STAR_WET: 0.6,
  NETWORK_SWELL_LEVEL: 0.04,
  NETWORK_SWELL_FREQS: [110, 146.8, 164.8, 220], // A, D, E, A: suspended, waiting to resolve...
  NETWORK_CHORD_FREQS: [110, 138.6, 164.8, 220, 329.6], // ...to A major as the last links land
  NETWORK_CHORD_LEVEL: 0.045,
  NETWORK_CHORD_MS: 3500,
  LOSS_LEVEL: 0.6, // a loss plays the same sequence, quieter...
  LOSS_PITCH: 0.75, // ...and a fourth lower, and its swell never resolves
  SKIP_FADE_MS: 200,
  LOOKAHEAD_MS: 250, // sequence sounds are built this long before they play, not all up front
};

type Ctx = AudioContext;
const PREF_KEY = "rgdle:sound";

let ctx: Ctx | null = null;
let unlocked = false;
let enabled = readPref();
let master: GainNode;
let onOff: GainNode;
let cleanIn: GainNode;
let reverbIn: GainNode;
let noise: AudioBuffer;

function readPref(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) !== "off";
  } catch {
    return true;
  }
}

function build(c: Ctx) {
  master = c.createGain();
  master.gain.value = SOUND.MASTER;
  const sat = c.createWaveShaper();
  const n = 1024;
  const curve = new Float32Array(n);
  const k = SOUND.SATURATION;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(k * x) / Math.tanh(k);
  }
  sat.curve = curve;
  sat.oversample = "2x";
  onOff = c.createGain();
  onOff.gain.value = enabled ? 1 : 0;
  const lim = c.createDynamicsCompressor();
  lim.threshold.value = SOUND.LIMIT_THRESHOLD_DB;
  lim.knee.value = 0;
  lim.ratio.value = SOUND.LIMIT_RATIO;
  lim.attack.value = 0.002;
  lim.release.value = 0.15;
  master.connect(sat).connect(onOff).connect(lim).connect(c.destination);
  cleanIn = c.createGain(); // the clean tone: no saturation, still switched and limited
  cleanIn.connect(onOff);

  // Reverb from a generated impulse: stereo noise under an exponential decay.
  const len = Math.round(c.sampleRate * SOUND.REVERB_SECONDS);
  const ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, SOUND.REVERB_DECAY);
  }
  const conv = c.createConvolver();
  conv.buffer = ir;
  reverbIn = c.createGain();
  const ret = c.createGain();
  ret.gain.value = SOUND.REVERB_RETURN;
  reverbIn.connect(conv).connect(ret).connect(master);

  noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
}

/** Browsers keep audio off until the player interacts: the first click, tap or key press starts it. Sounds asked
 * for before then are skipped, never queued. */
let installed = false;
export function installAudioUnlock() {
  if (installed) return;
  installed = true;
  const go = () => {
    if (!ctx) {
      try {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        build(ctx);
        // iOS only starts audio from a sound begun inside the gesture: a silent one does.
        const s = ctx.createBufferSource();
        s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        s.connect(ctx.destination);
        s.start();
      } catch {
        ctx = null;
        return;
      }
    }
    if (ctx.state !== "running") ctx.resume().catch(() => {});
    unlocked = true;
  };
  for (const ev of ["pointerdown", "keydown", "touchend"]) document.addEventListener(ev, go, { capture: true, passive: true });
}

export const soundEnabled = () => enabled;
export function setSoundEnabled(on: boolean) {
  enabled = on;
  try {
    localStorage.setItem(PREF_KEY, on ? "on" : "off");
  } catch {
    /* storage unavailable */
  }
  if (ctx) onOff.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.02);
}

/** The audio context, if a sound may be scheduled now. */
function live(): Ctx | null {
  return ctx && unlocked && enabled ? ctx : null;
}

// ---- building blocks ----------------------------------------------------------

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** A stereo panner, or a plain pass-through where the browser has none. */
function panner(c: Ctx): AudioNode & { pan?: AudioParam } {
  return typeof c.createStereoPanner === "function" ? c.createStereoPanner() : c.createGain();
}

/** The draw's ease-out, so a crackle's pan keeps pace with the line's tip. */
const easeOut = (p: number) => 1 - Math.pow(1 - p, 2.2);

function crackle(c: Ctx, out: AudioNode, when: number, durS: number, rg: number | null, endPan: number, level = 1) {
  const a = Math.min(1, Math.abs(rg ?? 0) / SOUND.CRACKLE_RG_FULL);
  const rate = SOUND.CRACKLE_MIN_RATE + (SOUND.CRACKLE_MAX_RATE - SOUND.CRACKLE_MIN_RATE) * Math.pow(a, SOUND.CRACKLE_CURVE);
  const freq = (rg ?? 0) >= 0
    ? SOUND.CLICK_POS_FREQ_LOW + (SOUND.CLICK_POS_FREQ_HIGH - SOUND.CLICK_POS_FREQ_LOW) * a
    : SOUND.CLICK_NEG_FREQ_LOW + (SOUND.CLICK_NEG_FREQ_HIGH - SOUND.CLICK_NEG_FREQ_LOW) * a;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = freq;
  bp.Q.value = SOUND.CLICK_Q;
  const pn = panner(c);
  if (pn.pan) {
    const steps = 24;
    const curve = new Float32Array(steps);
    for (let i = 0; i < steps; i++) curve[i] = clamp(endPan * easeOut(i / (steps - 1)), -1, 1);
    pn.pan.setValueCurveAtTime(curve, when, Math.max(0.01, durS));
  }
  bp.connect(pn).connect(out);
  // clicks at random (Poisson) moments, each slightly different in length and level
  for (let t = -Math.log(1 - Math.random()) / rate; t < durS; t += -Math.log(1 - Math.random()) / rate) {
    const at = when + t;
    const len = rand(SOUND.CLICK_MIN_MS, SOUND.CLICK_MAX_MS) / 1000;
    const g = c.createGain();
    const lv = SOUND.CLICK_LEVEL * level * (1 - SOUND.CLICK_LEVEL_JITTER * Math.random());
    g.gain.setValueAtTime(lv, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    const src = c.createBufferSource();
    src.buffer = noise;
    src.connect(g).connect(bp);
    src.start(at, Math.random() * 0.9, len + 0.002);
  }
}

function tone(
  c: Ctx, out: AudioNode, when: number,
  o: { freq: number; level: number; decayS: number; type?: OscillatorType; wobble?: boolean; attackS?: number; pan?: number },
) {
  const attack = o.attackS ?? 0.008;
  const end = when + attack + o.decayS;
  const osc = c.createOscillator();
  osc.type = o.type ?? "triangle";
  osc.frequency.value = o.freq;
  if (o.wobble !== false) {
    const lfo = c.createOscillator();
    lfo.frequency.value = SOUND.WOBBLE_HZ;
    const depth = c.createGain();
    depth.gain.value = SOUND.WOBBLE_CENTS;
    lfo.connect(depth).connect(osc.detune);
    lfo.start(when);
    lfo.stop(end + 0.05);
  }
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(o.level, when + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  const pn = panner(c);
  if (pn.pan) pn.pan.value = clamp(o.pan ?? 0, -1, 1);
  osc.connect(g).connect(pn).connect(out);
  osc.start(when);
  osc.stop(end + 0.05);
}

/** A few soft oscillators under a slowly opening low-pass: rises, holds, then fades over `releaseS`. */
function swell(c: Ctx, out: AudioNode, when: number, durS: number, freqs: number[], level: number, releaseS: number) {
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.Q.value = 0.7;
  lp.frequency.setValueAtTime(SOUND.SWELL_LP_FROM, when);
  lp.frequency.exponentialRampToValueAtTime(SOUND.SWELL_LP_TO, when + durS);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(level, when + durS * 0.6);
  g.gain.setValueAtTime(level, when + durS);
  g.gain.exponentialRampToValueAtTime(0.0001, when + durS + releaseS);
  lp.connect(g).connect(out);
  freqs.forEach((f, i) => {
    const o = c.createOscillator();
    o.type = i % 2 ? "triangle" : "sine";
    o.frequency.value = f;
    o.detune.value = rand(-6, 6);
    const v = c.createGain();
    v.gain.value = 1 / freqs.length;
    o.connect(v).connect(lp);
    o.start(when);
    o.stop(when + durS + releaseS + 0.1);
  });
}

/** Band-passed noise with fast, uneven level flutter: paper or pencil. */
function scratch(c: Ctx, out: AudioNode, when: number, durS: number, level: number, freq: number, flutter: [number, number]) {
  const src = c.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = freq;
  bp.Q.value = SOUND.SCRATCH_Q;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, when);
  for (let t = 0; t < durS; t += rand(flutter[0], flutter[1]) / 1000) {
    const env = Math.min(1, t / 0.015) * Math.min(1, (durS - t) / (durS * 0.35));
    g.gain.linearRampToValueAtTime(level * env * rand(0.15, 1), when + t);
  }
  g.gain.linearRampToValueAtTime(0.0001, when + durS);
  src.connect(bp).connect(g).connect(out);
  src.start(when, Math.random() * 0.5);
  src.stop(when + durS + 0.02);
}

/** One short, high glint into `dest`, mostly heard through the reverb. */
function glint(c: Ctx, dest: AudioNode, when: number, level: number, pitch = 1) {
  const f = rand(SOUND.GLINT_MIN_HZ, SOUND.GLINT_MAX_HZ) * pitch;
  const dur = rand(SOUND.GLINT_MIN_MS, SOUND.GLINT_MAX_MS) / 1000;
  const o = c.createOscillator();
  o.type = "sine";
  o.frequency.value = f;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(level, when + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  o.connect(g).connect(dest);
  o.start(when);
  o.stop(when + dur + 0.02);
}

/** A destination split between the dry path (panned) and the reverb. */
function sendPair(c: Ctx, out: AudioNode, pan: number, dry: number, wet: number): AudioNode {
  const split = c.createGain();
  const d = c.createGain();
  d.gain.value = dry;
  const w = c.createGain();
  w.gain.value = wet;
  const pn = panner(c);
  if (pn.pan) pn.pan.value = clamp(pan, -1, 1);
  split.connect(d).connect(pn).connect(out);
  split.connect(w).connect(reverbIn);
  return split;
}

// ---- a group of sounds that can be faded out together (the opening, the win sequence) ----

export interface Group {
  /** Run `fn` with the audio time `ms` after the group began, built just before it is needed. */
  at(ms: number, fn: (c: Ctx, out: AudioNode, when: number) => void): void;
  fadeOut(): void;
}

function group(level = 1): Group | null {
  const c = live();
  if (!c) return null;
  const out = c.createGain();
  out.gain.value = level;
  out.connect(master);
  const t0 = c.currentTime;
  const timers: number[] = [];
  let done = false;
  return {
    at(ms, fn) {
      const when = t0 + ms / 1000;
      const run = () => {
        // never late: anything whose moment has passed, or that would play with sound off, is dropped
        if (done || !enabled || c.currentTime > when + 0.03) return;
        fn(c, out, Math.max(when, c.currentTime));
      };
      const wait = ms - SOUND.LOOKAHEAD_MS - (c.currentTime - t0) * 1000;
      if (wait <= 0) run();
      else timers.push(window.setTimeout(run, wait));
    },
    fadeOut() {
      if (done) return;
      done = true;
      timers.forEach((t) => window.clearTimeout(t));
      const now = c.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setValueAtTime(out.gain.value, now);
      out.gain.linearRampToValueAtTime(0, now + SOUND.SKIP_FADE_MS / 1000);
      window.setTimeout(() => out.disconnect(), SOUND.SKIP_FADE_MS + 100);
    },
  };
}

/** Pop pitch: closer traits a little higher. */
const popFreq = (rg: number | null) =>
  SOUND.POP_FREQ_FAR * Math.pow(SOUND.POP_FREQ_NEAR / SOUND.POP_FREQ_FAR, clamp(((rg ?? 0) + 0.2) / 1.1, 0, 1));

// ---- events -------------------------------------------------------------------

/** A link drawing out to a bubble, then the bubble popping in: a guess, or one of the opening's traits. Times in
 * ms from now. `drawMs` 0 means no line is drawn (reduced motion): only the pop. */
export function linkAndPop(g: Group | null, startMs: number, drawMs: number, rg: number | null, pan: number) {
  const run = (c: Ctx, out: AudioNode, when: number) => {
    if (drawMs > 0) crackle(c, out, when, drawMs / 1000, rg, pan);
    tone(c, out, when + drawMs / 1000, { freq: popFreq(rg), level: SOUND.POP_LEVEL, decayS: SOUND.POP_DECAY_MS / 1000, pan });
  };
  if (g) g.at(startMs, run);
  else {
    const c = live();
    if (c) run(c, master, c.currentTime + startMs / 1000);
  }
}

/** The opening: a group for its crackles and pops, with a quiet low swell under them. */
export function opening(startMs: number, durMs: number): Group | null {
  const g = group();
  g?.at(startMs, (c, out, when) => swell(c, out, when, durMs / 1000, SOUND.OPENING_SWELL_FREQS, SOUND.OPENING_SWELL_LEVEL, 1.2));
  return g;
}

/** A typed guess that isn't a trait in the game. */
export function missScratch() {
  const c = live();
  if (c) scratch(c, master, c.currentTime, SOUND.SCRATCH_MS / 1000, SOUND.SCRATCH_LEVEL, SOUND.SCRATCH_FREQ, SOUND.SCRATCH_FLUTTER_MS);
}

/** SHOW on a hint: the miss's scratch, slower and quieter, like a pencil. */
export function pencilScratch() {
  const c = live();
  if (c) scratch(c, master, c.currentTime, SOUND.PENCIL_MS / 1000, SOUND.PENCIL_LEVEL, SOUND.PENCIL_FREQ, SOUND.PENCIL_FLUTTER_MS);
}

/** A hint notice appearing: a few high glints at random moments, randomly panned, into the reverb. */
export function hintShimmer() {
  const c = live();
  if (!c) return;
  const n = Math.round(rand(SOUND.SHIMMER_GLINTS[0], SOUND.SHIMMER_GLINTS[1]));
  for (let i = 0; i < n; i++) {
    const at = c.currentTime + (Math.random() * SOUND.SHIMMER_SPAN_MS) / 1000;
    glint(c, sendPair(c, master, rand(-1, 1), SOUND.GLINT_DRY, SOUND.GLINT_WET), at, SOUND.GLINT_LEVEL);
  }
}

/** Everything the win sequence needs to know, in ms from when it began. */
export interface WinScore {
  won: boolean;
  pulses: { start: number; dur: number; rg: number | null; pan: number }[];
  ripple: { at: number; pan: number }[]; // the bands lighting up
  connection: { draw: { start: number; dur: number; rg: number | null; pan: number } | null; land: number };
  stars: { at: number; deg: number }[]; // step 3: when each network bubble lands, and its angle on the board
  network: number; // step 3 starts
  done: number; // the last network bubble lands
}

/** The win (or loss) sequence. Fade it with the returned group's fadeOut when the player skips. */
export function winSequence(s: WinScore): Group | null {
  const g = group(s.won ? 1 : SOUND.LOSS_LEVEL);
  if (!g) return null;
  const pitch = s.won ? 1 : SOUND.LOSS_PITCH;

  // step 1: a conduction crackle along each link, then a ripple of glints as the bands light up
  for (const p of s.pulses) g.at(p.start, (c, out, when) => crackle(c, out, when, p.dur / 1000, p.rg, p.pan, SOUND.CONDUCTION_LEVEL));
  for (const r of s.ripple)
    g.at(r.at, (c, out, when) => glint(c, sendPair(c, out, r.pan, SOUND.GLINT_DRY, SOUND.GLINT_WET), when, SOUND.RIPPLE_LEVEL, pitch));

  // step 2: the unexpected connection's crackle, then the one perfectly clean tone as its bubble lands
  const d = s.connection.draw;
  if (d) g.at(d.start, (c, out, when) => crackle(c, out, when, d.dur / 1000, d.rg, d.pan));
  g.at(s.connection.land, (c, _out, when) => {
    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.value = SOUND.CLEAN_TONE_HZ * pitch;
    const v = c.createGain();
    const lv = SOUND.CLEAN_TONE_LEVEL * (s.won ? 1 : SOUND.LOSS_LEVEL);
    v.gain.setValueAtTime(0.0001, when);
    v.gain.exponentialRampToValueAtTime(lv, when + 0.01);
    v.gain.exponentialRampToValueAtTime(0.0001, when + SOUND.CLEAN_TONE_MS / 1000);
    // straight to the clean input (no saturation), through a gain the group can still fade
    const fade = c.createGain();
    o.connect(v).connect(fade).connect(cleanIn);
    groupFades.set(g, [...(groupFades.get(g) ?? []), fade]);
    o.start(when);
    o.stop(when + SOUND.CLEAN_TONE_MS / 1000 + 0.05);
  });

  // step 3: a field of faint glints round the listener, slowly turning, over a swell that resolves at the end
  const t0 = s.network;
  for (const st of s.stars)
    g.at(st.at, (c, out, when) => {
      const az = ((st.deg + (SOUND.STAR_ROTATE_DEG_PER_S * (st.at - t0)) / 1000) * Math.PI) / 180;
      glint(c, starDest(c, out, az), when, SOUND.STAR_LEVEL, pitch);
    });
  const swellS = (s.done - s.network) / 1000;
  const freqs = SOUND.NETWORK_SWELL_FREQS.map((f) => f * pitch);
  g.at(s.network, (c, out, when) => swell(c, out, when, swellS, freqs, SOUND.NETWORK_SWELL_LEVEL, s.won ? 0.6 : 2.5));
  if (s.won)
    g.at(s.done, (c, out, when) =>
      swell(c, out, when - 0.3, 0.6, SOUND.NETWORK_CHORD_FREQS.map((f) => f * pitch), SOUND.NETWORK_CHORD_LEVEL, SOUND.NETWORK_CHORD_MS / 1000));

  // the clean tone bypasses the group's own gain, so fading the group fades it too
  const fadeOut = g.fadeOut;
  g.fadeOut = () => {
    const c = ctx;
    if (c) for (const f of groupFades.get(g) ?? []) f.gain.linearRampToValueAtTime(0, c.currentTime + SOUND.SKIP_FADE_MS / 1000);
    fadeOut();
  };
  return g;
}
const groupFades = new WeakMap<Group, GainNode[]>();

/** A star's place round the listener: the 3D panner in HRTF mode where available, else stereo by angle. */
function starDest(c: Ctx, out: AudioNode, az: number): AudioNode {
  const split = c.createGain();
  const w = c.createGain();
  w.gain.value = SOUND.STAR_WET;
  split.connect(w).connect(reverbIn);
  let p: AudioNode | null = null;
  try {
    const pn = c.createPanner();
    pn.panningModel = "HRTF";
    pn.distanceModel = "inverse";
    pn.refDistance = SOUND.STAR_DISTANCE;
    const x = Math.sin(az) * SOUND.STAR_DISTANCE;
    const z = -Math.cos(az) * SOUND.STAR_DISTANCE;
    const y = rand(-0.4, 0.8);
    if (pn.positionX) {
      pn.positionX.value = x;
      pn.positionY.value = y;
      pn.positionZ.value = z;
    } else pn.setPosition(x, y, z);
    p = pn;
  } catch {
    const sp = panner(c);
    if (sp.pan) sp.pan.value = Math.sin(az);
    p = sp;
  }
  split.connect(p).connect(out);
  return split;
}
