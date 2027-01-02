import { Composer, STEP_SECONDS } from './composer';
import { CALM, Energy, PLAYING } from './energy';
import { Instruments } from './instruments';

/** Quieter than the sound effects. */
const VOLUME = 0.3;
const PAUSED_VOLUME = 0.12;
/** In seconds, roughly. */
const FADE_SECONDS = 0.4;
/** Notes are planned ahead, because the page can be too busy to play them at the right moment. */
const PLAN_AHEAD_SECONDS = 0.4;
const PLAN_EVERY_MS = 100;

interface Output {
  context: AudioContext;
  volume: GainNode;
  instruments: Instruments;
}

/** Background music, made up as it goes along. */
export class Music {
  /** Null until the browser allows sound. */
  private output: Output | null = null;
  private readonly composer = new Composer();
  private readonly energy = new Energy();
  private timer: ReturnType<typeof setInterval> | null = null;
  private step = 0;
  private nextStepAt = 0;
  private isEnabled = true;
  private isHidden = false;
  private isPlaying = false;
  private isPaused = false;

  /** Call once, when the browser allows sound. */
  start(context: AudioContext) {
    const volume = new GainNode(context, { gain: 0 });
    volume.connect(context.destination);
    this.output = { context, volume, instruments: new Instruments(context, volume) };
    this.refresh();
  }

  setEnabled(enabled: boolean) {
    this.isEnabled = enabled;
    this.refresh();
  }

  /** The music stops while nobody is looking. */
  setHidden(hidden: boolean) {
    this.isHidden = hidden;
    this.refresh();
  }

  /** Whether there is a game or a lesson, rather than a menu. */
  setPlaying(isPlaying: boolean) {
    this.isPlaying = isPlaying;
    this.isPaused = false;
    this.refresh();
  }

  setPaused(isPaused: boolean) {
    if (isPaused === this.isPaused) return;
    this.isPaused = isPaused;
    this.refresh();
  }

  /** Call for every wave of explosions. */
  excite() {
    if (this.output) this.energy.excite(this.output.context.currentTime);
  }

  private refresh() {
    if (!this.output) return;
    const { context, volume } = this.output;
    const now = context.currentTime;
    this.energy.setLevel(this.isPlaying && !this.isPaused ? PLAYING : CALM, now);

    const isAudible = this.isEnabled && !this.isHidden;
    const target = this.isPaused ? PAUSED_VOLUME : VOLUME;
    volume.gain.cancelScheduledValues(now);
    volume.gain.setTargetAtTime(isAudible ? target : 0, now, FADE_SECONDS / 3);
    if (isAudible) {
      this.timer ??= setInterval(() => this.plan(), PLAN_EVERY_MS);
    } else if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private plan() {
    const { context, instruments } = this.output!;
    const now = context.currentTime;
    // After a break, or when the page was too busy, carry on from here instead of catching up.
    if (this.nextStepAt < now) this.nextStepAt = now + 0.05;
    while (this.nextStepAt < now + PLAN_AHEAD_SECONDS) {
      const energy = this.energy.at(this.nextStepAt);
      instruments.setBrightness(energy, this.nextStepAt);
      for (const note of this.composer.compose(this.step, energy)) {
        instruments.play(note, this.nextStepAt);
      }
      this.step++;
      this.nextStepAt += STEP_SECONDS;
    }
  }
}
