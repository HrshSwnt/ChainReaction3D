/** Holds back anyone who reaches it while it is closed. */
export class Gate {
  private waiting: (() => void)[] = [];
  private closed = false;

  setClosed(closed: boolean) {
    this.closed = closed;
    if (closed) return;
    this.waiting.forEach((pass) => pass());
    this.waiting = [];
  }

  async pass(): Promise<void> {
    // It may have closed again by the time this continues.
    while (this.closed) await new Promise<void>((resolve) => this.waiting.push(resolve));
  }
}
