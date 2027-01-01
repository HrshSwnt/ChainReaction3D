/** A reliable, ordered link to one other player. */
export interface Connection {
  onMessage: ((message: unknown) => void) | null;
  /** Called at most once, and not after close() is called on this side. */
  onClose: (() => void) | null;
  send(message: unknown): void;
  close(): void;
}

/** How players find and reach each other. */
export interface Transport {
  /**
   * Starts accepting players. Rejects with a RoomError, 'code-taken' if the code is in
   * use. Only one device can hold a code at a time. `onLost` is called if this one was
   * out of reach for so long that another has taken it.
   */
  host(
    code: string,
    onConnection: (connection: Connection) => void,
    onLost: () => void,
  ): Promise<{ close(): void }>;
  /** Connects to a host. Rejects with a RoomError, 'not-found' if there is none. */
  join(code: string): Promise<Connection>;
}

export type RoomErrorReason =
  | 'code-taken'
  | 'not-found'
  | 'unreachable'
  | 'full'
  | 'started'
  | 'version'
  | 'replaced'
  | 'lost';

export class RoomError extends Error {
  constructor(readonly reason: RoomErrorReason) {
    super(`Room error: ${reason}`);
  }
}

const PING = 'ping';
export const PING_MS = 3000;
/** Silent intervals tolerated before the other side is presumed gone. */
export const MAX_MISSED = 4;

/**
 * Adds regular pings, because a dropped network or a closed laptop can otherwise
 * go unnoticed for a long time. Both sides must use this.
 */
export function keepAlive(inner: Connection): Connection {
  let missed = 0;
  const stop = () => {
    clearInterval(timer);
    inner.onMessage = null;
    inner.onClose = null;
  };
  const outer: Connection = {
    onMessage: null,
    onClose: null,
    send: (message) => inner.send(message),
    close: () => {
      stop();
      inner.close();
    },
  };
  // Counting intervals rather than elapsed time means a device waking from
  // sleep gets a chance to hear from the other side before giving up on it.
  const timer = setInterval(() => {
    if (++missed > MAX_MISSED) {
      outer.close();
      outer.onClose?.();
    } else {
      inner.send(PING);
    }
  }, PING_MS);
  inner.onMessage = (message) => {
    missed = 0;
    if (message !== PING) outer.onMessage?.(message);
  };
  inner.onClose = () => {
    stop();
    outer.onClose?.();
  };
  return outer;
}
