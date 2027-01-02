import { prefersReducedMotion } from '../reducedMotion';
import { MOVE_MS } from './motion';

const TICK_MS = 200;
const SWEEP_TICK_MS = 30;

/** Keeps a display of the time left up to date. */
export class Countdown {
  private endsAt: number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private shownMs: number | null = null;

  /** `sweeps` is whether it runs quickly to a new time, rather than jumping there. */
  constructor(
    private readonly show: (msLeft: number) => void,
    private readonly sweeps = false,
  ) {}

  /** Null stops it. */
  set(endsAt: number | null) {
    if (endsAt === this.endsAt) return;
    this.endsAt = endsAt;
    clearTimeout(this.timer);
    if (endsAt === null) return;

    const startedAt = Date.now();
    const from = this.sweeps && !prefersReducedMotion() ? this.shownMs : null;
    const update = () => {
      const now = Date.now();
      const msLeft = Math.max(0, endsAt - now);
      const part = from === null ? 1 : Math.min(1, (now - startedAt) / MOVE_MS);
      this.shownMs = part === 1 ? msLeft : from! + (msLeft - from!) * part;
      this.show(this.shownMs);
      if (part < 1) this.timer = setTimeout(update, SWEEP_TICK_MS);
      else if (msLeft > 0) this.timer = setTimeout(update, TICK_MS);
    };
    update();
  }
}
