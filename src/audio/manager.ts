import type { GameAudio } from '../app/controller';
import { Music } from './music';

const VOLUME = 0.5;
/** Exponential ramps cannot reach zero, so fade to something inaudible. */
const SILENCE = 0.001;

/** Synthesised sound effects and music, using the Web Audio API. */
export class AudioManager implements GameAudio {
  private context: AudioContext | null = null;
  private enabled = true;
  private readonly music = new Music();
  /** Resolves once the browser allows sound, which can be straight away. */
  readonly allowed: Promise<void>;

  constructor() {
    // Most browsers only allow audio once the user has interacted with the page, but some allow it
    // straight away. A mouse counts when pressed, and a finger when lifted. Phones can take audio
    // away again, for example during a call, so this keeps listening.
    for (const event of ['pointerdown', 'pointerup', 'keydown']) {
      document.addEventListener(event, () => void this.unlock());
    }
    this.allowed = this.unlock();
  }

  /** Sound effects. Turning them on makes one, to show that they work. */
  setEnabled(enabled: boolean) {
    const isTurnedOn = enabled && !this.enabled;
    this.enabled = enabled;
    if (isTurnedOn) this.playTurnedOn();
  }

  setMusicEnabled(enabled: boolean) {
    this.music.setEnabled(enabled);
  }

  /** Whether there is a game or a lesson, rather than a menu. */
  setPlaying(isPlaying: boolean) {
    this.music.setPlaying(isPlaying);
  }

  setPaused(isPaused: boolean) {
    this.music.setPaused(isPaused);
  }

  /** Call when the page goes out of sight or comes back. */
  setHidden(hidden: boolean) {
    this.music.setHidden(hidden);
  }

  playPlace() {
    this.playTone(440, 0.1);
  }

  playCapture() {
    this.playTone(660, 0.15);
  }

  playExplosion() {
    this.music.excite();
    this.playNoise(0.3, 0.2);
    this.playTone(110, 0.3, 'sawtooth');
  }

  playWin() {
    this.playTone(523, 0.15);
    this.playTone(659, 0.15, 'sine', 0.15);
    this.playTone(784, 0.3, 'sine', 0.3);
  }

  playEmote() {
    this.playTone(880, 0.08);
    this.playTone(1175, 0.1, 'sine', 0.07);
  }

  playPowerUp() {
    this.playTone(330, 0.12, 'triangle');
    this.playTone(494, 0.12, 'triangle', 0.07);
    this.playTone(740, 0.25, 'triangle', 0.14);
  }

  playShield() {
    this.playNoise(0.15, 0.25);
    this.playTone(1480, 0.25, 'triangle');
  }

  playCollect() {
    this.playTone(784, 0.1, 'triangle');
    this.playTone(1047, 0.2, 'triangle', 0.08);
  }

  /** Soft, because it follows every choice in the menus. */
  playClick() {
    this.playTone(1319, 0.04, 'triangle', 0, 0.1);
  }

  private playTurnedOn() {
    this.playTone(587, 0.1);
    this.playTone(880, 0.22, 'sine', 0.09);
  }

  private async unlock() {
    if (!this.context) {
      this.context = new AudioContext();
      this.music.start(this.context);
    }
    if (this.context.state !== 'running') await this.context.resume();
  }

  private playTone(
    frequency: number,
    duration: number,
    type: OscillatorType = 'sine',
    delay = 0,
    volume = 0.3,
  ) {
    if (!this.enabled || !this.context) return;
    const oscillator = this.context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    this.playSource(oscillator, volume, duration, delay);
  }

  private playNoise(duration: number, volume: number) {
    if (!this.enabled || !this.context) return;
    const { sampleRate } = this.context;
    const buffer = this.context.createBuffer(1, sampleRate * duration, sampleRate);
    buffer.getChannelData(0).forEach((_, i, data) => (data[i] = Math.random() * 2 - 1));

    const source = this.context.createBufferSource();
    source.buffer = buffer;
    this.playSource(source, volume, duration);
  }

  /** Plays a source that fades out over `duration` seconds. */
  private playSource(
    source: AudioScheduledSourceNode,
    volume: number,
    duration: number,
    delay = 0,
  ) {
    const context = this.context!;
    const start = context.currentTime + delay;
    const gain = context.createGain();
    gain.gain.setValueAtTime(volume * VOLUME, start);
    gain.gain.exponentialRampToValueAtTime(SILENCE, start + duration);
    source.connect(gain).connect(context.destination);
    source.start(start);
    source.stop(start + duration);
  }
}
