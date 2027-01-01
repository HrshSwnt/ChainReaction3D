import { RoomError } from './connection';
import type { Connection, Transport } from './connection';

const LATENCY_MS = 20;

class MemoryConnection implements Connection {
  onMessage: ((message: unknown) => void) | null = null;
  onClose: (() => void) | null = null;
  peer!: MemoryConnection;
  isOpen = true;
  /** When true, messages vanish and neither side is told, like a dead network. */
  isCut = false;

  send(message: unknown) {
    const copy: unknown = JSON.parse(JSON.stringify(message));
    setTimeout(() => {
      if (!this.isCut && this.peer.isOpen) this.peer.onMessage?.(copy);
    }, LATENCY_MS);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    setTimeout(() => {
      if (this.isCut || !this.peer.isOpen) return;
      this.peer.isOpen = false;
      this.peer.onClose?.();
    }, LATENCY_MS);
  }
}

/** Connects players within one test, with a delay so that ordering problems show up. */
export class MemoryTransport implements Transport {
  private readonly hosts = new Map<string, (connection: Connection) => void>();
  /** The guest's end of every connection made, in order. */
  readonly links: MemoryConnection[] = [];

  async host(code: string, onConnection: (connection: Connection) => void) {
    if (this.hosts.has(code)) throw new RoomError('code-taken');
    this.hosts.set(code, onConnection);
    return { close: () => void this.hosts.delete(code) };
  }

  async join(code: string): Promise<Connection> {
    const accept = this.hosts.get(code);
    if (!accept) throw new RoomError('not-found');
    const guestEnd = new MemoryConnection();
    const hostEnd = new MemoryConnection();
    guestEnd.peer = hostEnd;
    hostEnd.peer = guestEnd;
    this.links.push(guestEnd);
    accept(hostEnd);
    return guestEnd;
  }

  /** Silently stops a connection from delivering anything in either direction. */
  cut(link: MemoryConnection) {
    link.isCut = true;
    link.peer.isCut = true;
  }
}
