interface Tween {
  elapsed: number;
  duration: number;
  update: (progress: number) => void;
  resolve: () => void;
}

/** Runs timed animations from the render loop. Times are in seconds. */
export class Animator {
  private tweens: Tween[] = [];

  /** Calls `update` with progress from 0 to 1, then resolves. */
  run(duration: number, update: (progress: number) => void): Promise<void> {
    update(0);
    return new Promise((resolve) => this.tweens.push({ elapsed: 0, duration, update, resolve }));
  }

  tick(dt: number) {
    const running = this.tweens;
    this.tweens = [];
    for (const tween of running) {
      tween.elapsed += dt;
      const progress = Math.min(1, tween.elapsed / tween.duration);
      tween.update(progress);
      if (progress < 1) this.tweens.push(tween);
      else tween.resolve();
    }
  }

  /** Stops everything where it is and releases anyone waiting. */
  cancelAll() {
    const cancelled = this.tweens;
    this.tweens = [];
    cancelled.forEach((tween) => tween.resolve());
  }
}
