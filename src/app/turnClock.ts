/** Counts down one turn at a time. */
export class TurnClock {
  private deadline: number | null = null;
  private msLeftWhenPaused: number | null = null;
  private paused = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly onTimeUp: () => void) {}

  /** When the turn ends, or null if it has no limit or the clock is paused. */
  get endsAt(): number | null {
    return this.deadline;
  }

  /** How long is left, paused or not, or null if there is no limit. */
  get msLeft(): number | null {
    return this.deadline === null ? this.msLeftWhenPaused : this.deadline - Date.now();
  }

  /** Replaces the previous turn, if any. Null means the new turn has no limit. */
  start(endsAt: number | null) {
    this.stop();
    if (endsAt === null) return;
    const msLeft = endsAt - Date.now();
    if (this.paused) {
      this.msLeftWhenPaused = msLeft;
    } else {
      this.deadline = endsAt;
      this.timer = setTimeout(this.onTimeUp, msLeft);
    }
  }

  stop() {
    clearTimeout(this.timer);
    this.deadline = null;
    this.msLeftWhenPaused = null;
  }

  setPaused(paused: boolean) {
    if (paused === this.paused) return;
    const { msLeft } = this;
    this.paused = paused;
    this.start(msLeft === null ? null : Date.now() + msLeft);
  }
}
