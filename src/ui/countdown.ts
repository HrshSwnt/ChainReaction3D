const TICK_MS = 200;

/** Keeps a display of the time left up to date. */
export class Countdown {
  private endsAt: number | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly show: (msLeft: number) => void) {}

  /** Null stops it. */
  set(endsAt: number | null) {
    if (endsAt === this.endsAt) return;
    this.endsAt = endsAt;
    clearInterval(this.timer);
    if (endsAt === null) return;

    const update = () => {
      const msLeft = Math.max(0, endsAt - Date.now());
      this.show(msLeft);
      if (msLeft === 0) clearInterval(this.timer);
    };
    this.timer = setInterval(update, TICK_MS);
    update();
  }
}
