/** In menus and during pauses. */
export const CALM = 0;
export const PLAYING = 0.25;
/** How much of what is left to the top one wave of explosions adds. */
const WAVE_BOOST = 0.12;
/** In seconds. Long enough for a chain reaction to be heard in the music after it ends. */
const HALF_LIFE = 5;

/**
 * How lively the music is, from 0 to 1. Chain reactions raise it, the more the longer they get, and
 * then it goes back to its level for the menus or the game. Times are in seconds.
 */
export class Energy {
  private value = CALM;
  private level = CALM;
  private changedAt = 0;

  at(time: number): number {
    const passed = Math.max(0, time - this.changedAt);
    return this.level + (this.value - this.level) * 0.5 ** (passed / HALF_LIFE);
  }

  setLevel(level: number, time: number) {
    this.keep(this.at(time), time);
    this.level = level;
  }

  /** Call for every wave of explosions. */
  excite(time: number) {
    const value = this.at(time);
    this.keep(value + (1 - value) * WAVE_BOOST, time);
  }

  private keep(value: number, time: number) {
    this.value = value;
    this.changedAt = time;
  }
}
