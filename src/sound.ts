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
  CRACKLE_RG_FULL: 0.9, // |rg| at which a line has its most neurons, firing fastest
  CLICK_POS_FREQ_LOW: 1200, // band-pass centre for positive rg, from rg 0...
  CLICK_POS_FREQ_HIGH: 3000, // ...to rg CRACKLE_RG_FULL
  CLICK_NEG_FREQ_LOW: 400, // duller band for negative rg
  CLICK_NEG_FREQ_HIGH: 900,
  CLICK_Q: 1.8, // low enough that clicks stay dry ticks; a high Q rings, which turns bursts wet and squelchy
  NEURONS_MIN: 3, // neurons per line near rg 0...
  NEURONS_MAX: 10, // ...rising in proportion to |rg| up to this at CRACKLE_RG_FULL
  NEURON_RATE_LOW: 6, // clicks a second from each neuron near rg 0...
  NEURON_RATE_HIGH: 13, // ...up to this at CRACKLE_RG_FULL
  NEURON_SPREAD_OCT: 0.6, // each neuron's band sits up to this many octaves either side of the line's centre
  NEURON_PAN_SPREAD: 0.35, // and this far either side of the line's pan
  BURST_MEAN: 3, // a neuron fires in short bursts of about this many clicks...
  BURST_GAP_MS: [4, 11] as [number, number], // ...this far apart (closer runs together into a wet buzz)
  VOLLEY_RATE_LOW: 2, // volleys a second near rg 0, when several neurons fire together, as a group does...
  VOLLEY_RATE_HIGH: 7, // ...up to this at CRACKLE_RG_FULL
  VOLLEY_JOIN: 0.6, // chance each neuron joins a volley
  VOLLEY_SPREAD_MS: 25, // a volley's neurons fire within this long of each other
  FAR_SHARE: 0.5, // plus a fainter, duller layer of distant neurons at this share of the rate...
  FAR_LEVEL: 0.35, // ...this much quieter...
  FAR_LOWPASS: 1400, // ...muffled to here, and mostly in the reverb
  FAR_WET: 0.8,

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
  HAZE_LEVEL: 0.018, // under it, a faint haze of grainy crackle that thickens as the network grows...
  HAZE_BAND: 3500, // ...centred here, broad...
  HAZE_Q: 0.5,
  HAZE_WET: 0.75, // ...and mostly reverb, so it hangs in the air
  HAZE_SETTLE_MS: 3500, // on a win it settles: dulls and fades as the last links land
  DUST_RATE: 420, // grains a second in the haze's texture
  LOSS_LEVEL: 0.6, // a loss plays the same sequence, quieter...
  LOSS_PITCH: 0.75, // ...duller...
  LOSS_HANG_MS: 6000, // ...and its haze doesn't settle: it hangs, still bright, and fades slowly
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
let dust: AudioBuffer;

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

  // White noise for clicks and scratches, two seconds, looped.
  noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  // Dust for the haze: three seconds of dense, tiny grains of uneven size over a faint hiss, looped.
  dust = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
  const dd = dust.getChannelData(0);
  for (let i = 0; i < dd.length; i++) dd[i] = (Math.random() * 2 - 1) * 0.04;
  for (let t = expo(SOUND.DUST_RATE); t < 3; t += expo(SOUND.DUST_RATE)) {
    const at = Math.floor(t * c.sampleRate);
    const len = Math.floor(rand(0.0005, 0.003) * c.sampleRate);
    const amp = Math.pow(Math.random(), 2.5); // mostly tiny grains, a few larger ones
    for (let j = 0; j < len && at + j < dd.length; j++) dd[at + j] += (Math.random() * 2 - 1) * amp * (1 - j / len);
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

/** A short burst of clicks from one neuron, starting at `at`. */
function burst(c: Ctx, dest: AudioNode, at: number, t1: number, level: number) {
  do {
    click(c, dest, at, level);
    at += rand(SOUND.BURST_GAP_MS[0], SOUND.BURST_GAP_MS[1]) / 1000;
  } while (at < t1 && Math.random() < 1 - 1 / SOUND.BURST_MEAN);
}

/** One neuron on its own: bursts at random moments, `rate` clicks a second on average, from `t0` to `t1`. */
function fire(c: Ctx, dest: AudioNode, t0: number, t1: number, rate: number, level: number) {
  const burstRate = rate / SOUND.BURST_MEAN;
  for (let t = t0 + expo(burstRate); t < t1; t += expo(burstRate)) burst(c, dest, t, t1, level);
}

/**
 * A line's crackle: a group of neurons, more of them and each firing faster the stronger |rg| is. Each has its
 * own band, place and bursting rhythm, and every so often several fire together in a volley, the way a group
 * does, so it never sounds like separate raindrops. A fainter layer of distant neurons sits in the reverb.
 * Brightness follows |rg| and its sign. With `route`, it all goes to one place (a 3D position) instead of
 * following the line's pan. `share` keeps that share of the neurons (each at its usual rate).
 */
function crackle(
  c: Ctx, out: AudioNode, when: number, durS: number, rg: number | null, endPan: number, level = 1, route?: AudioNode,
  share = 1,
) {
  const a = Math.min(1, Math.abs(rg ?? 0) / SOUND.CRACKLE_RG_FULL);
  const lerp = (lo: number, hi: number) => lo + (hi - lo) * a;
  const centre = (rg ?? 0) >= 0 ? lerp(SOUND.CLICK_POS_FREQ_LOW, SOUND.CLICK_POS_FREQ_HIGH) : lerp(SOUND.CLICK_NEG_FREQ_LOW, SOUND.CLICK_NEG_FREQ_HIGH);
  const t1 = when + durS;
  const n = Math.max(1, Math.round(lerp(SOUND.NEURONS_MIN, SOUND.NEURONS_MAX) * share));
  const rate = lerp(SOUND.NEURON_RATE_LOW, SOUND.NEURON_RATE_HIGH);
  const neurons: { bp: BiquadFilterNode; level: number; from: number }[] = [];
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
    const nv = { bp, level: SOUND.CLICK_LEVEL * level * rand(0.55, 1), from: when + rand(0, durS * 0.2) };
    neurons.push(nv);
    fire(c, bp, nv.from, t1, rate, nv.level);
  }
  // volleys: several neurons firing together
  const vRate = lerp(SOUND.VOLLEY_RATE_LOW, SOUND.VOLLEY_RATE_HIGH) * Math.min(1, share * 1.5);
  for (let t = when + expo(vRate); t < t1; t += expo(vRate))
    for (const nv of neurons)
      if (t >= nv.from && Math.random() < SOUND.VOLLEY_JOIN) burst(c, nv.bp, t + (Math.random() * SOUND.VOLLEY_SPREAD_MS) / 1000, t1, nv.level);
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
  fire(c, lp, when, t1, rate * n * SOUND.FAR_SHARE, SOUND.CLICK_LEVEL * level * SOUND.FAR_LEVEL);
}

/**
 * Step 3's haze: a looped texture of dense, tiny grains, band-passed and mostly in the reverb, so it reads as
 * grain in the air rather than a whoosh. It thickens as the network grows, then fades over `releaseS`, dulling
 * to `closeTo` Hz as it goes (or staying bright if that is null).
 */
function haze(c: Ctx, out: AudioNode, when: number, durS: number, level: number, band: number, releaseS: number, closeTo: number | null) {
  const src = c.createBufferSource();
  src.buffer = dust;
  src.loop = true;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = SOUND.HAZE_Q;
  bp.frequency.setValueAtTime(band, when);
  if (closeTo !== null) {
    bp.frequency.setValueAtTime(band, when + durS);
    bp.frequency.exponentialRampToValueAtTime(closeTo, when + durS + releaseS);
  }
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(level, when + durS * 0.8);
  g.gain.setValueAtTime(level, when + durS);
  g.gain.exponentialRampToValueAtTime(0.0001, when + durS + releaseS);
  const wet = c.createGain();
  wet.gain.value = SOUND.HAZE_WET;
  const dry = c.createGain();
  dry.gain.value = 1 - SOUND.HAZE_WET;
  src.connect(bp).connect(g);
  g.connect(wet).connect(reverbIn);
  g.connect(dry).connect(out);
  src.start(when, Math.random() * 2.9);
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

/** The opening: a group for its crackles, so a new game can fade an old opening out. */
export function opening(): Group | null {
  return group();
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
  // under it, a faint haze of grain that thickens with the network; a win lets it settle, a loss leaves it hanging
  const span = (s.done - s.network) / 1000;
  g.at(s.network, (c, out, when) =>
    s.won
      ? haze(c, out, when, span, SOUND.HAZE_LEVEL, SOUND.HAZE_BAND, SOUND.HAZE_SETTLE_MS / 1000, SOUND.HAZE_BAND / 4)
      : haze(c, out, when, span, SOUND.HAZE_LEVEL, SOUND.HAZE_BAND * SOUND.LOSS_PITCH, SOUND.LOSS_HANG_MS / 1000, null));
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
