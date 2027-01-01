import type { DataConnection, Peer } from 'peerjs';
import { RoomError } from './connection';
import type { Connection, Transport } from './connection';

/** Keeps our room codes apart from other apps that use the same public server. */
const ID_PREFIX = 'chain-reaction-3d-';
const CONNECT_TIMEOUT_MS = 15_000;
const SERVER_RETRY_MS = 3000;

/**
 * Connects browsers directly over WebRTC. PeerJS's free public server introduces
 * them to each other; after that, moves do not pass through it.
 */
export class PeerTransport implements Transport {
  async host(code: string, onConnection: (connection: Connection) => void, onLost: () => void) {
    const peer = await openPeer(ID_PREFIX + code);
    peer.on('connection', (link) => link.on('open', () => onConnection(wrap(link))));
    // Losing the server does not affect people already connected, but nobody
    // could join or return until we are back.
    peer.on('disconnected', () => {
      setTimeout(() => {
        if (!peer.destroyed && peer.disconnected) peer.reconnect();
      }, SERVER_RETRY_MS);
    });
    peer.on('error', ({ type }) => {
      if (type !== 'unavailable-id' || peer.destroyed) return;
      peer.destroy();
      onLost();
    });
    return { close: () => peer.destroy() };
  }

  async join(code: string): Promise<Connection> {
    const peer = await openPeer();
    try {
      const link = await openLink(peer, ID_PREFIX + code);
      return wrap(link, () => peer.destroy());
    } catch (error) {
      peer.destroy();
      throw error;
    }
  }
}

/** Registers with the server, under a given id or a random one. */
async function openPeer(id?: string): Promise<Peer> {
  // Loaded on demand, so that people playing on one device never download it.
  const { Peer: PeerClass } = await import('peerjs').catch(() => {
    throw new RoomError('unreachable');
  });
  const peer = id ? new PeerClass(id) : new PeerClass();
  return new Promise((resolve, reject) => {
    let isSettled = false;
    const fail = (error: RoomError) => {
      isSettled = true;
      clearTimeout(timeout);
      peer.destroy();
      reject(error);
    };
    const timeout = setTimeout(() => fail(new RoomError('unreachable')), CONNECT_TIMEOUT_MS);
    peer.once('open', () => {
      isSettled = true;
      clearTimeout(timeout);
      resolve(peer);
    });
    peer.on('error', ({ type }) => {
      // Errors after opening, such as losing the server, are dealt with elsewhere.
      if (isSettled) return;
      fail(new RoomError(type === 'unavailable-id' ? 'code-taken' : 'unreachable'));
    });
  });
}

function openLink(peer: Peer, hostId: string): Promise<DataConnection> {
  return new Promise((resolve, reject) => {
    const link = peer.connect(hostId, { reliable: true });
    const timeout = setTimeout(() => reject(new RoomError('unreachable')), CONNECT_TIMEOUT_MS);
    link.once('open', () => {
      clearTimeout(timeout);
      resolve(link);
    });
    link.once('error', () => {
      clearTimeout(timeout);
      reject(new RoomError('unreachable'));
    });
    peer.on('error', ({ type }) => {
      clearTimeout(timeout);
      reject(new RoomError(type === 'peer-unavailable' ? 'not-found' : 'unreachable'));
    });
  });
}

function wrap(link: DataConnection, onDone: () => void = () => {}): Connection {
  let isOpen = true;
  const connection: Connection = {
    onMessage: null,
    onClose: null,
    send: (message) => {
      if (link.open) void link.send(message);
    },
    close: () => {
      isOpen = false;
      link.close();
      onDone();
    },
  };
  const handleEnd = () => {
    if (!isOpen) return;
    connection.close();
    connection.onClose?.();
  };
  link.on('data', (message) => connection.onMessage?.(message));
  link.on('close', handleEnd);
  link.on('error', handleEnd);
  return connection;
}
