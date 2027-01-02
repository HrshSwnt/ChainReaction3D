import { STEP_SECONDS } from './composer';
import type { Note } from './composer';

/** Exponential ramps cannot reach zero, so fade to something inaudible. */
const SILENCE = 0.001;
/** Of the filter, in Hz. The music sounds further away when it is calm. */
const DULL_CUTOFF = 1100;
const BRIGHT_CUTOFF = 6000;

/** Plays notes with the Web Audio API. */
export class Instruments {
  /** Takes the edge off everything except the drums. */
  private readonly filter: BiquadFilterNode;
  /** Repeats the melody, quieter each time. */
  private readonly echo: DelayNode;
  private readonly noise: AudioBuffer;

  constructor(
    private readonly context: BaseAudioContext,
    private readonly output: AudioNode,
  ) {
    this.filter = new BiquadFilterNode(context, { frequency: DULL_CUTOFF });
    this.filter.connect(output);
    this.echo = new DelayNode(context, { delayTime: 3 * STEP_SECONDS });
    const feedback = new GainNode(context, { gain: 0.35 });
    this.echo.connect(feedback).connect(this.echo);
    feedback.connect(this.filter);

    const length = Math.ceil(0.05 * context.sampleRate);
    this.noise = context.createBuffer(1, length, context.sampleRate);
    this.noise.getChannelData(0).forEach((_, i, data) => (data[i] = Math.random() * 2 - 1));
  }

  /** From 0 to 1. */
  setBrightness(brightness: number, time: number) {
    const cutoff = DULL_CUTOFF * (BRIGHT_CUTOFF / DULL_CUTOFF) ** brightness;
    this.filter.frequency.setTargetAtTime(cutoff, time, 0.3);
  }

  play(note: Note, time: number) {
    const frequency = 440 * 2 ** ((note.pitch - 69) / 12);
    const duration = note.steps * STEP_SECONDS;
    switch (note.voice) {
      case 'pad':
        return this.playPad(frequency, time, duration, note.volume * 0.16);
      case 'bass':
        return this.playBass(frequency, time, duration, note.volume * 0.5);
      case 'pluck':
        return this.playPluck(frequency, time, note.volume * 0.4);
      case 'kick':
        return this.playKick(time, note.volume * 0.7);
      case 'hat':
        return this.playHat(time, note.volume * 0.15);
    }
  }

  /** Swells, and overlaps with the next chord. Two notes slightly out of tune sound fuller. */
  private playPad(frequency: number, time: number, duration: number, volume: number) {
    const end = time + duration * 1.4;
    const gain = new GainNode(this.context, { gain: 0 });
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(volume, time + duration * 0.4);
    gain.gain.setValueAtTime(volume, time + duration * 0.8);
    gain.gain.linearRampToValueAtTime(0, end);
    gain.connect(this.filter);
    for (const detune of [-6, 6]) this.playTone('triangle', frequency, time, end, gain, detune);
  }

  private playBass(frequency: number, time: number, duration: number, volume: number) {
    const gain = this.createDecay(time, duration, volume, 0.02);
    gain.connect(this.filter);
    this.playTone('triangle', frequency, time, time + duration, gain);
  }

  private playPluck(frequency: number, time: number, volume: number) {
    const gain = this.createDecay(time, 0.7, volume, 0.005);
    gain.connect(this.filter);
    gain.connect(this.echo);
    this.playTone('triangle', frequency, time, time + 0.7, gain);
  }

  private playKick(time: number, volume: number) {
    const gain = this.createDecay(time, 0.2, volume, 0.003);
    gain.connect(this.output);
    const tone = this.playTone('sine', 130, time, time + 0.2, gain);
    tone.frequency.setValueAtTime(130, time);
    tone.frequency.exponentialRampToValueAtTime(45, time + 0.1);
  }

  private playHat(time: number, volume: number) {
    const source = new AudioBufferSourceNode(this.context, { buffer: this.noise });
    const highs = new BiquadFilterNode(this.context, { type: 'highpass', frequency: 7000 });
    source.connect(highs).connect(this.createDecay(time, 0.05, volume, 0.001)).connect(this.output);
    source.start(time);
  }

  private playTone(
    type: OscillatorType,
    frequency: number,
    start: number,
    end: number,
    output: AudioNode,
    detune = 0,
  ): OscillatorNode {
    const tone = new OscillatorNode(this.context, { type, frequency, detune });
    tone.connect(output);
    tone.start(start);
    tone.stop(end);
    return tone;
  }

  private createDecay(time: number, duration: number, volume: number, attack: number): GainNode {
    const gain = new GainNode(this.context, { gain: 0 });
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(volume, time + attack);
    gain.gain.exponentialRampToValueAtTime(SILENCE, time + duration);
    return gain;
  }
}
