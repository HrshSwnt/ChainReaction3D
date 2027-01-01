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
  private readonly hosts = new Map<
    string,
    { accept: (connection: Connection) => void; lose: () => void }
  >();
  /** The guest's end of every connection made, in order. */
  readonly links: MemoryConnection[] = [];

  async host(code: string, accept: (connection: Connection) => void, lose: () => void) {
    if (this.hosts.has(code)) throw new RoomError('code-taken');
    const host = { accept, lose };
    this.hosts.set(code, host);
    return {
      close: () => {
        if (this.hosts.get(code) === host) this.hosts.delete(code);
      },
    };
  }

  /**
   * Takes a host off the network without a word. Returns a function that brings it
   * back, when it either gets its code back or finds that it was taken.
   */
  dropHost(code: string): () => void {
    const host = this.hosts.get(code)!;
    this.hosts.delete(code);
    this.links.forEach((link) => this.cut(link));
    return () => {
      if (this.hosts.has(code)) host.lose();
      else this.hosts.set(code, host);
    };
  }

  async join(code: string): Promise<Connection> {
    const host = this.hosts.get(code);
    if (!host) throw new RoomError('not-found');
    const guestEnd = new MemoryConnection();
    const hostEnd = new MemoryConnection();
    guestEnd.peer = hostEnd;
    hostEnd.peer = guestEnd;
    this.links.push(guestEnd);
    host.accept(hostEnd);
    return guestEnd;
  }

  /** Silently stops a connection from delivering anything in either direction. */
  cut(link: MemoryConnection) {
    link.isCut = true;
    link.peer.isCut = true;
  }
}
