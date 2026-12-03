/**
 * A warm, generative lofi station with sampled piano and nylon guitar.
 *
 * Instrument and rain samples are bundled with the app; the synth and rhythm
 * are generated locally. The provider owns this engine above the router.
 */
import { SampleLoader, Sampler, Scheduler } from 'smplr';
// CC0 "Rain on Window Loop" by alxl, bundled from OpenGameArt.
import rainLoop from '../../assets/radio/rain_on_window_loop.mp3?url';
import guitarA3 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringLowE_Vel01Finger_A3_01.ogg?url';
import guitarAs3 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringLowE_Vel01Finger_As3_01.ogg?url';
import guitarB3 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringLowE_Vel01Finger_B3_01.ogg?url';
import guitarC3 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringLowE_Vel01Finger_C3_01.ogg?url';
import guitarC4 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringA_Vel01Finger_C4_01.ogg?url';
import guitarD3 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringLowE_Vel01Finger_D3_01.ogg?url';
import guitarD4 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringA_Vel01Finger_D4_01.ogg?url';
import guitarDs3 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringLowE_Vel01Finger_Ds3_01.ogg?url';
import guitarDs4 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringA_Vel01Finger_Ds4_01.ogg?url';
import guitarE3 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringLowE_Vel01Finger_E3_01.ogg?url';
import guitarE4 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringD_Vel01Finger_E4_01.ogg?url';
import guitarF3 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringLowE_Vel01Finger_F3_01.ogg?url';
import guitarF4 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringD_Vel01Finger_F4_01.ogg?url';
import guitarG3 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringLowE_Vel01Finger_G3_01.ogg?url';
import guitarG4 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringD_Vel01Finger_G4_01.ogg?url';
import guitarGs3 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringLowE_Vel01Finger_Gs3_01.ogg?url';
import guitarA4 from '../../assets/radio/meta-nylon-guitar/INSGuitarNylon_StringG_Vel01Finger_A4_01.ogg?url';
import pianoA4 from '../../assets/radio/meta-piano/INSPiano_Vel02_A4_01.ogg?url';
import pianoC5 from '../../assets/radio/meta-piano/INSPiano_Vel02_C5_01.ogg?url';
import pianoD5 from '../../assets/radio/meta-piano/INSPiano_Vel02_D5_01.ogg?url';
import pianoE4 from '../../assets/radio/meta-piano/INSPiano_Vel02_E4_01.ogg?url';
import pianoE5 from '../../assets/radio/meta-piano/INSPiano_Vel02_E5_01.ogg?url';
import pianoG4 from '../../assets/radio/meta-piano/INSPiano_Vel02_G4_01.ogg?url';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function midiToNoteName(midi: number): string {
  const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return `${noteNames[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

type Chord = { root: number; notes: number[] };
type SampleMap = Record<string, string>;

const PIANO_SAMPLES: SampleMap = {
  E4: pianoE4,
  G4: pianoG4,
  A4: pianoA4,
  C5: pianoC5,
  D5: pianoD5,
  E5: pianoE5,
};

const GUITAR_SAMPLES: SampleMap = {
  C3: guitarC3,
  D3: guitarD3,
  'D#3': guitarDs3,
  E3: guitarE3,
  F3: guitarF3,
  G3: guitarG3,
  'G#3': guitarGs3,
  A3: guitarA3,
  'A#3': guitarAs3,
  B3: guitarB3,
  C4: guitarC4,
  D4: guitarD4,
  'D#4': guitarDs4,
  E4: guitarE4,
  F4: guitarF4,
  G4: guitarG4,
  A4: guitarA4,
};

type EngineConfig = {
  bpm: number;
  swing: number;
  progressions: Chord[][];
  melodyPool: number[];
  pianoSteps: number[];
  brushVelocity: number;
  brushHz: number;
  percussionLevel: number;
  kickSteps: number[];
  brushSteps: number[];
  ghostBrushSteps: number[];
  guitarSteps: number[];
  bassAccentSteps: number[];
  chordStabSteps: number[];
  chordAttack: number;
  chordToneHz: number;
  tapeDrift: number;
  filterHz: number;
  reverbWet: number;
  delayFeedback: number;
  delayToneHz: number;
};

// Curated warm Neo-Soul / lofi progressions in a low-mid register.
const GENTLE_PROGRESSIONS: Chord[][] = [
  [
    { root: 41, notes: [53, 57, 60, 64, 67] }, // Fmaj9
    { root: 40, notes: [52, 55, 59, 62, 67] }, // Em7
    { root: 38, notes: [50, 53, 57, 60, 64] }, // Dm9
    { root: 36, notes: [48, 52, 55, 59, 62] }, // Cmaj9
  ],
  [
    { root: 45, notes: [52, 57, 60, 64, 67] }, // Am9
    { root: 38, notes: [50, 53, 57, 60, 64] }, // Dm9
    { root: 43, notes: [50, 53, 59, 64, 69] }, // G13
    { root: 36, notes: [48, 52, 55, 59, 62] }, // Cmaj9
  ],
  [
    { root: 39, notes: [51, 55, 58, 62, 65] }, // Ebmaj9
    { root: 36, notes: [48, 51, 55, 58, 65] }, // Cm11
    { root: 44, notes: [51, 56, 60, 63, 67] }, // Abmaj9
    { root: 46, notes: [50, 56, 60, 65, 67] }, // Bb13
  ],
];

// A slow, guitar-led pocket with felt piano, a restrained pad, and rain.
const GENTLE_CONFIG: EngineConfig = {
  bpm: 64,
  swing: 0.2,
  progressions: GENTLE_PROGRESSIONS,
  melodyPool: [64, 67, 69, 72, 74, 76],
  pianoSteps: [4, 12],
  brushVelocity: 0.55,
  brushHz: 720,
  percussionLevel: 0.7,
  kickSteps: [0, 10],
  brushSteps: [4, 12],
  ghostBrushSteps: [2, 6, 8, 14],
  guitarSteps: [2, 6, 10, 14],
  bassAccentSteps: [10],
  chordStabSteps: [],
  chordAttack: 0.6,
  chordToneHz: 1400,
  tapeDrift: 0.0035,
  filterHz: 7200,
  reverbWet: 0.32,
  delayFeedback: 0.2,
  delayToneHz: 1900,
};

const MASTER_PEAK = 0.24;
const MIN_GAIN = 0.0001;
const FADE_IN_SECONDS = 1.5;
const FADE_OUT_SECONDS = 1.2;
const VOLUME_RAMP_SECONDS = 0.12;
const SCHEDULER_INTERVAL_MS = 40;
const SCHEDULER_LOOKAHEAD_SECONDS = 0.35;

export class GentleLofiEngine {
  ctx!: AudioContext;
  masterGain!: GainNode;
  masterFilter!: BiquadFilterNode;
  compressor!: DynamicsCompressorNode;
  reverb!: ConvolverNode;
  reverbWet!: GainNode;
  delayL!: DelayNode;
  delayR!: DelayNode;
  delayFeedback!: GainNode;
  delayTone!: BiquadFilterNode;
  instrumentBus!: GainNode;
  analyser: AnalyserNode | null = null;

  private isInitialized = false;
  private isPlaying = false;
  private volume: number;
  private step = 0;
  private nextNoteTime = 0;
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private progressionIndex = 0;
  private barCounter = 0;
  private ambienceSource: AudioBufferSourceNode | null = null;
  private rainBuffer: AudioBuffer | null = null;
  private sampleLoadPromise: Promise<void> | null = null;
  private sampleScheduler: ReturnType<typeof Scheduler> | null = null;
  private sampleBus!: GainNode;
  private pianoSampler: ReturnType<typeof Sampler> | null = null;
  private guitarSamplerLeft: ReturnType<typeof Sampler> | null = null;
  private guitarSamplerRight: ReturnType<typeof Sampler> | null = null;

  constructor(volume: number) {
    this.volume = clampVolume(volume);
  }

  private targetGain(): number {
    return Math.max(MIN_GAIN, MASTER_PEAK * this.volume);
  }

  private init(): void {
    if (this.isInitialized) return;

    const AudioCtx: typeof AudioContext =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext!;
    this.ctx = new AudioCtx();

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = MIN_GAIN;

    this.masterFilter = this.ctx.createBiquadFilter();
    this.masterFilter.type = 'lowpass';
    this.masterFilter.frequency.value = GENTLE_CONFIG.filterHz;
    this.masterFilter.Q.value = 0.5;

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -18;
    this.compressor.knee.value = 24;
    this.compressor.ratio.value = 3;
    this.compressor.attack.value = 0.025;
    this.compressor.release.value = 0.35;

    this.reverb = this.ctx.createConvolver();
    this.reverb.buffer = this.createDarkReverbImpulse(3.4, 3.2);
    this.reverbWet = this.ctx.createGain();
    this.reverbWet.gain.value = GENTLE_CONFIG.reverbWet;

    this.delayL = this.ctx.createDelay(1.5);
    this.delayR = this.ctx.createDelay(1.5);
    this.delayL.delayTime.value = 0.43;
    this.delayR.delayTime.value = 0.65;
    this.delayFeedback = this.ctx.createGain();
    this.delayFeedback.gain.value = GENTLE_CONFIG.delayFeedback;
    this.delayTone = this.ctx.createBiquadFilter();
    this.delayTone.type = 'lowpass';
    this.delayTone.frequency.value = GENTLE_CONFIG.delayToneHz;

    const merger = this.ctx.createChannelMerger(2);
    this.delayL.connect(this.delayTone);
    this.delayTone.connect(this.delayR);
    this.delayR.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayL);
    this.delayL.connect(merger, 0, 0);
    this.delayR.connect(merger, 0, 1);
    merger.connect(this.reverb);
    merger.connect(this.masterFilter);

    this.instrumentBus = this.ctx.createGain();
    this.instrumentBus.gain.value = 0.48;
    this.instrumentBus.connect(this.masterFilter);
    this.instrumentBus.connect(this.reverb);
    this.sampleBus = this.ctx.createGain();
    this.sampleBus.gain.value = 1.8;
    this.sampleBus.connect(this.masterFilter);
    this.sampleBus.connect(this.reverb);
    this.reverb.connect(this.reverbWet);
    this.reverbWet.connect(this.masterFilter);

    this.masterFilter.connect(this.compressor);
    this.compressor.connect(this.masterGain);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.minDecibels = -85;
    this.analyser.maxDecibels = -22;
    this.analyser.smoothingTimeConstant = 0.78;
    this.masterGain.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);

    this.isInitialized = true;
  }

  private createDarkReverbImpulse(duration: number, decay: number): AudioBuffer {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * duration);
    const buffer = this.ctx.createBuffer(2, length, rate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        last = 0.78 * last + 0.22 * white;
        data[i] = last * Math.pow(1 - i / length, decay);
      }
    }

    return buffer;
  }

  private async loadRainLoop(): Promise<AudioBuffer> {
    if (this.rainBuffer) return this.rainBuffer;
    const response = await fetch(rainLoop);
    if (!response.ok) {
      throw new Error(`Could not load the bundled radio rain loop (${response.status}).`);
    }
    this.rainBuffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
    return this.rainBuffer;
  }

  /** Play the licensed rain recording quietly beneath the instruments. */
  private startRainLoop(): void {
    if (!this.rainBuffer || this.ambienceSource) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.rainBuffer;
    src.loop = true;
    const bedGain = this.ctx.createGain();
    bedGain.gain.value = 0.075;
    src.connect(bedGain);
    bedGain.connect(this.masterFilter);
    src.start();
    this.ambienceSource = src;
  }

  private loadInstrumentSamples(): Promise<void> {
    if (this.sampleLoadPromise) return this.sampleLoadPromise;

    const loader = SampleLoader(this.ctx);
    const scheduler = Scheduler(this.ctx, {
      lookaheadMs: SCHEDULER_LOOKAHEAD_SECONDS * 1000,
      intervalMs: SCHEDULER_INTERVAL_MS,
    });
    this.sampleScheduler = scheduler;
    const shared = {
      loader,
      scheduler,
      destination: this.sampleBus,
      volume: 127,
      maxVoices: 16,
      decayTime: 1.3,
      lpfCutoffHz: 8500,
    };
    this.pianoSampler = Sampler(this.ctx, { ...shared, buffers: PIANO_SAMPLES });
    this.guitarSamplerLeft = Sampler(this.ctx, {
      ...shared,
      buffers: GUITAR_SAMPLES,
      pan: -0.16,
      volumeToGain: (volume) => Math.min(1.8, volume / 70),
    });
    this.guitarSamplerRight = Sampler(this.ctx, {
      ...shared,
      buffers: GUITAR_SAMPLES,
      pan: 0.16,
      volumeToGain: (volume) => Math.min(1.8, volume / 70),
    });

    this.sampleLoadPromise = Promise.all([
      this.pianoSampler.ready,
      this.guitarSamplerLeft.ready,
      this.guitarSamplerRight.ready,
      this.loadRainLoop(),
    ]).then(() => undefined).catch((error: unknown) => {
      this.pianoSampler?.dispose();
      this.guitarSamplerLeft?.dispose();
      this.guitarSamplerRight?.dispose();
      this.sampleScheduler?.stop();
      this.sampleScheduler = null;
      this.pianoSampler = null;
      this.guitarSamplerLeft = null;
      this.guitarSamplerRight = null;
      this.sampleLoadPromise = null;
      throw error;
    });

    return this.sampleLoadPromise;
  }

  /** Gentle tape pitch drift. */
  private getTapeDrift(time: number): number {
    const wow = Math.sin(time * Math.PI * 2 * 0.42) * GENTLE_CONFIG.tapeDrift;
    const flutter = Math.sin(time * Math.PI * 2 * 3.1) * GENTLE_CONFIG.tapeDrift * 0.23;
    return 1 + wow + flutter;
  }

  /** Warm, restrained synth pad, or a short chord stab. */
  private playChord(
    notes: number[],
    time: number,
    duration: number,
    levelScale = 1,
    attack = GENTLE_CONFIG.chordAttack,
  ): void {
    const drift = this.getTapeDrift(time);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.7;
    filter.frequency.setValueAtTime(GENTLE_CONFIG.chordToneHz, time);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(320, GENTLE_CONFIG.chordToneHz * 0.55),
      time + duration * 0.85,
    );

    const env = this.ctx.createGain();
    const level = (0.04 * levelScale) / Math.sqrt(notes.length);
    const attackEnd = time + Math.max(0.02, attack);
    const sustainAt = time + Math.max(attack + 0.05, duration * 0.55);
    const releaseAt = Math.max(sustainAt + 0.05, time + duration);
    const tail = attack > 0.1 ? 1.4 : 0.35;
    env.gain.setValueAtTime(MIN_GAIN, time);
    env.gain.linearRampToValueAtTime(level, attackEnd);
    env.gain.setValueAtTime(level * 0.85, sustainAt);
    env.gain.exponentialRampToValueAtTime(MIN_GAIN, releaseAt + tail);

    filter.connect(env);
    env.connect(this.instrumentBus);

    notes.forEach((midi, i) => {
      const t = time + i * 0.025;
      const freq = midiToFreq(midi) * drift;

      const osc1 = this.ctx.createOscillator();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(freq, t);
      osc1.detune.value = -4;

      const osc2 = this.ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq, t);
      osc2.detune.value = 4;

      osc1.connect(filter);
      osc2.connect(filter);

      const end = releaseAt + tail + 0.1;
      osc1.start(t);
      osc2.start(t);
      osc1.stop(end);
      osc2.stop(end);
    });
  }

  /** Soft, round sine sub bass. */
  private playBass(midi: number, time: number, duration: number): void {
    const freq = midiToFreq(midi) * this.getTapeDrift(time);

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 210;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(MIN_GAIN, time);
    env.gain.linearRampToValueAtTime(0.12, time + 0.14);
    env.gain.setValueAtTime(0.1, time + duration * 0.7);
    env.gain.exponentialRampToValueAtTime(MIN_GAIN, time + duration + 0.4);

    osc.connect(lp);
    lp.connect(env);
    env.connect(this.instrumentBus);

    osc.start(time);
    osc.stop(time + duration + 0.5);
  }

  /** A real, softly struck upright piano note. */
  private playFeltPianoNote(midi: number, time: number, duration: number, velocity = 0.6): void {
    if (!this.pianoSampler) throw new Error('The radio piano is not ready.');
    this.pianoSampler.start({
      note: midiToNoteName(midi),
      time,
      duration,
      velocity: Math.round(velocity * 127),
      detune: 1200 * Math.log2(this.getTapeDrift(time)),
    });
  }

  /** Fingerpicked nylon guitar sampled from a real instrument. */
  private playGuitarNote(midi: number, time: number, velocity: number, pan: number): void {
    const sampler = pan < 0 ? this.guitarSamplerLeft : this.guitarSamplerRight;
    if (!sampler) throw new Error('The radio guitar is not ready.');
    sampler.start({
      note: midiToNoteName(midi),
      time,
      duration: 0.9,
      velocity: Math.round(velocity * 127),
      detune: 1200 * Math.log2(this.getTapeDrift(time)),
    });
  }

  /** Ultra-soft, muted heartbeat-like kick (zero click). */
  private playSoftKick(time: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(88, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.14);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 140;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(MIN_GAIN, time);
    env.gain.linearRampToValueAtTime(0.16 * GENTLE_CONFIG.percussionLevel, time + 0.018);
    env.gain.exponentialRampToValueAtTime(MIN_GAIN, time + 0.36);

    osc.connect(lp);
    lp.connect(env);
    env.connect(this.instrumentBus);

    osc.start(time);
    osc.stop(time + 0.38);
  }

  /** Whisper-quiet brushed rim / shaker pulse. */
  private playSoftBrush(time: number, velocity = 0.5): void {
    const dur = 0.14;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);

    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = GENTLE_CONFIG.brushHz;
    bp.Q.value = 1.2;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(MIN_GAIN, time);
    env.gain.linearRampToValueAtTime(0.04 * velocity * GENTLE_CONFIG.percussionLevel, time + 0.015);
    env.gain.exponentialRampToValueAtTime(MIN_GAIN, time + dur);

    src.connect(bp);
    bp.connect(env);
    env.connect(this.instrumentBus);
    src.start(time);
  }

  private scheduleStep(stepIdx: number, baseTime: number): void {
    const config = GENTLE_CONFIG;
    const sixteenth = 60 / config.bpm / 4;
    const swingOffset = stepIdx % 2 === 1 ? config.swing * sixteenth : 0;
    const t = baseTime + swingOffset;

    const barInProg = Math.floor(stepIdx / 16) % 4;
    const stepInBar = stepIdx % 16;

    if (stepIdx === 0 && this.barCounter > 0 && this.barCounter % 8 === 0) {
      this.progressionIndex = (this.progressionIndex + 1) % config.progressions.length;
    }
    if (stepInBar === 0) {
      this.barCounter++;
    }

    const chord = config.progressions[this.progressionIndex % config.progressions.length][barInProg];

    if (stepInBar === 0) {
      this.playChord(chord.notes, t, sixteenth * 15);
      this.playBass(chord.root, t, sixteenth * 11);
    }

    if (config.guitarSteps.includes(stepInBar)) {
      const chordTone = chord.notes[(Math.floor(stepInBar / 4) + barInProg) % chord.notes.length];
      const pan = stepInBar < 8 ? -0.16 : 0.16;
      this.playGuitarNote(chordTone, t, 0.72 + Math.random() * 0.24, pan);
    }

    if (config.kickSteps.includes(stepInBar)) {
      this.playSoftKick(t);
    }

    if (config.bassAccentSteps.includes(stepInBar) && Math.random() > 0.35) {
      this.playBass(chord.root + 7, t, sixteenth * 5);
    }

    if (config.chordStabSteps.includes(stepInBar)) {
      this.playChord(chord.notes, t, sixteenth * 2, 0.55);
    }

    if (config.brushSteps.includes(stepInBar)) {
      this.playSoftBrush(t, config.brushVelocity);
    } else if (config.ghostBrushSteps.includes(stepInBar) && Math.random() > 0.45) {
      this.playSoftBrush(t, config.brushVelocity * 0.3);
    }

    if (config.pianoSteps.includes(stepInBar)) {
      const poolIndex = (barInProg + Math.floor(stepInBar / 8)) % config.melodyPool.length;
      this.playFeltPianoNote(config.melodyPool[poolIndex], t, sixteenth * 6, 0.82);
    }
  }

  private scheduler(): void {
    const sixteenth = 60 / GENTLE_CONFIG.bpm / 4;
    while (this.nextNoteTime < this.ctx.currentTime + SCHEDULER_LOOKAHEAD_SECONDS) {
      this.scheduleStep(this.step, this.nextNoteTime);
      this.nextNoteTime += sixteenth;
      this.step = (this.step + 1) % 64;
    }
  }

  private rampGain(target: number, seconds: number, now: number): void {
    const gain = this.masterGain.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(Math.max(gain.value, MIN_GAIN), now);
    gain.linearRampToValueAtTime(Math.max(target, MIN_GAIN), now + seconds);
  }

  /** Update the listener-facing volume. Safe to call at any time. */
  setVolume(value: number): void {
    this.volume = clampVolume(value);
    if (!this.isInitialized || !this.isPlaying) return;
    this.rampGain(this.targetGain(), VOLUME_RAMP_SECONDS, this.ctx.currentTime);
  }

  async toggle(): Promise<boolean> {
    if (!this.isInitialized) {
      this.init();
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    if (!this.isPlaying) {
      await this.loadInstrumentSamples();
    }

    const now = this.ctx.currentTime;

    if (!this.isPlaying) {
      this.startRainLoop();
      this.isPlaying = true;
      this.rampGain(this.targetGain(), FADE_IN_SECONDS, now);

      this.nextNoteTime = now + 0.08;
      this.scheduler();
      this.schedulerTimer = setInterval(() => this.scheduler(), SCHEDULER_INTERVAL_MS);
    } else {
      this.isPlaying = false;
      this.rampGain(MIN_GAIN, FADE_OUT_SECONDS, now);

      if (this.schedulerTimer) {
        clearInterval(this.schedulerTimer);
        this.schedulerTimer = null;
      }
    }

    return this.isPlaying;
  }

  dispose(): void {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.isPlaying = false;

    if (!this.isInitialized) return;

    this.pianoSampler?.dispose();
    this.guitarSamplerLeft?.dispose();
    this.guitarSamplerRight?.dispose();
    this.sampleScheduler?.stop();
    try {
      this.ambienceSource?.stop();
    } catch {
      // The source may already have stopped.
    }
    void this.ctx.close().catch(() => undefined);
  }
}
