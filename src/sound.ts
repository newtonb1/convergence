// Event sounds, generated in the browser with the Web Audio API: filtered noise, scheduled clicks, panning and
// gentle saturation. No audio files, no libraries, and nothing tonal: everything is clicks and shaped noise, so
// the game sounds like a lab recording of neurons rather than a video game. Each sound is timed by its caller
// from the motion constants, so it follows its animation; this module only knows how to make each sound.
//
// Chain: everything -> master gain -> light saturation -> on/off gain -> limiter -> speakers.
// A generated-noise reverb feeds back into the master, for distance.

/** Every level, density and frequency, tuned by ear. Levels are linear gain (1 = full scale). */
export const SOUND = {
  MASTER: 0.55, // overall level, before the limiter: keep it quiet
  SATURATION: 1.8, // tanh drive: higher is warmer and more worn
  LIMIT_THRESHOLD_DB: -8,
  LIMIT_RATIO: 20,
  REVERB_SECONDS: 3.2, // length of the generated impulse
  REVERB_DECAY: 3.5, // how fast the impulse dies away (higher is faster)
  REVERB_RETURN: 0.5, // reverb level back into the master

  // Crackle: a small population of neurons along each line, each firing on its own.
  CLICK_MIN_MS: 2,
  CLICK_MAX_MS: 6,
  CLICK_LEVEL: 0.32,
  CLICK_LEVEL_JITTER: 0.6, // each click is up to this much quieter, at random
  CRACKLE_MIN_RATE: 8, // clicks per second, all neurons together, near rg 0...
  CRACKLE_MAX_RATE: 80, // ...up to this at |rg| CRACKLE_RG_FULL
  CRACKLE_RG_FULL: 0.9,
  CRACKLE_CURVE: 2.2, // > 1 keeps weak links sparse; only strong ones get dense
  CLICK_POS_FREQ_LOW: 2000, // band-pass centre for positive rg, from rg 0...
  CLICK_POS_FREQ_HIGH: 5000, // ...to rg CRACKLE_RG_FULL
  CLICK_NEG_FREQ_LOW: 600, // duller band for negative rg
  CLICK_NEG_FREQ_HIGH: 1500,
  CLICK_Q: 3.5,
  NEURONS_MAX: 8, // neurons per line at |rg| CRACKLE_RG_FULL; fewer in proportion to |rg|, never under 1
  NEURON_SPREAD_OCT: 0.6, // each neuron's band sits up to this many octaves either side of the line's centre
  NEURON_PAN_SPREAD: 0.35, // and this far either side of the line's pan
  BURST_MEAN: 2.2, // a neuron fires in short bursts of about this many clicks...
  BURST_GAP_MS: [3, 9] as [number, number], // ...this far apart
  FAR_SHARE: 0.5, // plus a fainter, duller layer of distant neurons at this share of the rate...
  FAR_LEVEL: 0.35, // ...this much quieter...
  FAR_LOWPASS: 1400, // ...muffled to here, and mostly in the reverb
  FAR_WET: 0.8,

  // Opening: a quiet low bed of noise under the starting traits.
  BED_LEVEL: 0.05,
  BED_LP_FROM: 120, // the noise's low-pass opens from here...
  BED_LP_TO: 700, // ...to here over the bed

  // Typed miss: paper scratch.
  SCRATCH_MS: 200,
  SCRATCH_LEVEL: 0.12,
  SCRATCH_FREQ: 1800, // band centre, so most energy sits around 1 to 3 kHz
  SCRATCH_Q: 1,
  SCRATCH_FLUTTER_MS: [5, 14] as [number, number], // gaps between uneven level changes

  // Win sequence.
  CONDUCTION_LEVEL: 0.8, // step 1's crackles, relative to a guess's
  STAIN_TICK_MS: 140, // step 1's end: a short crackle from each band as it lights up...
  STAIN_LEVEL: 0.5, // ...at this level
  NETWORK_LEVEL: 0.32, // step 3: every network link crackles while it draws, at this level...
  NETWORK_NEURON_SHARE: 0.5, // ...with this share of a line's usual neurons (each firing as usual), for load and volume
  NETWORK_WET: 0.45, // ...partly in the reverb
  NETWORK_SECTORS: 8, // the field is heard through this many 3D positions round the listener...
  NETWORK_ROTATE_DEG_PER_S: 9, // ...which slowly turn
  NETWORK_DISTANCE: 2,
  NETWORK_BED_LEVEL: 0.06, // under it, a bed of noise that rises...
  NETWORK_BED_LP_FROM: 160,
  NETWORK_BED_LP_TO: 2400,
  NETWORK_SETTLE_MS: 3500, // ...and, on a win, settles: its filter closes and it fades as the last links land
  LOSS_LEVEL: 0.6, // a loss plays the same sequence, quieter...
  LOSS_PITCH: 0.75, // ...duller...
  LOSS_HANG_MS: 6000, // ...and its bed doesn't settle: it hangs, still open, and fades slowly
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
let reverbIn: GainNode;
let noise: AudioBuffer;
let pink: AudioBuffer;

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

  // White noise for clicks and scratches; pink (softer, rumbling) noise for the beds. Two seconds each, looped.
  noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  pink = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const pd = pink.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < pd.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046;
    b1 = 0.963 * b1 + w * 0.2965164;
    b2 = 0.57 * b2 + w * 1.0526913;
    pd[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
  }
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
const expo = (rate: number) => -Math.log(1 - Math.random()) / rate; // a Poisson process's next gap

/** A stereo panner, or a plain pass-through where the browser has none. */
function panner(c: Ctx): AudioNode & { pan?: AudioParam } {
  return typeof c.createStereoPanner === "function" ? c.createStereoPanner() : c.createGain();
}

/** The draw's ease-out, so a crackle's pan keeps pace with the line's tip. */
const easeOut = (p: number) => 1 - Math.pow(1 - p, 2.2);

function click(c: Ctx, dest: AudioNode, at: number, level: number) {
  const len = rand(SOUND.CLICK_MIN_MS, SOUND.CLICK_MAX_MS) / 1000;
  const g = c.createGain();
  g.gain.setValueAtTime(level * (1 - SOUND.CLICK_LEVEL_JITTER * Math.random()), at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  const src = c.createBufferSource();
  src.buffer = noise;
  src.connect(g).connect(dest);
  src.start(at, Math.random() * 1.9, len + 0.002);
}

/** One neuron: bursts of a few clicks at random moments, `rate` clicks a second on average, from `t0` to `t1`. */
function fire(c: Ctx, dest: AudioNode, t0: number, t1: number, rate: number, level: number) {
  const burstRate = rate / SOUND.BURST_MEAN;
  for (let t = t0 + expo(burstRate); t < t1; t += expo(burstRate)) {
    let at = t;
    do {
      click(c, dest, at, level);
      at += rand(SOUND.BURST_GAP_MS[0], SOUND.BURST_GAP_MS[1]) / 1000;
    } while (at < t1 && Math.random() < 1 - 1 / SOUND.BURST_MEAN);
  }
}

/**
 * A line's crackle: a handful of neurons, each with its own band, place and rhythm, plus a fainter layer of
 * distant ones in the reverb. Density and brightness follow |rg| and its sign. With `route`, it all goes to one
 * place (a 3D position) instead of following the line's pan.
 */
function crackle(
  c: Ctx, out: AudioNode, when: number, durS: number, rg: number | null, endPan: number, level = 1, route?: AudioNode,
  share = 1, // keep this share of the neurons, each at its usual rate, so the line is that much sparser
) {
  const a = Math.min(1, Math.abs(rg ?? 0) / SOUND.CRACKLE_RG_FULL);
  const rate = SOUND.CRACKLE_MIN_RATE + (SOUND.CRACKLE_MAX_RATE - SOUND.CRACKLE_MIN_RATE) * Math.pow(a, SOUND.CRACKLE_CURVE);
  const centre = (rg ?? 0) >= 0
    ? SOUND.CLICK_POS_FREQ_LOW + (SOUND.CLICK_POS_FREQ_HIGH - SOUND.CLICK_POS_FREQ_LOW) * a
    : SOUND.CLICK_NEG_FREQ_LOW + (SOUND.CLICK_NEG_FREQ_HIGH - SOUND.CLICK_NEG_FREQ_LOW) * a;
  const t1 = when + durS;
  const full = Math.max(1, Math.round(SOUND.NEURONS_MAX * a)); // proportional to |rg|
  const n = Math.max(1, Math.round(full * share));
  for (let v = 0; v < n; v++) {
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = centre * Math.pow(2, rand(-SOUND.NEURON_SPREAD_OCT, SOUND.NEURON_SPREAD_OCT));
    bp.Q.value = SOUND.CLICK_Q * rand(0.7, 1.3);
    if (route) bp.connect(route);
    else {
      // each neuron sits a little to one side of the line, and moves out with its tip
      const pn = panner(c);
      if (pn.pan) {
        const off = rand(-SOUND.NEURON_PAN_SPREAD, SOUND.NEURON_PAN_SPREAD);
        const steps = 24;
        const curve = new Float32Array(steps);
        for (let i = 0; i < steps; i++) curve[i] = clamp(endPan * easeOut(i / (steps - 1)) + off * (i / (steps - 1)), -1, 1);
        pn.pan.setValueCurveAtTime(curve, when, Math.max(0.01, durS));
      }
      bp.connect(pn).connect(out);
    }
    // neurons join in at different moments along the line
    fire(c, bp, when + rand(0, durS * 0.25), t1, rate / full, SOUND.CLICK_LEVEL * level * rand(0.55, 1));
  }
  // distant neurons: duller, fainter, mostly reverb
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = SOUND.FAR_LOWPASS;
  const wet = c.createGain();
  wet.gain.value = SOUND.FAR_WET;
  lp.connect(wet).connect(reverbIn);
  const dry = c.createGain();
  dry.gain.value = 1 - SOUND.FAR_WET;
  lp.connect(dry).connect(route ?? out);
  fire(c, lp, when, t1, rate * SOUND.FAR_SHARE * share, SOUND.CLICK_LEVEL * level * SOUND.FAR_LEVEL);
}

/** A bed of pink noise under a slowly opening low-pass: rises, holds, then fades over `releaseS`, its filter
 * closing to `closeTo` as it goes (or staying open if that is null). */
function bed(
  c: Ctx, out: AudioNode, when: number, durS: number, level: number,
  lp0: number, lp1: number, releaseS: number, closeTo: number | null,
) {
  const src = c.createBufferSource();
  src.buffer = pink;
  src.loop = true;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.Q.value = 0.9;
  lp.frequency.setValueAtTime(lp0, when);
  lp.frequency.exponentialRampToValueAtTime(lp1, when + durS);
  if (closeTo !== null) lp.frequency.exponentialRampToValueAtTime(closeTo, when + durS + releaseS);
  // a slow, uneven flutter in level, so it breathes instead of hissing evenly
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(level, when + durS * 0.6);
  g.gain.setValueAtTime(level, when + durS);
  g.gain.exponentialRampToValueAtTime(0.0001, when + durS + releaseS);
  const wob = c.createGain();
  wob.gain.setValueAtTime(1, when);
  for (let t = 0.2; t < durS + releaseS; t += rand(0.15, 0.45)) wob.gain.linearRampToValueAtTime(rand(0.6, 1), when + t);
  src.connect(lp).connect(wob).connect(g).connect(out);
  src.start(when, Math.random() * 1.9);
  src.stop(when + durS + releaseS + 0.1);
}

/** Band-passed noise with fast, uneven level flutter: paper. */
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
  src.start(when, Math.random() * 1.5);
  src.stop(when + durS + 0.02);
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

// ---- events -------------------------------------------------------------------

/** A link drawing out to its bubble (a guess, or one of the opening's traits): its crackle for exactly the
 * draw, `drawMs` long, starting `startMs` from now. */
export function linkCrackle(g: Group | null, startMs: number, drawMs: number, rg: number | null, pan: number) {
  if (drawMs <= 0) return;
  const run = (c: Ctx, out: AudioNode, when: number) => crackle(c, out, when, drawMs / 1000, rg, pan);
  if (g) g.at(startMs, run);
  else {
    const c = live();
    if (c) run(c, master, c.currentTime + startMs / 1000);
  }
}

/** The opening: a group for its crackles, with a quiet low bed of noise under them. */
export function opening(startMs: number, durMs: number): Group | null {
  const g = group();
  g?.at(startMs, (c, out, when) => bed(c, out, when, durMs / 1000, SOUND.BED_LEVEL, SOUND.BED_LP_FROM, SOUND.BED_LP_TO, 1.2, SOUND.BED_LP_FROM));
  return g;
}

/** A typed guess that isn't a trait in the game. */
export function missScratch() {
  const c = live();
  if (c) scratch(c, master, c.currentTime, SOUND.SCRATCH_MS / 1000, SOUND.SCRATCH_LEVEL, SOUND.SCRATCH_FREQ, SOUND.SCRATCH_FLUTTER_MS);
}

/** Everything the win sequence needs to know, in ms from when it began. */
export interface WinScore {
  won: boolean;
  pulses: { start: number; dur: number; rg: number | null; pan: number }[];
  stains: { at: number; pan: number }[]; // the bands lighting up
  connection: { start: number; dur: number; rg: number | null; pan: number } | null; // its link, if drawn
  links: { start: number; dur: number; rg: number | null; deg: number }[]; // step 3: each network link's draw
  network: number; // step 3 starts
  done: number; // the last network bubble lands
}

/** The win (or loss) sequence. Fade it with the returned group's fadeOut when the player skips. */
export function winSequence(s: WinScore): Group | null {
  const g = group(s.won ? 1 : SOUND.LOSS_LEVEL);
  if (!g) return null;
  const dull = s.won ? 1 : SOUND.LOSS_PITCH;
  // a loss sounds duller: every crackle's rg reads as a little weaker
  const rgOf = (rg: number | null) => (rg === null ? null : rg * dull);

  // step 1: a conduction crackle along each link, then a short crackle from each band as it lights up
  for (const p of s.pulses)
    g.at(p.start, (c, out, when) => crackle(c, out, when, p.dur / 1000, rgOf(p.rg), p.pan, SOUND.CONDUCTION_LEVEL));
  for (const st of s.stains)
    g.at(st.at, (c, out, when) => crackle(c, out, when, SOUND.STAIN_TICK_MS / 1000, 0.5 * dull, st.pan, SOUND.STAIN_LEVEL));

  // step 2: the unexpected connection's crackle as its link draws
  const d = s.connection;
  if (d) g.at(d.start, (c, out, when) => crackle(c, out, when, d.dur / 1000, rgOf(d.rg), d.pan));

  // step 3: every network link crackles as it draws, heard from its place round the listener; the places turn
  let sectors: AudioNode[] | null = null;
  const sectorsFor = (c: Ctx, out: AudioNode, when: number) => (sectors ??= makeSectors(c, out, when, (s.done - s.network) / 1000 + 4));
  for (const l of s.links)
    g.at(l.start, (c, out, when) => {
      const sec = sectorsFor(c, out, when);
      const i = Math.round((((l.deg % 360) + 360) % 360) / (360 / sec.length)) % sec.length;
      crackle(c, out, when, l.dur / 1000, rgOf(l.rg), 0, SOUND.NETWORK_LEVEL, sec[i], SOUND.NETWORK_NEURON_SHARE);
    });
  // under it, a bed of noise that rises with the network; a win lets it settle, a loss leaves it hanging
  const span = (s.done - s.network) / 1000;
  g.at(s.network, (c, out, when) =>
    s.won
      ? bed(c, out, when, span, SOUND.NETWORK_BED_LEVEL, SOUND.NETWORK_BED_LP_FROM, SOUND.NETWORK_BED_LP_TO,
          SOUND.NETWORK_SETTLE_MS / 1000, SOUND.NETWORK_BED_LP_FROM)
      : bed(c, out, when, span, SOUND.NETWORK_BED_LEVEL, SOUND.NETWORK_BED_LP_FROM * SOUND.LOSS_PITCH,
          SOUND.NETWORK_BED_LP_TO * SOUND.LOSS_PITCH, SOUND.LOSS_HANG_MS / 1000, null));
  return g;
}

/**
 * Step 3's field: a few positions spread round the listener, each through the 3D panner in HRTF mode where
 * available (else stereo), turning slowly together. Each one also feeds the reverb.
 */
function makeSectors(c: Ctx, out: AudioNode, when: number, durS: number): AudioNode[] {
  const n = SOUND.NETWORK_SECTORS;
  const R = SOUND.NETWORK_DISTANCE;
  const turn = (SOUND.NETWORK_ROTATE_DEG_PER_S * Math.PI) / 180;
  return Array.from({ length: n }, (_, k) => {
    const input = c.createGain();
    const w = c.createGain();
    w.gain.value = SOUND.NETWORK_WET;
    input.connect(w).connect(reverbIn);
    const az0 = (k / n) * Math.PI * 2;
    let place: AudioNode;
    try {
      const pn = c.createPanner();
      pn.panningModel = "HRTF";
      pn.distanceModel = "inverse";
      pn.refDistance = R;
      if (pn.positionX) {
        for (let t = 0; t <= durS; t += 0.5) {
          const az = az0 + turn * t;
          const set = t === 0 ? "setValueAtTime" : "linearRampToValueAtTime";
          pn.positionX[set](Math.sin(az) * R, when + t);
          pn.positionZ[set](-Math.cos(az) * R, when + t);
        }
        pn.positionY.value = (k % 2 ? 0.5 : -0.2);
      } else pn.setPosition(Math.sin(az0) * R, 0, -Math.cos(az0) * R);
      place = pn;
    } catch {
      const sp = panner(c);
      if (sp.pan) sp.pan.value = Math.sin(az0);
      place = sp;
    }
    input.connect(place).connect(out);
    return input;
  });
}
